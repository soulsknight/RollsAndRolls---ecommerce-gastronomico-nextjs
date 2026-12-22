import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import type { Request } from 'express';
import { AppError } from '../../../shared/errors/AppError';
import { computeCouponDiscount } from '../couponRedemption.service';
import {
  calculateDeliveryQuote,
  clearRouteDistanceCache,
  haversineDistanceKm,
  type DeliveryBranchInput
} from '../deliveryPricing.service';
import { canAccessOrder, parseValidatedGuestOrderIds } from '../orderAccess';
import {
  calculateServerItemPrice,
  verifyModifierSelections,
  type ModifierGroupData
} from '../orderCalculation.service';
import { allocateOrderNumber } from '../orderNumber.service';
import { buildOrderWhatsappNotification } from '../orderNotifications';
import { assertOrderTransition, buildTimestampPatch, getAllowedNextStatuses } from '../orderStateMachine';
import { PUBLIC_BRANCH_SELECT } from '../orders.constants';
import { checkoutSchema, updateOrderStatusSchema } from '../orders.validation';

const { PUBLIC_BRANCH_SELECT: LEGACY_BRANCH_SELECT } = require('../../../config/branchSelect') as {
  PUBLIC_BRANCH_SELECT: Record<string, boolean>;
};

const TENANT_A = 'tenant-a-id';
const TENANT_B = 'tenant-b-id';

// Sucursal con coordenadas cercanas a Rancagua (origen) usada en cotizaciones de delivery.
const BRANCH: DeliveryBranchInput = {
  id: 'branch-1',
  commune: 'Rancagua',
  lat: -34.17,
  lng: -70.74,
  deliveryBaseFee: 1500,
  deliveryBaseRadiusKm: 3,
  deliveryExtraPerKm: 400,
  deliveryMaxRadiusKm: 8
};

function modifierGroups(): ModifierGroupData[] {
  return [
    {
      id: 'g-size',
      name: 'Tamano',
      selectionType: 'SINGLE',
      minSelect: 1,
      maxSelect: 1,
      options: [
        { id: 'o-med', name: 'Mediana', priceDelta: 0, isAvailable: true },
        { id: 'o-big', name: 'Grande', priceDelta: 2500, isAvailable: true },
        { id: 'o-xl', name: 'Familiar', priceDelta: 5000, isAvailable: false }
      ]
    },
    {
      id: 'g-extras',
      name: 'Extras',
      selectionType: 'MULTIPLE',
      minSelect: 0,
      maxSelect: 2,
      options: [
        { id: 'o-cheese', name: 'Queso', priceDelta: 800, isAvailable: true },
        { id: 'o-bacon', name: 'Tocino', priceDelta: 1200, isAvailable: true },
        { id: 'o-egg', name: 'Huevo', priceDelta: 600, isAvailable: true }
      ]
    }
  ];
}

function expectAppError(fn: () => unknown, statusCode: number, code: string): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof AppError, 'debe lanzar AppError');
    assert.equal(err.statusCode, statusCode);
    assert.equal(err.code, code);
    return true;
  });
}

describe('M5.1 - Máquina de estados de pedidos', () => {
  test('PICKUP no permite ON_WAY y DELIVERY sí', () => {
    assert.deepEqual([...getAllowedNextStatuses('PICKUP', 'RECEIVED')], ['COOKING', 'READY', 'CANCELLED']);
    expectAppError(
      () => assertOrderTransition('PICKUP', 'RECEIVED', 'ON_WAY'),
      400,
      'ORDER_TRANSITION_NOT_ALLOWED'
    );
    assert.doesNotThrow(() => assertOrderTransition('DELIVERY', 'RECEIVED', 'ON_WAY'));
  });

  test('estados terminales no permiten ninguna transición', () => {
    for (const mode of ['PICKUP', 'DELIVERY']) {
      assert.deepEqual([...getAllowedNextStatuses(mode, 'DELIVERED')], []);
      assert.deepEqual([...getAllowedNextStatuses(mode, 'CANCELLED')], []);
      expectAppError(
        () => assertOrderTransition(mode, 'CANCELLED', 'COOKING'),
        400,
        'ORDER_TRANSITION_NOT_ALLOWED'
      );
    }
  });

  test('misma transición es idempotente y los hitos se fijan una sola vez', () => {
    assert.doesNotThrow(() => assertOrderTransition('DELIVERY', 'COOKING', 'COOKING'));
    const now = new Date('2026-12-01T12:00:00Z');
    const first = buildTimestampPatch(
      { paidAt: null, readyAt: null, deliveredAt: null },
      { orderStatus: 'READY', paymentStatus: 'PAID' },
      now
    );
    assert.deepEqual(first, { paidAt: now, readyAt: now });
    const already = buildTimestampPatch(
      { paidAt: now, readyAt: now, deliveredAt: null },
      { orderStatus: 'DELIVERED', paymentStatus: 'PAID' },
      new Date('2026-12-01T13:00:00Z')
    );
    assert.deepEqual(Object.keys(already), ['deliveredAt']);
  });
});

describe('M5.1 - Modificadores genéricos M4 (precio siempre desde BD)', () => {
  test('suma priceDelta de la BD y devuelve la selección verificada', () => {
    const { totalDelta, verified } = verifyModifierSelections('Pizza', modifierGroups(), [
      { groupId: 'g-size', optionIds: ['o-big'] },
      { groupId: 'g-extras', optionIds: ['o-cheese', 'o-bacon'] }
    ]);
    assert.equal(totalDelta, 2500 + 800 + 1200);
    assert.equal(verified.length, 2);
    assert.deepEqual(
      verified[0]?.options.map((o) => o.id),
      ['o-big']
    );
  });

  test('rechaza grupo obligatorio ausente, exceso de opciones y SINGLE con 2 opciones', () => {
    expectAppError(() => verifyModifierSelections('Pizza', modifierGroups(), []), 400, 'MODIFIER_MIN_SELECT');
    expectAppError(
      () =>
        verifyModifierSelections('Pizza', modifierGroups(), [
          { groupId: 'g-size', optionIds: ['o-med'] },
          { groupId: 'g-extras', optionIds: ['o-cheese', 'o-bacon', 'o-egg'] }
        ]),
      400,
      'MODIFIER_MAX_SELECT'
    );
    expectAppError(
      () =>
        verifyModifierSelections('Pizza', modifierGroups(), [
          { groupId: 'g-size', optionIds: ['o-med', 'o-big'] }
        ]),
      400,
      'MODIFIER_MAX_SELECT'
    );
  });

  test('rechaza opción agotada, ajena, repetida y grupo no vinculado al producto', () => {
    expectAppError(
      () => verifyModifierSelections('Pizza', modifierGroups(), [{ groupId: 'g-size', optionIds: ['o-xl'] }]),
      400,
      'MODIFIER_OPTION_UNAVAILABLE'
    );
    expectAppError(
      () =>
        verifyModifierSelections('Pizza', modifierGroups(), [{ groupId: 'g-size', optionIds: ['o-cheese'] }]),
      400,
      'MODIFIER_OPTION_UNAVAILABLE'
    );
    expectAppError(
      () =>
        verifyModifierSelections('Pizza', modifierGroups(), [
          { groupId: 'g-size', optionIds: ['o-med'] },
          { groupId: 'g-extras', optionIds: ['o-egg', 'o-egg'] }
        ]),
      400,
      'MODIFIER_OPTION_DUPLICATED'
    );
    expectAppError(
      () => verifyModifierSelections('Pizza', modifierGroups(), [{ groupId: 'g-ajeno', optionIds: ['x'] }]),
      400,
      'MODIFIER_GROUP_NOT_ALLOWED'
    );
  });

  test('un precio manipulado por el cliente es ignorado: unitPrice = base + deltas de BD', () => {
    const priced = calculateServerItemPrice(
      { id: 'p-1', price: 9000, optionsJson: {} },
      { customPrice: 9500 },
      {
        productId: 'p-1',
        quantity: 1,
        selectedModifiers: [{ groupId: 'g-size', optionIds: ['o-big'] }],
        // Intento de inyección de precios que el servidor debe ignorar por completo.
        ...({ unitPrice: 1, price: 1 } as Record<string, unknown>)
      },
      null,
      modifierGroups()
    );
    assert.equal(priced.unitPrice, 9500 + 2500);
    assert.equal(priced.verifiedModifiers[0]?.options[0]?.priceDelta, 2500);
  });

  test('productos sin grupos mantienen compatibilidad legacy (sin modificadores)', () => {
    const priced = calculateServerItemPrice({ id: 'legacy-1', price: 5000, optionsJson: {} }, null, {
      productId: 'legacy-1',
      quantity: 2,
      notes: '  sin wasabi  '
    });
    assert.equal(priced.unitPrice, 5000);
    assert.equal(priced.notes, 'sin wasabi');
    assert.deepEqual(priced.verifiedModifiers, []);
  });
});

describe('M5.1 - Cupones y delivery', () => {
  test('descuento PERCENT/FIXED redondeado y acotado al subtotal', () => {
    assert.equal(computeCouponDiscount({ discountType: 'PERCENT', discountValue: 15 }, 10_001), 1500);
    assert.equal(computeCouponDiscount({ discountType: 'FIXED', discountValue: 3000 }, 10_000), 3000);
    assert.equal(computeCouponDiscount({ discountType: 'FIXED', discountValue: 99_999 }, 10_000), 10_000);
    assert.equal(computeCouponDiscount({ discountType: 'PERCENT', discountValue: 100 }, 0), 0);
  });

  test('AUD-29: delivery exige coordenadas válidas', async () => {
    const quote = await calculateDeliveryQuote({
      branch: BRANCH,
      destinationLat: null,
      destinationLng: null,
      requireCoordinates: true
    });
    assert.equal(quote.deliverable, false);
    assert.equal(quote.code, 'COORDINATES_REQUIRED');
    assert.equal(quote.fee, null);
  });

  test('AUD-29: destino fuera del radio máximo no es despachable', async () => {
    clearRouteDistanceCache();
    // ~25 km al norte de la sucursal: supera de lejos el máximo de 8 km.
    const quote = await calculateDeliveryQuote({
      branch: BRANCH,
      destinationLat: -33.95,
      destinationLng: -70.74,
      requireCoordinates: true
    });
    assert.equal(quote.deliverable, false);
    assert.equal(quote.fee, null);
    assert.equal(quote.source, 'HAVERSINE_FALLBACK');
    assert.ok((quote.distanceKm ?? 0) > 8);
  });

  test('destino dentro de la zona base cobra tarifa base + recargo climático', async () => {
    clearRouteDistanceCache();
    const quote = await calculateDeliveryQuote({
      branch: BRANCH,
      destinationLat: -34.172,
      destinationLng: -70.742,
      settings: { weatherSurchargeActive: true, weatherSurchargeAmount: 700 },
      requireCoordinates: true
    });
    assert.equal(quote.deliverable, true);
    assert.equal(quote.extraKm, 0);
    assert.equal(quote.fee, 1500 + 700);
  });

  test('km extra se cobran por tramo completo (ceil) sobre el radio base', async () => {
    clearRouteDistanceCache();
    // ~5 km lineales * 1.25 factor vial = ~6.2 km → ceil(6.2 - 3) = 4 km extra.
    const quote = await calculateDeliveryQuote({
      branch: BRANCH,
      destinationLat: -34.125,
      destinationLng: -70.74,
      requireCoordinates: true
    });
    const expectedExtraKm = Math.ceil((quote.distanceKm ?? 0) - 3);
    assert.equal(quote.deliverable, true);
    assert.equal(quote.extraKm, expectedExtraKm);
    assert.equal(quote.fee, 1500 + expectedExtraKm * 400);
  });

  test('haversine devuelve ~0 para el mismo punto y simétrico entre puntos', () => {
    assert.equal(haversineDistanceKm(-34.17, -70.74, -34.17, -70.74), 0);
    const ab = haversineDistanceKm(-34.17, -70.74, -34.0, -70.5);
    const ba = haversineDistanceKm(-34.0, -70.5, -34.17, -70.74);
    assert.ok(Math.abs(ab - ba) < 1e-9);
  });
});

describe('M5.1 - Correlativo orderNumber por tenant', () => {
  test('toma lock transaccional por tenant y calcula MAX+1 solo de ese tenant', async () => {
    const calls: string[] = [];
    const tx = {
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push(`lock:${strings.join('?')}:${String(values[0])}`);
        return 0;
      },
      $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push(`max:${String(values[0])}`);
        return [{ next: 42 }];
      }
    };
    const next = await allocateOrderNumber(tx as never, TENANT_A);
    assert.equal(next, 42);
    assert.equal(calls.length, 2);
    assert.match(calls[0] as string, /pg_advisory_xact_lock/);
    assert.match(calls[0] as string, new RegExp(`order-number:${TENANT_A}`));
    assert.equal(calls[1], `max:${TENANT_A}`);
  });

  test('el lock es distinto por tenant (A no serializa a B)', async () => {
    const lockKeys: string[] = [];
    const tx = {
      $executeRaw: async (_s: TemplateStringsArray, ...values: unknown[]) => {
        lockKeys.push(String(values[0]));
        return 0;
      },
      $queryRaw: async () => [{ next: 1 }]
    };
    await allocateOrderNumber(tx as never, TENANT_A);
    await allocateOrderNumber(tx as never, TENANT_B);
    assert.notEqual(lockKeys[0], lockKeys[1]);
  });

  test('sin tenant rechaza con 400 en vez de numerar a ciegas', async () => {
    const tx = { $executeRaw: async () => 0, $queryRaw: async () => [{ next: 1 }] };
    await assert.rejects(
      () => allocateOrderNumber(tx as never, '  '),
      (err: unknown) => err instanceof AppError && err.statusCode === 400 && err.code === 'TENANT_REQUIRED'
    );
  });
});

describe('M5.1 - Acceso a pedidos (IDOR + aislamiento tenant)', () => {
  before(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'm5-test-secret-m5-test-secret-m5-test-1234567890';
  });

  function fakeReq(partial: Record<string, unknown>): Request {
    return { query: {}, body: {}, headers: {}, ...partial } as unknown as Request;
  }

  test('un pedido de otro tenant jamás es accesible, ni siquiera para TENANT_ADMIN', () => {
    const req = fakeReq({
      tenantId: TENANT_A,
      user: { id: 'admin-a', role: 'TENANT_ADMIN', branchId: null }
    });
    assert.equal(canAccessOrder(req, { id: 'o1', tenantId: TENANT_B, userId: 'u1' }), false);
    assert.equal(canAccessOrder(req, { id: 'o1', tenantId: TENANT_A, userId: 'u1' }), true);
  });

  test('roles de sucursal solo acceden a su propia sucursal', () => {
    const req = fakeReq({
      tenantId: TENANT_A,
      user: { id: 'staff-1', role: 'STAFF', branchId: 'branch-1' }
    });
    assert.equal(
      canAccessOrder(req, { id: 'o', tenantId: TENANT_A, branchId: 'branch-1', userId: 'x' }),
      true
    );
    assert.equal(
      canAccessOrder(req, { id: 'o', tenantId: TENANT_A, branchId: 'branch-2', userId: 'x' }),
      false
    );
  });

  test('cliente solo ve lo suyo e invitado exige guestToken HMAC válido', () => {
    const { computeGuestToken } = require('../../../config/orderToken') as {
      computeGuestToken: (id: string) => string;
    };
    const client = fakeReq({ tenantId: TENANT_A, user: { id: 'client-1', role: 'CLIENT', branchId: null } });
    assert.equal(canAccessOrder(client, { id: 'o', tenantId: TENANT_A, userId: 'client-1' }), true);
    assert.equal(canAccessOrder(client, { id: 'o', tenantId: TENANT_A, userId: 'client-2' }), false);

    const guestOk = fakeReq({ tenantId: TENANT_A, query: { guestToken: computeGuestToken('g-1') } });
    const guestBad = fakeReq({ tenantId: TENANT_A, query: { guestToken: 'a'.repeat(64) } });
    assert.equal(canAccessOrder(guestOk, { id: 'g-1', tenantId: TENANT_A, userId: null }), true);
    assert.equal(canAccessOrder(guestBad, { id: 'g-1', tenantId: TENANT_A, userId: null }), false);
    // El token de un pedido no sirve para otro pedido.
    assert.equal(canAccessOrder(guestOk, { id: 'g-2', tenantId: TENANT_A, userId: null }), false);
  });

  test('my-orders solo acepta IDs de invitado acompañados de su token válido', () => {
    const { computeGuestToken } = require('../../../config/orderToken') as {
      computeGuestToken: (id: string) => string;
    };
    const raw = `a:${computeGuestToken('a')},b:deadbeef,c`;
    assert.deepEqual(parseValidatedGuestOrderIds(raw), ['a']);
    assert.deepEqual(parseValidatedGuestOrderIds(''), []);
  });
});

describe('M5.1 - Notificación WhatsApp white-label', () => {
  const baseOrder = {
    orderNumber: 7,
    deliveryType: 'PICKUP',
    totalAmount: 12_500,
    addressSnapshotJson: { customerName: 'Ana', customerPhone: '9 8765 4321', branchCommune: 'Pichilemu' },
    branch: { commune: 'Pichilemu', address: 'Av. Costanera 10' },
    items: [{ quantity: 2, productName: 'Hamburguesa', customizationsJson: {} }]
  };

  test('usa el nombre de marca del tenant y jamás una marca fija', () => {
    const { whatsappMessage, whatsappUrl, hasCustomerPhone } = buildOrderWhatsappNotification(baseOrder, {
      tenantName: 'Burger Norte'
    });
    assert.match(whatsappMessage, /Burger Norte \(Pichilemu\)/);
    assert.doesNotMatch(whatsappMessage, /1010 Sushi Express/);
    assert.match(whatsappMessage, /LISTO PARA RETIRAR/);
    assert.match(whatsappMessage, /2x Hamburguesa/);
    assert.equal(hasCustomerPhone, true);
    assert.ok(whatsappUrl?.startsWith('https://wa.me/56987654321?text='));
  });

  test('delivery informa dirección y sin teléfono no genera enlace', () => {
    const { whatsappMessage, whatsappUrl, hasCustomerPhone } = buildOrderWhatsappNotification(
      {
        ...baseOrder,
        deliveryType: 'DELIVERY',
        addressSnapshotJson: {
          customerName: 'Luis',
          streetAndNumber: 'Calle 1 #23',
          apartmentOrFloor: 'Depto 4'
        }
      },
      { tenantName: 'Pizzeria Sur' }
    );
    assert.match(whatsappMessage, /EN CAMINO/);
    assert.match(whatsappMessage, /Calle 1 #23, Depto 4/);
    assert.equal(hasCustomerPhone, false);
    assert.equal(whatsappUrl, null);
  });
});

describe('M5.1 - Validación Zod y contratos', () => {
  const validCheckout = {
    items: [{ productId: 'p1', quantity: 2, selectedModifiers: [{ groupId: 'g1', optionIds: ['o1'] }] }],
    acceptedTerms: true,
    acceptedPrivacy: true
  };

  test('checkout acepta selectedModifiers y aplica defaults', () => {
    const parsed = checkoutSchema.parse(validCheckout);
    assert.equal(parsed.deliveryType, 'DELIVERY');
    assert.equal(parsed.paymentMethod, 'MERCADOPAGO');
    assert.deepEqual(parsed.items[0]?.selectedModifiers, [{ groupId: 'g1', optionIds: ['o1'] }]);
  });

  test('anti Mass Assignment: tenantId / precios inyectados en el body se descartan', () => {
    const parsed = checkoutSchema.parse({
      ...validCheckout,
      tenantId: TENANT_B,
      totalAmount: 1,
      items: [{ productId: 'p1', quantity: 1, unitPrice: 1, price: 1 }]
    }) as Record<string, unknown>;
    assert.equal('tenantId' in parsed, false);
    assert.equal('totalAmount' in parsed, false);
    assert.equal('unitPrice' in ((parsed.items as Array<Record<string, unknown>>)[0] ?? {}), false);
  });

  test('rechaza cantidades inválidas y falta de aceptación de políticas', () => {
    assert.throws(() =>
      checkoutSchema.parse({ ...validCheckout, items: [{ productId: 'p1', quantity: 0 }] })
    );
    assert.throws(() =>
      checkoutSchema.parse({ ...validCheckout, items: [{ productId: 'p1', quantity: 51 }] })
    );
    assert.throws(() => checkoutSchema.parse({ ...validCheckout, acceptedTerms: false }));
  });

  test('updateOrderStatus exige un estado y normaliza mayúsculas', () => {
    assert.throws(() => updateOrderStatusSchema.parse({ version: 1 }));
    const parsed = updateOrderStatusSchema.parse({ orderStatus: ' cooking ', version: '' });
    assert.equal(parsed.orderStatus, 'COOKING');
    assert.equal(parsed.version, null);
  });

  test('PUBLIC_BRANCH_SELECT tipado no diverge de config/branchSelect.js', () => {
    assert.deepEqual(PUBLIC_BRANCH_SELECT, LEGACY_BRANCH_SELECT);
    assert.equal('mpAccessToken' in PUBLIC_BRANCH_SELECT, false);
  });
});
