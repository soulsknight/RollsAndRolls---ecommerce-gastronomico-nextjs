import { Prisma } from '@prisma/client';
import type { TenantPrismaClient } from '../../config/tenantPrisma';
import {
  getCachedCatalog,
  invalidateTenantStorefrontCache,
  setCachedCatalog
} from '../../shared/cache/storefrontCache';
import { AppError } from '../../shared/errors/AppError';
import { listModifierGroups, serializeModifierGroup } from './modifiers.service';
import { type ParsedUploadedMedia, uploadTenantImage } from './mediaStorage.service';

const { logAuditAction } = require('../../config/db') as {
  logAuditAction: (params: {
    tenantId?: string | null;
    userId: string;
    branchId?: string | null;
    action: string;
    details: string;
  }) => Promise<void>;
};
const { DEFAULT_FILLINGS, DEFAULT_ADDONS, INITIAL_PRODUCTS } = require('../../config/seedData') as {
  DEFAULT_FILLINGS: Array<Record<string, unknown>>;
  DEFAULT_ADDONS: Array<Record<string, unknown>>;
  INITIAL_PRODUCTS: Array<{ id: string; optionsJson?: { recipeConfig?: unknown } }>;
};
const { slugifyText, getStoreContent, saveStoreContentPatch } =
  require('../../config/storeContentHelper') as {
    slugifyText: (value?: string, fallback?: string) => string;
    getStoreContent: (tenantIdOverride?: string | null) => Promise<{
      catalogOptions: {
        proteins: Array<Record<string, unknown>>;
        wrappings: Array<Record<string, unknown>>;
        addons: Array<Record<string, unknown>>;
        modalCategories: Array<Record<string, unknown>>;
      };
    }>;
    saveStoreContentPatch: (
      patch: Record<string, unknown>,
      tenantIdOverride?: string | null
    ) => Promise<{
      catalogOptions: {
        proteins: Array<Record<string, unknown>>;
        wrappings: Array<Record<string, unknown>>;
        addons: Array<Record<string, unknown>>;
        modalCategories: Array<Record<string, unknown>>;
      };
    }>;
  };

const SEED_PRODUCT_MAP = new Map(INITIAL_PRODUCTS.map((sp) => [sp.id, sp]));
const DEFAULT_PRODUCT_IMAGE_URL = '/assets/products/p15.jpg';

export function isCustomBuilderEnabled(enabledModulesJson: unknown): boolean {
  if (!enabledModulesJson || typeof enabledModulesJson !== 'object' || Array.isArray(enabledModulesJson)) {
    return false;
  }
  return (enabledModulesJson as Record<string, unknown>).customBuilder === true;
}

function asPlainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function enrichProductOptionsJson(product: { id: string; optionsJson: unknown }): Record<string, unknown> {
  const rawOpts = asPlainObject(product.optionsJson);
  if (rawOpts.recipeConfig) return rawOpts;
  const seedProd = SEED_PRODUCT_MAP.get(product.id);
  if (seedProd && seedProd.optionsJson?.recipeConfig) {
    return {
      ...rawOpts,
      recipeConfig: seedProd.optionsJson.recipeConfig
    };
  }
  return rawOpts;
}

function isPrismaNotFoundError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';
}

function isPrismaForeignKeyError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003';
}

async function syncCatalogOptionsToProducts(
  db: TenantPrismaClient,
  catalogOptions: {
    proteins: Array<Record<string, unknown>>;
    wrappings: Array<Record<string, unknown>>;
    addons: Array<Record<string, unknown>>;
  },
  options: { applyNewAddonsToAll?: boolean } = {}
): Promise<void> {
  const applyNewAddonsToAll = Boolean(options.applyNewAddonsToAll);
  const fillingMap = new Map<string, Record<string, unknown>>();
  for (const p of catalogOptions.proteins || []) {
    if (typeof p.id === 'string') fillingMap.set(p.id, { ...p });
  }
  for (const w of catalogOptions.wrappings || []) {
    if (typeof w.id === 'string') fillingMap.set(w.id, { ...w });
  }

  const addonMap = new Map<string, Record<string, unknown>>();
  for (const a of catalogOptions.addons || []) {
    if (typeof a.id === 'string') {
      addonMap.set(a.id, { ...a, group: a.modalCategory || a.group || 'Salsas' });
    }
  }

  const transformOptionsJson = (rawOpts: unknown, allowSwap: boolean): Prisma.InputJsonValue => {
    const opts = { ...asPlainObject(rawOpts) };
    const curFillings = Array.isArray(opts.fillings) ? (opts.fillings as Array<Record<string, unknown>>) : [];
    const curAddons = Array.isArray(opts.addons) ? (opts.addons as Array<Record<string, unknown>>) : [];

    const nextFillings = curFillings
      .map((f) => {
        const fid = typeof f?.id === 'string' ? f.id : '';
        if (!fid) return null;
        if (fillingMap.has(fid)) {
          return { ...fillingMap.get(fid)! };
        }
        if (/^(prot|env|furai)-/.test(fid)) return null;
        return f;
      })
      .filter((item): item is Record<string, unknown> => item !== null);

    const nextAddonIds = new Set<string>();
    const nextAddons = curAddons
      .map((a) => {
        const aid = typeof a?.id === 'string' ? a.id : '';
        if (!aid) return null;
        if (addonMap.has(aid)) {
          nextAddonIds.add(aid);
          return { ...addonMap.get(aid)! };
        }
        if (/^add-/.test(aid)) return null;
        nextAddonIds.add(aid);
        return a;
      })
      .filter((item): item is Record<string, unknown> => item !== null);

    if (applyNewAddonsToAll && (allowSwap || curAddons.length > 0)) {
      for (const [id, addon] of addonMap.entries()) {
        if (!nextAddonIds.has(id)) {
          nextAddons.push({ ...addon });
          nextAddonIds.add(id);
        }
      }
    }

    return {
      ...opts,
      fillings: nextFillings,
      addons: nextAddons
    } as Prisma.InputJsonValue;
  };

  const allProds = await db.product.findMany({
    select: { id: true, allowIngredientSwap: true, optionsJson: true }
  });

  const BATCH_SIZE = 25;
  for (let i = 0; i < allProds.length; i += BATCH_SIZE) {
    const chunk = allProds.slice(i, i + BATCH_SIZE);
    await db.$transaction(
      chunk.map((p) =>
        db.product.update({
          where: { id: p.id },
          data: { optionsJson: transformOptionsJson(p.optionsJson, p.allowIngredientSwap) }
        })
      )
    );
  }
}

export async function getPublicCatalog(
  db: TenantPrismaClient,
  tenantId: string,
  requestedBranchId: string | null
) {
  const cached = getCachedCatalog<Record<string, unknown>>(tenantId, requestedBranchId);
  if (cached) {
    return {
      payload: cached.value,
      cacheHit: true,
      etag: cached.etag,
      cacheTag: cached.cacheTag
    };
  }

  const [settings, categories, rawProducts, branchProducts] = await Promise.all([
    db.tenantSettings.findFirst({
      select: { enabledModulesJson: true }
    }),
    db.category.findMany({ orderBy: { sortOrder: 'asc' } }),
    db.product.findMany({
      include: {
        category: true,
        modifierGroups: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            group: {
              include: {
                options: {
                  where: { isAvailable: true },
                  orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
                }
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'asc' }
    }),
    requestedBranchId
      ? db.branchProduct.findMany({ where: { branchId: requestedBranchId } })
      : Promise.resolve([])
  ]);

  const customBuilderEnabled = isCustomBuilderEnabled(settings?.enabledModulesJson);
  const catalogOptions = customBuilderEnabled ? (await getStoreContent(tenantId)).catalogOptions : null;

  const bpMap = new Map<string, (typeof branchProducts)[number]>();
  for (const bp of branchProducts) {
    bpMap.set(bp.productId, bp);
  }

  const products = rawProducts.map((p) => {
    const bp = bpMap.get(p.id) || null;
    const effectivePrice =
      bp && bp.customPrice !== null && bp.customPrice !== undefined ? bp.customPrice : p.price;
    const effectiveAvailable = Boolean(p.isAvailable && (bp ? bp.isAvailable && !bp.isPaused : true));
    const modifierGroups = (p.modifierGroups || []).map((pmg) => ({
      id: pmg.id,
      groupId: pmg.groupId,
      sortOrder: pmg.sortOrder,
      group: serializeModifierGroup(pmg.group)
    }));

    return {
      ...p,
      optionsJson: customBuilderEnabled ? enrichProductOptionsJson(p) : asPlainObject(p.optionsJson),
      basePrice: p.price,
      price: effectivePrice,
      globalAvailable: p.isAvailable,
      isAvailable: effectiveAvailable,
      branchProduct: bp,
      modifierGroups
    };
  });

  const featuredSlides = products.filter((p) => p.isFeaturedSlide && p.isAvailable);
  const payload = {
    categories,
    products,
    featuredSlides,
    branchId: requestedBranchId,
    customBuilderEnabled,
    catalogOptions
  };

  const entry = setCachedCatalog(tenantId, requestedBranchId, payload);
  return {
    payload: entry.value,
    cacheHit: false,
    etag: entry.etag,
    cacheTag: entry.cacheTag
  };
}

export async function getCatalogOptionsData(db: TenantPrismaClient, tenantId: string) {
  const [settings, modifierGroups] = await Promise.all([
    db.tenantSettings.findFirst({ select: { enabledModulesJson: true } }),
    listModifierGroups(db, { includeUnavailableOptions: true })
  ]);

  const customBuilderEnabled = isCustomBuilderEnabled(settings?.enabledModulesJson);
  const catalogOptions = customBuilderEnabled ? (await getStoreContent(tenantId)).catalogOptions : null;

  return {
    customBuilderEnabled,
    catalogOptions,
    modifierGroups
  };
}

export async function updateCatalogOptionsData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  input: {
    catalogOptions: Record<string, unknown>;
    syncProducts?: boolean;
    applyNewAddonsToAll?: boolean;
  }
) {
  const settings = await db.tenantSettings.findFirst({ select: { enabledModulesJson: true } });
  if (!isCustomBuilderEnabled(settings?.enabledModulesJson)) {
    throw AppError.forbidden(
      'El preset customBuilder no está habilitado para este comercio. Utiliza los grupos de modificadores genéricos.',
      'MODULE_DISABLED'
    );
  }

  const saved = await saveStoreContentPatch({ catalogOptions: input.catalogOptions }, tenantId);

  if (input.syncProducts !== false) {
    await syncCatalogOptionsToProducts(db, saved.catalogOptions, {
      applyNewAddonsToAll: Boolean(input.applyNewAddonsToAll)
    });
  }

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPDATE_CATALOG_OPTIONS',
    details: `TenantAdmin actualizó variantes customBuilder (${saved.catalogOptions.proteins.length} proteínas, ${saved.catalogOptions.wrappings.length} envolturas, ${saved.catalogOptions.addons.length} agregados)`
  });

  invalidateTenantStorefrontCache(tenantId);
  return saved.catalogOptions;
}

export async function createCategoryData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  input: { name: string; slug?: string; sortOrder?: number | null }
) {
  const cleanName = input.name.trim();
  const baseSlug = slugifyText(input.slug || cleanName, 'categoria');

  const existingCats = await db.category.findMany({ orderBy: { sortOrder: 'asc' } });
  let finalSlug = baseSlug;
  let counter = 2;
  while (existingCats.some((c) => c.slug === finalSlug)) {
    finalSlug = `${baseSlug}-${counter++}`;
  }

  const nextSort =
    input.sortOrder !== null && input.sortOrder !== undefined && Number.isFinite(input.sortOrder)
      ? Math.round(input.sortOrder)
      : existingCats.reduce((max, c) => Math.max(max, Number(c.sortOrder) || 0), 0) + 1;

  const created = await db.category.create({
    data: {
      tenantId,
      name: cleanName,
      slug: finalSlug,
      sortOrder: nextSort
    }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'CREATE_CATEGORY',
    details: `TenantAdmin creó categoría de carta: ${created.name} (${created.slug})`
  });

  invalidateTenantStorefrontCache(tenantId);
  return created;
}

export async function updateCategoryData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string,
  input: { name?: string; sortOrder?: number | null }
) {
  const existing = await db.category.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Categoría no encontrada.', 'CATEGORY_NOT_FOUND');
  }

  try {
    const updated = await db.category.update({
      where: { id },
      data: {
        name: input.name !== undefined ? input.name.trim() : undefined,
        sortOrder:
          input.sortOrder !== undefined && input.sortOrder !== null ? Math.round(input.sortOrder) : undefined
      }
    });

    await logAuditAction({
      tenantId,
      userId,
      branchId: null,
      action: 'UPDATE_CATEGORY',
      details: `TenantAdmin editó categoría: ${updated.name}`
    });

    invalidateTenantStorefrontCache(tenantId);
    return updated;
  } catch (err) {
    if (isPrismaNotFoundError(err)) {
      throw AppError.notFound('Categoría no encontrada.', 'CATEGORY_NOT_FOUND');
    }
    throw err;
  }
}

export async function deleteCategoryData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string
): Promise<void> {
  const existing = await db.category.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Categoría no encontrada.', 'CATEGORY_NOT_FOUND');
  }

  const productCount = await db.product.count({ where: { categoryId: id } });
  if (productCount > 0) {
    throw AppError.badRequest(
      `No se puede eliminar la categoría porque tiene ${productCount} producto(s) asociados. Reasígnalos primero.`,
      'CATEGORY_HAS_PRODUCTS'
    );
  }

  await db.category.delete({ where: { id } });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'DELETE_CATEGORY',
    details: `TenantAdmin eliminó categoría: ${existing.name}`
  });

  invalidateTenantStorefrontCache(tenantId);
}

function buildCreateOptionsJson(params: {
  customBuilderEnabled: boolean;
  optionsJson: Record<string, unknown> | null | undefined;
  discountBadge?: string | null;
  oldPrice?: number | string | null;
  allowIngredientSwap: boolean;
  defaultFillings: Array<Record<string, unknown>>;
  defaultAddons: Array<Record<string, unknown>>;
}): Prisma.InputJsonValue {
  const {
    customBuilderEnabled,
    optionsJson,
    discountBadge,
    oldPrice,
    allowIngredientSwap,
    defaultFillings,
    defaultAddons
  } = params;

  const baseOpts = optionsJson ? { ...optionsJson } : {};
  const resolvedBadge =
    baseOpts.discountBadge !== undefined ? baseOpts.discountBadge || undefined : discountBadge || undefined;
  const rawOldPrice = baseOpts.oldPrice !== undefined ? baseOpts.oldPrice : oldPrice;
  const resolvedOldPrice = rawOldPrice ? Number(rawOldPrice) : undefined;

  if (!customBuilderEnabled) {
    return {
      ...baseOpts,
      ...(resolvedBadge ? { discountBadge: resolvedBadge } : {}),
      ...(resolvedOldPrice ? { oldPrice: resolvedOldPrice } : {})
    } as Prisma.InputJsonValue;
  }

  return {
    ...baseOpts,
    ...(resolvedBadge ? { discountBadge: resolvedBadge } : {}),
    ...(resolvedOldPrice ? { oldPrice: resolvedOldPrice } : {}),
    fillings: Array.isArray(baseOpts.fillings)
      ? baseOpts.fillings
      : allowIngredientSwap
        ? defaultFillings
        : [],
    addons: Array.isArray(baseOpts.addons) ? baseOpts.addons : defaultAddons
  } as Prisma.InputJsonValue;
}

export async function createProductData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  input: {
    name: string;
    description?: string;
    price: number;
    categoryId: string;
    imageUrl?: string | null;
    isFeaturedSlide?: boolean;
    isAvailable?: boolean;
    allowIngredientSwap?: boolean;
    discountBadge?: string | null;
    oldPrice?: number | string | null;
    optionsJson?: Record<string, unknown> | null;
    modifierGroupIds?: string[];
  }
) {
  const [category, settings] = await Promise.all([
    db.category.findUnique({ where: { id: input.categoryId } }),
    db.tenantSettings.findFirst({ select: { enabledModulesJson: true } })
  ]);

  if (!category) {
    throw AppError.notFound('Categoría no encontrada en este comercio.', 'CATEGORY_NOT_FOUND');
  }

  const dedupedGroupIds = Array.from(new Set(input.modifierGroupIds || []));
  if (dedupedGroupIds.length > 0) {
    const validGroups = await db.modifierGroup.findMany({
      where: { id: { in: dedupedGroupIds } },
      select: { id: true }
    });
    if (validGroups.length !== dedupedGroupIds.length) {
      throw AppError.notFound(
        'Uno o más grupos de modificadores no existen en este comercio.',
        'MODIFIER_GROUP_NOT_FOUND'
      );
    }
  }

  const customBuilderEnabled = isCustomBuilderEnabled(settings?.enabledModulesJson);
  let defaultFillings = DEFAULT_FILLINGS.slice(0, 8);
  let defaultAddons = DEFAULT_ADDONS;
  if (customBuilderEnabled) {
    const { catalogOptions } = await getStoreContent(tenantId);
    defaultFillings = (catalogOptions.proteins || DEFAULT_FILLINGS).slice(0, 8);
    defaultAddons = catalogOptions.addons || DEFAULT_ADDONS;
  }

  const allowSwap = Boolean(input.allowIngredientSwap ?? true);
  const finalOptions = buildCreateOptionsJson({
    customBuilderEnabled,
    optionsJson: input.optionsJson,
    discountBadge: input.discountBadge,
    oldPrice: input.oldPrice,
    allowIngredientSwap: allowSwap,
    defaultFillings,
    defaultAddons
  });

  const created = await db.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        tenantId,
        name: input.name.trim(),
        description: String(input.description || '').trim(),
        price: Math.max(0, Math.round(Number(input.price))),
        categoryId: input.categoryId,
        imageUrl: input.imageUrl || DEFAULT_PRODUCT_IMAGE_URL,
        isFeaturedSlide: Boolean(input.isFeaturedSlide),
        isAvailable: Boolean(input.isAvailable ?? true),
        allowIngredientSwap: allowSwap,
        optionsJson: finalOptions
      }
    });

    const branches = await tx.branch.findMany({ select: { id: true } });
    if (branches.length > 0) {
      await tx.branchProduct.createMany({
        data: branches.map((b) => ({
          tenantId,
          branchId: b.id,
          productId: product.id,
          isAvailable: Boolean(input.isAvailable ?? true),
          customPrice: null,
          isPaused: false
        })),
        skipDuplicates: true
      });
    }

    if (dedupedGroupIds.length > 0) {
      await tx.productModifierGroup.createMany({
        data: dedupedGroupIds.map((groupId, idx) => ({
          tenantId,
          productId: product.id,
          groupId,
          sortOrder: idx + 1
        }))
      });
    }

    return tx.product.findUniqueOrThrow({
      where: { id: product.id },
      include: {
        category: true,
        modifierGroups: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            group: {
              include: {
                options: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }
              }
            }
          }
        }
      }
    });
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'CREATE_PRODUCT',
    details: `TenantAdmin creó producto global: ${created.name} ($${created.price})`
  });

  invalidateTenantStorefrontCache(tenantId);
  return {
    ...created,
    modifierGroups: created.modifierGroups.map((pmg) => ({
      id: pmg.id,
      groupId: pmg.groupId,
      sortOrder: pmg.sortOrder,
      group: serializeModifierGroup(pmg.group)
    }))
  };
}

export async function updateProductData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    price?: number;
    categoryId?: string;
    imageUrl?: string | null;
    isFeaturedSlide?: boolean;
    isAvailable?: boolean;
    allowIngredientSwap?: boolean;
    discountBadge?: string | null;
    oldPrice?: number | string | null;
    optionsJson?: Record<string, unknown> | null;
    modifierGroupIds?: string[];
  }
) {
  const existing = await db.product.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Producto no encontrado.', 'PRODUCT_NOT_FOUND');
  }

  if (input.categoryId) {
    const category = await db.category.findUnique({ where: { id: input.categoryId } });
    if (!category) {
      throw AppError.notFound('Categoría no encontrada en este comercio.', 'CATEGORY_NOT_FOUND');
    }
  }

  const dedupedGroupIds =
    input.modifierGroupIds !== undefined ? Array.from(new Set(input.modifierGroupIds)) : undefined;
  if (dedupedGroupIds && dedupedGroupIds.length > 0) {
    const validGroups = await db.modifierGroup.findMany({
      where: { id: { in: dedupedGroupIds } },
      select: { id: true }
    });
    if (validGroups.length !== dedupedGroupIds.length) {
      throw AppError.notFound(
        'Uno o más grupos de modificadores no existen en este comercio.',
        'MODIFIER_GROUP_NOT_FOUND'
      );
    }
  }

  const currentOpts = asPlainObject(existing.optionsJson);
  const incomingOpts = input.optionsJson && typeof input.optionsJson === 'object' ? input.optionsJson : null;
  const mergedOptions: Record<string, unknown> = incomingOpts
    ? { ...currentOpts, ...incomingOpts }
    : { ...currentOpts };

  if (input.discountBadge !== undefined) {
    mergedOptions.discountBadge = input.discountBadge || undefined;
  } else if (incomingOpts && incomingOpts.discountBadge !== undefined) {
    mergedOptions.discountBadge = incomingOpts.discountBadge || undefined;
  }

  if (input.oldPrice !== undefined) {
    mergedOptions.oldPrice = input.oldPrice ? Number(input.oldPrice) : null;
  } else if (incomingOpts && incomingOpts.oldPrice !== undefined) {
    mergedOptions.oldPrice = incomingOpts.oldPrice ? Number(incomingOpts.oldPrice) : null;
  }

  const updated = await db.$transaction(async (tx) => {
    await tx.product.update({
      where: { id },
      data: {
        name: input.name !== undefined ? input.name.trim() : undefined,
        description: input.description !== undefined ? input.description.trim() : undefined,
        price: input.price !== undefined ? Math.max(0, Math.round(Number(input.price))) : undefined,
        categoryId: input.categoryId || undefined,
        imageUrl: input.imageUrl !== undefined ? input.imageUrl || DEFAULT_PRODUCT_IMAGE_URL : undefined,
        isFeaturedSlide: input.isFeaturedSlide,
        isAvailable: input.isAvailable,
        allowIngredientSwap: input.allowIngredientSwap,
        optionsJson: mergedOptions as Prisma.InputJsonValue
      }
    });

    if (dedupedGroupIds !== undefined) {
      await tx.productModifierGroup.deleteMany({ where: { productId: id } });
      if (dedupedGroupIds.length > 0) {
        await tx.productModifierGroup.createMany({
          data: dedupedGroupIds.map((groupId, idx) => ({
            tenantId,
            productId: id,
            groupId,
            sortOrder: idx + 1
          }))
        });
      }
    }

    return tx.product.findUniqueOrThrow({
      where: { id },
      include: {
        category: true,
        modifierGroups: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            group: {
              include: {
                options: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }
              }
            }
          }
        }
      }
    });
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPDATE_PRODUCT',
    details: `TenantAdmin editó producto global: ${updated.name} (Precio base: $${updated.price})`
  });

  invalidateTenantStorefrontCache(tenantId);
  return {
    ...updated,
    modifierGroups: updated.modifierGroups.map((pmg) => ({
      id: pmg.id,
      groupId: pmg.groupId,
      sortOrder: pmg.sortOrder,
      group: serializeModifierGroup(pmg.group)
    }))
  };
}

export async function toggleProductAvailabilityData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  productId: string,
  enforcedBranchId: string | null,
  input: {
    isAvailable?: boolean;
    customPrice?: number | string | null;
    isPaused?: boolean;
    branchId?: string | null;
  }
) {
  const targetBranchId = enforcedBranchId || input.branchId || null;

  const prod = await db.product.findUnique({ where: { id: productId } });
  if (!prod) {
    throw AppError.notFound('Producto no encontrado.', 'PRODUCT_NOT_FOUND');
  }

  if (targetBranchId) {
    const branch = await db.branch.findUnique({ where: { id: targetBranchId } });
    if (!branch) {
      throw AppError.notFound('Sucursal no encontrada.', 'BRANCH_NOT_FOUND');
    }

    const existingBp = await db.branchProduct.findUnique({
      where: {
        tenantId_branchId_productId: {
          tenantId,
          branchId: targetBranchId,
          productId
        }
      }
    });

    const nextAvailable =
      input.isAvailable !== undefined
        ? Boolean(input.isAvailable)
        : existingBp
          ? !existingBp.isAvailable
          : false;

    const nextPaused =
      input.isPaused !== undefined ? Boolean(input.isPaused) : existingBp ? existingBp.isPaused : false;

    let nextCustomPrice = existingBp ? existingBp.customPrice : null;
    if (!enforcedBranchId && input.customPrice !== undefined) {
      nextCustomPrice =
        input.customPrice === null || input.customPrice === ''
          ? null
          : Math.max(0, Math.round(Number(input.customPrice)));
    }

    const updatedBp = await db.branchProduct.upsert({
      where: {
        tenantId_branchId_productId: {
          tenantId,
          branchId: targetBranchId,
          productId
        }
      },
      update: {
        isAvailable: nextAvailable,
        isPaused: nextPaused,
        customPrice: nextCustomPrice
      },
      create: {
        tenantId,
        branchId: targetBranchId,
        productId,
        isAvailable: nextAvailable,
        isPaused: nextPaused,
        customPrice: nextCustomPrice
      }
    });

    await logAuditAction({
      tenantId,
      userId,
      branchId: targetBranchId,
      action: input.customPrice !== undefined ? 'UPDATE_PRICE' : 'TOGGLE_STOCK',
      details: `${branch.commune}: ${prod.name} -> ${
        updatedBp.isAvailable && !updatedBp.isPaused ? 'Disponible' : 'Agotado/Pausado'
      }${updatedBp.customPrice ? ` (Precio local: $${updatedBp.customPrice})` : ''}`
    });

    invalidateTenantStorefrontCache(tenantId, targetBranchId);
    return {
      message: `${prod.name} en ${branch.commune}: ${
        updatedBp.isAvailable && !updatedBp.isPaused ? 'Disponible' : 'Agotado'
      }.`,
      branchProduct: updatedBp
    };
  }

  const nextGlobalState = input.isAvailable !== undefined ? Boolean(input.isAvailable) : !prod.isAvailable;
  const updated = await db.product.update({
    where: { id: productId },
    data: { isAvailable: nextGlobalState }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'TOGGLE_STOCK',
    details: `Catálogo Global: ${updated.name} marcado como ${
      updated.isAvailable ? 'Disponible' : 'Agotado en toda la cadena'
    }`
  });

  invalidateTenantStorefrontCache(tenantId);
  return {
    message: `${updated.name} (Global) marcado como ${updated.isAvailable ? 'Disponible' : 'Agotado'}.`,
    product: updated
  };
}

export async function deleteProductData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string
): Promise<{ message: string; archived?: boolean }> {
  const existing = await db.product.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Producto no encontrado.', 'PRODUCT_NOT_FOUND');
  }

  try {
    await db.product.delete({ where: { id } });
    await logAuditAction({
      tenantId,
      userId,
      branchId: null,
      action: 'DELETE_PRODUCT',
      details: `TenantAdmin eliminó producto del Catálogo Maestro: ${existing.name}`
    });
    invalidateTenantStorefrontCache(tenantId);
    return { message: 'Producto eliminado correctamente.' };
  } catch (deleteErr) {
    if (isPrismaForeignKeyError(deleteErr)) {
      await db.$transaction([
        db.product.update({
          where: { id },
          data: { isAvailable: false, isFeaturedSlide: false }
        }),
        db.branchProduct.updateMany({
          where: { productId: id },
          data: { isAvailable: false }
        })
      ]);
      await logAuditAction({
        tenantId,
        userId,
        branchId: null,
        action: 'ARCHIVE_PRODUCT',
        details: `TenantAdmin archivó producto con historial de pedidos: ${existing.name}`
      });
      invalidateTenantStorefrontCache(tenantId);
      return {
        message: 'Producto archivado (desactivado del catálogo) para preservar el historial de pedidos.',
        archived: true
      };
    }
    throw deleteErr;
  }
}

export async function uploadProductMediaData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  parsedMedia: ParsedUploadedMedia
) {
  let targetProductName: string | null = null;
  if (parsedMedia.productId) {
    const product = await db.product.findUnique({ where: { id: parsedMedia.productId } });
    if (!product) {
      throw AppError.notFound('Producto no encontrado en este comercio.', 'PRODUCT_NOT_FOUND');
    }
    targetProductName = product.name;
  }

  const media = await uploadTenantImage({
    tenantId,
    folder: parsedMedia.folder === 'branding' ? 'branding' : 'products',
    buffer: parsedMedia.buffer,
    declaredMimeType: parsedMedia.declaredMimeType
  });

  if (parsedMedia.productId) {
    await db.product.update({
      where: { id: parsedMedia.productId },
      data: { imageUrl: media.url }
    });
    invalidateTenantStorefrontCache(tenantId);
  }

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPLOAD_PRODUCT_MEDIA',
    details: targetProductName
      ? `Imagen subida (${media.provider}) y asociada a producto ${targetProductName}: ${media.objectKey}`
      : `Imagen de producto subida (${media.provider}): ${media.objectKey}`
  });

  return {
    message: 'Imagen subida correctamente.',
    media,
    ...(parsedMedia.productId ? { productId: parsedMedia.productId } : {})
  };
}
