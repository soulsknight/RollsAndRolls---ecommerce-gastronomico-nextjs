import { Router } from 'express';
import { mediaUploadRateLimiter, requireAdmin, requireTenantAdmin, verifySession } from '../auth';
import { validate } from '../../shared/validation/validate';
import {
  attachProductModifierGroupHandler,
  createCategory,
  createModifierGroupHandler,
  createModifierOptionHandler,
  createProduct,
  deleteCategory,
  deleteModifierGroupHandler,
  deleteModifierOptionHandler,
  deleteProduct,
  detachProductModifierGroupHandler,
  getCatalog,
  getCatalogOptions,
  getModifierGroupHandler,
  getProductModifierGroupsHandler,
  listModifierGroupsHandler,
  replaceProductModifierGroupsHandler,
  toggleProductAvailability,
  updateCatalogOptions,
  updateCategory,
  updateModifierGroupHandler,
  updateModifierOptionHandler,
  updateProduct,
  uploadProductMedia
} from './catalog.controller';
import {
  assignProductModifierGroupsSchema,
  attachProductModifierGroupSchema,
  createCategorySchema,
  createModifierGroupSchema,
  createModifierOptionSchema,
  createProductSchema,
  toggleAvailabilitySchema,
  updateCatalogOptionsSchema,
  updateCategorySchema,
  updateModifierGroupSchema,
  updateModifierOptionSchema,
  updateProductSchema
} from './catalog.validation';
import { createMediaUploadParser } from './mediaStorage.service';

export const catalogRoutes = Router();

const parseProductMediaUpload = createMediaUploadParser('products');

// Público (acepta ?branchId=..., cache corta por tenantId/branchId)
catalogRoutes.get('/', getCatalog);
catalogRoutes.get('/options', getCatalogOptions);

// Preset opcional customBuilder (Exclusivo TENANT_ADMIN; requiere enabledModules.customBuilder)
catalogRoutes.put(
  '/options',
  verifySession,
  requireTenantAdmin,
  validate({ body: updateCatalogOptionsSchema }),
  updateCatalogOptions
);

// Subida directa de imágenes de producto hacia Supabase Storage / Cloudflare R2 (anti-SSRF)
catalogRoutes.post(
  '/media/upload',
  verifySession,
  requireTenantAdmin,
  mediaUploadRateLimiter,
  parseProductMediaUpload,
  uploadProductMedia
);

// CRUD de Grupos y Opciones de Modificadores (reutilizables por producto)
catalogRoutes.get('/modifier-groups', verifySession, requireAdmin, listModifierGroupsHandler);
catalogRoutes.get('/modifier-groups/:groupId', verifySession, requireAdmin, getModifierGroupHandler);
catalogRoutes.post(
  '/modifier-groups',
  verifySession,
  requireTenantAdmin,
  validate({ body: createModifierGroupSchema }),
  createModifierGroupHandler
);
catalogRoutes.put(
  '/modifier-groups/:groupId',
  verifySession,
  requireTenantAdmin,
  validate({ body: updateModifierGroupSchema }),
  updateModifierGroupHandler
);
catalogRoutes.patch(
  '/modifier-groups/:groupId',
  verifySession,
  requireTenantAdmin,
  validate({ body: updateModifierGroupSchema }),
  updateModifierGroupHandler
);
catalogRoutes.delete(
  '/modifier-groups/:groupId',
  verifySession,
  requireTenantAdmin,
  deleteModifierGroupHandler
);

catalogRoutes.post(
  '/modifier-groups/:groupId/options',
  verifySession,
  requireTenantAdmin,
  validate({ body: createModifierOptionSchema }),
  createModifierOptionHandler
);
catalogRoutes.put(
  '/modifier-options/:optionId',
  verifySession,
  requireTenantAdmin,
  validate({ body: updateModifierOptionSchema }),
  updateModifierOptionHandler
);
catalogRoutes.patch(
  '/modifier-options/:optionId',
  verifySession,
  requireTenantAdmin,
  validate({ body: updateModifierOptionSchema }),
  updateModifierOptionHandler
);
catalogRoutes.delete(
  '/modifier-options/:optionId',
  verifySession,
  requireTenantAdmin,
  deleteModifierOptionHandler
);

// CRUD de Categorías de la Carta (Exclusivo TENANT_ADMIN)
catalogRoutes.post(
  '/categories',
  verifySession,
  requireTenantAdmin,
  validate({ body: createCategorySchema }),
  createCategory
);
catalogRoutes.put(
  '/categories/:id',
  verifySession,
  requireTenantAdmin,
  validate({ body: updateCategorySchema }),
  updateCategory
);
catalogRoutes.delete('/categories/:id', verifySession, requireTenantAdmin, deleteCategory);

// Asignación N:M de grupos de modificadores a un producto
catalogRoutes.get('/:id/modifier-groups', verifySession, requireAdmin, getProductModifierGroupsHandler);
catalogRoutes.put(
  '/:id/modifier-groups',
  verifySession,
  requireTenantAdmin,
  validate({ body: assignProductModifierGroupsSchema }),
  replaceProductModifierGroupsHandler
);
catalogRoutes.post(
  '/:id/modifier-groups/:groupId',
  verifySession,
  requireTenantAdmin,
  validate({ body: attachProductModifierGroupSchema }),
  attachProductModifierGroupHandler
);
catalogRoutes.delete(
  '/:id/modifier-groups/:groupId',
  verifySession,
  requireTenantAdmin,
  detachProductModifierGroupHandler
);

// Stock local por sucursal (BRANCH_ADMIN en su local o TENANT_ADMIN en cualquier local)
catalogRoutes.patch(
  '/:id/availability',
  verifySession,
  requireAdmin,
  validate({ body: toggleAvailabilitySchema }),
  toggleProductAvailability
);

// CRUD del Catálogo Maestro Global (Exclusivo TENANT_ADMIN)
catalogRoutes.post(
  '/',
  verifySession,
  requireTenantAdmin,
  validate({ body: createProductSchema }),
  createProduct
);
catalogRoutes.put(
  '/:id',
  verifySession,
  requireTenantAdmin,
  validate({ body: updateProductSchema }),
  updateProduct
);
catalogRoutes.delete('/:id', verifySession, requireTenantAdmin, deleteProduct);
