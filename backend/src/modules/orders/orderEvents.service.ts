import { AppError } from '../../shared/errors/AppError';

/**
 * Broker de eventos de pedidos en memoria (M5.2).
 *
 * Los suscriptores (conexiones SSE del Kanban/KDS) se aíslan por `tenantId` y, opcionalmente, por
 * `branchId`. Los eventos NO incluyen PII: solo identificadores y estados; el cliente vuelve a
 * consultar `GET /orders/admin/all` (autenticado y acotado por tenant/sucursal) para obtener datos.
 *
 * Limitación conocida: al ser en memoria solo funciona con UNA instancia del backend. Para escalar
 * a varias instancias basta reemplazar `publishOrderEvent` por un canal Redis/Upstash manteniendo
 * esta misma interfaz.
 */

export type OrderEventType = 'ORDER_CREATED' | 'ORDER_PAID' | 'ORDER_UPDATED';

export interface OrderEventInput {
  type: OrderEventType;
  tenantId: string;
  branchId: string | null;
  orderId: string;
  orderNumber: number;
  orderStatus: string;
  paymentStatus: string;
  version: number;
}

export interface OrderEvent extends OrderEventInput {
  /** Secuencia monótona del proceso; sirve como `id:` SSE y para depurar orden de llegada. */
  seq: number;
  at: string;
}

export interface OrderSubscription {
  tenantId: string;
  /** `null` = todas las sucursales del tenant (TENANT_ADMIN / PLATFORM_ADMIN). */
  branchId: string | null;
  send: (event: OrderEvent) => void;
}

/** Tope de conexiones SSE simultáneas por tenant (protege FDs y memoria ante abuso o pestañas zombis). */
export const MAX_SUBSCRIBERS_PER_TENANT = 100;

const subscribersByTenant = new Map<string, Set<OrderSubscription>>();
let sequence = 0;

export function subscribeToOrderEvents(subscription: OrderSubscription): () => void {
  const tenantId = String(subscription.tenantId || '').trim();
  if (!tenantId) {
    throw AppError.badRequest('No se pudo resolver el tenant de la solicitud.', 'TENANT_REQUIRED');
  }

  const bucket = subscribersByTenant.get(tenantId) ?? new Set<OrderSubscription>();
  if (bucket.size >= MAX_SUBSCRIBERS_PER_TENANT) {
    throw AppError.tooManyRequests(
      'Demasiadas conexiones en tiempo real abiertas para este negocio. Cierra pestañas del panel que no uses.',
      'STREAM_LIMIT_REACHED'
    );
  }

  bucket.add(subscription);
  subscribersByTenant.set(tenantId, bucket);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    bucket.delete(subscription);
    if (bucket.size === 0 && subscribersByTenant.get(tenantId) === bucket) {
      subscribersByTenant.delete(tenantId);
    }
  };
}

/** Publica a los suscriptores del MISMO tenant cuya sucursal coincida (o que escuchen todas). */
export function publishOrderEvent(input: OrderEventInput): number {
  const bucket = subscribersByTenant.get(input.tenantId);
  if (!bucket || bucket.size === 0) return 0;

  const event: OrderEvent = { ...input, seq: ++sequence, at: new Date().toISOString() };
  let delivered = 0;
  for (const sub of [...bucket]) {
    if (sub.branchId !== null && sub.branchId !== input.branchId) continue;
    try {
      sub.send(event);
      delivered += 1;
    } catch (err) {
      // Un cliente roto jamás debe impedir la entrega al resto ni romper la transacción de negocio.
      console.warn('[OrderEvents] Error entregando evento:', err instanceof Error ? err.message : err);
    }
  }
  return delivered;
}

/** Atajo seguro: publicar tras confirmar un cambio nunca debe lanzar al flujo de negocio. */
export function publishOrderEventSafe(input: OrderEventInput): void {
  try {
    publishOrderEvent(input);
  } catch (err) {
    console.warn('[OrderEvents] No se pudo publicar el evento:', err instanceof Error ? err.message : err);
  }
}

export function countOrderSubscribers(tenantId?: string): number {
  if (tenantId) return subscribersByTenant.get(tenantId)?.size ?? 0;
  let total = 0;
  for (const bucket of subscribersByTenant.values()) total += bucket.size;
  return total;
}

export function resetOrderEventsForTests(): void {
  subscribersByTenant.clear();
  sequence = 0;
}
