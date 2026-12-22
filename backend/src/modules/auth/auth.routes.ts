import { Router } from 'express';
import { validate } from '../../shared/validation/validate';
import {
  adminCorporateLogin,
  changeAdminPasswordHandler,
  devClientLogin,
  forgotAdminPassword,
  getCaptchaConfig,
  getCurrentSession,
  googleLoginCallback,
  googleLoginRedirect,
  loginClient,
  logout,
  registerClient,
  resendVerificationEmail,
  resetAdminPassword,
  unsubscribeMarketingByToken,
  verifyClientEmailToken
} from './auth.controller';
import {
  adminLoginSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema
} from './auth.validation';
import {
  authLoginRateLimiter,
  changePasswordRateLimiter,
  forgotPasswordRateLimiter,
  resendVerificationRateLimiter,
  resetPasswordRateLimiter,
  welcomeEmailRateLimiter
} from './rateLimiter';
import { requireOperational } from './requireAdmin';
import { optionalSession, verifySession } from './verifySession';

export const authRoutes = Router();

authRoutes.get('/google', googleLoginRedirect);
authRoutes.get('/google/callback', googleLoginCallback);
authRoutes.get('/dev-login', devClientLogin);
authRoutes.get('/captcha-config', getCaptchaConfig);
authRoutes.get('/verify-email', verifyClientEmailToken);
authRoutes.get('/unsubscribe-marketing', unsubscribeMarketingByToken);
authRoutes.post('/register', welcomeEmailRateLimiter, validate({ body: registerSchema }), registerClient);
authRoutes.post('/login', authLoginRateLimiter, validate({ body: loginSchema }), loginClient);
authRoutes.post(
  '/resend-verification',
  verifySession,
  resendVerificationRateLimiter,
  resendVerificationEmail
);

authRoutes.post(
  '/admin-login',
  authLoginRateLimiter,
  validate({ body: adminLoginSchema }),
  adminCorporateLogin
);
authRoutes.post(
  '/admin/login',
  authLoginRateLimiter,
  validate({ body: adminLoginSchema }),
  adminCorporateLogin
);

authRoutes.post(
  '/admin/forgot-password',
  forgotPasswordRateLimiter,
  validate({ body: forgotPasswordSchema }),
  forgotAdminPassword
);
authRoutes.post(
  '/admin-forgot-password',
  forgotPasswordRateLimiter,
  validate({ body: forgotPasswordSchema }),
  forgotAdminPassword
);

authRoutes.post(
  '/admin/reset-password',
  resetPasswordRateLimiter,
  validate({ body: resetPasswordSchema }),
  resetAdminPassword
);
authRoutes.post(
  '/admin-reset-password',
  resetPasswordRateLimiter,
  validate({ body: resetPasswordSchema }),
  resetAdminPassword
);

authRoutes.post(
  '/change-password',
  verifySession,
  requireOperational,
  changePasswordRateLimiter,
  validate({ body: changePasswordSchema }),
  changeAdminPasswordHandler
);

authRoutes.get('/me', optionalSession, getCurrentSession);
authRoutes.post('/logout', logout);
