import type { NextFunction, Request, Response } from 'express';
import { getCurrentTenantId, type TenantPrismaClient } from '../../config/tenantPrisma';
import { getBootstrapCacheTtlMs } from '../../shared/cache/storefrontCache';
import { AppError } from '../../shared/errors/AppError';
import type { ParsedUploadedMedia } from '../catalog/mediaStorage.service';
import {
  createBranchData,
  createCouponData,
  deleteBranchData,
  deleteCouponData,
  getBranchesData,
  getCouponsData,
  getDeliveryQuoteData,
  getFaqsData,
  getMapsConfigData,
  getPoliciesData,
  getStoreBootstrapData,
  getStoreStatusData,
  saveFaqsData,
  savePoliciesData,
  updateBranchData,
  updateBranchDeliveryConfigData,
  updateStoreSettingsData,
  uploadBrandingMediaData,
  validateCouponCodeData
} from './branches.service';

const { prisma } = require('../../config/db') as {
  prisma: TenantPrismaClient;
};

function resolveStoreContext(req: Request): { tenantId: string; db: TenantPrismaClient } {
  const tenantId = req.tenantId || getCurrentTenantId();
  if (!tenantId) {
    throw AppError.notFound('Tenant no resuelto para operaciones de tienda.', 'TENANT_NOT_FOUND');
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

export async function getStoreBootstrap(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { db } = resolveStoreContext(req);
    if (!req.tenant) {
      throw AppError.notFound('Tenant no resuelto para bootstrap.', 'TENANT_NOT_FOUND');
    }

    const result = await getStoreBootstrapData(db, req.tenant);
    const maxAgeSec = Math.max(0, Math.floor(getBootstrapCacheTtlMs() / 1000));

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

export async function getMapsConfig(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { db } = resolveStoreContext(req);
    const config = await getMapsConfigData(db);
    res.json(config);
  } catch (err) {
    next(err);
  }
}

export async function getDeliveryQuote(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const quote = await getDeliveryQuoteData(db, tenantId, req.body);
    res.json(quote);
  } catch (err) {
    next(err);
  }
}

export async function getStoreStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const data = await getStoreStatusData(db, tenantId);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function updateStoreSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const queryBranchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : null;
    const body = (req.body || {}) as Record<string, unknown>;
    const result = await updateStoreSettingsData(db, tenantId, userId, req.enforcedBranchId ?? null, {
      ...body,
      branchId: (body.branchId as string | null | undefined) ?? queryBranchId
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getBranches(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { db } = resolveStoreContext(req);
    const branches = await getBranchesData(db);
    res.json({ branches });
  } catch (err) {
    next(err);
  }
}

export async function createBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const branch = await createBranchData(db, tenantId, userId, req.body);
    res.status(201).json({ message: 'Sucursal creada exitosamente.', branch });
  } catch (err) {
    next(err);
  }
}

export async function updateBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const branch = await updateBranchData(
      db,
      tenantId,
      userId,
      String(req.params.id),
      req.enforcedBranchId ?? null,
      req.body
    );
    res.json({ message: 'Sucursal actualizada.', branch });
  } catch (err) {
    next(err);
  }
}

export async function updateBranchDeliveryConfig(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const result = await updateBranchDeliveryConfigData(
      db,
      tenantId,
      userId,
      String(req.params.id),
      req.enforcedBranchId ?? null,
      req.body
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function deleteBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    await deleteBranchData(db, tenantId, userId, String(req.params.id));
    res.json({ message: 'Sucursal eliminada.' });
  } catch (err) {
    next(err);
  }
}

export async function getCoupons(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { db } = resolveStoreContext(req);
    const coupons = await getCouponsData(db);
    res.json({ coupons });
  } catch (err) {
    next(err);
  }
}

export async function createCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const coupon = await createCouponData(db, tenantId, userId, req.body);
    res.status(201).json({ message: 'Cupón creado.', coupon });
  } catch (err) {
    next(err);
  }
}

export async function deleteCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { db } = resolveStoreContext(req);
    await deleteCouponData(db, String(req.params.id));
    res.json({ message: 'Cupón eliminado.' });
  } catch (err) {
    next(err);
  }
}

export async function validateCouponCode(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { db } = resolveStoreContext(req);
    const result = await validateCouponCodeData(db, req.user?.id ?? null, req.body);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getFaqs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId } = resolveStoreContext(req);
    const includeInactive = req.query.includeInactive === '1' || req.query.includeInactive === 'true';
    const faqs = await getFaqsData(tenantId, includeInactive);
    res.json({ faqs });
  } catch (err) {
    next(err);
  }
}

export async function saveFaqs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const body = (req.body || {}) as { faqs: Array<Record<string, unknown>> };
    const faqs = await saveFaqsData(tenantId, userId, body.faqs);
    res.json({ message: 'Preguntas frecuentes actualizadas correctamente.', faqs });
  } catch (err) {
    next(err);
  }
}

export async function getPolicies(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId } = resolveStoreContext(req);
    const includeInactive = req.query.includeInactive === '1' || req.query.includeInactive === 'true';
    const policies = await getPoliciesData(tenantId, includeInactive);
    res.json({ policies });
  } catch (err) {
    next(err);
  }
}

export async function savePolicies(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const body = (req.body || {}) as { policies: Array<Record<string, unknown>> };
    const policies = await savePoliciesData(tenantId, userId, body.policies);
    res.json({ message: 'Términos y políticas actualizados correctamente.', policies });
  } catch (err) {
    next(err);
  }
}

export async function uploadBrandingMedia(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId, db } = resolveStoreContext(req);
    const userId = resolveUserId(req);
    const parsedMedia = res.locals.uploadedMedia as ParsedUploadedMedia | undefined;
    if (!parsedMedia) {
      throw AppError.badRequest('Debes adjuntar un archivo de imagen válido.', 'FILE_REQUIRED');
    }
    const result = await uploadBrandingMediaData(db, tenantId, userId, parsedMedia);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}
