const { formatOrderItemRollSummary } = require('../../config/mailer') as {
  formatOrderItemRollSummary: (customizations: unknown) => {
    rollBlocks: Array<{ fullLine: string }>;
    includedLines: string[];
    legacyOrUpgradeFillings: string[];
    addonLines: string[];
  };
};

export interface WhatsappOrderInput {
  orderNumber: number;
  deliveryType: string;
  totalAmount: number;
  addressSnapshotJson?: unknown;
  branch?: { commune?: string | null; address?: string | null } | null;
  items?: Array<{ quantity: number; productName: string; customizationsJson?: unknown }>;
}

export interface WhatsappNotification {
  hasCustomerPhone: boolean;
  whatsappUrl: string | null;
  whatsappMessage: string;
}

export function formatCLP(amount: unknown): string {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0
  }).format(Number(amount || 0));
}

function toWhatsappPhone(rawPhone: unknown): string {
  const clean = String(rawPhone || '').replace(/\D/g, '');
  if (clean.length < 8) return '';
  return clean.startsWith('56') ? clean : `56${clean}`;
}

function buildItemSummaryLines(items: WhatsappOrderInput['items']): string[] {
  return (items || []).map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const parsed = formatOrderItemRollSummary(item.customizationsJson);
    const details = [
      ...parsed.rollBlocks.map((b) => b.fullLine),
      ...parsed.includedLines,
      ...parsed.legacyOrUpgradeFillings,
      ...parsed.addonLines
    ].filter(Boolean);
    const detailSuffix = details.length > 0 ? ` (${details.join('; ')})` : '';
    return `- ${qty}x ${item.productName}${detailSuffix}`;
  });
}

/**
 * Mensaje de WhatsApp white-label: usa el nombre de la marca del TENANT activo
 * (jamás una marca fija) y la sucursal real del pedido.
 */
export function buildOrderWhatsappNotification(
  order: WhatsappOrderInput,
  options: { tenantName?: string | null } = {}
): WhatsappNotification {
  const snap = (order.addressSnapshotJson || {}) as Record<string, unknown>;
  const brandName = String(options.tenantName || '').trim() || 'nuestro local';
  const branchCommune = String(order.branch?.commune || snap.branchCommune || '').trim();
  const branchAddress = String(order.branch?.address || 'Nuestro local').trim();
  const customerName = String(snap.customerName || 'Cliente').trim();
  const brandLabel = branchCommune ? `*${brandName} (${branchCommune})*` : `*${brandName}*`;
  const orderRef = `*#${order.orderNumber}*`;
  const totalLine = `Total: ${formatCLP(order.totalAmount)}`;
  const summaryLines = buildItemSummaryLines(order.items);

  const message =
    order.deliveryType === 'PICKUP'
      ? [
          `Hola ${customerName}, tu pedido ${orderRef} de ${brandLabel} ya está *LISTO PARA RETIRAR* en nuestro local (${branchAddress}).`,
          '',
          '*Resumen de tu pedido:*',
          ...summaryLines,
          totalLine,
          '',
          `Te esperamos en mesón indicando el número ${orderRef}.`
        ].join('\n')
      : [
          `Hola ${customerName}, tu pedido ${orderRef} de ${brandLabel} ya salió *EN CAMINO* hacia *${`${snap.streetAndNumber || 'tu dirección'}${
            snap.apartmentOrFloor ? `, ${snap.apartmentOrFloor}` : ''
          }`.trim()}*.`,
          '',
          '*Resumen de tu pedido:*',
          ...summaryLines,
          totalLine,
          '',
          'Por favor mantente atento a tu teléfono para recibir al motorista.'
        ].join('\n');

  const waPhone = toWhatsappPhone(snap.customerPhone);
  return {
    hasCustomerPhone: Boolean(waPhone),
    whatsappUrl: waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}` : null,
    whatsappMessage: message
  };
}
