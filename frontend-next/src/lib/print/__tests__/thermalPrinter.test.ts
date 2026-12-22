import assert from 'node:assert/strict';
import test, { afterEach, describe } from 'node:test';
import type { OrderDto } from '@/types/api';
import {
  browserPrintAdapter,
  buildEscPosBytes,
  buildEscPosPlainText,
  buildTicketCustomizationLines,
  flattenStoredModifiers,
  getActiveThermalPrintAdapter,
  isExclusionText,
  registerThermalPrintAdapter,
  resetThermalPrintAdapter
} from '../thermalPrinter';

function makeOrder(overrides: Partial<OrderDto> = {}): OrderDto {
  return {
    id: 'ord-1',
    orderNumber: 42,
    userId: null,
    branchId: 'b-1',
    channel: 'WEB',
    deliveryType: 'DELIVERY',
    deliveryFee: 1500,
    addressSnapshotJson: {
      customerName: 'Camila Soto',
      customerPhone: '+56987654321',
      streetAndNumber: 'Av. Central 123',
      apartmentOrFloor: 'Depto 4B',
      deliveryNotes: 'Portón verde, tocar timbre 2',
      branchCommune: 'Rancagua'
    },
    subtotal: 12000,
    discountTotal: 1000,
    totalAmount: 12500,
    couponCode: 'PROMO10',
    paymentMethod: 'MERCADOPAGO',
    paymentStatus: 'PAID',
    orderStatus: 'COOKING',
    externalReference: null,
    customerNotes: 'Sin cubiertos desechables',
    dteType: 'BOLETA',
    dteStatus: 'PENDING',
    dteFolio: null,
    dteEnvironment: null,
    dteBillingJson: null,
    dteProvider: null,
    dteIssuedAt: null,
    dteError: null,
    createdAt: '2026-12-17T01:00:00.000Z',
    paidAt: '2026-12-17T01:00:05.000Z',
    readyAt: null,
    deliveredAt: null,
    version: 1,
    items: [
      {
        id: 'item-1',
        productId: 'prod-1',
        productName: 'Burger Doble',
        unitPrice: 6000,
        quantity: 2,
        customizationsJson: {
          selectedModifiers: [
            {
              groupId: 'g-1',
              groupName: 'Extras',
              options: [
                { id: 'o-1', name: 'Tocino', priceDelta: 1200 },
                { id: 'o-2', name: 'Sin cebolla', priceDelta: 0 }
              ]
            }
          ],
          notes: 'Bien cocida, alergia a maní'
        }
      }
    ],
    branch: {
      id: 'b-1',
      name: 'Local Centro',
      address: 'Calle 1',
      commune: 'Rancagua',
      phone: '+56911111111',
      whatsapp: '56911111111',
      scheduleText: '12:00 - 23:00',
      weeklyAvailability: 'Lunes a Domingo',
      mapsUrl: 'https://maps.google.com',
      lat: -34.17,
      lng: -70.74,
      deliveryBaseFee: 1500,
      deliveryBaseRadiusKm: 3,
      deliveryExtraPerKm: 400,
      deliveryMaxRadiusKm: 12,
      isOpen: true
    },
    ...overrides
  };
}

describe('M5.3 - Comanda térmica 80mm y adaptador ESC/POS', () => {
  afterEach(() => resetThermalPrintAdapter());

  test('soporta modificadores agrupados (M5.1) y planos (legacy) sin undefined', () => {
    const grouped = flattenStoredModifiers([
      {
        groupId: 'g1',
        groupName: 'Tamaño',
        options: [
          { id: 'o1', name: 'Grande', priceDelta: 2000 },
          { id: 'o2', name: 'Sin salsa', priceDelta: 0 }
        ]
      }
    ]);
    assert.equal(grouped.length, 2);
    assert.equal(grouped[0]?.optionName, 'Grande');
    assert.equal(grouped[0]?.priceDelta, 2000);

    const flat = flattenStoredModifiers([
      { groupId: 'g2', groupName: 'Base', optionId: 'o3', optionName: 'Arroz', priceDelta: 0 }
    ]);
    assert.equal(flat.length, 1);
    assert.equal(flat[0]?.optionName, 'Arroz');
  });

  test('resalta exclusiones y notas de cocina', () => {
    assert.equal(isExclusionText('Extras: Sin cebolla'), true);
    assert.equal(isExclusionText('No poner cilantro'), true);
    assert.equal(isExclusionText('Alergia a nueces'), true);
    assert.equal(isExclusionText('Extras: Queso cheddar'), false);

    const lines = buildTicketCustomizationLines(makeOrder().items[0]?.customizationsJson);
    assert.equal(lines.length, 3);
    assert.equal(lines[0]?.isHighlight, false);
    assert.equal(lines[1]?.isHighlight, true); // Sin cebolla
    assert.equal(lines[2]?.isHighlight, true); // Nota de plato
  });

  test('genera comanda de texto 80mm white-label completa con exclusiones y notas', () => {
    const text = buildEscPosPlainText({
      order: makeOrder(),
      tenantName: 'Burger Sur',
      formattedTime: '17-12-2026 01:00'
    });
    assert.match(text, /BURGER SUR/);
    assert.doesNotMatch(text, /1010 Sushi Express/i);
    assert.match(text, /PEDIDO #42/);
    assert.match(text, /WEB \| DELIVERY/);
    assert.match(text, /Av\. Central 123, Depto 4B/);
    assert.match(text, /REF ENTREGA: PORTÓN VERDE/);
    assert.match(text, /2x Burger Doble/);
    assert.match(text, />> EXTRAS: SIN CEBOLLA/);
    assert.match(text, />> NOTA: BIEN COCIDA/);
    assert.match(text, /NOTA COCINA: SIN CUBIERTOS DESECHABLES/);
    assert.match(text, /TOTAL PAGADO/);
    assert.match(text, /Pago: MERCADOPAGO/);
  });

  test('genera bytes ESC/POS con init (ESC @) y corte parcial (GS V 66 0)', () => {
    const bytes = buildEscPosBytes({
      order: makeOrder(),
      tenantName: 'Burger Sur',
      formattedTime: '17-12-2026 01:00'
    });
    assert.equal(bytes[0], 0x1b);
    assert.equal(bytes[1], 0x40);
    assert.deepEqual(Array.from(bytes.slice(-4)), [0x1d, 0x56, 0x42, 0x00]);
  });

  test('permite registrar un adaptador ESC/POS silencioso desacoplado', async () => {
    assert.equal(getActiveThermalPrintAdapter().id, browserPrintAdapter.id);
    const printed: number[] = [];
    registerThermalPrintAdapter({
      id: 'mock-escpos',
      label: 'Mock ESC/POS',
      isAvailable: () => true,
      print(payload) {
        printed.push(payload.order.orderNumber);
      }
    });
    assert.equal(getActiveThermalPrintAdapter().id, 'mock-escpos');
    await getActiveThermalPrintAdapter().print({
      order: makeOrder(),
      tenantName: 'Burger Sur',
      formattedTime: '17-12-2026 01:00'
    });
    assert.deepEqual(printed, [42]);
  });
});
