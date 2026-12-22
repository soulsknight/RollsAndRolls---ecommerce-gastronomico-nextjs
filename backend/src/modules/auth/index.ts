export { authRoutes } from './auth.routes';
export { usersRoutes } from './users.routes';
export { platformRoutes } from './platform.routes';
export { googleLoginCallback } from './auth.controller';
export {
  COOKIE_NAME,
  getJwtSecret,
  getCookieOptions,
  clearSessionCookie,
  signSessionToken,
  isPlatformRoute,
  verifySession,
  optionalSession
} from './verifySession';
export {
  requireRoles,
  requirePlatformAdmin,
  requireTenantAdmin,
  requireSuperAdmin,
  requireAdmin,
  requireOperational,
  isSuperAdminRole
} from './requireAdmin';
export {
  CANONICAL_ROLES,
  INTERNAL_ROLES,
  ADMIN_PANEL_ROLES,
  TENANT_ADMIN_ROLES,
  BRANCH_SCOPED_ROLES,
  normalizeRole,
  isPlatformAdminRole,
  isTenantAdminRole,
  isAdminPanelRole,
  isOperationalRole,
  isInternalRole,
  isBranchScopedRole
} from './rbac';
export {
  InMemoryRateLimitStore,
  createRateLimitStore,
  registerRateLimitStoreAdapter,
  clearRateLimitStoreAdapters,
  resetAllRateLimitStores,
  type RateLimitEntry,
  type RateLimitStore,
  type RateLimitStoreAdapter,
  type RateLimitStoreFactoryOptions
} from './rateLimitStore';
export {
  createRateLimiter,
  welcomeEmailRateLimiter,
  resendVerificationRateLimiter,
  authLoginRateLimiter,
  forgotPasswordRateLimiter,
  resetPasswordRateLimiter,
  changePasswordRateLimiter,
  adminEmailActionLimiter,
  checkoutRateLimiter,
  privacyActionLimiter,
  couponValidateRateLimiter,
  couponRedeemRateLimiter,
  supportTicketRateLimiter,
  deliveryQuoteRateLimiter,
  paymentConfirmReturnRateLimiter,
  mediaUploadRateLimiter
} from './rateLimiter';
export {
  MAX_FAILED_LOGIN_ATTEMPTS,
  ACCOUNT_LOCKOUT_MINUTES,
  CLIENT_TURNSTILE_THRESHOLD,
  PASSWORD_RESET_TTL_MINUTES,
  setGoogleOAuthIdentityResolverForTests,
  setPasswordResetObserverForTests,
  type GoogleOAuthIdentity,
  type PasswordResetDispatchNotice
} from './auth.service';
