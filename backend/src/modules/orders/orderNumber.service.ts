import type { Prisma } from '@prisma/client';
import { AppError } from '../../shared/errors/AppError';

type RawCapableTx = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>;

/**
 * Reserva el siguiente correlativo `orderNumber` INDEPENDIENTE por tenant (M5.1).
 *
 * Debe invocarse dentro de la misma transacción que crea la orden: el advisory lock transaccional
 * serializa a los creadores concurrentes del mismo tenant (y solo de ese tenant) hasta el COMMIT,
 * por lo que dos órdenes jamás reciben el mismo número y `@@unique([tenantId, orderNumber])` no colisiona.
 */
export async function allocateOrderNumber(tx: RawCapableTx, tenantId: string): Promise<number> {
  const cleanTenantId = String(tenantId || '').trim();
  if (!cleanTenantId) {
    throw AppError.badRequest('No se pudo determinar el tenant para numerar el pedido.', 'TENANT_REQUIRED');
  }

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'order-number:' + cleanTenantId}))`;
  const rows = await tx.$queryRaw<Array<{ next: number | bigint }>>`
    SELECT COALESCE(MAX("orderNumber"), 0) + 1 AS "next" FROM "Order" WHERE "tenantId" = ${cleanTenantId}
  `;
  return Number(rows[0]?.next ?? 1);
}
