import type {
  OrderDto,
  OrderItemCustomizationsJson,
  OrderItemDto,
  SelectedModifierSelection,
  StoredModifierEntry,
  VerifiedModifierGroupSelection
} from '@/types/api';

export interface TicketCustomizationLine {
  text: string;
  kind: 'modifier' | 'roll' | 'extra' | 'filling' | 'addon' | 'note';
  /** Resalta exclusiones ("sin ...") y notas de cocina para lectura rápida en comanda 80mm. */
  isHighlight: boolean;
}

export interface ThermalPrintPayload {
  order: OrderDto;
  tenantName: string;
  formattedTime: string;
  /** Ancho estándar en caracteres para papel térmico 80mm (fuente A = 42–48 cols). */
  widthChars?: number;
}

/**
 * Contrato desacoplado de impresión térmica (M5.3).
 * Por defecto imprime vía `@media print` (80mm) del navegador; permite registrar
 * a futuro un adaptador silencioso ESC/POS (WebUSB, QZ Tray o agente local) sin tocar la UI.
 */
export interface ThermalPrintAdapter {
  readonly id: string;
  readonly label: string;
  isAvailable(): boolean;
  print(payload: ThermalPrintPayload): Promise<void> | void;
}

const EXCLUSION_PATTERN = /\b(sin|no\s+poner|quitar|sacar|alergi\w*|excluir)\b/i;

export function isExclusionText(text: string): boolean {
  return EXCLUSION_PATTERN.test(text);
}

function isGroupedModifier(entry: StoredModifierEntry): entry is VerifiedModifierGroupSelection {
  return 'options' in entry && Array.isArray(entry.options);
}

export function flattenStoredModifiers(
  entries: StoredModifierEntry[] | null | undefined
): SelectedModifierSelection[] {
  if (!Array.isArray(entries)) return [];
  const flat: SelectedModifierSelection[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    if (isGroupedModifier(entry)) {
      for (const opt of entry.options) {
        if (!opt) continue;
        flat.push({
          groupId: entry.groupId,
          groupName: entry.groupName,
          optionId: opt.id,
          optionName: opt.name,
          priceDelta: Number(opt.priceDelta) || 0
        });
      }
    } else if (entry.optionName) {
      flat.push({
        groupId: entry.groupId,
        groupName: entry.groupName,
        optionId: entry.optionId,
        optionName: entry.optionName,
        priceDelta: Number(entry.priceDelta) || 0
      });
    }
  }
  return flat;
}

/**
 * Extrae las líneas de personalización de un ítem para la comanda 80mm,
 * soportando tanto modificadores genéricos M4/M5.1 como el formato legacy.
 */
export function buildTicketCustomizationLines(
  customizations: OrderItemCustomizationsJson | null | undefined
): TicketCustomizationLine[] {
  if (!customizations) return [];
  const lines: TicketCustomizationLine[] = [];

  for (const mod of flattenStoredModifiers(customizations.selectedModifiers)) {
    const priceText = mod.priceDelta > 0 ? ` (+$${mod.priceDelta.toLocaleString('es-CL')})` : '';
    const text = `${mod.groupName}: ${mod.optionName}${priceText}`;
    lines.push({ text, kind: 'modifier', isHighlight: isExclusionText(text) });
  }

  if (Array.isArray(customizations.rollBreakdown)) {
    for (const roll of customizations.rollBreakdown) {
      const prefix = roll.shortLabel || roll.groupLabel || `Roll ${roll.rollIndex}`;
      const details = [roll.wrapping, roll.protein].filter(Boolean).join(' · ');
      if (details) {
        const text = `${prefix}: ${details}`;
        lines.push({ text, kind: 'roll', isHighlight: isExclusionText(text) });
      }
    }
  }

  if (Array.isArray(customizations.includedExtras) && customizations.includedExtras.length > 0) {
    const text = `Extras: ${customizations.includedExtras.map((e) => e.name).join(', ')}`;
    lines.push({ text, kind: 'extra', isHighlight: isExclusionText(text) });
  }

  if (Array.isArray(customizations.selectedFillings) && customizations.selectedFillings.length > 0) {
    const text = `Rellenos: ${customizations.selectedFillings.map((f) => f.name || f.id).join(', ')}`;
    lines.push({ text, kind: 'filling', isHighlight: isExclusionText(text) });
  }

  if (Array.isArray(customizations.selectedAddons) && customizations.selectedAddons.length > 0) {
    const text = `Adicionales: ${customizations.selectedAddons.map((a) => a.name || a.id).join(', ')}`;
    lines.push({ text, kind: 'addon', isHighlight: isExclusionText(text) });
  }

  if (typeof customizations.notes === 'string' && customizations.notes.trim()) {
    lines.push({ text: `NOTA: ${customizations.notes.trim()}`, kind: 'note', isHighlight: true });
  }

  return lines;
}

function formatClpPlain(amount: number): string {
  return `$${Math.round(Number(amount) || 0).toLocaleString('es-CL')}`;
}

function padRow(left: string, right: string, width: number): string {
  const gap = Math.max(1, width - left.length - right.length);
  return `${left}${' '.repeat(gap)}${right}`;
}

function centerLine(text: string, width: number): string {
  if (text.length >= width) return text.slice(0, width);
  const pad = Math.floor((width - text.length) / 2);
  return `${' '.repeat(pad)}${text}`;
}

/**
 * Formatea la comanda en texto monoespaciado de 42 columnas (papel térmico 80mm).
 * Sirve tanto para depuración como para alimentar un futuro puente ESC/POS silencioso.
 */
export function buildEscPosPlainText(payload: ThermalPrintPayload): string {
  const { order, tenantName, formattedTime } = payload;
  const width = Math.max(32, Math.min(48, payload.widthChars ?? 42));
  const sep = '-'.repeat(width);
  const snap = order.addressSnapshotJson;
  const branchLabel = order.branch?.commune || order.branch?.name || snap?.branchCommune || '';
  const customerName =
    snap?.customerName ||
    [order.user?.firstName, order.user?.lastName].filter(Boolean).join(' ') ||
    'Cliente';
  const street = snap?.streetAndNumber || '';
  const apt = snap?.apartmentOrFloor || '';
  const deliveryNotes = snap?.deliveryNotes?.trim() || '';

  const out: string[] = [
    centerLine(tenantName.toUpperCase(), width),
    ...(branchLabel ? [centerLine(branchLabel.toUpperCase(), width)] : []),
    centerLine(`PEDIDO #${order.orderNumber}`, width),
    centerLine(`${order.channel} | ${order.deliveryType === 'DELIVERY' ? 'DELIVERY' : 'RETIRO'}`, width),
    centerLine(formattedTime, width),
    sep,
    `Cliente: ${customerName}`,
    ...(snap?.customerPhone ? [`Tel: ${snap.customerPhone}`] : []),
    ...(order.deliveryType === 'DELIVERY' && street ? [`Dir: ${street}${apt ? `, ${apt}` : ''}`] : []),
    ...(deliveryNotes ? [`REF ENTREGA: ${deliveryNotes.toUpperCase()}`] : []),
    sep
  ];

  for (const item of order.items as OrderItemDto[]) {
    out.push(
      padRow(`${item.quantity}x ${item.productName}`, formatClpPlain(item.unitPrice * item.quantity), width)
    );
    for (const line of buildTicketCustomizationLines(item.customizationsJson)) {
      out.push(line.isHighlight ? `  >> ${line.text.toUpperCase()}` : `  - ${line.text}`);
    }
  }

  out.push(sep);
  if (order.customerNotes?.trim()) {
    out.push(`NOTA COCINA: ${order.customerNotes.trim().toUpperCase()}`);
    out.push(sep);
  }

  out.push(padRow('Subtotal', formatClpPlain(order.subtotal), width));
  if (order.discountTotal > 0)
    out.push(padRow('Descuento', `-${formatClpPlain(order.discountTotal)}`, width));
  if (order.deliveryFee > 0) out.push(padRow('Delivery', formatClpPlain(order.deliveryFee), width));
  out.push(
    padRow(
      order.paymentStatus === 'PAID' ? 'TOTAL PAGADO' : 'TOTAL PENDIENTE',
      formatClpPlain(order.totalAmount),
      width
    )
  );
  out.push(`Pago: ${order.paymentMethod}`);
  out.push(sep);
  out.push(centerLine('COMANDA DE COCINA', width));
  return out.join('\n');
}

/**
 * Construye bytes ESC/POS básicos (inicialización `ESC @`, cuerpo UTF-8 y corte parcial `GS V 66 0`)
 * para integraciones futuras de impresión silenciosa por red/USB.
 */
export function buildEscPosBytes(payload: ThermalPrintPayload): Uint8Array {
  const encoder = new TextEncoder();
  const init = new Uint8Array([0x1b, 0x40]); // ESC @
  const body = encoder.encode(`${buildEscPosPlainText(payload)}\n\n\n`);
  const cut = new Uint8Array([0x1d, 0x56, 0x42, 0x00]); // GS V 66 0 (partial cut)
  const merged = new Uint8Array(init.length + body.length + cut.length);
  merged.set(init, 0);
  merged.set(body, init.length);
  merged.set(cut, init.length + body.length);
  return merged;
}

/** Adaptador por defecto: dispara `@media print` (80mm) sobre el portal `#kitchen-print-ticket`. */
export const browserPrintAdapter: ThermalPrintAdapter = {
  id: 'browser-print-80mm',
  label: 'Impresión navegador 80mm',
  isAvailable() {
    return typeof window !== 'undefined' && typeof window.print === 'function';
  },
  print() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    document.body.setAttribute('data-print-ticket-active', 'true');
    const cleanup = () => {
      document.body.removeAttribute('data-print-ticket-active');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 2000);
  }
};

let activeAdapter: ThermalPrintAdapter = browserPrintAdapter;

export function registerThermalPrintAdapter(adapter: ThermalPrintAdapter): void {
  activeAdapter = adapter;
}

export function resetThermalPrintAdapter(): void {
  activeAdapter = browserPrintAdapter;
}

export function getActiveThermalPrintAdapter(): ThermalPrintAdapter {
  return activeAdapter;
}
