import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { after, afterEach, before, describe } from 'node:test';
import express from 'express';
import { AppError } from '../../../shared/errors/AppError';
import { errorHandler } from '../../../shared/errors/errorHandler';
import { dateBoundaryToUtc, resolveDateWindow, todayInZone } from '../orderDateRange';
import {
  MAX_SUBSCRIBERS_PER_TENANT,
  countOrderSubscribers,
  publishOrderEvent,
  publishOrderEventSafe,
  resetOrderEventsForTests,
  subscribeToOrderEvents,
  type OrderEvent,
  type OrderEventInput
} from '../orderEvents.service';
import { streamOrderEvents } from '../orderStream.controller';
import { adminOrdersQuerySchema } from '../orders.validation';

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';

function evt(overrides: Partial<OrderEventInput> = {}): OrderEventInput {
  return {
    type: 'ORDER_PAID',
    tenantId: TENANT_A,
    branchId: 'branch-1',
    orderId: 'o-1',
    orderNumber: 1,
    orderStatus: 'COOKING',
    paymentStatus: 'PAID',
    version: 2,
    ...overrides
  };
}

describe('M5.2 - Broker de eventos (aislamiento tenant/sucursal)', () => {
  afterEach(() => resetOrderEventsForTests());

  test('entrega solo a suscriptores del mismo tenant', () => {
    const a: OrderEvent[] = [];
    const b: OrderEvent[] = [];
    subscribeToOrderEvents({ tenantId: TENANT_A, branchId: null, send: (e) => a.push(e) });
    subscribeToOrderEvents({ tenantId: TENANT_B, branchId: null, send: (e) => b.push(e) });

    assert.equal(publishOrderEvent(evt()), 1);
    assert.equal(a.length, 1);
    assert.equal(b.length, 0, 'un evento del tenant A jamás debe llegar al tenant B');
  });

  test('suscriptor de sucursal solo recibe su sucursal; el de tenant recibe todas', () => {
    const branch1: OrderEvent[] = [];
    const branch2: OrderEvent[] = [];
    const all: OrderEvent[] = [];
    subscribeToOrderEvents({ tenantId: TENANT_A, branchId: 'branch-1', send: (e) => branch1.push(e) });
    subscribeToOrderEvents({ tenantId: TENANT_A, branchId: 'branch-2', send: (e) => branch2.push(e) });
    subscribeToOrderEvents({ tenantId: TENANT_A, branchId: null, send: (e) => all.push(e) });

    publishOrderEvent(evt({ branchId: 'branch-1', orderNumber: 10 }));
    publishOrderEvent(evt({ branchId: 'branch-2', orderNumber: 11 }));

    assert.deepEqual(
      branch1.map((e) => e.orderNumber),
      [10]
    );
    assert.deepEqual(
      branch2.map((e) => e.orderNumber),
      [11]
    );
    assert.deepEqual(
      all.map((e) => e.orderNumber),
      [10, 11]
    );
  });

  test('la secuencia es monótona y un cliente roto no afecta al resto ni lanza', () => {
    const ok: OrderEvent[] = [];
    subscribeToOrderEvents({
      tenantId: TENANT_A,
      branchId: null,
      send: () => {
        throw new Error('socket roto');
      }
    });
    subscribeToOrderEvents({ tenantId: TENANT_A, branchId: null, send: (e) => ok.push(e) });

    assert.doesNotThrow(() => publishOrderEventSafe(evt({ orderNumber: 1 })));
    publishOrderEvent(evt({ orderNumber: 2 }));
    assert.equal(ok.length, 2);
    assert.ok((ok[1]?.seq ?? 0) > (ok[0]?.seq ?? 0));
  });

  test('desuscribir es idempotente y libera el cupo', () => {
    const off = subscribeToOrderEvents({ tenantId: TENANT_A, branchId: null, send: () => undefined });
    assert.equal(countOrderSubscribers(TENANT_A), 1);
    off();
    off();
    assert.equal(countOrderSubscribers(TENANT_A), 0);
    assert.equal(publishOrderEvent(evt()), 0);
  });

  test('aplica tope de conexiones por tenant con 429 STREAM_LIMIT_REACHED', () => {
    for (let i = 0; i < MAX_SUBSCRIBERS_PER_TENANT; i += 1) {
      subscribeToOrderEvents({ tenantId: TENANT_A, branchId: null, send: () => undefined });
    }
    assert.throws(
      () => subscribeToOrderEvents({ tenantId: TENANT_A, branchId: null, send: () => undefined }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 429 && err.code === 'STREAM_LIMIT_REACHED'
    );
    // El tope es por tenant: otro tenant no se ve afectado.
    assert.doesNotThrow(() =>
      subscribeToOrderEvents({ tenantId: TENANT_B, branchId: null, send: () => undefined })
    );
  });

  test('rechaza suscripción sin tenant', () => {
    assert.throws(
      () => subscribeToOrderEvents({ tenantId: ' ', branchId: null, send: () => undefined }),
      (err: unknown) => err instanceof AppError && err.code === 'TENANT_REQUIRED'
    );
  });
});

describe('M5.2 - Ventana de fechas por zona horaria (DST)', () => {
  test('día calendario de Santiago en verano (UTC-3) y en invierno (UTC-4)', () => {
    // Enero: horario de verano chileno (UTC-3) -> el día empieza a las 03:00Z
    assert.equal(dateBoundaryToUtc('2026-01-15', false)?.toISOString(), '2026-01-15T03:00:00.000Z');
    assert.equal(dateBoundaryToUtc('2026-01-15', true)?.toISOString(), '2026-01-16T02:59:59.999Z');
    // Julio: horario de invierno (UTC-4) -> el día empieza a las 04:00Z
    assert.equal(dateBoundaryToUtc('2026-07-15', false)?.toISOString(), '2026-07-15T04:00:00.000Z');
    assert.equal(dateBoundaryToUtc('2026-07-15', true)?.toISOString(), '2026-07-16T03:59:59.999Z');
  });

  test('respeta otras zonas horarias del tenant', () => {
    assert.equal(
      dateBoundaryToUtc('2026-07-15', false, 'America/Argentina/Buenos_Aires')?.toISOString(),
      '2026-07-15T03:00:00.000Z'
    );
    assert.equal(dateBoundaryToUtc('2026-07-15', false, 'UTC')?.toISOString(), '2026-07-15T00:00:00.000Z');
  });

  test('rechaza formatos y fechas calendario inválidos', () => {
    assert.equal(dateBoundaryToUtc('15-07-2026', false), null);
    assert.equal(dateBoundaryToUtc('2026-02-30', false), null);
    assert.equal(dateBoundaryToUtc('', false), null);
  });

  test('por defecto la ventana es HOY en la zona del tenant (cruce de medianoche UTC)', () => {
    // 02:30Z del 16-ene = 23:30 del 15-ene en Santiago (UTC-3): todavía es "hoy 15".
    const now = new Date('2026-01-16T02:30:00.000Z');
    assert.equal(todayInZone(now), '2026-01-15');
    const w = resolveDateWindow({}, { now });
    assert.equal(w.from.toISOString(), '2026-01-15T03:00:00.000Z');
    assert.equal(w.to.toISOString(), '2026-01-16T02:59:59.999Z');
  });

  test('rango explícito, extremos invertidos y tope de días', () => {
    const w = resolveDateWindow(
      { dateFrom: '2026-07-01', dateTo: '2026-07-03' },
      { now: new Date('2026-07-10T12:00:00Z') }
    );
    assert.equal(w.from.toISOString(), '2026-07-01T04:00:00.000Z');
    assert.equal(w.to.toISOString(), '2026-07-04T03:59:59.999Z');

    const inverted = resolveDateWindow({ dateFrom: '2026-07-05', dateTo: '2026-07-01' });
    assert.ok(inverted.to.getTime() >= inverted.from.getTime());

    const capped = resolveDateWindow({ dateFrom: '2020-01-01', dateTo: '2026-07-01' }, { maxDays: 31 });
    const spanDays = (capped.to.getTime() - capped.from.getTime()) / 86_400_000;
    assert.ok(spanDays <= 31.0001, `la ventana debe estar acotada, fue ${spanDays} días`);
  });
});

describe('M5.2 - Validación de query del listado paginado', () => {
  test('aplica defaults y topes de paginación', () => {
    const q = adminOrdersQuerySchema.parse({});
    assert.equal(q.page, 1);
    assert.equal(q.limit, 100);
    assert.throws(() => adminOrdersQuerySchema.parse({ limit: '500' }));
    assert.throws(() => adminOrdersQuerySchema.parse({ page: '0' }));
    assert.equal(adminOrdersQuerySchema.parse({ page: '3', limit: '25' }).limit, 25);
  });

  test('exige fechas YYYY-MM-DD y descarta parámetros desconocidos', () => {
    assert.throws(() => adminOrdersQuerySchema.parse({ dateFrom: '15/07/2026' }));
    const parsed = adminOrdersQuerySchema.parse({ dateFrom: '2026-07-01', tenantId: 'otro' }) as Record<
      string,
      unknown
    >;
    assert.equal('tenantId' in parsed, false);
  });
});

describe('M5.2 - Endpoint SSE por HTTP real', () => {
  let server: http.Server;
  let port = 0;

  before(async () => {
    const app = express();
    // Simula lo que dejan verifySession + requireOperational + resolveTenant.
    app.get('/stream', (req, _res, next) => {
      req.tenantId = String(req.headers['x-test-tenant'] || TENANT_A);
      const enforced = req.headers['x-test-enforced-branch'];
      req.enforcedBranchId = typeof enforced === 'string' ? enforced : null;
      next();
    });
    app.get('/stream', streamOrderEvents);
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetOrderEventsForTests();
  });

  interface OpenStream {
    res: http.IncomingMessage;
    req: http.ClientRequest;
    text: () => string;
    close: () => void;
  }

  function openStream(headers: Record<string, string> = {}, path = '/stream'): Promise<OpenStream> {
    return new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
        let buffer = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
        });
        resolve({ res, req, text: () => buffer, close: () => req.destroy() });
      });
      req.on('error', reject);
    });
  }

  async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > timeoutMs) throw new Error('timeout esperando condición');
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  test('envía cabeceras SSE, evento ready y recibe eventos de su tenant', async () => {
    const s = await openStream();
    assert.equal(s.res.statusCode, 200);
    assert.match(String(s.res.headers['content-type']), /text\/event-stream/);
    assert.match(String(s.res.headers['cache-control']), /no-cache/);
    assert.equal(s.res.headers['x-accel-buffering'], 'no');
    await waitFor(() => s.text().includes('event: ready'));
    assert.equal(countOrderSubscribers(TENANT_A), 1);

    publishOrderEvent(evt({ orderNumber: 77 }));
    await waitFor(() => s.text().includes('event: order'));
    assert.match(s.text(), /"orderNumber":77/);
    assert.doesNotMatch(s.text(), /customer|email|phone/i, 'el evento no debe contener PII');
    s.close();
  });

  test('un evento de otro tenant NO llega y al cerrar se libera la suscripción', async () => {
    const s = await openStream({ 'x-test-tenant': TENANT_A });
    await waitFor(() => s.text().includes('event: ready'));

    publishOrderEvent(evt({ tenantId: TENANT_B, orderNumber: 99 }));
    await new Promise((r) => setTimeout(r, 100));
    assert.doesNotMatch(s.text(), /"orderNumber":99/);

    s.close();
    await waitFor(() => countOrderSubscribers(TENANT_A) === 0);
  });

  test('un operador de sucursal solo recibe su sucursal aunque pida otra por query', async () => {
    const s = await openStream({ 'x-test-enforced-branch': 'branch-1' }, '/stream?branchId=branch-2');
    await waitFor(() => s.text().includes('event: ready'));

    publishOrderEvent(evt({ branchId: 'branch-2', orderNumber: 21 }));
    publishOrderEvent(evt({ branchId: 'branch-1', orderNumber: 22 }));
    await waitFor(() => s.text().includes('"orderNumber":22'));
    assert.doesNotMatch(s.text(), /"orderNumber":21/);
    s.close();
  });
});
