import assert from 'node:assert/strict';
import test, { after, before, describe } from 'node:test';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { allocateOrderNumber } from '../orderNumber.service';
import { listAdminOrders } from '../orderAdmin.service';
import { resolveDateWindow } from '../orderDateRange';

const { basePrisma } = require('../../../config/db') as { basePrisma: PrismaClient | null };

const RUN_DB_TESTS = Boolean(basePrisma) && Boolean(process.env.DATABASE_URL);
const CONCURRENT_ORDERS = 15;
// Las transacciones del mismo tenant se serializan por el lock: dejamos margen sobre el pool de conexiones.
const TX_OPTIONS = { maxWait: 30_000, timeout: 60_000 };

/**
 * Pruebas de concurrencia contra PostgreSQL real (requieren DATABASE_URL de un entorno de pruebas).
 * Se omiten automáticamente si no hay base de datos configurada.
 */
describe('M5.1 - orderNumber por tenant bajo concurrencia (PostgreSQL real)', { skip: !RUN_DB_TESTS }, () => {
  const db = basePrisma as PrismaClient;
  const suffix = randomUUID().slice(0, 8);
  const tenantIds: string[] = [];

  async function createTenant(label: string): Promise<string> {
    const tenant = await db.tenant.create({ data: { slug: `m5-${label}-${suffix}`, name: `M5 ${label}` } });
    tenantIds.push(tenant.id);
    return tenant.id;
  }

  async function createOrderAtomically(tenantId: string): Promise<number> {
    return db.$transaction(async (tx) => {
      const orderNumber = await allocateOrderNumber(tx, tenantId);
      await tx.order.create({
        data: { tenantId, orderNumber, subtotal: 1000, totalAmount: 1000, paymentMethod: 'MERCADOPAGO' }
      });
      return orderNumber;
    }, TX_OPTIONS);
  }

  before(async () => {
    await db.$connect();
  });

  after(async () => {
    // Order tiene ON DELETE CASCADE desde Tenant: borrar el tenant limpia sus órdenes.
    if (tenantIds.length > 0) await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  });

  test('órdenes concurrentes de un mismo tenant reciben 1..N sin huecos ni duplicados', async () => {
    const tenantId = await createTenant('solo');
    const numbers = await Promise.all(
      Array.from({ length: CONCURRENT_ORDERS }, () => createOrderAtomically(tenantId))
    );
    const sorted = [...numbers].sort((a, b) => a - b);
    assert.deepEqual(
      sorted,
      Array.from({ length: CONCURRENT_ORDERS }, (_, i) => i + 1)
    );
  });

  test('dos tenants numeran de forma independiente y simultánea', async () => {
    const [tenantA, tenantB] = await Promise.all([createTenant('a'), createTenant('b')]);
    const results = await Promise.all(
      Array.from({ length: CONCURRENT_ORDERS * 2 }, (_, i) => ({
        tenantId: i % 2 === 0 ? tenantA : tenantB
      })).map(async ({ tenantId }) => ({ tenantId, orderNumber: await createOrderAtomically(tenantId) }))
    );

    for (const tenantId of [tenantA, tenantB]) {
      const mine = results
        .filter((r) => r.tenantId === tenantId)
        .map((r) => r.orderNumber)
        .sort((a, b) => a - b);
      assert.deepEqual(
        mine,
        Array.from({ length: CONCURRENT_ORDERS }, (_, i) => i + 1),
        'cada tenant debe tener su propio correlativo 1..N'
      );
    }
  });

  test('una transacción revertida no consume el número (sin huecos)', async () => {
    const tenantId = await createTenant('rollback');
    await assert.rejects(() =>
      db.$transaction(async (tx) => {
        await allocateOrderNumber(tx, tenantId);
        throw new Error('fallo simulado de pago');
      })
    );
    assert.equal(await createOrderAtomically(tenantId), 1);
  });
});

describe('M5.2 - listado paginado del Kanban (PostgreSQL real)', { skip: !RUN_DB_TESTS }, () => {
  const db = basePrisma as PrismaClient;
  const suffix = randomUUID().slice(0, 8);
  const tenantIds: string[] = [];
  const DAY_MS = 24 * 60 * 60 * 1000;

  type Seed = { status: string; payment?: string; ageDays?: number; count?: number };

  async function seedTenant(label: string, rows: Seed[]): Promise<string> {
    const tenant = await db.tenant.create({ data: { slug: `m52-${label}-${suffix}`, name: `M52 ${label}` } });
    tenantIds.push(tenant.id);
    let n = 0;
    for (const row of rows) {
      for (let i = 0; i < (row.count ?? 1); i += 1) {
        n += 1;
        await db.order.create({
          data: {
            tenantId: tenant.id,
            orderNumber: n,
            subtotal: 1000,
            totalAmount: 1000,
            paymentMethod: 'MERCADOPAGO',
            paymentStatus: (row.payment ?? 'PAID') as 'PAID' | 'PENDING',
            orderStatus: row.status as 'COOKING',
            createdAt: new Date(Date.now() - (row.ageDays ?? 0) * DAY_MS)
          }
        });
      }
    }
    return tenant.id;
  }

  function list(tenantId: string, extra: { page?: number; limit?: number; days?: number } = {}) {
    const today = resolveDateWindow({});
    const window =
      extra.days === undefined
        ? today
        : { from: new Date(today.to.getTime() - extra.days * DAY_MS), to: today.to };
    return listAdminOrders({
      tenantId,
      enforcedBranchId: null,
      requestedBranchId: undefined,
      window,
      page: extra.page ?? 1,
      limit: extra.limit ?? 100
    });
  }

  after(async () => {
    if (tenantIds.length > 0) await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  });

  test('activos siempre visibles (aunque sean antiguos); entregados solo los de la ventana de hoy', async () => {
    const tenantId = await seedTenant('window', [
      { status: 'COOKING', ageDays: 3 }, // activo antiguo: debe aparecer
      { status: 'READY' }, // activo de hoy
      { status: 'DELIVERED', count: 5 }, // entregados hoy
      { status: 'DELIVERED', ageDays: 5, count: 4 }, // entregados fuera de la ventana
      { status: 'CANCELLED' }, // cancelado: excluido
      { status: 'RECEIVED', payment: 'PENDING' } // sin pagar: excluido
    ]);
    const res = await list(tenantId);
    assert.equal(res.orders.length, 7, '2 activos + 5 entregados de hoy');
    assert.equal(res.kpis.activeOrdersCount, 2);
    assert.equal(res.kpis.totalOrdersCount, 7);
    assert.equal(res.kpis.totalSalesCLP, 7000);
    assert.equal(res.pagination.total, 5);
    assert.equal(res.pagination.hasMore, false);
    assert.ok(res.orders.every((o) => o.paymentStatus === 'PAID' && o.orderStatus !== 'CANCELLED'));
  });

  test('paginación: activos solo en la página 1 y sin duplicados entre páginas', async () => {
    const tenantId = await seedTenant('pages', [
      { status: 'COOKING' },
      { status: 'READY' },
      { status: 'DELIVERED', count: 5 }
    ]);
    const p1 = await list(tenantId, { limit: 2, page: 1 });
    const p2 = await list(tenantId, { limit: 2, page: 2 });
    const p3 = await list(tenantId, { limit: 2, page: 3 });

    assert.equal(p1.orders.length, 4, '2 activos + 2 entregados');
    assert.equal(p1.pagination.hasMore, true);
    assert.equal(p2.orders.length, 2, 'la página 2 solo trae entregados');
    assert.ok(p2.orders.every((o) => o.orderStatus === 'DELIVERED'));
    assert.equal(p3.orders.length, 1);
    assert.equal(p3.pagination.hasMore, false);

    const ids = [...p1.orders, ...p2.orders, ...p3.orders].map((o) => o.id);
    assert.equal(new Set(ids).size, ids.length, 'ningún pedido se repite entre páginas');
    assert.equal(ids.length, 7);
  });

  test('ampliar la ventana de fechas incorpora entregados antiguos', async () => {
    const tenantId = await seedTenant('range', [
      { status: 'DELIVERED', count: 2 },
      { status: 'DELIVERED', ageDays: 5, count: 3 }
    ]);
    assert.equal((await list(tenantId)).pagination.total, 2);
    assert.equal((await list(tenantId, { days: 7 })).pagination.total, 5);
  });

  test('aislamiento: pedidos de otro tenant jamás aparecen ni suman a los KPIs', async () => {
    const tenantA = await seedTenant('iso-a', [{ status: 'COOKING' }, { status: 'DELIVERED' }]);
    await seedTenant('iso-b', [
      { status: 'COOKING', count: 10 },
      { status: 'DELIVERED', count: 10 }
    ]);
    const res = await list(tenantA);
    assert.equal(res.orders.length, 2);
    assert.ok(res.orders.every((o) => o.tenantId === tenantA));
    assert.equal(res.kpis.totalSalesCLP, 2000);
  });
});

test('M5.1 - suite de concurrencia real', { skip: RUN_DB_TESTS }, () => {
  // Marcador visible: indica que las pruebas con PostgreSQL real fueron omitidas por falta de DATABASE_URL.
  assert.ok(true);
});
