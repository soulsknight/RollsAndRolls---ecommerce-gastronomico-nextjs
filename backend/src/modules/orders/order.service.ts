import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../../shared/errors/AppError';
import type { AuthUser } from '../../shared/types';
import { createMercadoPagoOrder } from '../payments/mercadopago.service';
import { createTransbankTransaction } from '../payments/transbank.service';
import { stripHeavyDteFields, validateAndNormalizeDteInput } from '../payments/dte/dte.service';
import { calculateDeliveryQuote, type DeliveryQuote } from './deliveryPricing.service';
import { reserveCouponInTransaction, resolveCouponForCheckout } from './couponRedemption.service';
import { priceCartItems, type CartItemInput, type VerifiedOrderItem } from './orderCalculation.service';
import { allocateOrderNumber } from './orderNumber.service';
import { canAccessOrder, parseValidatedGuestOrderIds } from './orderAccess';
import { ORDER_SAFE_SELECT, POLICIES_ACCEPTED_VERSION, PUBLIC_BRANCH_SELECT } from './orders.constants';
import type { CheckoutInput } from './orders.validation';
import type { Request } from 'express';

const { prisma } = require('../../config/db') as { prisma: PrismaClient };
const { getStoreContent } = require('../../config/storeContentHelper') as {
  getStoreContent: () => Promise<{ catalogOptions: Record<string, never> | null }>;
};
const { getStoreSettingsData } = require('../../middlewares/checkStoreOpen') as {
  getStoreSettingsData: (tenantIdOverride?: string | null) => Promise<Record<string, unknown>>;
};
const { validateAndNormalizeEmail } = require('../../config/emailSecurity') as {
  validateAndNormalizeEmail: (raw: string) => { valid: boolean; email: string; reason?: string };
};
const { computeGuestToken } = require('../../config/orderToken') as {
  computeGuestToken: (orderId: string) => string;
};

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface CheckoutContext {
  tenantId: string;
  tenantName: string | null;
  user: AuthUser | null | undefined;
  storeStatus: Record<string, unknown> | undefined;
  frontendBaseUrl: string;
}

type CheckoutBranch = Prisma.BranchGetPayload<{ select: typeof PUBLIC_BRANCH_SELECT }>;
type AddressInput = CheckoutInput['address'];

function requireTenantId(tenantId: string | undefined | null): string {
  const clean = String(tenantId || '').trim();
  if (!clean) {
    throw AppError.badRequest('No se pudo resolver el tenant de la solicitud.', 'TENANT_REQUIRED');
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

/** Sucursal del pedido: la indicada, o la primera del tenant si el cliente no eligió (nunca una fija). */
async function resolveCheckoutBranch(tenantId: string, branchId: string | null): Promise<CheckoutBranch> {
  const branch = await prisma.branch.findFirst({
    where: { tenantId, ...(branchId ? { id: branchId } : {}) },
    orderBy: { createdAt: 'asc' },
    select: PUBLIC_BRANCH_SELECT
  });

  if (!branch) {
    throw AppError.notFound(
      branchId ? 'La sucursal seleccionada no existe.' : 'Esta tienda aún no tiene sucursales disponibles.',
      'BRANCH_NOT_FOUND'
    );
  }
  if (branch.isOpen === false) {
    throw AppError.forbidden(
      `La sucursal de ${branch.commune} tiene las ventas pausadas temporalmente por alta demanda en cocina.`,
      'BRANCH_PAUSED'
    );
  }
  return branch;
}

function parseCoordinate(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function resolveDeliveryFee(params: {
  tenantId: string;
  branch: CheckoutBranch;
  destLat: number | null;
  destLng: number | null;
  storeStatus: Record<string, unknown> | undefined;
}): Promise<{ deliveryFee: number; deliveryQuote: DeliveryQuote }> {
  const { tenantId, branch, destLat, destLng, storeStatus } = params;
  const liveSettings = await getStoreSettingsData(tenantId);
  const deliveryQuote = await calculateDeliveryQuote({
    tenantId,
    branch,
    destinationLat: destLat,
    destinationLng: destLng,
    settings: liveSettings || storeStatus,
    requireCoordinates: true
  });

  // AUD-29: sin coordenadas válidas o fuera del radio máximo NO se crea la orden.
  if (!deliveryQuote.deliverable) {
    throw AppError.badRequest(
      deliveryQuote.message || 'La dirección supera el radio máximo de reparto de esta sucursal.',
      deliveryQuote.code || 'DELIVERY_OUT_OF_RANGE',
      { deliveryQuote }
    );
  }

  const fee = Number(deliveryQuote.fee ?? branch.deliveryBaseFee ?? storeStatus?.deliveryFixedPrice ?? 1500);
  return { deliveryFee: fee, deliveryQuote };
}

function resolveCustomerEmail(address: AddressInput, user: AuthUser | null | undefined): string {
  const rawEmail = address.customerEmail !== undefined ? String(address.customerEmail || '').trim() : '';
  if (rawEmail) {
    const check = validateAndNormalizeEmail(rawEmail);
    if (!check.valid) {
      throw AppError.badRequest(
        check.reason || 'El correo electrónico ingresado en el checkout no es válido.',
        'INVALID_EMAIL'
      );
    }
    return check.email;
  }
  return user?.email ? String(user.email).trim().toLowerCase() : '';
}

function buildAddressSnapshot(params: {
  address: AddressInput;
  deliveryType: 'DELIVERY' | 'PICKUP';
  branch: CheckoutBranch;
  user: AuthUser | null | undefined;
  email: string;
  destLat: number | null;
  destLng: number | null;
  deliveryQuote: DeliveryQuote | null;
}): Record<string, unknown> {
  const { address, deliveryType, branch, user, email, destLat, destLng, deliveryQuote } = params;
  const snapshot = {
    label: address.label || (deliveryType === 'PICKUP' ? 'Retiro en Local' : 'Domicilio'),
    streetAndNumber: address.streetAndNumber || `${branch.name} (${branch.address})`,
    apartmentOrFloor: address.apartmentOrFloor || '',
    deliveryNotes: address.deliveryNotes || '',
    commune: address.commune || '',
    lat: destLat,
    lng: destLng,
    deliveryDistanceKm: deliveryQuote?.distanceKm ?? null,
    deliveryDurationMinutes: deliveryQuote?.durationMinutes ?? null,
    deliveryWeatherSurcharge: deliveryQuote?.weatherSurcharge ?? 0,
    deliveryQuoteSource: deliveryQuote?.source ?? null,
    branchCommune: branch.commune || '',
    customerName:
      address.customerName || (user ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Cliente'),
    customerPhone: address.customerPhone || '',
    customerEmail: email,
    customerDocument: address.customerDocument ? String(address.customerDocument).trim().slice(0, 20) : '',
    termsAccepted: true,
    privacyAccepted: true,
    policiesAccepted: true,
    policiesAcceptedAt: new Date().toISOString(),
    policiesAcceptedVersion: POLICIES_ACCEPTED_VERSION
  };

  if (deliveryType === 'DELIVERY' && !address.streetAndNumber) {
    throw AppError.badRequest('Debes indicar una dirección de entrega para Delivery.', 'ADDRESS_REQUIRED');
  }
  return snapshot;
}

interface PersistOrderParams {
  tenantId: string;
  userId: string | null;
  branchId: string;
  deliveryType: 'DELIVERY' | 'PICKUP';
  deliveryFee: number;
  addressSnapshot: Record<string, unknown>;
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  coupon: Awaited<ReturnType<typeof resolveCouponForCheckout>>;
  paymentMethod: 'MERCADOPAGO' | 'TRANSBANK';
  dte: { dteType: 'BOLETA' | 'FACTURA'; dteBillingJson: unknown };
  customerNotes: string | null;
  items: VerifiedOrderItem[];
  customerEmail: string;
}

/**
 * Crea la orden en PENDING dentro de UNA transacción: canje atómico de cupón (si aplica) +
 * correlativo `orderNumber` propio del tenant + orden e ítems. Si algo falla, nada queda a medias.
 */
/** Tolera ráfagas: los pedidos del mismo tenant se numeran en serie y esperan turno (lock) para iniciar. */
const ORDER_TX_OPTIONS = { maxWait: 10_000, timeout: 15_000 } as const;

async function persistPendingOrder(p: PersistOrderParams) {
  return prisma.$transaction(async (tx) => {
    if (p.coupon) {
      await reserveCouponInTransaction(tx, {
        tenantId: p.tenantId,
        coupon: p.coupon.coupon,
        userId: p.userId,
        email: p.customerEmail
      });
    }

    const orderNumber = await allocateOrderNumber(tx, p.tenantId);

    return tx.order.create({
      data: {
        tenantId: p.tenantId,
        orderNumber,
        userId: p.userId,
        branchId: p.branchId,
        deliveryType: p.deliveryType,
        deliveryFee: p.deliveryFee,
        addressSnapshotJson: p.addressSnapshot as Prisma.InputJsonValue,
        subtotal: p.subtotal,
        discountTotal: p.discountTotal,
        totalAmount: p.totalAmount,
        couponCode: p.coupon?.coupon.code ?? null,
        paymentMethod: p.paymentMethod,
        paymentStatus: 'PENDING',
        orderStatus: 'RECEIVED',
        dteType: p.dte.dteType,
        dteStatus: 'PENDING',
        dteBillingJson: (p.dte.dteBillingJson ?? undefined) as Prisma.InputJsonValue | undefined,
        customerNotes: p.customerNotes,
        items: {
          create: p.items.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            unitPrice: item.unitPrice,
            quantity: item.quantity,
            customizationsJson: item.customizationsJson as Prisma.InputJsonValue
          }))
        }
      },
      include: { items: true, branch: { select: PUBLIC_BRANCH_SELECT } }
    });
  }, ORDER_TX_OPTIONS);
}

async function startPayment(params: {
  ctx: CheckoutContext;
  order: Awaited<ReturnType<typeof persistPendingOrder>>;
  items: VerifiedOrderItem[];
  paymentMethod: 'MERCADOPAGO' | 'TRANSBANK';
  payerEmail: string;
}): Promise<{ redirectUrl: string; externalReference: string; isSimulated: boolean }> {
  const { ctx, order, items, paymentMethod, payerEmail } = params;

  try {
    if (paymentMethod === 'MERCADOPAGO') {
      const mpOrder = (await createMercadoPagoOrder({
        tenantId: ctx.tenantId,
        tenantName: ctx.tenantName,
        branchId: order.branchId,
        order,
        items,
        payerEmail,
        payerRegistrationDate: ctx.user?.createdAt || order.createdAt,
        frontendBaseUrl: ctx.frontendBaseUrl
      } as Parameters<typeof createMercadoPagoOrder>[0])) as Record<string, string | undefined>;
      const id = String(mpOrder.id || '');
      return {
        redirectUrl: String(mpOrder.checkout_url || mpOrder.init_point || mpOrder.sandbox_init_point || ''),
        externalReference: id,
        isSimulated: id.startsWith('mp-sim-')
      };
    }

    const tbk = await createTransbankTransaction({
      tenantId: ctx.tenantId,
      branchId: order.branchId,
      order,
      frontendBaseUrl: ctx.frontendBaseUrl
    });
    return { redirectUrl: tbk.redirectUrl, externalReference: tbk.token, isSimulated: false };
  } catch (err) {
    const status =
      (err as { statusCode?: number; status?: number })?.statusCode ?? (err as { status?: number })?.status;
    if (status === 502) {
      throw new AppError((err as Error).message, 502, 'PAYMENT_PROVIDER_ERROR');
    }
    throw err;
  }
}

export async function createCheckoutOrder(input: CheckoutInput, ctx: CheckoutContext) {
  const tenantId = requireTenantId(ctx.tenantId);
  const deliveryType = input.deliveryType === 'PICKUP' ? 'PICKUP' : 'DELIVERY';
  const paymentMethod = input.paymentMethod === 'TRANSBANK' ? 'TRANSBANK' : 'MERCADOPAGO';

  const dte = validateAndNormalizeDteInput({ dteType: input.dteType, billing: input.billing });
  if (!dte.valid) {
    throw AppError.badRequest(dte.error || 'Datos de documento tributario inválidos.', 'INVALID_DTE_INPUT');
  }

  const branch = await resolveCheckoutBranch(tenantId, input.branchId);
  const { catalogOptions } = await getStoreContent();
  const { subtotal, verifiedOrderItems } = await priceCartItems({
    tenantId,
    branchId: branch.id,
    branchCommune: branch.commune,
    items: input.items as CartItemInput[],
    catalogOptions
  });

  const coupon = await resolveCouponForCheckout({
    tenantId,
    rawCode: input.couponCode,
    subtotal,
    userId: ctx.user?.id
  });
  const discountTotal = coupon?.discountTotal ?? 0;

  const destLat = parseCoordinate(input.address.lat);
  const destLng = parseCoordinate(input.address.lng);
  let deliveryFee = 0;
  let deliveryQuote: DeliveryQuote | null = null;
  if (deliveryType === 'DELIVERY') {
    ({ deliveryFee, deliveryQuote } = await resolveDeliveryFee({
      tenantId,
      branch,
      destLat,
      destLng,
      storeStatus: ctx.storeStatus
    }));
  }

  const customerEmail = resolveCustomerEmail(input.address, ctx.user);
  const addressSnapshot = buildAddressSnapshot({
    address: input.address,
    deliveryType,
    branch,
    user: ctx.user,
    email: customerEmail,
    destLat,
    destLng,
    deliveryQuote
  });
  const totalAmount = Math.max(50, subtotal - discountTotal + deliveryFee);

  const createdOrder = await persistPendingOrder({
    tenantId,
    userId: ctx.user?.id ?? null,
    branchId: branch.id,
    deliveryType,
    deliveryFee,
    addressSnapshot,
    subtotal,
    discountTotal,
    totalAmount,
    coupon,
    paymentMethod,
    dte: { dteType: dte.dteType as 'BOLETA' | 'FACTURA', dteBillingJson: dte.dteBillingJson },
    customerNotes: input.customerNotes ? String(input.customerNotes).trim() : null,
    items: verifiedOrderItems,
    customerEmail
  });

  const payment = await startPayment({
    ctx,
    order: createdOrder,
    items: verifiedOrderItems,
    paymentMethod,
    payerEmail: customerEmail
  });

  await prisma.order.update({
    where: { id: createdOrder.id },
    data: { externalReference: payment.externalReference }
  });

  return {
    message:
      paymentMethod === 'TRANSBANK'
        ? 'Orden creada exitosamente. Redirigiendo a Transbank Webpay...'
        : 'Orden creada exitosamente. Redirigiendo a Mercado Pago...',
    orderId: createdOrder.id,
    orderNumber: createdOrder.orderNumber,
    guestToken: computeGuestToken(createdOrder.id),
    mpOrderId: paymentMethod === 'MERCADOPAGO' && !payment.isSimulated ? payment.externalReference : null,
    branchId: branch.id,
    subtotal,
    discountTotal,
    deliveryFee,
    totalAmount,
    paymentMethod,
    isSimulated: payment.isSimulated,
    redirectUrl: payment.redirectUrl
  };
}

// ---------------------------------------------------------------------------
// Consultas del cliente / invitado (siempre acotadas al tenant)
// ---------------------------------------------------------------------------

export interface MyOrdersQuery {
  ids?: unknown;
  activeOnly?: unknown;
  page?: unknown;
  limit?: unknown;
}

export async function getMyOrders(
  query: MyOrdersQuery,
  ctx: { tenantId: string; user: AuthUser | null | undefined }
) {
  const tenantId = requireTenantId(ctx.tenantId);
  const guestOrderIds = parseValidatedGuestOrderIds(query.ids);
  const activeOnly = query.activeOnly === 'true' || query.activeOnly === '1' || query.activeOnly === true;
  const page = Math.max(1, parseInt(String(query.page), 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(String(query.limit), 10) || 20));

  const identity: Prisma.OrderWhereInput[] = [];
  if (ctx.user?.id) identity.push({ userId: ctx.user.id });
  if (guestOrderIds.length > 0) identity.push({ id: { in: guestOrderIds } });

  if (identity.length === 0) {
    return activeOnly
      ? { activeOrder: null }
      : {
          activeOrder: null,
          orders: [],
          pagination: { page, limit, total: 0, totalPages: 1, hasMore: false }
        };
  }

  const ownWhere: Prisma.OrderWhereInput = { tenantId, OR: identity };
  const activeWhere: Prisma.OrderWhereInput = {
    ...ownWhere,
    orderStatus: { notIn: ['DELIVERED', 'CANCELLED'] }
  };
  const findActive = () =>
    prisma.order.findFirst({ where: activeWhere, select: ORDER_SAFE_SELECT, orderBy: { createdAt: 'desc' } });

  if (activeOnly) {
    const activeOrder = await findActive();
    return { activeOrder: activeOrder ? stripHeavyDteFields(activeOrder) : null };
  }

  const [activeOrder, total, orders] = await Promise.all([
    findActive(),
    prisma.order.count({ where: ownWhere }),
    prisma.order.findMany({
      where: ownWhere,
      select: ORDER_SAFE_SELECT,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit
    })
  ]);

  return {
    activeOrder: activeOrder ? stripHeavyDteFields(activeOrder) : null,
    orders: orders.map((o) => stripHeavyDteFields(o)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasMore: page * limit < total
    }
  };
}

export async function getOrderById(req: Request, id: string) {
  const tenantId = requireTenantId(req.tenantId);
  const order = await prisma.order.findFirst({
    where: { id, tenantId },
    include: { items: true, branch: { select: PUBLIC_BRANCH_SELECT } }
  });
  if (!order) throw AppError.notFound('Pedido no encontrado.', 'ORDER_NOT_FOUND');

  // H-06: sin permiso no se expone la orden ni su addressSnapshotJson (PII).
  if (!canAccessOrder(req, order)) {
    throw AppError.forbidden('No tienes permiso para consultar este pedido.', 'ORDER_FORBIDDEN');
  }
  return { order: stripHeavyDteFields(order) };
}

interface StoredModifierGroup {
  groupId?: string;
  options?: Array<{ id?: string }>;
}

function toRepeatCartItem(item: { productId: string; quantity: number; customizationsJson: unknown }) {
  const cust = (item.customizationsJson || {}) as Record<string, unknown>;
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const storedModifiers = arr(cust.selectedModifiers) as StoredModifierGroup[];

  return {
    productId: item.productId,
    quantity: item.quantity,
    rollBreakdown: arr(cust.rollBreakdown),
    includedExtras: arr(cust.includedExtras),
    selectedFillings: arr(cust.selectedFillings),
    selectedAddons: arr(cust.selectedAddons),
    selectedModifiers: storedModifiers
      .filter((g) => g.groupId)
      .map((g) => ({
        groupId: String(g.groupId),
        optionIds: (g.options || []).map((o) => String(o.id)).filter(Boolean)
      })),
    notes: typeof cust.notes === 'string' ? cust.notes : ''
  };
}

export async function repeatOrder(req: Request, id: string, requestedBranchId: string | null) {
  const tenantId = requireTenantId(req.tenantId);
  const order = await prisma.order.findFirst({
    where: { id, tenantId },
    include: { items: { include: { product: true } } }
  });
  if (!order) throw AppError.notFound('Pedido original no encontrado.', 'ORDER_NOT_FOUND');
  if (!canAccessOrder(req, order)) {
    throw AppError.forbidden('No tienes permiso para repetir este pedido.', 'ORDER_FORBIDDEN');
  }

  const targetBranchId = requestedBranchId || order.branchId || null;
  const productIds = [...new Set(order.items.map((it) => it.productId))];

  // AUD-31: una sola consulta batch de stock local (sin N+1).
  const branchProducts =
    targetBranchId && productIds.length > 0
      ? await prisma.branchProduct.findMany({
          where: { tenantId, branchId: targetBranchId, productId: { in: productIds } }
        })
      : [];
  const branchProductById = new Map(branchProducts.map((bp) => [bp.productId, bp]));

  const cartItems: Array<ReturnType<typeof toRepeatCartItem>> = [];
  const unavailableItems: string[] = [];

  for (const item of order.items) {
    const bp = branchProductById.get(item.productId);
    const locallyAvailable = bp ? Boolean(bp.isAvailable && !bp.isPaused) : true;
    if (!item.product?.isAvailable || !locallyAvailable) {
      unavailableItems.push(item.productName);
      continue;
    }
    cartItems.push(toRepeatCartItem(item));
  }

  return {
    message:
      unavailableItems.length > 0
        ? `Se agregaron los productos disponibles. Agotados actualmente: ${unavailableItems.join(', ')}`
        : '¡Productos volcados a tu carrito!',
    cartItems,
    unavailableItems
  };
}
