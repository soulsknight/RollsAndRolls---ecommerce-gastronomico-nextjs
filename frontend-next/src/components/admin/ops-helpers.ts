import { flattenStoredModifiers } from '@/lib/print/thermalPrinter';
import type {
  BranchDto,
  CartItem,
  CatalogOptionItemDto,
  CatalogOptionsDto,
  IncludedExtraEntry,
  OrderChannel,
  OrderDto,
  OrderHistoryRowDto,
  OrderItemCustomizationsJson,
  OrderItemDto,
  ProductDto,
  RecipeExtraGroupDto,
  RecipeRollGroupDto,
  RollBreakdownEntry,
  SelectedModifierSelection,
  SelectedOptionRef
} from '@/types/api';
import {
  buildWhatsAppUrl,
  formatCLP,
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS
} from './admin-labels';

export const SANTIAGO_TIMEZONE = 'America/Santiago';
export const POS_OPERATOR_PROFILE_KEY = 'sushi_operator_profile';

export const MANUAL_POS_CHANNELS = ['PRESENCIAL', 'WHATSAPP', 'INSTAGRAM', 'TELEFONO'] as const;
export type ManualPosChannel = (typeof MANUAL_POS_CHANNELS)[number];

export const EDITABLE_MANUAL_CHANNELS = new Set<string>([
  'PRESENCIAL',
  'WHATSAPP',
  'INSTAGRAM',
  'TELEFONO',
  'IN_STORE'
]);

export const MANUAL_PAYMENT_METHODS = ['EFECTIVO', 'DEBITO', 'CREDITO', 'TRANSFERENCIA'] as const;
export type ManualPosPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

export type SlaLevel = 'ok' | 'warn' | 'crit';

export interface OrderSlaInfo {
  elapsedMins: number;
  level: SlaLevel;
  label: string;
}

export function computeOrderSla(createdAt: string | number | Date, nowMs = Date.now()): OrderSlaInfo {
  const createdMs = new Date(createdAt).getTime();
  const safeCreatedMs = Number.isFinite(createdMs) ? createdMs : nowMs;
  const elapsedMins = Math.max(0, Math.floor((nowMs - safeCreatedMs) / 60000));

  if (elapsedMins >= 35) {
    return {
      elapsedMins,
      level: 'crit',
      label: `${elapsedMins}m · Crítico`
    };
  }
  if (elapsedMins >= 20) {
    return {
      elapsedMins,
      level: 'warn',
      label: `${elapsedMins}m · Alerta`
    };
  }
  return {
    elapsedMins,
    level: 'ok',
    label: `${elapsedMins}m`
  };
}

export type ChannelIconKey = 'local' | 'whatsapp' | 'instagram' | 'phone' | 'web';

export interface ChannelBadgeMeta {
  code: string;
  label: string;
  iconKey: ChannelIconKey;
  badgeClass: string;
}

export function getChannelBadgeMeta(channel: OrderChannel | string | null | undefined): ChannelBadgeMeta {
  const raw = String(channel || 'WEB')
    .toUpperCase()
    .trim();

  if (raw === 'PRESENCIAL' || raw === 'IN_STORE' || raw === 'LOCAL') {
    return {
      code: 'PRESENCIAL',
      label: 'LOCAL',
      iconKey: 'local',
      badgeClass: 'border border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300'
    };
  }
  if (raw === 'WHATSAPP') {
    return {
      code: 'WHATSAPP',
      label: 'WHATSAPP',
      iconKey: 'whatsapp',
      badgeClass:
        'border border-[var(--color-success)]/35 bg-[var(--color-success-bg)] text-[var(--color-success)]'
    };
  }
  if (raw === 'INSTAGRAM') {
    return {
      code: 'INSTAGRAM',
      label: 'INSTAGRAM',
      iconKey: 'instagram',
      badgeClass: 'border border-fuchsia-500/35 bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300'
    };
  }
  if (raw === 'TELEFONO') {
    return {
      code: 'TELEFONO',
      label: 'TELÉFONO',
      iconKey: 'phone',
      badgeClass: 'border border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300'
    };
  }

  return {
    code: 'WEB',
    label: ORDER_CHANNEL_LABELS.WEB || 'WEB',
    iconKey: 'web',
    badgeClass:
      'border border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
  };
}

export function getPaymentLabel(method: string | null | undefined): string {
  const key = String(method || '')
    .toUpperCase()
    .trim();

  if (key in PAYMENT_METHOD_LABELS) {
    return PAYMENT_METHOD_LABELS[key as keyof typeof PAYMENT_METHOD_LABELS];
  }
  if (key === 'CASH') {
    return 'Efectivo';
  }
  if (key === 'DEBIT_CARD') {
    return 'Tarjeta Débito';
  }
  if (key === 'TRANSFER') {
    return 'Transferencia';
  }
  return key || 'No indicado';
}

export interface SummarizedRollItem {
  rollIndex: number;
  wrapping: string;
  protein: string;
  compactText: string;
  choiceOnly: string;
}

export interface SummarizedRollBlock {
  groupId: string;
  groupLabel: string;
  shortLabel: string;
  count: number;
  prefix: string;
  detailText: string;
  fullLine: string;
  rolls: SummarizedRollItem[];
}

export interface SummarizedCustomizations {
  hasRollBreakdown: boolean;
  rollBlocks: SummarizedRollBlock[];
  modifierLines: string[];
  modifierPlainLines: string[];
  includedLines: string[];
  upgradeOrLegacyLines: string[];
  upgradePlainLines: string[];
  addonLines: string[];
  addonPlainLines: string[];
  notes: string;
}

function normalizeOptionRef(raw: SelectedOptionRef | string): SelectedOptionRef {
  if (typeof raw === 'string') {
    return { id: raw, name: raw, price: 0 };
  }
  return {
    id: String(raw.id || raw.name || ''),
    name: raw.name ? String(raw.name) : String(raw.id || ''),
    price: Number(raw.price) || 0
  };
}

export function summarizeOrderCustomizations(
  customizations:
    | OrderItemCustomizationsJson
    | Pick<
        CartItem,
        | 'selectedModifiers'
        | 'rollBreakdown'
        | 'includedExtras'
        | 'selectedFillings'
        | 'selectedAddons'
        | 'notes'
      >
    | null
    | undefined
): SummarizedCustomizations {
  const cust = customizations && typeof customizations === 'object' ? customizations : {};
  const rollBreakdown = Array.isArray(cust.rollBreakdown) ? cust.rollBreakdown : [];
  const selectedModifiers = flattenStoredModifiers(cust.selectedModifiers);
  const includedExtras = Array.isArray(cust.includedExtras) ? cust.includedExtras : [];
  const selectedFillings = Array.isArray(cust.selectedFillings)
    ? cust.selectedFillings.map(normalizeOptionRef)
    : [];
  const selectedAddons = Array.isArray(cust.selectedAddons)
    ? cust.selectedAddons.map(normalizeOptionRef)
    : [];

  const rollBlocks: SummarizedRollBlock[] = [];
  if (rollBreakdown.length > 0) {
    const grouped = new Map<
      string,
      { groupId: string; groupLabel: string; shortLabel: string; rolls: RollBreakdownEntry[] }
    >();

    for (const r of rollBreakdown) {
      if (!r) continue;
      const key = r.groupId || r.shortLabel || r.groupLabel || 'ROLL';
      let existing = grouped.get(key);
      if (!existing) {
        existing = {
          groupId: key,
          groupLabel: r.groupLabel || r.shortLabel || 'Rolls',
          shortLabel: r.shortLabel || r.groupLabel || 'ROLL',
          rolls: []
        };
        grouped.set(key, existing);
      }
      existing.rolls.push(r);
    }

    for (const grp of grouped.values()) {
      const count = grp.rolls.length;
      const shortUp = String(grp.shortLabel || '').toUpperCase();
      const rollItems: SummarizedRollItem[] = grp.rolls.map((r, idx) => {
        const num = r.rollIndex || idx + 1;
        const wrap = String(r.wrapping || '').trim();
        const prot = String(r.protein || '').trim();
        let label = '';
        if (wrap && prot) {
          const redundantWrap =
            (shortUp.includes('CRUJIENTE') && /panko/i.test(wrap)) ||
            (shortUp === 'PALTA' && /^palta$/i.test(wrap)) ||
            (shortUp === 'QUESO' && /^queso$/i.test(wrap)) ||
            ((shortUp === 'SESAMO' || shortUp === 'SÉSAMO') && /^s[eé]samo/i.test(wrap)) ||
            (shortUp === 'CIBOULETTE' && /^ciboulette$/i.test(wrap)) ||
            (shortUp === 'NORI' && /^nori$/i.test(wrap));
          label = redundantWrap ? prot : `${wrap} + ${prot}`;
        } else {
          label = prot || wrap || 'Estándar';
        }
        return {
          rollIndex: num,
          wrapping: wrap,
          protein: prot,
          compactText: count > 1 ? `${num}. ${label}` : label,
          choiceOnly: label
        };
      });

      const prefix = `${count}x ${grp.shortLabel}`;
      const detailText = rollItems.map((ri) => ri.compactText).join(' | ');
      rollBlocks.push({
        groupId: grp.groupId,
        groupLabel: grp.groupLabel,
        shortLabel: grp.shortLabel,
        count,
        prefix,
        detailText,
        fullLine: `${prefix}: ${detailText}`,
        rolls: rollItems
      });
    }
  }

  const modifierLines = selectedModifiers
    .filter((m) => m && m.optionName)
    .map((m) => {
      const delta = Number(m.priceDelta) || 0;
      const prefix = m.groupName ? `${m.groupName}: ` : '';
      return delta > 0 ? `${prefix}${m.optionName} (+${formatCLP(delta)})` : `${prefix}${m.optionName}`;
    });

  const modifierPlainLines = selectedModifiers
    .filter((m) => m && m.optionName)
    .map((m) => (m.groupName ? `${m.groupName}: ${m.optionName}` : m.optionName));

  const includedLines = includedExtras
    .filter((ex) => ex && ex.name)
    .map((ex) => (ex.groupLabel ? `${ex.groupLabel}: ${ex.name}` : String(ex.name)));

  const upgradeOrLegacyLines =
    rollBreakdown.length > 0
      ? selectedFillings
          .filter((f) => (Number(f.price) || 0) > 0)
          .map((f) => `${f.name || f.id} (+${formatCLP(f.price)})`)
      : selectedFillings
          .map((f) => {
            const name = f.name || f.id;
            if (!name) return '';
            return (Number(f.price) || 0) > 0 ? `${name} (+${formatCLP(f.price)})` : name;
          })
          .filter(Boolean);

  const upgradePlainLines =
    rollBreakdown.length > 0
      ? selectedFillings
          .filter((f) => (Number(f.price) || 0) > 0)
          .map((f) => String(f.name || f.id || ''))
          .filter(Boolean)
      : selectedFillings.map((f) => String(f.name || f.id || '')).filter(Boolean);

  const addonMap = new Map<string, { id: string; name: string; price: number; qty: number }>();
  for (const a of selectedAddons) {
    const id = a.id || a.name || '';
    const name = a.name || a.id || '';
    if (!id && !name) continue;
    const price = Number(a.price) || 0;
    const key = `${id}::${price}`;
    const curr = addonMap.get(key) || { id, name, price, qty: 0 };
    curr.qty += 1;
    addonMap.set(key, curr);
  }

  const addonLines = Array.from(addonMap.values()).map((a) => {
    const prefix = a.qty > 1 ? `${a.qty}x ` : '';
    const totalPrice = a.price * a.qty;
    return totalPrice > 0 ? `${prefix}${a.name} (+${formatCLP(totalPrice)})` : `${prefix}${a.name}`;
  });

  const addonPlainLines = Array.from(addonMap.values()).map((a) => `${a.qty}x ${a.name}`);

  return {
    hasRollBreakdown: rollBlocks.length > 0,
    rollBlocks,
    modifierLines,
    modifierPlainLines,
    includedLines,
    upgradeOrLegacyLines,
    upgradePlainLines,
    addonLines,
    addonPlainLines,
    notes: typeof cust.notes === 'string' ? cust.notes.trim() : ''
  };
}

export interface WhatsappOrderNotificationResult {
  hasPhone: boolean;
  phone: string;
  text: string;
  url: string | null;
}

export function buildWhatsappOrderNotification(
  order: OrderDto,
  branches: BranchDto[],
  tenantName = 'nuestro local'
): WhatsappOrderNotificationResult {
  const snap = order.addressSnapshotJson ?? {};
  const branch = order.branch || branches.find((b) => b.id === order.branchId) || null;

  const branchCommune = branch?.commune || snap.branchCommune || 'Local';
  const branchAddress =
    branch?.address ||
    (snap.streetAndNumber && order.deliveryType === 'PICKUP'
      ? String(snap.streetAndNumber)
      : 'Nuestro local');
  const customerName = String(
    snap.customerName || [order.user?.firstName, order.user?.lastName].filter(Boolean).join(' ') || 'Cliente'
  ).trim();
  const isPickup = order.deliveryType === 'PICKUP';

  const itemLines = (order.items || []).map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const parsed = summarizeOrderCustomizations(item.customizationsJson);
    const parts = [
      ...parsed.rollBlocks.map((b) => b.fullLine),
      ...parsed.modifierPlainLines,
      ...parsed.includedLines,
      ...parsed.upgradePlainLines,
      ...parsed.addonPlainLines
    ].filter(Boolean);
    const suffix = parts.length > 0 ? ` (${parts.join('; ')})` : '';
    return `- ${qty}x ${item.productName}${suffix}`;
  });

  const totalText = formatCLP(order.totalAmount || 0);
  const deliveryAddr = `${snap.streetAndNumber || 'tu dirección'}${
    snap.apartmentOrFloor ? `, ${snap.apartmentOrFloor}` : ''
  }`.trim();

  const brandLabel = tenantName.trim() || 'nuestro local';
  const text = isPickup
    ? [
        `Hola ${customerName}, tu pedido *#${order.orderNumber}* de *${brandLabel} (${branchCommune})* ya está *LISTO PARA RETIRAR* en nuestro local (${branchAddress}).`,
        '',
        '*Resumen de tu pedido:*',
        ...itemLines,
        `Total: ${totalText}`,
        '',
        `Te esperamos en mesón indicando el número *#${order.orderNumber}*.`
      ].join('\n')
    : [
        `Hola ${customerName}, tu pedido *#${order.orderNumber}* de *${brandLabel} (${branchCommune})* ya salió *EN CAMINO* hacia *${deliveryAddr}*.`,
        '',
        '*Resumen de tu pedido:*',
        ...itemLines,
        `Total: ${totalText}`,
        '',
        'Por favor mantente atento a tu teléfono para recibir al motorista.'
      ].join('\n');

  const rawPhone = String(snap.customerPhone || '').trim();
  const url = buildWhatsAppUrl(rawPhone, text);

  return {
    hasPhone: Boolean(url),
    phone: rawPhone,
    text,
    url
  };
}

export function hasOrderCustomerEmail(order: OrderDto): boolean {
  const snapEmail = order.addressSnapshotJson?.customerEmail;
  if (typeof snapEmail === 'string' && snapEmail.trim().length > 0) {
    return true;
  }
  return order.channel === 'WEB' && Boolean(order.user?.email && order.user.email.trim().length > 0);
}

export function formatEmailOutcomeMessage(res: {
  emailSent?: boolean;
  emailSimulated?: boolean;
  emailMode?: string;
  emailError?: string | null;
}): string {
  if (res.emailSent) {
    return res.emailSimulated
      ? 'Correo en modo simulación (revisa logs del servidor).'
      : 'Correo de notificación enviado.';
  }
  if (res.emailError) {
    return `No se pudo enviar correo: ${res.emailError}`;
  }
  return 'Sin correo registrado o envío omitido.';
}

export function buildGoogleMapsSearchUrl(order: OrderDto, branchLabel: string): string | null {
  if (order.deliveryType === 'PICKUP') {
    return null;
  }
  const snap = order.addressSnapshotJson;
  const street = typeof snap?.streetAndNumber === 'string' ? snap.streetAndNumber.trim() : '';
  if (!street) {
    return null;
  }
  const apt = typeof snap?.apartmentOrFloor === 'string' ? snap.apartmentOrFloor.trim() : '';
  const fullDestAddr = apt ? `${street}, ${apt}` : street;
  const query = `${fullDestAddr}, ${branchLabel || 'Chile'}, Chile`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function getSantiagoDateKey(value: string | number | Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: SANTIAGO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    return '';
  }
}

export function toSantiagoDatetimeLocalValue(value: string | number | Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: SANTIAGO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(date);

    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value || '00';
    const rawHour = get('hour');
    const hh = rawHour === '24' ? '00' : rawHour;
    return `${get('year')}-${get('month')}-${get('day')}T${hh}:${get('minute')}`;
  } catch {
    return '';
  }
}

export function fromSantiagoDatetimeLocalValue(localValue: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localValue.trim());
  if (!match) {
    const fallback = new Date(localValue);
    return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
  }

  const y = Number(match[1]);
  const mo = Number(match[2]);
  const d = Number(match[3]);
  const hh = Number(match[4]);
  const mm = Number(match[5]);

  try {
    const guessUtcMs = Date.UTC(y, mo - 1, d, hh + 3, mm, 0, 0);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: SANTIAGO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(guessUtcMs));

    const getNum = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value || 0);
    const rawHour = getNum('hour');
    const tzHour = rawHour === 24 ? 0 : rawHour;
    const tzAsUtcMs = Date.UTC(
      getNum('year'),
      getNum('month') - 1,
      getNum('day'),
      tzHour,
      getNum('minute'),
      getNum('second'),
      0
    );
    const targetAsUtcMs = Date.UTC(y, mo - 1, d, hh, mm, 0, 0);
    return new Date(guessUtcMs + (targetAsUtcMs - tzAsUtcMs)).toISOString();
  } catch {
    const fallback = new Date(localValue);
    return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
  }
}

export function matchesLiveOrderFilter(
  order: OrderDto,
  deliveryFilter: 'ALL' | 'DELIVERY' | 'PICKUP',
  searchQuery: string
): boolean {
  if (deliveryFilter !== 'ALL' && order.deliveryType !== deliveryFilter) {
    return false;
  }

  const query = searchQuery.trim().toLowerCase();
  if (!query) {
    return true;
  }

  const snap = order.addressSnapshotJson ?? {};
  const haystack = [
    `#${order.orderNumber}`,
    String(order.orderNumber),
    String(snap.customerName || ''),
    String(snap.customerPhone || ''),
    ...(order.items || []).map((item) => String(item.productName || ''))
  ]
    .join(' ')
    .toLowerCase();

  return haystack.includes(query);
}

export interface PartitionedKanbanOrders {
  allCooking: OrderDto[];
  cookingFiltered: OrderDto[];
  readyFiltered: OrderDto[];
  completedToday: OrderDto[];
}

export function partitionKanbanOrders(
  orders: OrderDto[],
  deliveryFilter: 'ALL' | 'DELIVERY' | 'PICKUP',
  searchQuery: string,
  now = new Date()
): PartitionedKanbanOrders {
  const paidActive = orders.filter((o) => o.paymentStatus === 'PAID' && o.orderStatus !== 'CANCELLED');

  const allCooking = paidActive
    .filter((o) => o.orderStatus === 'RECEIVED' || o.orderStatus === 'COOKING')
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const cookingFiltered = allCooking.filter((o) =>
    matchesLiveOrderFilter(o, deliveryFilter, searchQuery)
  );

  const readyFiltered = paidActive
    .filter((o) => (o.orderStatus === 'READY' || o.orderStatus === 'ON_WAY') && matchesLiveOrderFilter(o, deliveryFilter, searchQuery))
    .sort((a, b) => {
      const aTime = new Date(a.readyAt || a.createdAt).getTime();
      const bTime = new Date(b.readyAt || b.createdAt).getTime();
      return aTime - bTime;
    });

  const todayKey = getSantiagoDateKey(now);
  const completedToday = paidActive
    .filter((o) => {
      if (o.orderStatus !== 'DELIVERED') {
        return false;
      }
      const orderDayKey = getSantiagoDateKey(o.deliveredAt || o.createdAt);
      if (orderDayKey !== todayKey) {
        return false;
      }
      return matchesLiveOrderFilter(o, deliveryFilter, searchQuery);
    })
    .sort((a, b) => {
      const aTime = new Date(a.deliveredAt || a.createdAt).getTime();
      const bTime = new Date(b.deliveredAt || b.createdAt).getTime();
      return bTime - aTime;
    });

  return {
    allCooking,
    cookingFiltered,
    readyFiltered,
    completedToday
  };
}

// ==================== POS Operator Profile & RUT Typing ====================

export function formatRutTyping(raw: string): string {
  const clean = raw
    .replace(/[^0-9kK]/g, '')
    .toUpperCase()
    .slice(0, 9);
  if (clean.length === 0) {
    return '';
  }
  if (clean.length === 1) {
    return clean;
  }
  const body = clean.slice(0, -1);
  const dv = clean.slice(-1);
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formattedBody}-${dv}`;
}

export interface PosOperatorProfile {
  name: string;
  rut: string;
}

export function loadPosOperatorProfile(): PosOperatorProfile {
  if (typeof window === 'undefined') {
    return { name: '', rut: '' };
  }
  try {
    const raw = window.localStorage.getItem(POS_OPERATOR_PROFILE_KEY);
    if (!raw) {
      return { name: '', rut: '' };
    }
    const parsed = JSON.parse(raw) as Partial<PosOperatorProfile> | null;
    return {
      name: typeof parsed?.name === 'string' ? parsed.name : '',
      rut: typeof parsed?.rut === 'string' ? formatRutTyping(parsed.rut) : ''
    };
  } catch {
    return { name: '', rut: '' };
  }
}

export function savePosOperatorProfile(profile: PosOperatorProfile): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      POS_OPERATOR_PROFILE_KEY,
      JSON.stringify({
        name: profile.name.trim(),
        rut: profile.rut.trim()
      })
    );
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

// ==================== Legacy RollBuilder & N:M Modifiers ====================

export interface ExtendedRecipeRollGroupDto extends RecipeRollGroupDto {
  fixedWrapping?: string;
  fixedProtein?: string;
  wrappingLabel?: string;
}

export interface ResolvedRecipeConfig {
  mode: 'multi_roll' | 'single_roll' | 'combo_upgrade' | 'direct';
  totalPieces: number;
  rollGroups: ExtendedRecipeRollGroupDto[];
  extraGroups: RecipeExtraGroupDto[];
}

export function cleanRollChoiceName(rawName?: string): string {
  return String(rawName || '')
    .replace(/^Envoltura\s+/i, '')
    .replace(/^Proteína:\s*/i, '')
    .replace(/^Relleno\s+/i, '')
    .trim();
}

export function resolveProductRecipeConfig(product: ProductDto): ResolvedRecipeConfig {
  const opts = product.optionsJson && typeof product.optionsJson === 'object' ? product.optionsJson : null;
  if (opts?.recipeConfig && typeof opts.recipeConfig === 'object') {
    const rc = opts.recipeConfig;
    return {
      mode: rc.mode || 'direct',
      totalPieces: Number(rc.totalPieces) || 0,
      rollGroups: Array.isArray(rc.rollGroups)
        ? (rc.rollGroups as ExtendedRecipeRollGroupDto[])
        : [],
      extraGroups: Array.isArray(rc.extraGroups) ? rc.extraGroups : []
    };
  }

  const fillings = Array.isArray(opts?.fillings) ? opts.fillings : [];
  if (!product.allowIngredientSwap && fillings.length === 0) {
    return { mode: 'direct', totalPieces: 0, rollGroups: [], extraGroups: [] };
  }

  const freeWrappings: CatalogOptionItemDto[] = [];
  const freeProteins: CatalogOptionItemDto[] = [];
  const paidUpgrades: CatalogOptionItemDto[] = [];

  for (const f of fillings) {
    if (!f || !f.id) continue;
    const price = Number(f.price) || 0;
    if (price > 0) {
      paidUpgrades.push({ id: f.id, name: f.name, price });
      continue;
    }
    const isWrap =
      f.modalCategory === 'Envolturas' ||
      String(f.id).startsWith('env-') ||
      /^envoltura/i.test(String(f.name || ''));
    if (isWrap) {
      freeWrappings.push({ id: f.id, name: cleanRollChoiceName(f.shortName || f.name), price: 0 });
    } else {
      freeProteins.push({ id: f.id, name: cleanRollChoiceName(f.name), price: 0 });
    }
  }

  const rollGroups: ExtendedRecipeRollGroupDto[] = [];
  if (freeWrappings.length > 0 || freeProteins.length > 0) {
    rollGroups.push({
      id: `grp-fallback-${product.id}`,
      label: `1x ${product.name || 'Roll'}`,
      shortLabel: String(product.name || 'ROLL')
        .toUpperCase()
        .slice(0, 24),
      rollsCount: 1,
      piecesPerRoll: 10,
      ...(freeWrappings.length > 0 ? { wrappingChoices: freeWrappings } : {}),
      ...(freeProteins.length > 0 ? { proteinChoices: freeProteins } : {})
    });
  }

  const extraGroups: RecipeExtraGroupDto[] =
    paidUpgrades.length > 0
      ? [
          {
            id: `upg-fallback-${product.id}`,
            label: 'Upgrades opcionales',
            shortLabel: 'Upgrade',
            required: false,
            minSelections: 0,
            maxSelections: paidUpgrades.length,
            choices: paidUpgrades
          }
        ]
      : [];

  return {
    mode: paidUpgrades.length > 0 ? 'combo_upgrade' : rollGroups.length > 0 ? 'single_roll' : 'direct',
    totalPieces: rollGroups.length * 10,
    rollGroups,
    extraGroups
  };
}

export interface AddonBucket {
  key: 'salsas' | 'bebidas' | 'antojos';
  title: string;
  items: CatalogOptionItemDto[];
}

export function categorizeSuggestedAddons(
  addons?: CatalogOptionItemDto[] | null,
  catalogOptions?: CatalogOptionsDto | null
): AddonBucket[] {
  const buckets: Record<'salsas' | 'bebidas' | 'antojos', AddonBucket> = {
    salsas: { key: 'salsas', title: 'Salsas Extra', items: [] },
    bebidas: { key: 'bebidas', title: 'Bebidas', items: [] },
    antojos: { key: 'antojos', title: 'Antojos', items: [] }
  };

  const sourceList =
    addons !== undefined && addons !== null
      ? addons
      : Array.isArray(catalogOptions?.addons)
        ? catalogOptions.addons
        : [];

  for (const item of sourceList) {
    if (!item || !item.id) continue;
    const rawCat = String(item.modalCategory || item.group || '').toLowerCase();
    const rawName = String(item.name || '').toLowerCase();
    if (rawCat.includes('salsa') || rawName.includes('salsa')) {
      buckets.salsas.items.push(item);
    } else if (
      rawCat.includes('bebida') ||
      rawName.includes('coca') ||
      rawName.includes('bebida') ||
      rawName.includes('jugo')
    ) {
      buckets.bebidas.items.push(item);
    } else {
      buckets.antojos.items.push(item);
    }
  }

  return [buckets.salsas, buckets.bebidas, buckets.antojos].filter((b) => b.items.length > 0);
}

export function isProductCustomizableInPos(
  product: ProductDto,
  customBuilderEnabled: boolean,
  catalogOptions: CatalogOptionsDto | null
): boolean {
  if (Array.isArray(product.modifierGroups) && product.modifierGroups.length > 0) {
    return true;
  }
  if (!customBuilderEnabled) {
    return false;
  }
  const recipe = resolveProductRecipeConfig(product);
  if (recipe.rollGroups.length > 0 || recipe.extraGroups.length > 0) {
    return true;
  }
  const productAddons =
    product.optionsJson?.addons !== undefined
      ? Array.isArray(product.optionsJson.addons)
        ? product.optionsJson.addons
        : []
      : Array.isArray(catalogOptions?.addons)
        ? catalogOptions.addons
        : [];
  return productAddons.length > 0;
}

function compareSignatureText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function buildPosCartSignature(
  item: Pick<
    CartItem,
    | 'productId'
    | 'selectedModifiers'
    | 'rollBreakdown'
    | 'includedExtras'
    | 'selectedFillings'
    | 'selectedAddons'
    | 'notes'
  >
): string {
  const selectedModifiers = [...(item.selectedModifiers || [])]
    .map((m) => ({
      groupId: m.groupId ?? '',
      groupName: m.groupName ?? '',
      optionId: m.optionId ?? '',
      optionName: m.optionName ?? '',
      priceDelta: Number(m.priceDelta) || 0
    }))
    .sort(
      (a, b) =>
        compareSignatureText(a.groupId, b.groupId) ||
        compareSignatureText(a.optionId, b.optionId) ||
        compareSignatureText(a.optionName, b.optionName) ||
        a.priceDelta - b.priceDelta
    );

  const rollBreakdown = [...(item.rollBreakdown || [])]
    .map((r) => ({
      groupId: r.groupId ?? '',
      groupLabel: r.groupLabel ?? '',
      shortLabel: r.shortLabel ?? '',
      rollIndex: Number(r.rollIndex) || 0,
      wrapping: r.wrapping ?? '',
      protein: r.protein ?? ''
    }))
    .sort(
      (a, b) =>
        compareSignatureText(a.groupId, b.groupId) ||
        a.rollIndex - b.rollIndex ||
        compareSignatureText(a.wrapping, b.wrapping) ||
        compareSignatureText(a.protein, b.protein)
    );

  const includedExtras = [...(item.includedExtras || [])]
    .map((e) => ({
      groupId: e.groupId ?? '',
      groupLabel: e.groupLabel ?? '',
      id: e.id ?? '',
      name: e.name ?? ''
    }))
    .sort(
      (a, b) =>
        compareSignatureText(a.groupId, b.groupId) ||
        compareSignatureText(a.id, b.id) ||
        compareSignatureText(a.name, b.name)
    );

  const selectedFillings = [...(item.selectedFillings || [])]
    .map((f) =>
      typeof f === 'string'
        ? { id: f, name: '', price: 0 }
        : { id: f.id ?? '', name: f.name ?? '', price: Number(f.price) || 0 }
    )
    .sort(
      (a, b) =>
        compareSignatureText(a.id, b.id) ||
        compareSignatureText(a.name, b.name) ||
        a.price - b.price
    );

  const selectedAddons = [...(item.selectedAddons || [])]
    .map((a) =>
      typeof a === 'string'
        ? { id: a, name: '', price: 0 }
        : { id: a.id ?? '', name: a.name ?? '', price: Number(a.price) || 0 }
    )
    .sort(
      (a, b) =>
        compareSignatureText(a.id, b.id) ||
        compareSignatureText(a.name, b.name) ||
        a.price - b.price
    );

  return JSON.stringify({
    productId: item.productId,
    selectedModifiers,
    rollBreakdown,
    includedExtras,
    selectedFillings,
    selectedAddons,
    notes: (item.notes || '').trim()
  });
}

export interface PosCartLine {
  lineId: string;
  productId: string;
  productName: string;
  basePrice: number;
  unitExtraPrice: number;
  unitPrice: number;
  quantity: number;
  selectedModifiers: SelectedModifierSelection[];
  rollBreakdown: RollBreakdownEntry[];
  includedExtras: IncludedExtraEntry[];
  selectedFillings: SelectedOptionRef[];
  selectedAddons: SelectedOptionRef[];
  notes: string;
}

export function mapOrderItemToPosCartLine(
  item: OrderItemDto,
  product?: ProductDto | null,
  lineId?: string
): PosCartLine {
  const cust = item.customizationsJson ?? {};
  const selectedModifiers = flattenStoredModifiers(cust.selectedModifiers);
  const rollBreakdown = Array.isArray(cust.rollBreakdown) ? cust.rollBreakdown : [];
  const includedExtras = Array.isArray(cust.includedExtras) ? cust.includedExtras : [];
  const selectedFillings = Array.isArray(cust.selectedFillings) ? cust.selectedFillings : [];
  const selectedAddons = Array.isArray(cust.selectedAddons) ? cust.selectedAddons : [];
  const notes = typeof cust.notes === 'string' ? cust.notes : '';

  const modDelta = selectedModifiers.reduce((acc, m) => acc + (Number(m.priceDelta) || 0), 0);
  const fillingDelta = selectedFillings.reduce((acc, f) => acc + (Number(f.price) || 0), 0);
  const addonDelta = selectedAddons.reduce((acc, a) => acc + (Number(a.price) || 0), 0);
  const unitExtraPrice = modDelta + fillingDelta + addonDelta;
  const rawItemPrice = item.unitPrice;
  const parsedItemPrice =
    rawItemPrice !== null && rawItemPrice !== undefined && String(rawItemPrice).trim() !== ''
      ? typeof rawItemPrice === 'number'
        ? rawItemPrice
        : Number(rawItemPrice)
      : NaN;
  const unitPrice = Number.isFinite(parsedItemPrice) ? parsedItemPrice : Number(product?.price) || 0;
  const basePrice = Math.max(0, unitPrice - unitExtraPrice);

  return {
    lineId: lineId || `line-edit-${item.id}-${Math.random().toString(36).slice(2, 7)}`,
    productId: item.productId,
    productName: item.productName || product?.name || 'Producto',
    basePrice,
    unitExtraPrice,
    unitPrice,
    quantity: Math.max(1, Math.min(50, Number(item.quantity) || 1)),
    selectedModifiers,
    rollBreakdown,
    includedExtras,
    selectedFillings,
    selectedAddons,
    notes
  };
}

export function mapHistoryRowToOrderDto(row: OrderHistoryRowDto, branches: BranchDto[]): OrderDto {
  const matchedBranch = row.branchId ? branches.find((b) => b.id === row.branchId) ?? null : null;

  return {
    id: row.id,
    orderNumber: row.orderNumber,
    userId: null,
    branchId: row.branchId,
    channel: row.channel,
    registeredBy: row.registeredBy,
    registeredByName: row.registeredByName,
    registeredByRut: row.registeredByRut,
    deliveryType: row.deliveryType,
    deliveryFee: row.deliveryFee,
    addressSnapshotJson: {
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      customerEmail: row.customerEmail,
      streetAndNumber: row.streetAndNumber,
      apartmentOrFloor: row.apartmentOrFloor,
      deliveryNotes: row.deliveryNotes,
      branchCommune: row.branchCommune,
      branchName: row.branchName
    },
    subtotal: row.subtotal,
    discountTotal: row.discountTotal,
    totalAmount: row.totalAmount,
    couponCode: row.couponCode,
    paymentMethod: row.paymentMethod,
    paymentStatus: row.paymentStatus,
    orderStatus: row.orderStatus,
    externalReference: row.externalReference,
    customerNotes: row.customerNotes || null,
    dteType: 'BOLETA',
    dteStatus: 'SKIPPED',
    dteFolio: null,
    dteEnvironment: null,
    dteBillingJson: null,
    dteProvider: null,
    dteIssuedAt: null,
    dteError: null,
    createdAt: row.createdAt,
    paidAt: row.paidAt,
    readyAt: row.readyAt,
    deliveredAt: row.deliveredAt,
    version: 1,
    items: Array.isArray(row.items) ? row.items : [],
    branch: matchedBranch
  };
}
