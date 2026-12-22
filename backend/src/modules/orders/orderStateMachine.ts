import { AppError } from '../../shared/errors/AppError';
import type { DeliveryTypeValue, OrderStatusValue } from './orders.constants';

type TransitionTable = Record<OrderStatusValue, readonly OrderStatusValue[]>;

/** AUD-16: matriz estricta de transiciones Kanban según modalidad de entrega. */
export const ALLOWED_ORDER_TRANSITIONS: Record<DeliveryTypeValue, TransitionTable> = {
  PICKUP: {
    RECEIVED: ['COOKING', 'READY', 'CANCELLED'],
    COOKING: ['READY', 'CANCELLED'],
    READY: ['DELIVERED', 'COOKING', 'CANCELLED'],
    ON_WAY: [],
    DELIVERED: [],
    CANCELLED: []
  },
  DELIVERY: {
    RECEIVED: ['COOKING', 'READY', 'ON_WAY', 'CANCELLED'],
    COOKING: ['ON_WAY', 'READY', 'CANCELLED'],
    READY: ['ON_WAY', 'DELIVERED', 'COOKING', 'CANCELLED'],
    ON_WAY: ['DELIVERED', 'READY', 'COOKING', 'CANCELLED'],
    DELIVERED: [],
    CANCELLED: []
  }
};

export function resolveDeliveryMode(deliveryType: unknown): DeliveryTypeValue {
  return deliveryType === 'PICKUP' ? 'PICKUP' : 'DELIVERY';
}

export function getAllowedNextStatuses(
  deliveryType: unknown,
  current: OrderStatusValue
): readonly OrderStatusValue[] {
  return ALLOWED_ORDER_TRANSITIONS[resolveDeliveryMode(deliveryType)][current] ?? [];
}

/** Lanza 400 si la transición no está permitida; no hace nada si el estado no cambia. */
export function assertOrderTransition(
  deliveryType: unknown,
  current: OrderStatusValue,
  next: OrderStatusValue
): void {
  if (next === current) return;
  const allowed = getAllowedNextStatuses(deliveryType, current);
  if (!allowed.includes(next)) {
    throw AppError.badRequest(
      `Transición no permitida de ${current} a ${next} para modalidad ${resolveDeliveryMode(deliveryType)}.`,
      'ORDER_TRANSITION_NOT_ALLOWED'
    );
  }
}

export interface OrderTimestampPatch {
  paidAt?: Date;
  readyAt?: Date;
  deliveredAt?: Date;
}

/** Marcas de tiempo que deben fijarse una sola vez al alcanzar cada hito. */
export function buildTimestampPatch(
  existing: { paidAt: Date | null; readyAt: Date | null; deliveredAt: Date | null },
  next: { orderStatus?: OrderStatusValue; paymentStatus?: string },
  now: Date = new Date()
): OrderTimestampPatch {
  const patch: OrderTimestampPatch = {};
  if (next.paymentStatus === 'PAID' && !existing.paidAt) patch.paidAt = now;
  if ((next.orderStatus === 'READY' || next.orderStatus === 'ON_WAY') && !existing.readyAt) {
    patch.readyAt = now;
  }
  if (next.orderStatus === 'DELIVERED' && !existing.deliveredAt) patch.deliveredAt = now;
  return patch;
}
