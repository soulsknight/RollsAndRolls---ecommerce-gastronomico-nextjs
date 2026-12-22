import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../../shared/errors/AppError';
import { MAX_ITEM_QUANTITY } from './orders.constants';

const { prisma } = require('../../config/db') as { prisma: PrismaClient };
const { INITIAL_PRODUCTS } = require('../../config/seedData') as {
  INITIAL_PRODUCTS: Array<{ id: string; optionsJson?: Record<string, unknown> }>;
};

// Opciones legacy del catálogo sembrado del Tenant #1 (solo aplican si el productId coincide).
const SEED_PRODUCT_BY_ID = new Map(INITIAL_PRODUCTS.map((p) => [p.id, p]));

// ---------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------

export interface ModifierSelectionInput {
  groupId: string;
  optionIds: string[];
}

export interface CartItemInput {
  productId: string;
  quantity: number;
  selectedFillings?: unknown[];
  selectedAddons?: unknown[];
  rollBreakdown?: unknown[];
  includedExtras?: unknown[];
  selectedModifiers?: ModifierSelectionInput[];
  notes?: string;
}

export interface ModifierOptionData {
  id: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
}

export interface ModifierGroupData {
  id: string;
  name: string;
  selectionType: 'SINGLE' | 'MULTIPLE';
  minSelect: number;
  maxSelect: number;
  options: ModifierOptionData[];
}

export interface VerifiedModifierGroup {
  groupId: string;
  groupName: string;
  options: Array<{ id: string; name: string; priceDelta: number }>;
}

export interface VerifiedChoice {
  id: string;
  name: string;
  price: number;
}

export interface CatalogOptionsInput {
  proteins?: LegacyChoice[];
  wrappings?: LegacyChoice[];
  addons?: LegacyChoice[];
}

interface LegacyChoice {
  id?: string;
  name?: string;
  price?: number | string;
}

interface ProductForPricing {
  id: string;
  price: number | string;
  allowIngredientSwap?: boolean | null;
  optionsJson?: unknown;
}

interface BranchProductForPricing {
  customPrice?: number | null;
}

export interface ServerItemPrice {
  unitPrice: number;
  verifiedFillings: VerifiedChoice[];
  verifiedAddons: VerifiedChoice[];
  verifiedRollBreakdown: Array<Record<string, unknown>>;
  verifiedIncludedExtras: Array<Record<string, unknown>>;
  verifiedModifiers: VerifiedModifierGroup[];
  notes: string;
}

export interface VerifiedOrderItem {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  customizationsJson: Record<string, unknown>;
}

export interface PricedCart {
  subtotal: number;
  verifiedOrderItems: VerifiedOrderItem[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function clampText(value: unknown, max: number): string {
  return String(value || '')
    .trim()
    .slice(0, max);
}

// ---------------------------------------------------------------------------
// Modificadores genéricos (M4): validación 100% server-side contra la BD
// ---------------------------------------------------------------------------

function effectiveMaxSelect(group: ModifierGroupData): number {
  if (group.selectionType === 'SINGLE') return 1;
  return group.maxSelect > 0 ? group.maxSelect : group.options.length;
}

function assertNoDuplicates(values: string[], message: string, code: string): void {
  if (new Set(values).size !== values.length) {
    throw AppError.badRequest(message, code);
  }
}

/**
 * Valida las selecciones de modificadores del cliente contra los grupos vinculados al producto.
 * Rechaza (400) grupos ajenos, opciones inexistentes/agotadas, repetidas o fuera de [min, max].
 * El precio SIEMPRE se toma de la BD (`priceDelta`), nunca del cliente.
 */
export function verifyModifierSelections(
  productName: string,
  linkedGroups: ModifierGroupData[],
  selections: ModifierSelectionInput[] = []
): { totalDelta: number; verified: VerifiedModifierGroup[] } {
  const groupById = new Map(linkedGroups.map((g) => [g.id, g]));
  assertNoDuplicates(
    selections.map((s) => s.groupId),
    `Selección de modificadores duplicada en "${productName}".`,
    'MODIFIER_GROUP_DUPLICATED'
  );

  for (const selection of selections) {
    if (!groupById.has(selection.groupId)) {
      throw AppError.badRequest(
        `El grupo de opciones seleccionado no pertenece a "${productName}".`,
        'MODIFIER_GROUP_NOT_ALLOWED'
      );
    }
  }

  const selectionByGroup = new Map(selections.map((s) => [s.groupId, s]));
  let totalDelta = 0;
  const verified: VerifiedModifierGroup[] = [];

  for (const group of linkedGroups) {
    const optionIds = selectionByGroup.get(group.id)?.optionIds ?? [];
    assertNoDuplicates(
      optionIds,
      `Opciones repetidas en "${group.name}" de "${productName}".`,
      'MODIFIER_OPTION_DUPLICATED'
    );

    const maxAllowed = effectiveMaxSelect(group);
    if (optionIds.length < group.minSelect) {
      throw AppError.badRequest(
        `Debes elegir al menos ${group.minSelect} opción(es) en "${group.name}" de "${productName}".`,
        'MODIFIER_MIN_SELECT'
      );
    }
    if (optionIds.length > maxAllowed) {
      throw AppError.badRequest(
        `Solo puedes elegir hasta ${maxAllowed} opción(es) en "${group.name}" de "${productName}".`,
        'MODIFIER_MAX_SELECT'
      );
    }
    if (optionIds.length === 0) continue;

    const optionById = new Map(group.options.map((o) => [o.id, o]));
    const chosen = optionIds.map((id) => {
      const option = optionById.get(id);
      if (!option || !option.isAvailable) {
        throw AppError.badRequest(
          `Una opción de "${group.name}" ya no está disponible en "${productName}".`,
          'MODIFIER_OPTION_UNAVAILABLE'
        );
      }
      return { id: option.id, name: option.name, priceDelta: Number(option.priceDelta) || 0 };
    });

    totalDelta += chosen.reduce((acc, o) => acc + o.priceDelta, 0);
    verified.push({ groupId: group.id, groupName: group.name, options: chosen });
  }

  return { totalDelta, verified };
}

// ---------------------------------------------------------------------------
// Opciones legacy (rellenos/agregados/armado roll por roll)
// ---------------------------------------------------------------------------

function collectProductFillings(
  opts: Record<string, unknown>,
  seedOpts: Record<string, unknown>,
  recipeConfig: Record<string, unknown> | null
): LegacyChoice[] {
  const fillings = [...asArray<LegacyChoice>(opts.fillings), ...asArray<LegacyChoice>(seedOpts.fillings)];
  for (const group of asArray<Record<string, unknown>>(recipeConfig?.extraGroups)) {
    fillings.push(...asArray<LegacyChoice>(group.choices));
  }
  return fillings;
}

function verifyLegacyChoices(requested: unknown[], allowed: LegacyChoice[]): VerifiedChoice[] {
  const verified: VerifiedChoice[] = [];
  for (const req of requested) {
    const reqRecord = asRecord(req);
    const id = typeof req === 'string' ? req : (reqRecord.id as string | undefined);
    const found = allowed.find(
      (a) => a.id === id || (reqRecord.name !== undefined && a.name === reqRecord.name)
    );
    if (found) {
      verified.push({ id: String(found.id), name: String(found.name), price: Number(found.price) || 0 });
    }
  }
  return verified;
}

function sanitizeRollBreakdown(raw: unknown): Array<Record<string, unknown>> {
  return asArray(raw)
    .slice(0, 30)
    .map((entry, idx): Record<string, unknown> | null => {
      const e = asRecord(entry);
      if (Object.keys(e).length === 0) return null;
      const groupLabel = clampText(e.groupLabel, 120);
      const wrapping = clampText(e.wrapping, 80);
      const protein = clampText(e.protein, 80);
      if (!wrapping && !protein) return null;
      return {
        groupId: clampText(e.groupId, 60),
        groupLabel,
        shortLabel: clampText(e.shortLabel || groupLabel || 'ROLL', 40),
        rollIndex: Math.max(1, Math.min(30, Number(e.rollIndex) || idx + 1)),
        wrapping,
        protein
      };
    })
    .filter((v): v is Record<string, unknown> => v !== null);
}

function sanitizeIncludedExtras(raw: unknown): Array<Record<string, unknown>> {
  return asArray(raw)
    .slice(0, 12)
    .map((entry): Record<string, unknown> | null => {
      const e = asRecord(entry);
      const name = clampText(e.name, 80);
      if (!name) return null;
      return {
        groupId: clampText(e.groupId, 60),
        groupLabel: clampText(e.groupLabel, 80),
        id: clampText(e.id, 60),
        name
      };
    })
    .filter((v): v is Record<string, unknown> => v !== null);
}

function resolveBasePrice(product: ProductForPricing, branchProduct: BranchProductForPricing | null): number {
  if (branchProduct && branchProduct.customPrice !== null && branchProduct.customPrice !== undefined) {
    return Number(branchProduct.customPrice);
  }
  return Number(product.price) || 0;
}

/**
 * Recalcula estrictamente el precio unitario (BranchProduct.customPrice si existe) más rellenos,
 * agregados legacy y modificadores genéricos M4, y sanea el desglose roll-por-roll.
 */
export function calculateServerItemPrice(
  product: ProductForPricing,
  branchProduct: BranchProductForPricing | null,
  cartItem: CartItemInput,
  catalogOptions: CatalogOptionsInput | null = null,
  linkedModifierGroups: ModifierGroupData[] = []
): ServerItemPrice {
  const seedOpts = asRecord(SEED_PRODUCT_BY_ID.get(product.id)?.optionsJson);
  const opts = asRecord(product.optionsJson);
  const recipeConfig = (opts.recipeConfig || seedOpts.recipeConfig || null) as Record<string, unknown> | null;

  const productFillings = collectProductFillings(opts, seedOpts, recipeConfig);
  const productAddons = [...asArray<LegacyChoice>(opts.addons), ...asArray<LegacyChoice>(seedOpts.addons)];
  const globalFillings = catalogOptions
    ? [...(catalogOptions.proteins || []), ...(catalogOptions.wrappings || [])]
    : [];
  const globalAddons = catalogOptions?.addons || [];

  const allowedFillings =
    productFillings.length > 0 || !product.allowIngredientSwap
      ? [...productFillings, ...(product.allowIngredientSwap ? globalFillings : [])]
      : globalFillings;
  const allowedAddons = productAddons.length > 0 ? [...productAddons, ...globalAddons] : globalAddons;

  const verifiedFillings = verifyLegacyChoices(asArray(cartItem.selectedFillings), allowedFillings);
  const verifiedAddons = verifyLegacyChoices(asArray(cartItem.selectedAddons), allowedAddons);
  const { totalDelta, verified: verifiedModifiers } = verifyModifierSelections(
    String((product as { name?: string }).name || product.id),
    linkedModifierGroups,
    cartItem.selectedModifiers
  );

  const legacyExtra = [...verifiedFillings, ...verifiedAddons].reduce((acc, c) => acc + c.price, 0);

  return {
    unitPrice: resolveBasePrice(product, branchProduct) + legacyExtra + totalDelta,
    verifiedFillings,
    verifiedAddons,
    verifiedRollBreakdown: sanitizeRollBreakdown(cartItem.rollBreakdown),
    verifiedIncludedExtras: sanitizeIncludedExtras(cartItem.includedExtras),
    verifiedModifiers,
    notes: clampText(cartItem.notes, 250)
  };
}

// ---------------------------------------------------------------------------
// Carga de datos (siempre acotada a tenantId) y armado del carrito verificado
// ---------------------------------------------------------------------------

type DbProduct = Prisma.ProductGetPayload<Record<string, never>>;
type DbBranchProduct = Prisma.BranchProductGetPayload<Record<string, never>>;

async function loadModifierGroupsByProduct(
  tenantId: string,
  productIds: string[]
): Promise<Map<string, ModifierGroupData[]>> {
  const links = await prisma.productModifierGroup.findMany({
    where: { tenantId, productId: { in: productIds } },
    orderBy: { sortOrder: 'asc' },
    include: { group: { include: { options: { orderBy: { sortOrder: 'asc' } } } } }
  });

  const byProduct = new Map<string, ModifierGroupData[]>();
  for (const link of links) {
    const group: ModifierGroupData = {
      id: link.group.id,
      name: link.group.name,
      selectionType: link.group.selectionType,
      minSelect: link.group.minSelect,
      maxSelect: link.group.maxSelect,
      options: link.group.options.map((o) => ({
        id: o.id,
        name: o.name,
        priceDelta: o.priceDelta,
        isAvailable: o.isAvailable
      }))
    };
    byProduct.set(link.productId, [...(byProduct.get(link.productId) ?? []), group]);
  }
  return byProduct;
}

function assertQuantity(rawQty: unknown): number {
  const qty = Number(rawQty);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_ITEM_QUANTITY) {
    throw AppError.badRequest(
      `La cantidad de cada producto debe ser un número entero entre 1 y ${MAX_ITEM_QUANTITY}.`,
      'INVALID_QUANTITY'
    );
  }
  return qty;
}

function assertProductSellable(
  product: DbProduct | undefined,
  branchProduct: DbBranchProduct | null,
  branchCommune: string
): asserts product is DbProduct {
  if (!product) {
    throw AppError.badRequest(
      'Uno de los productos seleccionados ya no existe en la carta.',
      'PRODUCT_NOT_FOUND'
    );
  }
  const locallyAvailable = branchProduct ? branchProduct.isAvailable && !branchProduct.isPaused : true;
  if (product.isAvailable !== true || !locallyAvailable) {
    throw AppError.badRequest(
      `El producto "${product.name}" se encuentra agotado en la sucursal de ${branchCommune || 'tu ciudad'}.`,
      'PRODUCT_UNAVAILABLE'
    );
  }
}

function toVerifiedOrderItem(product: DbProduct, qty: number, priced: ServerItemPrice): VerifiedOrderItem {
  return {
    productId: product.id,
    productName: product.name,
    unitPrice: priced.unitPrice,
    quantity: qty,
    customizationsJson: {
      ...(priced.verifiedRollBreakdown.length > 0 ? { rollBreakdown: priced.verifiedRollBreakdown } : {}),
      ...(priced.verifiedIncludedExtras.length > 0 ? { includedExtras: priced.verifiedIncludedExtras } : {}),
      ...(priced.verifiedModifiers.length > 0 ? { selectedModifiers: priced.verifiedModifiers } : {}),
      selectedFillings: priced.verifiedFillings,
      selectedAddons: priced.verifiedAddons,
      notes: priced.notes
    }
  };
}

/**
 * Recalcula el carrito completo en servidor: ignora cualquier precio enviado por el cliente,
 * verifica stock global/por sucursal y valida modificadores. Todas las lecturas filtran por tenantId.
 */
export async function priceCartItems(params: {
  tenantId: string;
  branchId: string;
  branchCommune: string;
  items: CartItemInput[];
  catalogOptions: CatalogOptionsInput | null;
}): Promise<PricedCart> {
  const { tenantId, branchId, branchCommune, items, catalogOptions } = params;
  const productIds = [...new Set(items.map((i) => String(i.productId)))];

  const [dbProducts, dbBranchProducts, groupsByProduct] = await Promise.all([
    prisma.product.findMany({ where: { tenantId, id: { in: productIds } } }),
    prisma.branchProduct.findMany({ where: { tenantId, branchId, productId: { in: productIds } } }),
    loadModifierGroupsByProduct(tenantId, productIds)
  ]);

  const productById = new Map(dbProducts.map((p) => [p.id, p]));
  const branchProductById = new Map(dbBranchProducts.map((bp) => [bp.productId, bp]));

  let subtotal = 0;
  const verifiedOrderItems: VerifiedOrderItem[] = [];

  for (const cartItem of items) {
    const qty = assertQuantity(cartItem.quantity);
    const product = productById.get(cartItem.productId);
    const branchProduct = branchProductById.get(cartItem.productId) ?? null;
    assertProductSellable(product, branchProduct, branchCommune);

    const priced = calculateServerItemPrice(
      product,
      branchProduct,
      cartItem,
      catalogOptions,
      groupsByProduct.get(product.id) ?? []
    );
    subtotal += priced.unitPrice * qty;
    verifiedOrderItems.push(toVerifiedOrderItem(product, qty, priced));
  }

  return { subtotal, verifiedOrderItems };
}
