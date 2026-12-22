import { Router } from 'express';
import {
  couponValidateRateLimiter,
  deliveryQuoteRateLimiter,
  mediaUploadRateLimiter,
  optionalSession,
  requireAdmin,
  requireTenantAdmin,
  verifySession
} from '../auth';
import { createMediaUploadParser } from '../catalog';
import { validate } from '../../shared/validation/validate';
import {
  createBranch,
  createCoupon,
  deleteBranch,
  deleteCoupon,
  getBranches,
  getCoupons,
  getDeliveryQuote,
  getFaqs,
  getMapsConfig,
  getPolicies,
  getStoreBootstrap,
  getStoreStatus,
  saveFaqs,
  savePolicies,
  updateBranch,
  updateBranchDeliveryConfig,
  updateStoreSettings,
  uploadBrandingMedia,
  validateCouponCode
} from './branches.controller';
import {
  createBranchSchema,
  createCouponSchema,
  deliveryQuoteSchema,
  saveFaqsSchema,
  savePoliciesSchema,
  updateBranchDeliveryConfigSchema,
  updateBranchSchema,
  updateStoreSettingsSchema,
  validateCouponSchema
} from './branches.validation';

export const branchesRoutes = Router();

const parseBrandingMediaUpload = createMediaUploadParser('branding');

// Público (bootstrap white-label cacheado por tenantId)
branchesRoutes.get('/bootstrap', getStoreBootstrap);
branchesRoutes.get('/status', getStoreStatus);
branchesRoutes.get('/maps-config', getMapsConfig);
branchesRoutes.post(
  '/delivery-quote',
  deliveryQuoteRateLimiter,
  validate({ body: deliveryQuoteSchema }),
  getDeliveryQuote
);
branchesRoutes.get('/branches', getBranches);
branchesRoutes.get('/faqs', getFaqs);
branchesRoutes.get('/policies', getPolicies);
branchesRoutes.post(
  '/coupons/validate',
  couponValidateRateLimiter,
  optionalSession,
  validate({ body: validateCouponSchema }),
  validateCouponCode
);

// Admin (Switch de pánico local para BRANCH_ADMIN o global/branding para TENANT_ADMIN)
branchesRoutes.put(
  '/settings',
  verifySession,
  requireAdmin,
  validate({ body: updateStoreSettingsSchema }),
  updateStoreSettings
);
branchesRoutes.put(
  '/branches/:id',
  verifySession,
  requireAdmin,
  validate({ body: updateBranchSchema }),
  updateBranch
);
branchesRoutes.patch(
  '/branches/:id/delivery-config',
  verifySession,
  requireAdmin,
  validate({ body: updateBranchDeliveryConfigSchema }),
  updateBranchDeliveryConfig
);
branchesRoutes.get('/coupons', verifySession, requireAdmin, getCoupons);

// Exclusivo TENANT_ADMIN
branchesRoutes.post(
  '/branding/upload',
  verifySession,
  requireTenantAdmin,
  mediaUploadRateLimiter,
  parseBrandingMediaUpload,
  uploadBrandingMedia
);
branchesRoutes.post(
  '/branches',
  verifySession,
  requireTenantAdmin,
  validate({ body: createBranchSchema }),
  createBranch
);
branchesRoutes.delete('/branches/:id', verifySession, requireTenantAdmin, deleteBranch);
branchesRoutes.post(
  '/coupons',
  verifySession,
  requireTenantAdmin,
  validate({ body: createCouponSchema }),
  createCoupon
);
branchesRoutes.delete('/coupons/:id', verifySession, requireTenantAdmin, deleteCoupon);
branchesRoutes.put('/faqs', verifySession, requireTenantAdmin, validate({ body: saveFaqsSchema }), saveFaqs);
branchesRoutes.put(
  '/policies',
  verifySession,
  requireTenantAdmin,
  validate({ body: savePoliciesSchema }),
  savePolicies
);
