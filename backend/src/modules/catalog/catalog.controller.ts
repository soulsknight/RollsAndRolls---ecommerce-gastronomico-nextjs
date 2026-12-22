import type { NextFunction, Request, Response } from 'express';
import { getCurrentTenantId, type TenantPrismaClient } from '../../config/tenantPrisma';
import { getCatalogCacheTtlMs } from '../../shared/cache/storefrontCache';
import { AppError } from '../../shared/errors/AppError';
import {
  createCategoryData,
  createProductData,
  deleteCategoryData,
  deleteProductData,
  getCatalogOptionsData,
  getPublicCatalog,
  toggleProductAvailabilityData,
  updateCatalogOptionsData,
  updateCategoryData,
  updateProductData,
  uploadProductMediaData
} from './catalog.service';
import type { ParsedUploadedMedia } from './mediaStorage.service';
import {
  attachProductModifierGroup,
  createModifierGroup,
  createModifierOption,
  deleteModifierGroup,
  deleteModifierOption,
  detachProductModifierGroup,
  getModifierGroupById,
  getProductModifierGroups,
  listModifierGroups,
  replaceProductModifierGroups,
  updateModifierGroup,
  updateModifierOption
} from './modifiers.service';

const { prisma } = require('../../config/db') as {
  prisma: TenantPrismaClient;
};

function resolveCatalogContext(req: Request): { tenantId: string; db: TenantPrismaClient } {
  const tenantId = req.tenantId || getCurrentTenantId();
  if (!tenantId) {
    throw AppError.notFound('Tenant no resuelto para operaciones de catálogo.', 'TENANT_NOT_FOUND');
  }
  return {
    tenantId,
    db: req.prisma ?? prisma
  };
}

function resolveUserId(req: Request): string {
  if (!req.user?.id) {
    throw AppError.unauthorized('Debes iniciar sesión para realizar esta acción.', 'UNAUTHORIZED');
  }
  return req.user.id;
}

export async function getCatalog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const requestedBranchId = req.query.branchId ? String(req.query.branchId).trim() : null;
    const result = await getPublicCatalog(db, tenantId, requestedBranchId || null);

    const maxAgeSec = Math.max(0, Math.floor(getCatalogCacheTtlMs() / 1000));
    res.setHeader(
      'Cache-Control',
      maxAgeSec > 0 ? `public, max-age=${maxAgeSec}, stale-while-revalidate=${maxAgeSec * 2}` : 'no-store'
    );
    res.setHeader('Vary', 'Host, Origin');
    res.setHeader('ETag', result.etag);
    res.setHeader('X-Cache', result.cacheHit ? 'HIT' : 'MISS');
    res.setHeader('X-Cache-Tag', result.cacheTag);

    if (req.headers['if-none-match'] === result.etag) {
      res.status(304).end();
      return;
    }

    res.json(result.payload);
  } catch (err) {
    next(err);
  }
}

export async function getCatalogOptions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const data = await getCatalogOptionsData(db, tenantId);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function updateCatalogOptions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const catalogOptions = await updateCatalogOptionsData(db, tenantId, userId, req.body);
    res.json({
      message: 'Variantes y categorías del modal actualizadas correctamente.',
      catalogOptions
    });
  } catch (err) {
    next(err);
  }
}

export async function createCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const category = await createCategoryData(db, tenantId, userId, req.body);
    res.status(201).json({ message: 'Categoría creada correctamente.', category });
  } catch (err) {
    next(err);
  }
}

export async function updateCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const category = await updateCategoryData(db, tenantId, userId, String(req.params.id), req.body);
    res.json({ message: 'Categoría actualizada.', category });
  } catch (err) {
    next(err);
  }
}

export async function deleteCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    await deleteCategoryData(db, tenantId, userId, String(req.params.id));
    res.json({ message: 'Categoría eliminada.' });
  } catch (err) {
    next(err);
  }
}

export async function createProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const product = await createProductData(db, tenantId, userId, req.body);
    res.status(201).json({ message: 'Producto creado en el Catálogo Maestro.', product });
  } catch (err) {
    next(err);
  }
}

export async function updateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const product = await updateProductData(db, tenantId, userId, String(req.params.id), req.body);
    res.json({ message: 'Producto maestro actualizado.', product });
  } catch (err) {
    next(err);
  }
}

export async function toggleProductAvailability(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const body = (req.body || {}) as {
      isAvailable?: boolean;
      customPrice?: number | string | null;
      isPaused?: boolean;
      branchId?: string | null;
    };
    const queryBranchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : null;
    const result = await toggleProductAvailabilityData(
      db,
      tenantId,
      userId,
      String(req.params.id),
      req.enforcedBranchId ?? null,
      {
        ...body,
        branchId: body.branchId ?? queryBranchId
      }
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function deleteProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const result = await deleteProductData(db, tenantId, userId, String(req.params.id));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function uploadProductMedia(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const parsedMedia = res.locals.uploadedMedia as ParsedUploadedMedia | undefined;
    if (!parsedMedia) {
      throw AppError.badRequest('Debes adjuntar un archivo de imagen válido.', 'FILE_REQUIRED');
    }
    const result = await uploadProductMediaData(db, tenantId, userId, parsedMedia);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function listModifierGroupsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { db } = resolveCatalogContext(req);
    const includeUnavailable = req.query.includeUnavailable !== 'false';
    const modifierGroups = await listModifierGroups(db, {
      includeUnavailableOptions: includeUnavailable
    });
    res.json({ modifierGroups });
  } catch (err) {
    next(err);
  }
}

export async function getModifierGroupHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { db } = resolveCatalogContext(req);
    const modifierGroup = await getModifierGroupById(db, String(req.params.groupId));
    res.json({ modifierGroup });
  } catch (err) {
    next(err);
  }
}

export async function createModifierGroupHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const modifierGroup = await createModifierGroup(db, tenantId, userId, req.body);
    res.status(201).json({ message: 'Grupo de modificadores creado correctamente.', modifierGroup });
  } catch (err) {
    next(err);
  }
}

export async function updateModifierGroupHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const modifierGroup = await updateModifierGroup(
      db,
      tenantId,
      userId,
      String(req.params.groupId),
      req.body
    );
    res.json({ message: 'Grupo de modificadores actualizado.', modifierGroup });
  } catch (err) {
    next(err);
  }
}

export async function deleteModifierGroupHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    await deleteModifierGroup(db, tenantId, userId, String(req.params.groupId));
    res.json({ message: 'Grupo de modificadores eliminado.' });
  } catch (err) {
    next(err);
  }
}

export async function createModifierOptionHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const modifierOption = await createModifierOption(
      db,
      tenantId,
      userId,
      String(req.params.groupId),
      req.body
    );
    res.status(201).json({ message: 'Opción de modificador creada.', modifierOption });
  } catch (err) {
    next(err);
  }
}

export async function updateModifierOptionHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const modifierOption = await updateModifierOption(
      db,
      tenantId,
      userId,
      String(req.params.optionId),
      req.body
    );
    res.json({ message: 'Opción de modificador actualizada.', modifierOption });
  } catch (err) {
    next(err);
  }
}

export async function deleteModifierOptionHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    await deleteModifierOption(db, tenantId, userId, String(req.params.optionId));
    res.json({ message: 'Opción de modificador eliminada.' });
  } catch (err) {
    next(err);
  }
}

export async function getProductModifierGroupsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { db } = resolveCatalogContext(req);
    const modifierGroups = await getProductModifierGroups(db, String(req.params.id));
    res.json({ modifierGroups });
  } catch (err) {
    next(err);
  }
}

export async function replaceProductModifierGroupsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const body = (req.body || {}) as {
      groupIds?: string[];
      groups?: Array<{ groupId: string; sortOrder?: number }>;
    };
    const items = Array.isArray(body.groups)
      ? body.groups
      : (body.groupIds || []).map((groupId, idx) => ({ groupId, sortOrder: idx + 1 }));

    const modifierGroups = await replaceProductModifierGroups(
      db,
      tenantId,
      userId,
      String(req.params.id),
      items
    );
    res.json({ message: 'Modificadores del producto actualizados.', modifierGroups });
  } catch (err) {
    next(err);
  }
}

export async function attachProductModifierGroupHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    const body = (req.body || {}) as { sortOrder?: number };
    const assignment = await attachProductModifierGroup(
      db,
      tenantId,
      userId,
      String(req.params.id),
      String(req.params.groupId),
      body.sortOrder
    );
    res.status(201).json({ message: 'Grupo de modificadores asignado al producto.', assignment });
  } catch (err) {
    next(err);
  }
}

export async function detachProductModifierGroupHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveCatalogContext(req);
    const userId = resolveUserId(req);
    await detachProductModifierGroup(db, tenantId, userId, String(req.params.id), String(req.params.groupId));
    res.json({ message: 'Grupo de modificadores desvinculado del producto.' });
  } catch (err) {
    next(err);
  }
}
