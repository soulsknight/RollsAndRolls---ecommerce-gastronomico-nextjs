import type { Prisma } from '@prisma/client';
import { USER_SUMMARY_SELECT } from '../../shared/security/userSelect';

export { USER_SUMMARY_SELECT };

/**
 * Proyección pública de sucursal (AUD-14: jamás incluye `mpAccessToken` ni credenciales).
 * Espejo tipado de `config/branchSelect.js`; un test unitario garantiza que no diverjan.
 */
export const PUBLIC_BRANCH_SELECT = {
  id: true,
  name: true,
  address: true,
  commune: true,
  phone: true,
  whatsapp: true,
  scheduleText: true,
  weeklyAvailability: true,
  mapsUrl: true,
  lat: true,
  lng: true,
  deliveryBaseFee: true,
  deliveryBaseRadiusKm: true,
  deliveryExtraPerKm: true,
  deliveryMaxRadiusKm: true,
  isOpen: true,
  createdAt: true
} as const satisfies Prisma.BranchSelect;

export type OrderStatusValue = 'RECEIVED' | 'COOKING' | 'READY' | 'ON_WAY' | 'DELIVERED' | 'CANCELLED';
export type PaymentStatusValue = 'PENDING' | 'PAID' | 'FAILED';
export type DeliveryTypeValue = 'DELIVERY' | 'PICKUP';

export const VALID_ORDER_STATUSES: readonly OrderStatusValue[] = [
  'RECEIVED',
  'COOKING',
  'READY',
  'ON_WAY',
  'DELIVERED',
  'CANCELLED'
];

export const VALID_PAYMENT_STATUSES: readonly PaymentStatusValue[] = ['PENDING', 'PAID', 'FAILED'];

/** Proyección segura de Order: nunca expone secretos internos del proveedor DTE. */
export const ORDER_SAFE_SELECT = {
  id: true,
  tenantId: true,
  orderNumber: true,
  userId: true,
  branchId: true,
  channel: true,
  registeredBy: true,
  registeredByName: true,
  registeredByRut: true,
  deliveryType: true,
  deliveryFee: true,
  addressSnapshotJson: true,
  subtotal: true,
  discountTotal: true,
  totalAmount: true,
  couponCode: true,
  paymentMethod: true,
  paymentStatus: true,
  orderStatus: true,
  externalReference: true,
  customerNotes: true,
  dteType: true,
  dteStatus: true,
  dteFolio: true,
  dteToken: true,
  dteEnvironment: true,
  dteBillingJson: true,
  dteProvider: true,
  dtePdfStorageKey: true,
  dteXmlStorageKey: true,
  dteIssuedAt: true,
  dteError: true,
  createdAt: true,
  paidAt: true,
  readyAt: true,
  deliveredAt: true,
  version: true,
  items: true,
  branch: { select: PUBLIC_BRANCH_SELECT }
} as const;

export const ORDER_ADMIN_SAFE_SELECT = {
  ...ORDER_SAFE_SELECT,
  user: {
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true
    }
  }
} as const;

/** Tope de ítems/cantidades aceptados por pedido (anti-abuso). */
export const MAX_ITEM_QUANTITY = 50;

/** Ventana de reserva de cupón por una orden PENDING reciente (AUD-06). */
export const COUPON_RESERVATION_WINDOW_MS = 30 * 60 * 1000;

/** Versión vigente de políticas legales aceptadas en checkout (Ley 19.496 / 21.719). */
export const POLICIES_ACCEPTED_VERSION = '2026-CL-19496-21719';
