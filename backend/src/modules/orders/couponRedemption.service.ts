import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../../shared/errors/AppError';
import { COUPON_RESERVATION_WINDOW_MS } from './orders.constants';

const { prisma } = require('../../config/db') as { prisma: PrismaClient };

type CouponRecord = Prisma.CouponGetPayload<Record<string, never>>;
type CouponTx = Pick<Prisma.TransactionClient, 'order' | '$executeRaw'>;

export interface ResolvedCoupon {
  coupon: CouponRecord;
  discountTotal: number;
}

export function normalizeCouponCode(code: unknown): string {
  return String(code || '')
    .toUpperCase()
    .trim();
}

function normalizeIdentityEmail(email: unknown): string {
  return String(email || '')
    .trim()
    .toLowerCase();
}

/** Descuento en CLP enteros, acotado al subtotal (nunca deja subtotal negativo). */
export function computeCouponDiscount(
  coupon: Pick<CouponRecord, 'discountType' | 'discountValue'>,
  subtotal: number
): number {
  const raw =
    coupon.discountType === 'PERCENT'
      ? Math.round((subtotal * Number(coupon.discountValue)) / 100)
      : Math.round(Number(coupon.discountValue));
  return Math.max(0, Math.min(raw, subtotal));
}

/**
 * H-07: ¿el usuario ya canjeó el cupón? (UserCoupon.isUsed o una orden pagada previa con ese código).
 * Acotado al tenant de la propia moneda del cupón.
 */
export async function hasUserAlreadyUsedCoupon(
  userId: string | null | undefined,
  coupon: { id: string; code: string; tenantId?: string } | null | undefined
): Promise<boolean> {
  if (!userId || !coupon) return false;
  const cleanCode = normalizeCouponCode(coupon.code);

  const existingUc = await prisma.userCoupon.findUnique({
    where: { userId_couponId: { userId, couponId: coupon.id } }
  });
  if (existingUc?.isUsed) return true;

  const paidOrderWithCoupon = await prisma.order.findFirst({
    where: {
      ...(coupon.tenantId ? { tenantId: coupon.tenantId } : {}),
      userId,
      couponCode: cleanCode,
      paymentStatus: 'PAID',
      orderStatus: { not: 'CANCELLED' }
    },
    select: { id: true }
  });
  return Boolean(paidOrderWithCoupon);
}

/** H-07: marca UserCoupon.isUsed cuando la orden asociada queda PAID. Nunca cruza de tenant. */
export async function markUserCouponAsUsedForOrder(order: {
  userId?: string | null;
  couponCode?: string | null;
  tenantId?: string | null;
  paidAt?: Date | string | null;
}): Promise<boolean> {
  if (!order?.userId || !order.couponCode || !order.tenantId) return false;
  const cleanCode = normalizeCouponCode(order.couponCode);
  if (!cleanCode) return false;

  const usedAt = order.paidAt ? new Date(order.paidAt) : new Date();
  try {
    const coupon = await prisma.coupon.findFirst({ where: { code: cleanCode, tenantId: order.tenantId } });
    if (!coupon) return false;

    await prisma.userCoupon.upsert({
      where: { userId_couponId: { userId: order.userId, couponId: coupon.id } },
      update: { isUsed: true, redeemedAt: usedAt },
      create: { userId: order.userId, couponId: coupon.id, isUsed: true, redeemedAt: usedAt }
    });
    return true;
  } catch (err) {
    console.error('Error marcando UserCoupon como usado:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Valida el cupón del checkout contra la BD del tenant (AUD-28): existe, activo, vigente,
 * personal solo para su titular, compra mínima y no usado previamente por el usuario.
 * Devuelve `null` si no se envió código.
 */
export async function resolveCouponForCheckout(params: {
  tenantId: string;
  rawCode: unknown;
  subtotal: number;
  userId?: string | null;
}): Promise<ResolvedCoupon | null> {
  const { tenantId, subtotal, userId } = params;
  const code = normalizeCouponCode(params.rawCode);
  if (!code) return null;

  const coupon = await prisma.coupon.findFirst({ where: { tenantId, code } });

  if (!coupon || !coupon.isActive) {
    throw AppError.badRequest('El cupón ingresado no existe o no está activo.', 'COUPON_INVALID');
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt) <= new Date()) {
    throw AppError.badRequest('El cupón ingresado ha expirado.', 'COUPON_EXPIRED');
  }
  if (coupon.assignedUserId && (!userId || userId !== coupon.assignedUserId)) {
    throw AppError.forbidden(
      'Este cupón es personal e intransferible. Inicia sesión con la cuenta titular para utilizarlo.',
      'COUPON_NOT_OWNER'
    );
  }
  if (coupon.minOrderAmount != null && subtotal < Number(coupon.minOrderAmount)) {
    throw AppError.badRequest(
      `Este cupón requiere una compra mínima de $${Number(coupon.minOrderAmount).toLocaleString('es-CL')} CLP.`,
      'COUPON_MIN_AMOUNT'
    );
  }
  if (userId && (await hasUserAlreadyUsedCoupon(userId, coupon))) {
    throw AppError.badRequest('Ya utilizaste este cupón en una compra anterior.', 'COUPON_ALREADY_USED');
  }

  return { coupon, discountTotal: computeCouponDiscount(coupon, subtotal) };
}

/** AUD-06: una orden PENDING reciente "reserva" el cupón; evita el canje múltiple concurrente. */
function reservationWhere(tenantId: string, code: string): Prisma.OrderWhereInput {
  return {
    tenantId,
    couponCode: code,
    orderStatus: { not: 'CANCELLED' },
    OR: [
      { paymentStatus: 'PAID' },
      {
        paymentStatus: 'PENDING',
        createdAt: { gte: new Date(Date.now() - COUPON_RESERVATION_WINDOW_MS) }
      }
    ]
  };
}

/**
 * Canje atómico: dentro de la transacción de creación de la orden, serializa los canjes del mismo
 * cupón DEL MISMO TENANT (advisory lock) y revalida tope global (`maxUses`) y uso previo por identidad
 * (usuario autenticado o, para invitados, correo normalizado).
 */
export async function reserveCouponInTransaction(
  tx: CouponTx,
  params: { tenantId: string; coupon: CouponRecord; userId?: string | null; email?: string | null }
): Promise<void> {
  const { tenantId, coupon, userId } = params;
  const code = normalizeCouponCode(coupon.code);
  const identityEmail = normalizeIdentityEmail(params.email);

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coupon:${tenantId}:${code}`}))`;

  const base = reservationWhere(tenantId, code);
  if (coupon.maxUses != null) {
    const total = await tx.order.count({ where: base });
    if (total >= Number(coupon.maxUses)) {
      throw AppError.badRequest('Este cupón ya alcanzó su límite de usos.', 'COUPON_MAX_USES');
    }
  }

  const identityFilters: Prisma.OrderWhereInput[] = [];
  if (userId) identityFilters.push({ userId });
  if (identityEmail) {
    identityFilters.push({ addressSnapshotJson: { path: ['customerEmail'], equals: identityEmail } });
  }
  if (identityFilters.length > 0) {
    const mine = await tx.order.count({ where: { ...base, AND: [{ OR: identityFilters }] } });
    if (mine > 0) {
      throw AppError.badRequest(
        'Ya utilizaste este cupón (o tienes una compra pendiente con él).',
        'COUPON_ALREADY_USED'
      );
    }
  }
}
