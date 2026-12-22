import { Router } from 'express';
import {
  getProfile,
  completeOnboarding,
  updateProfile,
  addAddress,
  setDefaultAddress,
  deleteAddress,
  redeemCoupon,
  updateMarketingConsent,
  exportUserPrivacyData,
  deleteUserAccount
} from '../../controllers/userController';
import { verifySession } from './verifySession';
import { couponRedeemRateLimiter, privacyActionLimiter } from './rateLimiter';
import { validate } from '../../shared/validation/validate';
import {
  addAddressSchema,
  deleteAccountSchema,
  onboardingSchema,
  redeemCouponSchema,
  updateMarketingConsentSchema,
  updateProfileSchema
} from './users.validation';

export const usersRoutes = Router();

usersRoutes.use(verifySession);

usersRoutes.get('/profile', getProfile);
usersRoutes.post('/onboarding', validate({ body: onboardingSchema }), completeOnboarding);
usersRoutes.put('/profile', validate({ body: updateProfileSchema }), updateProfile);
usersRoutes.post('/addresses', validate({ body: addAddressSchema }), addAddress);
usersRoutes.patch('/addresses/:id/default', setDefaultAddress);
usersRoutes.delete('/addresses/:id', deleteAddress);
usersRoutes.post(
  '/coupons/redeem',
  couponRedeemRateLimiter,
  validate({ body: redeemCouponSchema }),
  redeemCoupon
);

// Derechos ARSOP y consentimiento granular (Ley N° 21.719)
usersRoutes.patch(
  '/privacy/marketing',
  validate({ body: updateMarketingConsentSchema }),
  updateMarketingConsent
);
usersRoutes.get('/privacy/export', privacyActionLimiter, exportUserPrivacyData);
usersRoutes.post(
  '/privacy/delete-account',
  privacyActionLimiter,
  validate({ body: deleteAccountSchema }),
  deleteUserAccount
);
