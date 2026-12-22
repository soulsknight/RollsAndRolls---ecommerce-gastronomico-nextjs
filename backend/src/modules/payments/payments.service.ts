import type { PrismaClient, Tenant } from '@prisma/client';
import type { Request } from 'express';
import { createTenantPrisma, runWithTenantContext, type TenantPrismaClient } from '../../config/tenantPrisma';
import { AppError } from '../../shared/errors/AppError';
import { markUserCouponAsUsedForOrder } from '../orders/couponRedemption.service';
import { canAccessOrder, type AccessibleOrder } from '../orders/orderAccess';
import { publishOrderEventSafe } from '../orders/orderEvents.service';
import { resolveTenantIntegration, resolveTransbankCredentials } from '../tenants';
import { emitOrderDte, stripHeavyDteFields } from './dte/dte.service';
import {
  getMercadoPagoOrder,
  getMercadoPagoPayment,
  isMercadoPagoConfigured,
  verifyMercadoPagoSignature
} from './mercadopago.service';
import { commitTransbankTransaction, isTbkSimulationAllowed } from './transbank.service';
import {
  claimWebhookEvent,
  computeWebhookPayloadHash,
  deriveMercadoPagoExternalEventId,
  markWebhookEventFailed,
  markWebhookEventIgnored,
  markWebhookEventProcessed
} from './webhookEvent.service';

const { basePrisma } = require('../../config/db') as {
  basePrisma: PrismaClient | null;
};
const { resolveFrontendBaseUrl, sanitizeReturnBase, escapeHtml } = require('../../config/urlUtils') as {
  resolveFrontendBaseUrl: (req: Request) => string;
  sanitizeReturnBase: (raw: unknown) => string;
  escapeHtml: (value: unknown) => string;
};
const { sendOrderConfirmationEmail } = require('../../config/mailer') as {
  sendOrderConfirmationEmail: (
    order: Record<string, unknown>,
    options?: { baseUrl?: string; tenantId?: string; branchId?: string | null }
  ) => Promise<unknown>;
};
const { PUBLIC_BRANCH_SELECT } = require('../../config/branchSelect') as {
  PUBLIC_BRANCH_SELECT: Record<string, boolean>;
};
const { USER_SUMMARY_SELECT } = require('../../shared/security/userSelect') as {
  USER_SUMMARY_SELECT: Record<string, boolean>;
};

function requireBasePrisma(): PrismaClient {
  if (!basePrisma) {
    throw AppError.serviceUnavailable('Base de datos no disponible.', 'DATABASE_UNAVAILABLE');
  }
  return basePrisma;
}

export async function resolveActiveTenantById(tenantId: string): Promise<Tenant> {
  const rootPrisma = requireBasePrisma();
  const cleanId = String(tenantId || '').trim();
  if (!cleanId) {
    throw AppError.badRequest('Identificador de tenant inválido.', 'INVALID_TENANT_ID');
  }

  const tenant = await rootPrisma.tenant.findUnique({
    where: { id: cleanId }
  });

  if (!tenant) {
    throw AppError.notFound('Tenant no encontrado.', 'TENANT_NOT_FOUND');
  }

  if (tenant.status === 'SUSPENDED') {
    throw AppError.forbidden('Este comercio se encuentra temporalmente suspendido.', 'TENANT_SUSPENDED');
  }

  return tenant;
}

export function formatCLP(amount: unknown): string {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0
  }).format(Number(amount || 0));
}

export async function findOrderByIdForTenant(
  db: TenantPrismaClient,
  orderId: string
): Promise<Record<string, unknown> | null> {
  const order = await db.order.findUnique({
    where: { id: String(orderId) },
    include: {
      items: true,
      user: { select: USER_SUMMARY_SELECT },
      branch: { select: PUBLIC_BRANCH_SELECT }
    }
  });
  return order as unknown as Record<string, unknown> | null;
}

export async function markOrderAsPaidAndCooking(
  tenantId: string,
  orderId: string,
  { baseUrl = '' }: { baseUrl?: string } = {}
): Promise<Record<string, unknown> | null> {
  const rootPrisma = requireBasePrisma();
  const tenantDb = createTenantPrisma(rootPrisma, tenantId);

  return runWithTenantContext({ tenantId }, async () => {
    let updatedOrder: Record<string, unknown> | null = null;

    try {
      const fullInclude = {
        items: { include: { product: true } },
        user: { select: USER_SUMMARY_SELECT },
        branch: { select: PUBLIC_BRANCH_SELECT }
      };

      const existing = await tenantDb.order.findUnique({
        where: { id: String(orderId) },
        include: fullInclude
      });
      if (!existing) return null;

      if (existing.paymentStatus === 'PAID' && existing.orderStatus !== 'RECEIVED') {
        return existing as unknown as Record<string, unknown>;
      }

      const txResult = await tenantDb.$transaction(async (tx) => {
        const claim = await tx.order.updateMany({
          where: { id: String(orderId), paymentStatus: { not: 'PAID' } },
          data: { paymentStatus: 'PAID', paidAt: existing.paidAt || new Date() }
        });

        await tx.order.updateMany({
          where: { id: String(orderId), orderStatus: 'RECEIVED' },
          data: { orderStatus: 'COOKING' }
        });

        const freshOrder = await tx.order.findUnique({
          where: { id: String(orderId) },
          include: fullInclude
        });

        return { wonTransition: claim.count === 1, order: freshOrder };
      });

      updatedOrder = txResult.order as unknown as Record<string, unknown> | null;
      if (!txResult.wonTransition || !updatedOrder) {
        return updatedOrder;
      }

      await markUserCouponAsUsedForOrder(updatedOrder);

      // M5.2: el pedido pagado entra a cocina; avisa en tiempo real a Kanban/KDS (sin PII).
      publishOrderEventSafe({
        type: 'ORDER_PAID',
        tenantId,
        branchId: typeof updatedOrder.branchId === 'string' ? updatedOrder.branchId : null,
        orderId: String(updatedOrder.id),
        orderNumber: Number(updatedOrder.orderNumber),
        orderStatus: String(updatedOrder.orderStatus),
        paymentStatus: String(updatedOrder.paymentStatus),
        version: Number(updatedOrder.version ?? 1)
      });

      const dteResult = await emitOrderDte(updatedOrder as unknown as Parameters<typeof emitOrderDte>[0], {
        tenantId
      });
      if (dteResult?.order) {
        updatedOrder = dteResult.order;
      }

      await sendOrderConfirmationEmail(updatedOrder, {
        baseUrl,
        tenantId,
        branchId: typeof updatedOrder.branchId === 'string' ? updatedOrder.branchId : null
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Error en markOrderAsPaidAndCooking:', msg);
    }

    return updatedOrder;
  });
}

export async function markOrderAsFailed(
  tenantId: string,
  orderId: string
): Promise<Record<string, unknown> | null> {
  const rootPrisma = requireBasePrisma();
  const tenantDb = createTenantPrisma(rootPrisma, tenantId);

  try {
    const existing = await tenantDb.order.findUnique({ where: { id: String(orderId) } });
    if (!existing || existing.paymentStatus === 'PAID') {
      return existing as unknown as Record<string, unknown> | null;
    }
    const updated = await tenantDb.order.update({
      where: { id: String(orderId) },
      data: { paymentStatus: 'FAILED', orderStatus: 'CANCELLED' }
    });
    return updated as unknown as Record<string, unknown>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Error en markOrderAsFailed:', msg);
    return null;
  }
}

function isMpOrderApproved(mpOrder: Record<string, unknown> | null): boolean {
  if (!mpOrder) return false;
  if (mpOrder.status === 'processed') return true;
  const txObj = mpOrder.transactions as { payments?: Array<{ status?: string }> } | undefined;
  const payments = Array.isArray(txObj?.payments) ? txObj.payments : [];
  return payments.some((p) => p.status === 'processed' || p.status === 'approved');
}

function isMpOrderFailed(mpOrder: Record<string, unknown> | null): boolean {
  if (!mpOrder) return false;
  return ['failed', 'canceled', 'cancelled', 'expired'].includes(String(mpOrder.status || ''));
}

async function resolveVerifiedMercadoPagoIntegration(
  tenantDb: TenantPrismaClient,
  tenantId: string,
  req: Request,
  resourceId: string | null
): Promise<{ verified: boolean; branchId: string | null }> {
  const activeIntegrations = await tenantDb.tenantIntegration.findMany({
    where: {
      provider: 'MERCADOPAGO',
      isActive: true
    },
    orderBy: [{ branchId: 'asc' }]
  });

  if (activeIntegrations.length === 0) {
    return { verified: false, branchId: null };
  }

  // Priorizar integración global (branchId === null) antes que overrides por sucursal
  const ordered = [
    ...activeIntegrations.filter((item) => item.branchId === null),
    ...activeIntegrations.filter((item) => item.branchId !== null)
  ];

  for (const row of ordered) {
    const resolved = await resolveTenantIntegration(tenantId, 'MERCADOPAGO', row.branchId);
    const webhookSecret = resolved?.secrets?.webhookSecret;
    if (webhookSecret && verifyMercadoPagoSignature(req, resourceId, webhookSecret)) {
      return { verified: true, branchId: row.branchId ?? null };
    }
  }

  return { verified: false, branchId: null };
}

export async function processMercadoPagoWebhook(params: {
  tenantId: string;
  req: Request;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const tenant = await resolveActiveTenantById(params.tenantId);
  const rootPrisma = requireBasePrisma();
  const tenantDb = createTenantPrisma(rootPrisma, tenant.id);
  const { req } = params;

  return runWithTenantContext({ tenantId: tenant.id, tenantSlug: tenant.slug }, async () => {
    const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const queryObj = (req.query && typeof req.query === 'object' ? req.query : {}) as Record<string, unknown>;
    const bodyData = (bodyObj.data && typeof bodyObj.data === 'object' ? bodyObj.data : {}) as Record<
      string,
      unknown
    >;

    const rawResourceId = bodyData.id ?? queryObj['data.id'] ?? queryObj.id;
    const resourceId =
      rawResourceId !== undefined && rawResourceId !== null && String(rawResourceId).trim() !== ''
        ? String(rawResourceId).trim()
        : null;
    const topic = String(bodyObj.type ?? queryObj.topic ?? queryObj.type ?? '').trim();
    const action = String(bodyObj.action ?? '').trim();

    const sigCheck = await resolveVerifiedMercadoPagoIntegration(tenantDb, tenant.id, req, resourceId);
    if (!sigCheck.verified) {
      return {
        status: 401,
        body: {
          error: 'Firma HMAC-SHA256 de webhook Mercado Pago inválida o integración no configurada.',
          code: 'INVALID_WEBHOOK_SIGNATURE'
        }
      };
    }

    const payloadHash = computeWebhookPayloadHash(req.rawBody, req.body);
    const externalEventId = deriveMercadoPagoExternalEventId({
      body: bodyObj,
      query: queryObj,
      resourceId,
      topic,
      action,
      payloadHash
    });
    const eventType = [topic, action].filter(Boolean).join(':') || 'mercadopago.event';

    const claim = await claimWebhookEvent(tenantDb, {
      tenantId: tenant.id,
      provider: 'MERCADOPAGO',
      externalEventId,
      eventType,
      payloadHash
    });

    if (claim.duplicated) {
      return {
        status: 200,
        body: {
          received: true,
          duplicated: true,
          eventId: claim.event.id,
          status: claim.event.status
        }
      };
    }

    const frontendBaseUrl = resolveFrontendBaseUrl(req);
    const isOrderEvent =
      topic === 'order' || action.startsWith('order.') || Boolean(resourceId && resourceId.startsWith('ORD'));
    const isPaymentEvent = topic === 'payment' || action.startsWith('payment.');

    try {
      if (!resourceId || (!isOrderEvent && !isPaymentEvent)) {
        await markWebhookEventIgnored(
          tenantDb,
          claim.event.id,
          'Notificación sin recurso procesable (topic/resourceId).'
        );
        return {
          status: 200,
          body: { received: true, ignored: true, eventId: claim.event.id }
        };
      }

      if (isOrderEvent) {
        const mpOrder = await getMercadoPagoOrder(resourceId, {
          tenantId: tenant.id,
          branchId: sigCheck.branchId
        });
        const externalRef = mpOrder?.external_reference ? String(mpOrder.external_reference).trim() : '';

        if (!externalRef) {
          await markWebhookEventIgnored(tenantDb, claim.event.id, 'Orden MP sin external_reference.');
          return { status: 200, body: { received: true, ignored: true, eventId: claim.event.id } };
        }

        const tenantOrder = await tenantDb.order.findUnique({
          where: { id: externalRef },
          select: { id: true }
        });
        if (!tenantOrder) {
          await markWebhookEventIgnored(
            tenantDb,
            claim.event.id,
            'Orden referenciada no pertenece a este tenant.'
          );
          return { status: 200, body: { received: true, ignored: true, eventId: claim.event.id } };
        }

        if (isMpOrderApproved(mpOrder)) {
          await markOrderAsPaidAndCooking(tenant.id, tenantOrder.id, { baseUrl: frontendBaseUrl });
        } else if (isMpOrderFailed(mpOrder)) {
          await markOrderAsFailed(tenant.id, tenantOrder.id);
        }

        await markWebhookEventProcessed(tenantDb, claim.event.id);
        return {
          status: 200,
          body: { received: true, processed: true, eventId: claim.event.id }
        };
      }

      const paymentInfo = await getMercadoPagoPayment(resourceId, {
        tenantId: tenant.id,
        branchId: sigCheck.branchId
      });
      const externalRef = paymentInfo?.external_reference
        ? String(paymentInfo.external_reference).trim()
        : '';

      if (!externalRef) {
        await markWebhookEventIgnored(tenantDb, claim.event.id, 'Pago MP sin external_reference.');
        return { status: 200, body: { received: true, ignored: true, eventId: claim.event.id } };
      }

      const tenantOrder = await tenantDb.order.findUnique({
        where: { id: externalRef },
        select: { id: true }
      });
      if (!tenantOrder) {
        await markWebhookEventIgnored(
          tenantDb,
          claim.event.id,
          'Orden referenciada no pertenece a este tenant.'
        );
        return { status: 200, body: { received: true, ignored: true, eventId: claim.event.id } };
      }

      const paymentStatus = String(paymentInfo?.status || '').toLowerCase();
      if (paymentStatus === 'approved') {
        await markOrderAsPaidAndCooking(tenant.id, tenantOrder.id, { baseUrl: frontendBaseUrl });
      } else if (['rejected', 'cancelled'].includes(paymentStatus)) {
        await markOrderAsFailed(tenant.id, tenantOrder.id);
      }

      await markWebhookEventProcessed(tenantDb, claim.event.id);
      return {
        status: 200,
        body: { received: true, processed: true, eventId: claim.event.id }
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Error procesando webhook Mercado Pago.';
      console.error('Error procesando webhook Mercado Pago:', errMsg);
      await markWebhookEventFailed(tenantDb, claim.event.id, errMsg);
      return {
        status: 200,
        body: { received: true, failed: true, eventId: claim.event.id }
      };
    }
  });
}

export async function confirmMercadoPagoReturnForTenant(params: {
  tenantId: string;
  db: TenantPrismaClient;
  req: Request;
  orderId: string;
  paymentId?: string | number;
  mpOrderId?: string;
}): Promise<Record<string, unknown>> {
  const existingOrder = await findOrderByIdForTenant(params.db, params.orderId);
  if (!existingOrder) {
    throw AppError.notFound('Pedido no encontrado.', 'ORDER_NOT_FOUND');
  }

  if (!canAccessOrder(params.req, existingOrder as unknown as AccessibleOrder)) {
    throw AppError.forbidden('No tienes permiso para consultar o confirmar este pedido.', 'FORBIDDEN');
  }

  if (existingOrder.paymentStatus === 'PAID') {
    return {
      confirmed: true,
      alreadyPaid: true,
      order: stripHeavyDteFields(existingOrder)
    };
  }

  const branchId = typeof existingOrder.branchId === 'string' ? existingOrder.branchId : null;
  if (await isMercadoPagoConfigured(params.tenantId, branchId)) {
    const extRef = typeof existingOrder.externalReference === 'string' ? existingOrder.externalReference : '';
    const candidateMpOrderId = params.mpOrderId || (extRef.startsWith('ORD') ? extRef : null);

    if (candidateMpOrderId) {
      const mpOrder = await getMercadoPagoOrder(candidateMpOrderId, {
        tenantId: params.tenantId,
        branchId
      });
      const matchesOrder = mpOrder && String(mpOrder.external_reference) === String(params.orderId);

      if (matchesOrder && isMpOrderApproved(mpOrder)) {
        const updated = await markOrderAsPaidAndCooking(params.tenantId, params.orderId, {
          baseUrl: resolveFrontendBaseUrl(params.req)
        });
        return {
          confirmed: true,
          mpOrderId: mpOrder.id,
          mpStatus: mpOrder.status,
          statusDetail: mpOrder.status_detail || null,
          order: stripHeavyDteFields(updated)
        };
      }

      if (matchesOrder && isMpOrderFailed(mpOrder)) {
        await markOrderAsFailed(params.tenantId, params.orderId);
      }

      return {
        confirmed: false,
        mpOrderId: mpOrder?.id || candidateMpOrderId,
        mpStatus: mpOrder?.status || null,
        statusDetail: mpOrder?.status_detail || null
      };
    }

    if (params.paymentId !== undefined) {
      const paymentInfo = await getMercadoPagoPayment(String(params.paymentId), {
        tenantId: params.tenantId,
        branchId
      });
      const matchesOrder = paymentInfo && String(paymentInfo.external_reference) === String(params.orderId);

      if (matchesOrder && paymentInfo.status === 'approved') {
        const updated = await markOrderAsPaidAndCooking(params.tenantId, params.orderId, {
          baseUrl: resolveFrontendBaseUrl(params.req)
        });
        return {
          confirmed: true,
          mpStatus: paymentInfo.status,
          statusDetail: paymentInfo.status_detail || null,
          order: stripHeavyDteFields(updated)
        };
      }

      if (matchesOrder && ['rejected', 'cancelled'].includes(String(paymentInfo.status || ''))) {
        await markOrderAsFailed(params.tenantId, params.orderId);
      }

      return {
        confirmed: false,
        mpStatus: paymentInfo?.status || null,
        statusDetail: paymentInfo?.status_detail || null
      };
    }
  }

  return { confirmed: false, mpStatus: null, statusDetail: null };
}

export async function processTransbankCommit(params: {
  tenantId: string;
  req: Request;
}): Promise<{ redirectUrl: string }> {
  const { req } = params;
  const returnBase = sanitizeReturnBase(req.query?.returnBase);

  let tenant: Tenant;
  try {
    tenant = await resolveActiveTenantById(params.tenantId);
  } catch {
    return { redirectUrl: `${returnBase}/checkout.html?payment=error` };
  }

  const rootPrisma = requireBasePrisma();
  const tenantDb = createTenantPrisma(rootPrisma, tenant.id);

  return runWithTenantContext({ tenantId: tenant.id, tenantSlug: tenant.slug }, async () => {
    const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const queryObj = (req.query && typeof req.query === 'object' ? req.query : {}) as Record<string, unknown>;

    const tokenWs = bodyObj.token_ws ?? queryObj.token_ws;
    const tbkToken = bodyObj.TBK_TOKEN ?? queryObj.TBK_TOKEN;
    const tbkOrdenCompra = bodyObj.TBK_ORDEN_COMPRA ?? queryObj.TBK_ORDEN_COMPRA;
    const tbkIdSesion = bodyObj.TBK_ID_SESION ?? queryObj.TBK_ID_SESION;
    const orderId = queryObj.orderId ?? bodyObj.orderId ?? tbkIdSesion ?? null;

    if (!tokenWs && (tbkToken || tbkOrdenCompra)) {
      if (orderId) {
        await markOrderAsFailed(tenant.id, String(orderId));
      }
      const reason = tbkToken ? 'aborted' : 'timeout';
      return { redirectUrl: `${returnBase}/checkout.html?payment=${reason}` };
    }

    if (!tokenWs) {
      if (orderId) {
        await markOrderAsFailed(tenant.id, String(orderId));
      }
      return { redirectUrl: `${returnBase}/checkout.html?payment=failed` };
    }

    const tokenStr = String(tokenWs).trim();
    const payloadHash = computeWebhookPayloadHash(req.rawBody, {
      token_ws: tokenStr,
      orderId: orderId ? String(orderId) : null
    });

    const claim = await claimWebhookEvent(tenantDb, {
      tenantId: tenant.id,
      provider: 'TRANSBANK',
      externalEventId: tokenStr,
      eventType: 'transbank.commit',
      payloadHash
    });

    let targetOrder = orderId ? await findOrderByIdForTenant(tenantDb, String(orderId)) : null;
    if (!targetOrder) {
      targetOrder = (await tenantDb.order.findFirst({
        where: { externalReference: tokenStr },
        include: {
          items: true,
          user: { select: USER_SUMMARY_SELECT },
          branch: { select: PUBLIC_BRANCH_SELECT }
        }
      })) as unknown as Record<string, unknown> | null;
    }

    if (claim.duplicated) {
      if (targetOrder && targetOrder.paymentStatus === 'PAID') {
        return {
          redirectUrl: `${returnBase}/pedidos.html?orderId=${encodeURIComponent(
            String(targetOrder.id)
          )}&payment=success`
        };
      }
      return { redirectUrl: `${returnBase}/checkout.html?payment=rejected` };
    }

    try {
      const targetBranchId =
        targetOrder && typeof targetOrder.branchId === 'string' ? targetOrder.branchId : null;
      const tbkCreds = await resolveTransbankCredentials(tenant.id, targetBranchId);
      const commitResponse = await commitTransbankTransaction(tokenStr, {
        tenantId: tenant.id,
        branchId: targetBranchId
      });

      const isSimulated = tokenStr.startsWith('tbk_sim_');
      const isApproved =
        commitResponse && commitResponse.response_code === 0 && commitResponse.status === 'AUTHORIZED';

      const targetOrderId = targetOrder?.id ? String(targetOrder.id) : null;
      const expectedAmount = targetOrder ? Math.round(Number(targetOrder.totalAmount)) : null;
      const committedAmount = Number(commitResponse?.amount);
      const simulatedTokenValid =
        isSimulated &&
        isTbkSimulationAllowed(tbkCreds) &&
        Boolean(targetOrder) &&
        String(targetOrder?.externalReference) === tokenStr;
      const sessionMatches =
        isSimulated ||
        !targetOrder ||
        !commitResponse?.session_id ||
        String(commitResponse.session_id) === String(targetOrder.id).slice(0, 61);
      const amountMatches = isSimulated
        ? simulatedTokenValid
        : sessionMatches &&
          (expectedAmount === null ||
            (Number.isFinite(committedAmount) && Math.round(committedAmount) === expectedAmount));

      if (!targetOrderId) {
        await markWebhookEventIgnored(
          tenantDb,
          claim.event.id,
          'Orden de Transbank no encontrada dentro del tenant.'
        );
        return { redirectUrl: `${returnBase}/checkout.html?payment=rejected` };
      }

      if (isSimulated && !simulatedTokenValid) {
        await markWebhookEventIgnored(tenantDb, claim.event.id, 'Token Webpay simulado rechazado.');
        return { redirectUrl: `${returnBase}/checkout.html?payment=rejected` };
      }

      if (isApproved && amountMatches) {
        await markOrderAsPaidAndCooking(tenant.id, targetOrderId, { baseUrl: returnBase });
        await markWebhookEventProcessed(tenantDb, claim.event.id);
        return {
          redirectUrl: `${returnBase}/pedidos.html?orderId=${encodeURIComponent(
            targetOrderId
          )}&payment=success`
        };
      }

      await markOrderAsFailed(tenant.id, targetOrderId);
      await markWebhookEventProcessed(tenantDb, claim.event.id);
      return { redirectUrl: `${returnBase}/checkout.html?payment=rejected` };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Error en transbankCommit';
      console.error('Error en transbankCommit:', errMsg);
      await markWebhookEventFailed(tenantDb, claim.event.id, errMsg);
      return { redirectUrl: `${returnBase}/checkout.html?payment=error` };
    }
  });
}

export function buildSimulatedMpHtml(params: {
  order: Record<string, unknown>;
  tenantName: string;
  targetBase: string;
}): string {
  const { order, tenantName, targetBase } = params;
  const orderId = String(order.id);
  const orderNum = escapeHtml(order.orderNumber);
  const totalStr = escapeHtml(formatCLP(order.totalAmount));
  const snap = (order.addressSnapshotJson || {}) as Record<string, unknown>;
  const items = Array.isArray(order.items) ? (order.items as Array<Record<string, unknown>>) : [];

  const itemsHtml = items
    .map(
      (i) =>
        `<div style="display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid #e5e7eb;color:#374151;">
          <span>${Number(i.quantity) || 1}x ${escapeHtml(i.productName)}</span>
          <strong>${escapeHtml(formatCLP(Number(i.unitPrice || 0) * Number(i.quantity || 1)))}</strong>
        </div>`
    )
    .join('');

  const approveHref = `/api/payments/mp/simulate?orderId=${encodeURIComponent(orderId)}&decision=approved&returnBase=${encodeURIComponent(targetBase)}`;
  const pendingHref = `/api/payments/mp/simulate?orderId=${encodeURIComponent(orderId)}&decision=pending&returnBase=${encodeURIComponent(targetBase)}`;
  const rejectHref = `/api/payments/mp/simulate?orderId=${encodeURIComponent(orderId)}&decision=rejected&returnBase=${encodeURIComponent(targetBase)}`;

  return `<!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Simulador Sandbox Mercado Pago Chile | ${escapeHtml(tenantName)}</title>
      <style>
        body { margin:0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f3f4f6; color:#111827; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:16px; }
        .mp-card { background:#ffffff; width:100%; max-width:460px; border-radius:16px; box-shadow:0 12px 32px rgba(0,0,0,0.12); overflow:hidden; }
        .mp-header { background:#009EE3; color:#ffffff; padding:22px 24px; }
        .mp-badge { display:inline-block; background:rgba(255,255,255,0.22); font-size:11px; font-weight:700; padding:3px 9px; border-radius:999px; text-transform:uppercase; margin-bottom:8px; }
        .mp-body { padding:24px; }
        .btn { display:block; width:100%; text-align:center; padding:14px 16px; border-radius:10px; font-weight:700; font-size:15px; text-decoration:none; margin-bottom:10px; box-sizing:border-box; }
        .btn-approve { background:#00a650; color:#ffffff; }
        .btn-pending { background:#f59e0b; color:#ffffff; }
        .btn-reject { background:#ef4444; color:#ffffff; }
      </style>
    </head>
    <body>
      <div class="mp-card">
        <div class="mp-header">
          <span class="mp-badge">Modo Sandbox / Simulación Chile</span>
          <h2 style="margin:0;font-size:21px;">Mercado Pago Checkout Pro</h2>
          <p style="margin:4px 0 0;font-size:13px;opacity:0.9;">Comercio: ${escapeHtml(tenantName)} • Pedido #${orderNum}</p>
        </div>
        <div class="mp-body">
          <div style="margin-bottom:16px;">
            <div style="font-size:12px;color:#6b7280;text-transform:uppercase;font-weight:700;margin-bottom:6px;">Resumen del cobro</div>
            ${itemsHtml}
            <div style="display:flex;justify-content:space-between;font-size:18px;font-weight:800;padding-top:12px;color:#111827;">
              <span>Total a pagar</span>
              <span style="color:#009EE3;">${totalStr}</span>
            </div>
            <div style="font-size:12px;color:#6b7280;margin-top:4px;">
              Cliente: ${escapeHtml(snap.customerName || 'Cliente')} (${escapeHtml(snap.customerEmail || 'sin correo')})
            </div>
          </div>
          <a href="${approveHref}" class="btn btn-approve">Aprobar Pago ${totalStr}</a>
          <a href="${pendingHref}" class="btn btn-pending">Simular Pago Pendiente</a>
          <a href="${rejectHref}" class="btn btn-reject">Simular Pago Rechazado</a>
        </div>
      </div>
    </body>
    </html>`;
}
