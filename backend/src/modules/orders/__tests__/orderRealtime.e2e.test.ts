import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import jwt from 'jsonwebtoken';
import type { PrismaClient } from '@prisma/client';
import { getJwtSecret } from '../../auth';
import { clearTenantCache } from '../../tenants';
import { countOrderSubscribers, resetOrderEventsForTests } from '../orderEvents.service';

const { basePrisma } = require('../../../config/db') as { basePrisma: PrismaClient | null };

const RUN = Boolean(basePrisma) && Boolean(process.env.DATABASE_URL);

type Role = 'TENANT_ADMIN' | 'BRANCH_ADMIN';

/** Cuerpo JSON de respuesta del backend (forma dinámica según el endpoint). */
type JsonBody = Record<string, unknown> & {
  code?: string;
  enforcedBranchId?: string | null;
  pagination: { limit: number };
  window: { from: string; to: string };
  orders: unknown[];
  kpis: { activeOrdersCount: number; grossRevenueCLP?: number; completedOrdersCount?: number };
  revenueByChannel?: Array<{ revenueCLP: number }>;
  rows?: unknown[];
  pagination2?: unknown;
};

interface Actor {
  id: string;
  tenantId: string;
  email: string;
  role: Role;
  branchId: string | null;
  cookie: string;
}

/**
 * E2E de tiempo real (M5.2) con la app Express completa y PostgreSQL real:
 * cookie de sesión -> resolveTenant por dominio -> /admin/stream -> PATCH de estado -> evento SSE.
 */
describe('M5.2 - E2E tiempo real: stream autenticado + eventos por cambio de estado', { skip: !RUN }, () => {
  const db = basePrisma as PrismaClient;
  const suffix = randomUUID().slice(0, 8);
  const domain = `m52-e2e-${suffix}.test.local`;
  let server: http.Server;
  let port = 0;
  let tenantId = '';
  let otherTenantId = '';
  let branch1 = '';
  let branch2 = '';
  let orderId = '';
  let productId = '';
  let tenantAdmin: Actor;
  let branch1Admin: Actor;
  let branch2Admin: Actor;

  function buildActor(id: string, role: Role, branchId: string | null): Actor {
    const email = `${role.toLowerCase()}-${id.slice(0, 6)}@m52.test`;
    const token = jwt.sign({ id, tenantId, email, role, branchId, tokenVersion: 0 }, getJwtSecret(), {
      algorithm: 'HS256',
      expiresIn: '1h'
    });
    return { id, tenantId, email, role, branchId, cookie: `sushi_session=${encodeURIComponent(token)}` };
  }

  async function createUser(role: Role, branchId: string | null, tag: string): Promise<Actor> {
    const user = await db.user.create({
      data: {
        tenantId,
        email: `${tag}-${suffix}@m52.test`,
        firstName: tag,
        lastName: 'E2E',
        role,
        branchId,
        emailVerified: true,
        isActive: true
      }
    });
    return buildActor(user.id, role, branchId);
  }

  before(async () => {
    process.env.TENANT_SECRETS_KEY =
      process.env.TENANT_SECRETS_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    clearTenantCache();

    const tenant = await db.tenant.create({
      data: { slug: `m52-e2e-${suffix}`, name: 'M52 E2E', status: 'ACTIVE', timezone: 'America/Santiago' }
    });
    tenantId = tenant.id;
    await db.tenantDomain.create({
      data: { tenantId, domain, isPrimary: true, sslStatus: 'ACTIVE', verifiedAt: new Date() }
    });
    await db.tenantSettings.create({
      data: {
        tenantId,
        openTime: '00:00',
        closeTime: '23:59',
        enabledModulesJson: { kds: true, manualPos: true }
      }
    });

    const mkBranch = (name: string) =>
      db.branch.create({
        data: {
          tenantId,
          name,
          address: 'Calle 1',
          commune: 'Rancagua',
          phone: '+56911112222',
          whatsapp: '56911112222',
          scheduleText: '24h',
          mapsUrl: 'https://maps.google.com',
          isOpen: true
        }
      });
    branch1 = (await mkBranch('Sucursal Uno')).id;
    branch2 = (await mkBranch('Sucursal Dos')).id;

    tenantAdmin = await createUser('TENANT_ADMIN', null, 'owner');
    branch1Admin = await createUser('BRANCH_ADMIN', branch1, 'b1');
    branch2Admin = await createUser('BRANCH_ADMIN', branch2, 'b2');

    const order = await db.order.create({
      data: {
        tenantId,
        orderNumber: 1,
        branchId: branch1,
        subtotal: 8900,
        totalAmount: 8900,
        deliveryType: 'PICKUP',
        deliveryFee: 0,
        paymentMethod: 'MERCADOPAGO',
        paymentStatus: 'PAID',
        orderStatus: 'COOKING',
        paidAt: new Date(),
        addressSnapshotJson: { customerName: 'Cliente E2E' }
      }
    });
    orderId = order.id;

    const category = await db.category.create({
      data: { tenantId, name: 'Platos', slug: 'platos', sortOrder: 1 }
    });
    const product = await db.product.create({
      data: {
        tenantId,
        categoryId: category.id,
        name: 'Plato E2E',
        description: 'Producto de prueba',
        price: 5000,
        imageUrl: '/assets/products/test.jpg',
        isAvailable: true
      }
    });
    productId = product.id;

    // Segundo tenant con un pedido PAGADO de alto monto: jamás debe filtrarse a las analíticas del primero.
    const other = await db.tenant.create({
      data: { slug: `m52-other-${suffix}`, name: 'M52 Otro', status: 'ACTIVE' }
    });
    otherTenantId = other.id;
    await db.order.create({
      data: {
        tenantId: otherTenantId,
        orderNumber: 1,
        subtotal: 990000,
        totalAmount: 990000,
        deliveryType: 'PICKUP',
        deliveryFee: 0,
        paymentMethod: 'TRANSBANK',
        paymentStatus: 'PAID',
        orderStatus: 'DELIVERED',
        paidAt: new Date(),
        addressSnapshotJson: { customerName: `ClienteFiltrado${suffix}` }
      }
    });

    const app = require('../../../app') as import('express').Express;
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  after(async () => {
    server?.closeAllConnections();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    resetOrderEventsForTests();
    // Incluye restos de corridas anteriores interrumpidas (mismo prefijo de slug).
    const stale = await db.tenant.findMany({
      where: { OR: [{ slug: { startsWith: 'm52-e2e-' } }, { slug: { startsWith: 'm52-other-' } }] },
      select: { id: true }
    });
    const ids = [...new Set([tenantId, otherTenantId, ...stale.map((t) => t.id)].filter(Boolean))];
    if (ids.length > 0) {
      // OrderItem -> Product es RESTRICT: hay que borrar los ítems antes de que el tenant arrastre sus productos.
      await db.orderItem.deleteMany({ where: { order: { tenantId: { in: ids } } } });
      await db.auditLog.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenant.deleteMany({ where: { id: { in: ids } } });
    }
  });

  interface Stream {
    status: number;
    text: () => string;
    close: () => void;
  }

  function openStream(actor: Actor | null, path = '/api/orders/admin/stream'): Promise<Stream> {
    return new Promise((resolve, reject) => {
      const headers: Record<string, string> = { Host: domain };
      if (actor) headers.Cookie = actor.cookie;
      const req = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
        let buffer = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => {
          buffer += c;
        });
        resolve({ status: res.statusCode || 0, text: () => buffer, close: () => req.destroy() });
      });
      req.on('error', reject);
    });
  }

  function request(
    method: string,
    path: string,
    actor: Actor,
    body?: Record<string, unknown>
  ): Promise<{ status: number; body: JsonBody }> {
    return new Promise((resolve, reject) => {
      const payload = body ? Buffer.from(JSON.stringify(body)) : undefined;
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          method,
          path,
          headers: {
            Host: domain,
            Cookie: actor.cookie,
            'X-Requested-With': 'XMLHttpRequest',
            ...(payload
              ? { 'Content-Type': 'application/json', 'Content-Length': String(payload.length) }
              : {})
          }
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let parsed = {} as JsonBody;
            try {
              parsed = text ? JSON.parse(text) : {};
            } catch {
              parsed = { raw: text } as unknown as JsonBody;
            }
            resolve({ status: res.statusCode || 0, body: parsed });
          });
        }
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  async function waitFor(predicate: () => boolean, label: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > timeoutMs) throw new Error(`timeout esperando: ${label}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  test('sin sesión el stream responde 401 y no abre suscripción', async () => {
    const s = await openStream(null);
    assert.equal(s.status, 401);
    assert.equal(countOrderSubscribers(tenantId), 0);
    s.close();
  });

  test('un cambio de estado llega solo al stream del tenant y de la sucursal correctos', async () => {
    const ownerStream = await openStream(tenantAdmin);
    const b1Stream = await openStream(branch1Admin);
    const b2Stream = await openStream(branch2Admin);
    for (const s of [ownerStream, b1Stream, b2Stream]) assert.equal(s.status, 200);
    await waitFor(
      () => [ownerStream, b1Stream, b2Stream].every((s) => s.text().includes('event: ready')),
      'ready'
    );
    assert.equal(countOrderSubscribers(tenantId), 3);

    const patch = await request('PATCH', `/api/orders/admin/${orderId}/status`, branch1Admin, {
      orderStatus: 'READY',
      version: 1
    });
    assert.equal(patch.status, 200, JSON.stringify(patch.body));

    await waitFor(() => ownerStream.text().includes('event: order'), 'evento en el dueño');
    await waitFor(() => b1Stream.text().includes('event: order'), 'evento en sucursal 1');
    assert.match(ownerStream.text(), /"type":"ORDER_UPDATED"/);
    assert.match(ownerStream.text(), /"orderStatus":"READY"/);
    assert.match(ownerStream.text(), /"version":2/);
    assert.doesNotMatch(ownerStream.text(), /Cliente E2E|@m52\.test/, 'sin datos personales');

    await new Promise((r) => setTimeout(r, 150));
    assert.doesNotMatch(
      b2Stream.text(),
      /event: order/,
      'la sucursal 2 no debe recibir pedidos de la sucursal 1'
    );

    for (const s of [ownerStream, b1Stream, b2Stream]) s.close();
    await waitFor(() => countOrderSubscribers(tenantId) === 0, 'liberación de suscripciones');
  });

  test('el conflicto de versión (Optimistic Locking) responde 409 y NO emite evento', async () => {
    const stream = await openStream(tenantAdmin);
    await waitFor(() => stream.text().includes('event: ready'), 'ready');

    const conflict = await request('PATCH', `/api/orders/admin/${orderId}/status`, tenantAdmin, {
      orderStatus: 'DELIVERED',
      version: 1 // versión obsoleta: el pedido ya está en version 2
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.code, 'ORDER_VERSION_CONFLICT');

    await new Promise((r) => setTimeout(r, 150));
    assert.doesNotMatch(stream.text(), /event: order/);
    stream.close();
  });

  test('GET /admin/all devuelve ventana + paginación y respeta el alcance de sucursal', async () => {
    const owner = await request('GET', '/api/orders/admin/all?limit=10', tenantAdmin);
    assert.equal(owner.status, 200);
    assert.equal(owner.body.pagination.limit, 10);
    assert.ok(owner.body.window.from && owner.body.window.to);
    assert.equal(owner.body.orders.length, 1);
    assert.equal(owner.body.kpis.activeOrdersCount, 1);

    const other = await request('GET', `/api/orders/admin/all?branchId=${branch1}`, branch2Admin);
    assert.equal(other.status, 200);
    assert.equal(other.body.enforcedBranchId, branch2);
    assert.equal(other.body.orders.length, 0, 'un operador de otra sucursal no ve pedidos ajenos');

    const bad = await request('GET', '/api/orders/admin/all?limit=999', tenantAdmin);
    assert.equal(bad.status, 400);
  });

  test('M5.4: venta manual sin sucursal usa la 1ª del tenant, correlativo propio y emite evento SSE', async () => {
    const stream = await openStream(tenantAdmin);
    await waitFor(() => stream.text().includes('event: ready'), 'ready');

    const res = await request('POST', '/api/admin/orders/manual', tenantAdmin, {
      items: [{ productId, quantity: 2 }],
      paymentMethod: 'EFECTIVO',
      customerName: 'Cliente Mostrador',
      deliveryType: 'PICKUP'
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const created = res.body.order as {
      branchId: string;
      orderNumber: number;
      tenantId: string;
      totalAmount: number;
    };
    assert.equal(created.branchId, branch1, 'sin sucursal indicada debe usar la primera del tenant');
    assert.equal(created.tenantId, tenantId);
    assert.equal(created.orderNumber, 2, 'correlativo propio del tenant (el pedido sembrado fue #1)');
    assert.equal(created.totalAmount, 10000);

    await waitFor(() => stream.text().includes('"type":"ORDER_CREATED"'), 'evento de venta manual');
    assert.match(stream.text(), /"orderNumber":2/);
    assert.doesNotMatch(stream.text(), /Cliente Mostrador/, 'sin datos personales en el evento');
    stream.close();
  });

  test('M5.4: venta manual con sucursal de OTRO tenant o inexistente responde 404', async () => {
    const res = await request('POST', '/api/admin/orders/manual', tenantAdmin, {
      branchId: 'branch-rancagua',
      items: [{ productId, quantity: 1 }],
      paymentMethod: 'EFECTIVO',
      deliveryType: 'PICKUP'
    });
    assert.equal(res.status, 404);
  });

  test('REGRESIÓN: el SQL crudo de analíticas NO mezcla pedidos de otro tenant', async () => {
    const res = await request('GET', '/api/admin/analytics/history', tenantAdmin);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    // Solo cuentan los pedidos de este tenant (8.900 + 10.000); el de otro tenant vale 990.000.
    assert.equal(res.body.kpis.grossRevenueCLP, 18900);
    assert.equal(res.body.kpis.completedOrdersCount, 2);
    assert.doesNotMatch(JSON.stringify(res.body), /990000/);
  });

  test('REGRESIÓN: la búsqueda del historial (SQL crudo) no devuelve pedidos de otro tenant', async () => {
    const q = encodeURIComponent(`ClienteFiltrado${suffix}`);
    const res = await request('GET', `/api/admin/orders/history?q=${q}`, tenantAdmin);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.doesNotMatch(JSON.stringify(res.body), /ClienteFiltrado/);
  });
});
