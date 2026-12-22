import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../../shared/errors/AppError';
import type { AuthUser } from '../../shared/types';
import { emitOrderDte, stripHeavyDteFields } from '../payments/dte/dte.service';
import { markUserCouponAsUsedForOrder } from './couponRedemption.service';
import { buildOrderWhatsappNotification } from './orderNotifications';
import { assertOrderTransition, buildTimestampPatch } from './orderStateMachine';
import {
  ORDER_ADMIN_SAFE_SELECT,
  PUBLIC_BRANCH_SELECT,
  USER_SUMMARY_SELECT,
  type OrderStatusValue
} from './orders.constants';
import type { UpdateOrderStatusInput } from './orders.validation';
import type { DateWindow } from './orderDateRange';
import { publishOrderEventSafe } from './orderEvents.service';

const { prisma } = require('../../config/db') as { prisma: PrismaClient };
const { logAuditAction } = require('../../config/db') as {
  logAuditAction: (params: {
    tenantId?: string | null;
    userId: string;
    branchId?: string | null;
    action: string;
    details: string;
  }) => Promise<void>;
};
const { sendOrderStatusUpdateEmail, sendOrderConfirmationEmail, resolveCustomerEmail } =
  require('../../config/mailer') as {
    sendOrderStatusUpdateEmail: (order: unknown, status: string, options: MailOptions) => Promise<MailResult>;
    sendOrderConfirmationEmail: (order: unknown, options: MailOptions) => Promise<MailResult>;
    resolveCustomerEmail: (order: unknown) => string | null;
  };

interface MailOptions {
  baseUrl: string;
  tenantId?: string;
  branchId?: string | null;
}

interface MailResult {
  emailSent?: boolean;
  simulated?: boolean;
  mode?: string;
  error?: string | null;
}

export interface AdminActor {
  user: AuthUser;
  tenantId: string;
  tenantName: string | null;
  enforcedBranchId: string | null;
  frontendBaseUrl: string;
}

// ---------------------------------------------------------------------------
// Listado Kanban / KDS
// ---------------------------------------------------------------------------

// AUD-09: caché TTL corto del acumulado de ventas por sucursal. AISLADA POR TENANT
// (una caché global filtraría ingresos de una marca a otra).
const BRANCH_TOTALS_CACHE_TTL_MS = 30 * 1000;
const branchTotalsCache = new Map<
  string,
  { at: number; data: Map<string | null, { count: number; revenue: number }> }
>();

export function clearBranchTotalsCache(): void {
  branchTotalsCache.clear();
}

async function getPaidTotalsByBranch(tenantId: string) {
  const cached = branchTotalsCache.get(tenantId);
  if (cached && Date.now() - cached.at < BRANCH_TOTALS_CACHE_TTL_MS) return cached.data;

  const grouped = await prisma.order.groupBy({
    by: ['branchId'],
    where: { tenantId, paymentStatus: 'PAID', orderStatus: { not: 'CANCELLED' } },
    _sum: { totalAmount: true },
    _count: { _all: true }
  });
  const data = new Map<string | null, { count: number; revenue: number }>();
  for (const g of grouped) {
    data.set(g.branchId, { count: g._count._all, revenue: Number(g._sum.totalAmount || 0) });
  }
  branchTotalsCache.set(tenantId, { at: Date.now(), data });
  return data;
}

/** Estados "vivos" del tablero: siempre se listan sin importar su fecha de creación. */
export const ACTIVE_ORDER_STATUSES = ['RECEIVED', 'COOKING', 'READY', 'ON_WAY'] as const;
const MAX_ACTIVE_ORDERS = 300;

export interface ListAdminOrdersParams {
  tenantId: string;
  enforcedBranchId: string | null;
  requestedBranchId: unknown;
  window: DateWindow;
  page: number;
  limit: number;
}

/**
 * Listado del Kanban/KDS (M5.2): paginado por fecha y sucursal.
 * - Pedidos ACTIVOS (en cocina/ruta): siempre completos en la página 1, aunque nacieran antes de la ventana.
 * - Pedidos ENTREGADOS: solo los de la ventana de fechas (por defecto hoy) y paginados.
 * - KPIs por agregación SQL sobre (activos ∪ ventana), no sobre lo que alcanzó a cargarse.
 */
export async function listAdminOrders(params: ListAdminOrdersParams) {
  const { tenantId, enforcedBranchId, window, page, limit } = params;
  const requested =
    params.requestedBranchId && params.requestedBranchId !== 'ALL' ? String(params.requestedBranchId) : null;
  const filterBranchId = enforcedBranchId || requested;

  const base: Prisma.OrderWhereInput = {
    tenantId,
    paymentStatus: 'PAID',
    ...(filterBranchId ? { branchId: filterBranchId } : {})
  };
  const activeWhere: Prisma.OrderWhereInput = { ...base, orderStatus: { in: [...ACTIVE_ORDER_STATUSES] } };
  const closedWhere: Prisma.OrderWhereInput = {
    ...base,
    orderStatus: 'DELIVERED',
    createdAt: { gte: window.from, lte: window.to }
  };
  const boardWhere: Prisma.OrderWhereInput = { ...base, OR: [activeWhere, closedWhere] };

  const [activeOrders, activeCount, closedTotal, closedPage, sales, allBranches] = await Promise.all([
    page === 1
      ? prisma.order.findMany({
          where: activeWhere,
          select: ORDER_ADMIN_SAFE_SELECT,
          orderBy: { createdAt: 'desc' },
          take: MAX_ACTIVE_ORDERS
        })
      : Promise.resolve([]),
    prisma.order.count({ where: activeWhere }),
    prisma.order.count({ where: closedWhere }),
    prisma.order.findMany({
      where: closedWhere,
      select: ORDER_ADMIN_SAFE_SELECT,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit
    }),
    prisma.order.aggregate({ where: boardWhere, _sum: { totalAmount: true }, _count: { _all: true } }),
    prisma.branch.findMany({
      where: { tenantId },
      select: PUBLIC_BRANCH_SELECT,
      orderBy: { createdAt: 'asc' }
    })
  ]);

  const orders = [...activeOrders, ...closedPage].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );
  const totalSalesCLP = Number(sales._sum.totalAmount || 0);
  const totalOrdersCount = sales._count._all;

  let branchRanking: Array<Record<string, unknown>> = [];
  if (!enforcedBranchId) {
    const totalsByBranch = await getPaidTotalsByBranch(tenantId);
    branchRanking = allBranches
      .map((b) => {
        const t = totalsByBranch.get(b.id) || { count: 0, revenue: 0 };
        return {
          branchId: b.id,
          name: b.name,
          commune: b.commune,
          isOpen: b.isOpen,
          ordersCount: t.count,
          revenueCLP: t.revenue
        };
      })
      .sort((a, b) => Number(b.revenueCLP) - Number(a.revenueCLP));
  }

  return {
    enforcedBranchId: enforcedBranchId || null,
    selectedBranchId: filterBranchId || 'ALL',
    window: { from: window.from.toISOString(), to: window.to.toISOString() },
    pagination: {
      page,
      limit,
      total: closedTotal,
      totalPages: Math.max(1, Math.ceil(closedTotal / limit)),
      hasMore: page * limit < closedTotal
    },
    kpis: {
      totalSalesCLP,
      activeOrdersCount: activeCount,
      averageTicketCLP: totalOrdersCount > 0 ? Math.round(totalSalesCLP / totalOrdersCount) : 0,
      totalOrdersCount
    },
    branchRanking,
    orders: orders.map((o) => stripHeavyDteFields(o))
  };
}

// ---------------------------------------------------------------------------
// Transición de estado (máquina de estados + Optimistic Locking)
// ---------------------------------------------------------------------------

async function findOrderForActor(id: string, actor: AdminActor, deniedMessage: string) {
  const order = await prisma.order.findFirst({ where: { id, tenantId: actor.tenantId } });
  if (!order) throw AppError.notFound('Pedido no encontrado.', 'ORDER_NOT_FOUND');

  // Blindaje: un operador de una sucursal jamás toca pedidos de otra.
  if (actor.enforcedBranchId && order.branchId && order.branchId !== actor.enforcedBranchId) {
    throw AppError.forbidden(deniedMessage, 'BRANCH_FORBIDDEN');
  }
  return order;
}

async function sendStatusEmailIfNeeded(
  updated: Parameters<typeof sendOrderStatusUpdateEmail>[0],
  next: OrderStatusValue | undefined,
  previous: string,
  actor: AdminActor,
  branchId: string | null
): Promise<MailResult & { emailSent: boolean; mode: string }> {
  if (!next || !['READY', 'ON_WAY'].includes(next) || previous === next) {
    return { emailSent: false, simulated: false, mode: 'none', error: null };
  }
  const res = await sendOrderStatusUpdateEmail(updated, next, {
    baseUrl: actor.frontendBaseUrl,
    tenantId: actor.tenantId,
    branchId
  });
  return { ...res, emailSent: Boolean(res?.emailSent), mode: res?.mode || 'none' };
}

export async function updateOrderStatus(id: string, input: UpdateOrderStatusInput, actor: AdminActor) {
  const existing = await findOrderForActor(
    id,
    actor,
    'No tienes permiso para modificar pedidos de otra sucursal.'
  );
  const previousStatus = existing.orderStatus;
  const nextOrderStatus = input.orderStatus as OrderStatusValue | undefined;

  if (nextOrderStatus !== undefined) {
    assertOrderTransition(existing.deliveryType, previousStatus, nextOrderStatus);
  }

  const expectedVersion = input.version ?? (Number.isInteger(existing.version) ? existing.version : 1);
  const updateData: Prisma.OrderUpdateManyMutationInput = {
    orderStatus: nextOrderStatus,
    paymentStatus: input.paymentStatus,
    ...buildTimestampPatch(existing, { orderStatus: nextOrderStatus, paymentStatus: input.paymentStatus })
  };

  const updated = await prisma.$transaction(async (tx) => {
    // Optimistic Locking: solo gana el primer operador que presente la versión vigente.
    const claim = await tx.order.updateMany({
      where: { id, tenantId: actor.tenantId, version: expectedVersion },
      data: { ...updateData, version: { increment: 1 } }
    });
    if (claim.count === 0) return null;
    return tx.order.findFirst({
      where: { id, tenantId: actor.tenantId },
      select: { ...ORDER_ADMIN_SAFE_SELECT, items: { include: { product: true } } }
    });
  });

  if (!updated) {
    throw AppError.conflict(
      'El pedido fue modificado por otro operador. Actualizando tablero...',
      'ORDER_VERSION_CONFLICT'
    );
  }

  if (updated.paymentStatus === 'PAID') {
    await markUserCouponAsUsedForOrder(updated);
  }

  // M5.2: avisa en tiempo real a Kanban/KDS (solo tras COMMIT; el evento no lleva datos personales).
  publishOrderEventSafe({
    type: 'ORDER_UPDATED',
    tenantId: actor.tenantId,
    branchId: updated.branchId,
    orderId: updated.id,
    orderNumber: updated.orderNumber,
    orderStatus: updated.orderStatus,
    paymentStatus: updated.paymentStatus,
    version: updated.version
  });

  await logAuditAction({
    tenantId: actor.tenantId,
    userId: actor.user.id,
    branchId: updated.branchId || actor.enforcedBranchId || null,
    action: 'UPDATE_ORDER_STATUS',
    details: `Pedido #${updated.orderNumber} cambió de ${previousStatus} a ${updated.orderStatus}`
  });

  const email = await sendStatusEmailIfNeeded(
    updated,
    nextOrderStatus,
    previousStatus,
    actor,
    updated.branchId
  );
  const whatsapp = buildOrderWhatsappNotification(updated, { tenantName: actor.tenantName });

  return {
    message: `Pedido #${updated.orderNumber} actualizado a ${updated.orderStatus}.`,
    order: stripHeavyDteFields(updated),
    emailSent: email.emailSent,
    emailSimulated: Boolean(email.simulated),
    emailMode: email.mode,
    emailError: email.error || null,
    hasCustomerPhone: whatsapp.hasCustomerPhone,
    whatsappUrl: whatsapp.whatsappUrl,
    whatsappMessage: whatsapp.whatsappMessage
  };
}

// ---------------------------------------------------------------------------
// Reenvío de correo y reintento DTE
// ---------------------------------------------------------------------------

export async function resendOrderEmail(id: string, type: string, actor: AdminActor) {
  const base = await findOrderForActor(
    id,
    actor,
    'No tienes permiso para reenviar correos de pedidos de otra sucursal.'
  );
  const order = await prisma.order.findFirst({
    where: { id: base.id, tenantId: actor.tenantId },
    include: {
      items: { include: { product: true } },
      branch: { select: PUBLIC_BRANCH_SELECT },
      user: { select: USER_SUMMARY_SELECT }
    }
  });
  if (!order) throw AppError.notFound('Pedido no encontrado.', 'ORDER_NOT_FOUND');

  const recipient = resolveCustomerEmail(order);
  if (!recipient) {
    throw AppError.badRequest(
      'Este pedido no tiene un correo de cliente registrado para reenviar.',
      'ORDER_EMAIL_MISSING'
    );
  }

  const cleanType = String(type || 'STATUS')
    .toUpperCase()
    .trim();
  const statusToUse =
    order.orderStatus === 'ON_WAY' || (order.deliveryType === 'DELIVERY' && order.orderStatus === 'DELIVERED')
      ? 'ON_WAY'
      : 'READY';
  const options: MailOptions = {
    baseUrl: actor.frontendBaseUrl,
    tenantId: actor.tenantId,
    branchId: order.branchId
  };
  const emailRes =
    cleanType === 'CONFIRMATION'
      ? await sendOrderConfirmationEmail(order, options)
      : await sendOrderStatusUpdateEmail(order, statusToUse, options);

  await logAuditAction({
    tenantId: actor.tenantId,
    userId: actor.user.id,
    branchId: order.branchId || actor.enforcedBranchId || null,
    action: 'RESEND_ORDER_EMAIL',
    details: `Reenvío manual (${cleanType}) para Pedido #${order.orderNumber} -> ${recipient} | enviado=${Boolean(
      emailRes?.emailSent
    )} (${emailRes?.mode || 'none'})`
  });

  return {
    message: emailRes?.emailSent
      ? `Correo reenviado correctamente a ${recipient}.`
      : emailRes?.error || 'No se pudo enviar el correo (verifica configuración SMTP/Resend).',
    emailSent: Boolean(emailRes?.emailSent),
    emailSimulated: Boolean(emailRes?.simulated),
    emailMode: emailRes?.mode || 'none',
    emailError: emailRes?.error || null
  };
}

export async function retryOrderDte(id: string, actor: AdminActor) {
  const base = await findOrderForActor(
    id,
    actor,
    'No tienes permiso para emitir documentos tributarios de otra sucursal.'
  );
  const order = await prisma.order.findFirst({
    where: { id: base.id, tenantId: actor.tenantId },
    include: {
      items: true,
      branch: { select: PUBLIC_BRANCH_SELECT },
      user: { select: USER_SUMMARY_SELECT }
    }
  });
  if (!order) throw AppError.notFound('Pedido no encontrado.', 'ORDER_NOT_FOUND');

  if (order.paymentStatus !== 'PAID') {
    throw AppError.badRequest(
      'Solo se puede emitir boleta o factura electrónica para pedidos pagados.',
      'ORDER_NOT_PAID'
    );
  }

  const result = await emitOrderDte(order as Parameters<typeof emitOrderDte>[0], {
    tenantId: actor.tenantId,
    forceRetry: true
  });

  if (result.blocked || result.code === 'DTE_MODULE_DISABLED') {
    throw new AppError(result.error || 'El módulo DTE SII no está habilitado.', 403, 'DTE_MODULE_DISABLED', {
      order: stripHeavyDteFields((result.order || order) as Record<string, unknown>)
    });
  }

  await logAuditAction({
    tenantId: actor.tenantId,
    userId: actor.user.id,
    branchId: order.branchId || actor.enforcedBranchId || null,
    action: 'EMIT_DTE',
    details: `${order.dteType || 'BOLETA'} para Pedido #${order.orderNumber} -> ${
      result.ok
        ? `EMITIDO Folio #${result.folio} (${result.environment || 'sandbox'})`
        : `ERROR: ${result.error}`
    }`
  });

  if (!result.ok) {
    throw new AppError(
      result.error || 'No se pudo emitir el documento tributario en el proveedor SII.',
      502,
      'DTE_PROVIDER_ERROR',
      { order: stripHeavyDteFields((result.order || order) as Record<string, unknown>) }
    );
  }

  return {
    message: `${order.dteType === 'FACTURA' ? 'Factura' : 'Boleta'} electrónica #${result.folio} emitida correctamente.`,
    folio: result.folio,
    environment: result.environment,
    order: stripHeavyDteFields((result.order || order) as Record<string, unknown>)
  };
}
