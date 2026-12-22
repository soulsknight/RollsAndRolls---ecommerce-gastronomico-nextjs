import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { runWithTenantContext, type TenantPrismaClient } from '../../config/tenantPrisma';
import { AppError } from '../../shared/errors/AppError';
import { USER_PUBLIC_SELECT } from '../../shared/security/userSelect';
import { extractRequestHostname, isLoopbackHost } from '../tenants/resolveTenant';
import { isInternalRole, normalizeRole } from './rbac';
import {
  ACCOUNT_LOCKOUT_MINUTES,
  BCRYPT_ROUNDS,
  CLIENT_TURNSTILE_THRESHOLD,
  OAUTH_STATE_COOKIE,
  assignWelcomeCoupon,
  changeAdminPassword,
  confirmAdminPasswordReset,
  isAccountLocked,
  recordFailedLoginAttempt,
  recordLockedLoginAttempt,
  requestAdminPasswordReset,
  resetLoginFailureState,
  resolveGoogleOAuthIdentity,
  resolveTenantDefaultOrigin,
  signOAuthState,
  upsertGoogleOAuthUserForTenant,
  validateTenantReturnOrigin,
  verifyOAuthState
} from './auth.service';
import { COOKIE_NAME, clearSessionCookie, getCookieOptions, signSessionToken } from './verifySession';

const { prisma, basePrisma, logAuditAction } = require('../../config/db') as {
  prisma: TenantPrismaClient;
  basePrisma: PrismaClient;
  logAuditAction: (params: {
    tenantId?: string | null;
    userId: string;
    branchId?: string | null;
    action: string;
    details: string;
  }) => Promise<void>;
};
const { getGoogleOAuthClient, isGoogleOAuthConfigured } = require('../../config/googleAuth') as {
  getGoogleOAuthClient: () => {
    generateAuthUrl: (opts: {
      access_type: string;
      scope: string[];
      prompt: string;
      state: string;
    }) => string;
  };
  isGoogleOAuthConfigured: () => boolean;
};
const { resolveFrontendBaseUrl } = require('../../config/urlUtils') as {
  resolveFrontendBaseUrl: (req: Request) => string;
};
const {
  validateAndNormalizeEmail,
  sanitizeTextField,
  createEmailVerificationToken,
  consumeEmailVerificationToken,
  verifyMarketingUnsubscribeToken
} = require('../../config/emailSecurity') as {
  validateAndNormalizeEmail: (raw: string) => { valid: boolean; email: string; reason?: string };
  sanitizeTextField: (val: unknown, maxLen?: number) => string;
  createEmailVerificationToken: (
    userId: string,
    ttlMinutes?: number
  ) => Promise<{ rawToken: string; expiresAt: Date; ttlMinutes: number }>;
  consumeEmailVerificationToken: (
    rawToken: string
  ) => Promise<{ ok: boolean; reason?: string; userId?: string }>;
  verifyMarketingUnsubscribeToken: (rawToken: string) => {
    ok: boolean;
    reason?: string;
    userId?: string;
    email?: string;
  };
};
const { getPublicTurnstileConfig, verifyTurnstileToken } = require('../../config/turnstile') as {
  getPublicTurnstileConfig: () => { enabled: boolean; siteKey: string };
  verifyTurnstileToken: (
    token: unknown,
    remoteIp?: string
  ) => Promise<{ ok: boolean; bypassedInDev?: boolean; error?: string; errorCodes?: string[] }>;
};
const { sendWelcomeEmail } = require('../../config/mailer') as {
  sendWelcomeEmail: (
    user: Record<string, unknown>,
    options: Record<string, unknown>
  ) => Promise<{
    emailSent: boolean;
    simulated: boolean;
    mode?: string;
    error?: string | null;
  }>;
};
const { PUBLIC_BRANCH_SELECT } = require('../../config/branchSelect') as {
  PUBLIC_BRANCH_SELECT: Record<string, boolean>;
};

function getTenantDb(req: Request): TenantPrismaClient {
  return req.prisma ?? prisma;
}

function resolveBackendBaseUrl(req: Request): string {
  const envUrl = String(process.env.BACKEND_URL || '')
    .trim()
    .replace(/\/$/, '');
  if (envUrl && !envUrl.includes('tudominio.cl')) {
    return envUrl;
  }
  const host = req.get('host');
  if (host) {
    return `${req.protocol || 'http'}://${host}`.replace(/\/$/, '');
  }
  return `http://localhost:${process.env.PORT || 3000}`;
}

function getOAuthStateCookieOptions() {
  const opts = getCookieOptions();
  return {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    maxAge: 10 * 60 * 1000,
    path: '/'
  };
}

function clearOAuthStateCookie(res: Response): void {
  const opts = getOAuthStateCookieOptions();
  res.clearCookie(OAUTH_STATE_COOKIE, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: '/'
  });
}

function extractTurnstileToken(body: Record<string, unknown>): string {
  return String(body.turnstileToken || body['cf-turnstile-response'] || '').trim();
}

async function resolveOriginForGoogleRedirect(req: Request): Promise<string | null> {
  const tenantId = req.tenant?.id;
  if (!tenantId) return null;

  const queryReturnOrigin = typeof req.query.returnOrigin === 'string' ? req.query.returnOrigin.trim() : '';
  if (queryReturnOrigin) {
    return validateTenantReturnOrigin(basePrisma, tenantId, queryReturnOrigin);
  }

  const headerCandidates = [req.headers.origin, req.headers.referer].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  for (const candidate of headerCandidates) {
    const valid = await validateTenantReturnOrigin(basePrisma, tenantId, candidate);
    if (valid) return valid;
  }

  return resolveTenantDefaultOrigin(basePrisma, tenantId, req);
}

// GET /api/auth/google (Exclusivo para Clientes, multi-tenant)
export async function googleLoginRedirect(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.tenant) {
      throw AppError.notFound('Tenant no resuelto para iniciar OAuth.', 'TENANT_NOT_FOUND');
    }

    const returnOrigin = await resolveOriginForGoogleRedirect(req);
    if (!returnOrigin) {
      res.status(400).json({
        error: 'El origen de retorno no está autorizado para este tenant.',
        code: 'INVALID_RETURN_ORIGIN'
      });
      return;
    }

    if (!isGoogleOAuthConfigured()) {
      res.redirect(`${returnOrigin}/perfil.html?oauth=unconfigured`);
      return;
    }

    const nonce = crypto.randomBytes(24).toString('hex');
    const stateToken = signOAuthState({
      nonce,
      tenantId: req.tenant.id,
      tenantSlug: req.tenant.slug,
      returnOrigin
    });

    res.cookie(OAUTH_STATE_COOKIE, nonce, getOAuthStateCookieOptions());

    const client = getGoogleOAuthClient();
    const authorizeUrl = client.generateAuthUrl({
      access_type: 'offline',
      scope: [
        'https://www.googleapis.com/auth/userinfo.profile',
        'https://www.googleapis.com/auth/userinfo.email'
      ],
      prompt: 'select_account',
      state: stateToken
    });

    res.redirect(authorizeUrl);
  } catch (err) {
    next(err);
  }
}

async function resolveFallbackErrorOriginFromHost(req: Request): Promise<string | null> {
  const reqHost = extractRequestHostname(req);
  if (!reqHost || isLoopbackHost(reqHost)) return null;
  const domainRecord = await basePrisma.tenantDomain.findUnique({
    where: { domain: reqHost },
    select: { domain: true }
  });
  if (!domainRecord) return null;
  const proto = process.env.NODE_ENV === 'production' ? 'https' : req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${domainRecord.domain}`;
}

// GET /api/auth/google/callback
export async function googleLoginCallback(req: Request, res: Response): Promise<void> {
  const { code, state, error: oauthError } = req.query as Record<string, string | undefined>;
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const storedNonce = cookies?.[OAUTH_STATE_COOKIE];

  clearOAuthStateCookie(res);

  const decodedState = state ? verifyOAuthState(String(state), storedNonce) : null;
  if (!decodedState) {
    const fallbackOrigin = await resolveFallbackErrorOriginFromHost(req).catch(() => null);
    if (fallbackOrigin) {
      res.redirect(`${fallbackOrigin}/perfil.html?error=oauth_state_invalid`);
      return;
    }
    res.status(400).json({
      error: 'Estado OAuth inválido o expirado.',
      code: 'OAUTH_STATE_INVALID'
    });
    return;
  }

  let validatedReturnOrigin = '';
  try {
    const reqHost = extractRequestHostname(req);
    if (reqHost && !isLoopbackHost(reqHost)) {
      const hostDomain = await basePrisma.tenantDomain.findUnique({
        where: { domain: reqHost },
        select: { tenantId: true }
      });
      if (hostDomain && hostDomain.tenantId !== decodedState.tenantId) {
        res.status(403).json({
          error: 'El dominio actual no coincide con el tenant de origen de OAuth.',
          code: 'OAUTH_TENANT_MISMATCH'
        });
        return;
      }
    }

    const tenant = await basePrisma.tenant.findUnique({
      where: { id: decodedState.tenantId },
      select: { id: true, slug: true, status: true }
    });
    if (!tenant || tenant.status === 'SUSPENDED') {
      res.status(403).json({
        error: 'Tenant inexistente o suspendido.',
        code: 'TENANT_SUSPENDED'
      });
      return;
    }

    const verifiedOrigin = await validateTenantReturnOrigin(basePrisma, tenant.id, decodedState.returnOrigin);
    if (!verifiedOrigin) {
      res.status(403).json({
        error: 'El origen de retorno OAuth no está registrado en TenantDomain.',
        code: 'INVALID_RETURN_ORIGIN'
      });
      return;
    }
    validatedReturnOrigin = verifiedOrigin;

    if (oauthError) {
      res.redirect(`${validatedReturnOrigin}/perfil.html?error=oauth_cancelled`);
      return;
    }
    if (!code) {
      res.redirect(`${validatedReturnOrigin}/perfil.html?error=missing_code`);
      return;
    }

    const identity = await resolveGoogleOAuthIdentity(String(code));
    if (!identity.emailVerified) {
      res.redirect(`${validatedReturnOrigin}/perfil.html?error=oauth_email_unverified`);
      return;
    }

    const result = await runWithTenantContext({ tenantId: tenant.id, tenantSlug: tenant.slug }, () =>
      upsertGoogleOAuthUserForTenant({
        baseClient: basePrisma,
        tenantId: tenant.id,
        identity,
        returnOrigin: validatedReturnOrigin
      })
    );

    if (result.suspended || !result.user) {
      res.redirect(`${validatedReturnOrigin}/perfil.html?error=account_suspended`);
      return;
    }

    const jwtToken = signSessionToken(result.user);
    res.cookie(COOKIE_NAME, jwtToken, getCookieOptions());
    res.redirect(`${validatedReturnOrigin}/perfil.html?login=success`);
  } catch (err) {
    console.error('Error en Google OAuth Callback:', (err as Error).message);
    if (validatedReturnOrigin) {
      res.redirect(`${validatedReturnOrigin}/perfil.html?error=oauth_failed`);
      return;
    }
    res.status(500).json({ error: 'Error procesando autenticación Google OAuth.' });
  }
}

// GET /api/auth/dev-login?mode=new|complete (Exclusivo desarrollo local para QA)
export async function devClientLogin(req: Request, res: Response): Promise<void> {
  if (process.env.NODE_ENV !== 'development') {
    res.status(404).json({ error: 'Endpoint no disponible en este entorno.' });
    return;
  }

  try {
    const db = getTenantDb(req);
    const tenantId = req.tenantId || req.tenant?.id || '';
    const mode = String(req.query.mode || 'complete')
      .toLowerCase()
      .trim();
    const isNewMode = mode === 'new';
    const frontendUrl = resolveFrontendBaseUrl(req);

    const email = isNewMode ? 'dev.new@sushi1010.local' : 'dev.complete@sushi1010.local';
    const firstName = isNewMode ? 'Cliente' : 'Valentina';
    const lastName = isNewMode ? 'Nuevo QA' : 'Soto QA';
    const phone = isNewMode ? null : '+56 9 8765 4321';
    const gender = isNewMode ? null : 'Femenino';

    const user = await db.user.upsert({
      where: { tenantId_email: { tenantId, email } },
      update: {
        firstName,
        lastName,
        phone,
        gender,
        role: 'CLIENT',
        isActive: true
      },
      create: {
        tenantId,
        email,
        firstName,
        lastName,
        phone,
        gender,
        role: 'CLIENT',
        isActive: true,
        tokenVersion: 0
      },
      select: { ...USER_PUBLIC_SELECT, tokenVersion: true }
    });

    if (isNewMode) {
      await db.address.deleteMany({ where: { userId: user.id } });
    } else {
      const existingAddresses = await db.address.findMany({ where: { userId: user.id } });
      if (existingAddresses.length === 0) {
        await db.address.create({
          data: {
            tenantId,
            userId: user.id,
            label: 'Casa',
            streetAndNumber: 'San Martín 120, Rancagua',
            apartmentOrFloor: 'Depto 302',
            deliveryNotes: 'Conserjería',
            lat: -34.1708,
            lng: -70.7444,
            isDefault: true
          }
        });
      }
    }

    await assignWelcomeCoupon(db, user.id);

    const jwtToken = signSessionToken(user);
    res.cookie(COOKIE_NAME, jwtToken, getCookieOptions());
    res.redirect(`${frontendUrl}/perfil.html`);
  } catch (err) {
    console.error('Error en devClientLogin:', (err as Error).message);
    res.status(500).json({ error: 'Error procesando dev-login.' });
  }
}

// POST /api/auth/admin-login y /api/auth/admin/login (Turnstile obligatorio + lockout persistente)
export async function adminCorporateLogin(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const cleanEmail = String(body.email || '')
      .toLowerCase()
      .trim();
    const rawPass = String(body.password || '');

    const captchaCheck = await verifyTurnstileToken(extractTurnstileToken(body), req.ip || '');
    if (!captchaCheck.ok) {
      res.status(400).json({
        error: captchaCheck.error || 'No se pudo validar la verificación de seguridad anti-bot.',
        code: 'CAPTCHA_FAILED',
        requiresCaptcha: true
      });
      return;
    }

    if (!cleanEmail || !rawPass) {
      res.status(400).json({ error: 'Ingresa tu correo corporativo y contraseña.' });
      return;
    }

    const db = getTenantDb(req);
    const user = await db.user.findFirst({
      where: { email: cleanEmail },
      select: {
        id: true,
        tenantId: true,
        email: true,
        firstName: true,
        lastName: true,
        passwordHash: true,
        role: true,
        branchId: true,
        isActive: true,
        deletedAt: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        tokenVersion: true,
        mustChangePassword: true,
        branch: { select: PUBLIC_BRANCH_SELECT }
      }
    });

    if (!user || !isInternalRole(user.role)) {
      res.status(401).json({
        error: 'Credenciales corporativas inválidas o sin permisos de administración.',
        code: 'INVALID_CREDENTIALS'
      });
      return;
    }

    if (user.isActive === false || user.deletedAt !== null) {
      res.status(403).json({
        error: 'Esta cuenta corporativa se encuentra suspendida o inactiva.',
        code: 'ACCOUNT_INACTIVE'
      });
      return;
    }

    const lockStatus = isAccountLocked(user);
    if (lockStatus.locked) {
      await recordLockedLoginAttempt(db, user, req.ip || '');
      res.setHeader('Retry-After', String(lockStatus.retryAfterSeconds));
      res.status(423).json({
        error:
          'Cuenta bloqueada temporalmente por múltiples intentos fallidos. Intenta más tarde o restablece tu contraseña.',
        code: 'ACCOUNT_LOCKED',
        lockedUntil: lockStatus.lockedUntil,
        retryAfterSeconds: lockStatus.retryAfterSeconds
      });
      return;
    }

    if (!user.passwordHash) {
      res.status(401).json({
        error: 'Esta cuenta no tiene contraseña asignada. Solicita un restablecimiento al administrador.',
        code: 'INVALID_CREDENTIALS'
      });
      return;
    }

    const isValid = await bcrypt.compare(rawPass, user.passwordHash);
    if (!isValid) {
      const failure = await recordFailedLoginAttempt(db, user, {
        ip: req.ip || '',
        context: 'admin-login'
      });

      if (failure.locked) {
        const retrySecs = ACCOUNT_LOCKOUT_MINUTES * 60;
        res.setHeader('Retry-After', String(retrySecs));
        res.status(423).json({
          error: 'Demasiados intentos fallidos. Tu cuenta ha sido bloqueada temporalmente por seguridad.',
          code: 'ACCOUNT_LOCKED',
          lockedUntil: failure.lockedUntil,
          retryAfterSeconds: retrySecs
        });
        return;
      }

      res.status(401).json({
        error: 'Correo corporativo o contraseña incorrectos.',
        code: 'INVALID_CREDENTIALS'
      });
      return;
    }

    await resetLoginFailureState(db, user);

    const normalizedRole = normalizeRole(user.role);
    const jwtToken = signSessionToken({
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: normalizedRole,
      branchId: user.branchId,
      tokenVersion: user.tokenVersion
    });
    res.cookie(COOKIE_NAME, jwtToken, getCookieOptions());

    const branchObj = user.branch as { name?: string | null; commune?: string | null } | null;
    const tenantName = req.tenant?.name || 'Panel Corporativo';
    const roleLabel =
      normalizedRole === 'PLATFORM_ADMIN'
        ? 'Platform Admin'
        : normalizedRole === 'TENANT_ADMIN'
          ? 'Administrador Global'
          : branchObj?.commune || 'Sucursal';

    res.json({
      message: `Bienvenido al Panel de ${tenantName} (${roleLabel})`,
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName || '',
        role: normalizedRole,
        branchId: user.branchId || null,
        branchName: branchObj?.name || null,
        branchCommune: branchObj?.commune || null,
        mustChangePassword: user.mustChangePassword === true
      }
    });
  } catch (err) {
    console.error('Error en adminCorporateLogin:', (err as Error).message);
    res.status(500).json({ error: 'Error interno al procesar inicio de sesión corporativo.' });
  }
}

// GET /api/auth/me
export async function getCurrentSession(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.json({
      authenticated: false,
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      user: null
    });
    return;
  }

  try {
    const db = getTenantDb(req);
    const fullUser = await db.user.findUnique({
      where: { id: req.user.id },
      select: {
        ...USER_PUBLIC_SELECT,
        addresses: { orderBy: { isDefault: 'desc' } },
        branch: { select: PUBLIC_BRANCH_SELECT }
      }
    });

    if (!fullUser || fullUser.isActive === false || fullUser.deletedAt !== null) {
      res.json({
        authenticated: false,
        googleOAuthConfigured: isGoogleOAuthConfigured(),
        user: null
      });
      return;
    }

    const addresses = fullUser.addresses || [];
    const normalizedRole = normalizeRole(fullUser.role);
    const needsOnboarding = normalizedRole === 'CLIENT' && (!fullUser.phone || addresses.length === 0);

    res.json({
      authenticated: true,
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      needsOnboarding,
      user: {
        id: fullUser.id,
        tenantId: fullUser.tenantId,
        email: fullUser.email,
        emailVerified: Boolean(fullUser.emailVerified),
        firstName: fullUser.firstName,
        lastName: fullUser.lastName || '',
        phone: fullUser.phone || '',
        rut: fullUser.rut || '',
        gender: fullUser.gender || '',
        birthDate: fullUser.birthDate,
        marketingOptIn: Boolean(fullUser.marketingOptIn),
        marketingOptInAt: fullUser.marketingOptInAt || null,
        marketingOptOutAt: fullUser.marketingOptOutAt || null,
        role: normalizedRole,
        mustChangePassword: fullUser.mustChangePassword === true,
        branchId: fullUser.branchId || null,
        branch: fullUser.branch || null,
        addresses
      }
    });
  } catch (err) {
    console.error('Error en getCurrentSession:', (err as Error).message);
    res.status(500).json({ error: 'Error obteniendo sesión del usuario.' });
  }
}

// GET /api/auth/captcha-config
export function getCaptchaConfig(_req: Request, res: Response): void {
  res.json(getPublicTurnstileConfig());
}

// POST /api/auth/register
export async function registerClient(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const captchaCheck = await verifyTurnstileToken(extractTurnstileToken(body), req.ip || '');
    if (!captchaCheck.ok) {
      res.status(400).json({
        error: captchaCheck.error || 'No se pudo validar la verificación de seguridad anti-bot.'
      });
      return;
    }

    const emailCheck = validateAndNormalizeEmail(String(body.email || ''));
    if (!emailCheck.valid) {
      res.status(400).json({ error: emailCheck.reason || 'Correo electrónico inválido.' });
      return;
    }
    const cleanEmail = emailCheck.email;

    const cleanFirstName = sanitizeTextField(body.firstName, 60);
    const cleanLastName = sanitizeTextField(body.lastName, 60);
    if (cleanFirstName.length < 2) {
      res.status(400).json({ error: 'Ingresa tu nombre (mínimo 2 caracteres).' });
      return;
    }

    const rawPass = String(body.password || '');
    if (rawPass.length < 8 || rawPass.length > 100) {
      res.status(400).json({
        error: 'La contraseña debe tener entre 8 y 100 caracteres.'
      });
      return;
    }

    const db = getTenantDb(req);
    const tenantId = req.tenantId || req.tenant?.id || '';
    const existing = await db.user.findFirst({
      where: { email: cleanEmail },
      select: { id: true }
    });

    if (existing) {
      res.status(409).json({
        error: 'Ya existe una cuenta registrada con ese correo electrónico. Inicia sesión para continuar.'
      });
      return;
    }

    const passwordHash = await bcrypt.hash(rawPass, BCRYPT_ROUNDS);
    const optInGranted = body.marketingOptIn === true;
    const optInNow = optInGranted ? new Date() : null;

    const user = await db.user.create({
      data: {
        tenantId,
        email: cleanEmail,
        passwordHash,
        firstName: cleanFirstName,
        lastName: cleanLastName,
        emailVerified: false,
        marketingOptIn: optInGranted,
        marketingOptInAt: optInNow,
        privacyConsentVersion: optInGranted ? '2026-CL-21719' : null,
        role: 'CLIENT',
        isActive: true,
        tokenVersion: 0
      },
      select: { ...USER_PUBLIC_SELECT, tokenVersion: true }
    });

    await assignWelcomeCoupon(db, user.id);

    const ttlMinutes = 30;
    const { rawToken } = await createEmailVerificationToken(user.id, ttlMinutes);
    const frontendUrl = resolveFrontendBaseUrl(req);
    const backendUrl = resolveBackendBaseUrl(req);
    const verificationUrl = `${backendUrl}/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`;

    const emailRes = await sendWelcomeEmail(user, {
      baseUrl: frontendUrl,
      verificationUrl,
      ttlMinutes,
      isEmailVerified: false
    });

    const jwtToken = signSessionToken(user);
    res.cookie(COOKIE_NAME, jwtToken, getCookieOptions());

    res.status(201).json({
      message: emailRes.emailSent
        ? 'Cuenta creada con éxito. Te enviamos un correo de bienvenida con tu enlace de verificación.'
        : 'Cuenta creada con éxito. Configura un proveedor SMTP/Resend para recibir tu correo de bienvenida.',
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName || '',
        emailVerified: false,
        marketingOptIn: Boolean(user.marketingOptIn),
        role: normalizeRole(user.role)
      },
      emailSent: Boolean(emailRes.emailSent),
      emailSimulated: Boolean(emailRes.simulated),
      emailMode: emailRes.mode || 'none',
      emailError: emailRes.error || null
    });
  } catch (err) {
    console.error('Error en registerClient:', (err as Error).message);
    res.status(500).json({ error: 'No se pudo completar el registro de la cuenta.' });
  }
}

// POST /api/auth/login (Lockout persistente + Turnstile tras 2 intentos fallidos)
export async function loginClient(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const emailCheck = validateAndNormalizeEmail(String(body.email || ''));
    const rawPass = String(body.password || '');

    if (!emailCheck.valid || !rawPass) {
      res.status(400).json({ error: 'Ingresa un correo electrónico y contraseña válidos.' });
      return;
    }

    const db = getTenantDb(req);
    const user = await db.user.findFirst({
      where: { email: emailCheck.email },
      select: {
        id: true,
        tenantId: true,
        branchId: true,
        email: true,
        firstName: true,
        lastName: true,
        passwordHash: true,
        emailVerified: true,
        role: true,
        isActive: true,
        deletedAt: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        tokenVersion: true
      }
    });

    if (user && (user.isActive === false || user.deletedAt !== null)) {
      res.status(403).json({
        error: 'Esta cuenta se encuentra desactivada.',
        code: 'ACCOUNT_INACTIVE'
      });
      return;
    }

    if (user) {
      const lockStatus = isAccountLocked(user);
      if (lockStatus.locked) {
        await recordLockedLoginAttempt(db, user, req.ip || '');
        res.setHeader('Retry-After', String(lockStatus.retryAfterSeconds));
        res.status(423).json({
          error: 'Cuenta bloqueada temporalmente por múltiples intentos fallidos. Intenta más tarde.',
          code: 'ACCOUNT_LOCKED',
          lockedUntil: lockStatus.lockedUntil,
          retryAfterSeconds: lockStatus.retryAfterSeconds
        });
        return;
      }

      const lockExpired = Boolean(user.lockedUntil && new Date(user.lockedUntil) <= new Date());
      const activeFailures = lockExpired ? 0 : Number(user.failedLoginAttempts || 0);
      if (activeFailures >= CLIENT_TURNSTILE_THRESHOLD) {
        const captchaCheck = await verifyTurnstileToken(extractTurnstileToken(body), req.ip || '');
        if (!captchaCheck.ok) {
          res.status(400).json({
            error: captchaCheck.error || 'Completa la verificación de seguridad anti-bot antes de continuar.',
            code: 'CAPTCHA_REQUIRED',
            requiresCaptcha: true
          });
          return;
        }
      }
    }

    if (!user || !user.passwordHash) {
      res.status(401).json({
        error: 'Credenciales inválidas o cuenta asociada únicamente a Google OAuth.',
        code: 'INVALID_CREDENTIALS'
      });
      return;
    }

    const validPassword = await bcrypt.compare(rawPass, user.passwordHash);
    if (!validPassword) {
      const failure = await recordFailedLoginAttempt(db, user, {
        ip: req.ip || '',
        context: 'client-login'
      });

      if (failure.locked) {
        const retrySecs = ACCOUNT_LOCKOUT_MINUTES * 60;
        res.setHeader('Retry-After', String(retrySecs));
        res.status(423).json({
          error: 'Demasiados intentos fallidos. Tu cuenta ha sido bloqueada temporalmente por seguridad.',
          code: 'ACCOUNT_LOCKED',
          lockedUntil: failure.lockedUntil,
          retryAfterSeconds: retrySecs
        });
        return;
      }

      res.status(401).json({
        error: 'Correo electrónico o contraseña incorrectos.',
        code: 'INVALID_CREDENTIALS',
        requiresCaptcha: failure.requiresCaptcha
      });
      return;
    }

    await resetLoginFailureState(db, user);

    const jwtToken = signSessionToken({
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      branchId: user.branchId,
      tokenVersion: user.tokenVersion
    });
    res.cookie(COOKIE_NAME, jwtToken, getCookieOptions());

    res.json({
      message: `Bienvenido de vuelta, ${user.firstName}.`,
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName || '',
        emailVerified: Boolean(user.emailVerified),
        role: normalizeRole(user.role)
      }
    });
  } catch (err) {
    console.error('Error en loginClient:', (err as Error).message);
    res.status(500).json({ error: 'Error al iniciar sesión.' });
  }
}

// POST /api/auth/admin/forgot-password (Turnstile obligatorio + rate limit estricto + 15 min)
export async function forgotAdminPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const captchaCheck = await verifyTurnstileToken(extractTurnstileToken(body), req.ip || '');
    if (!captchaCheck.ok) {
      res.status(400).json({
        error: captchaCheck.error || 'No se pudo validar la verificación de seguridad anti-bot.',
        code: 'CAPTCHA_FAILED',
        requiresCaptcha: true
      });
      return;
    }

    const emailCheck = validateAndNormalizeEmail(String(body.email || ''));
    if (!emailCheck.valid) {
      res.status(400).json({
        error: emailCheck.reason || 'Correo electrónico inválido.',
        code: 'INVALID_EMAIL'
      });
      return;
    }

    if (!req.tenant) {
      throw AppError.notFound('Tenant no encontrado.', 'TENANT_NOT_FOUND');
    }

    const headerOrigin =
      typeof req.headers.origin === 'string'
        ? await validateTenantReturnOrigin(basePrisma, req.tenant.id, req.headers.origin)
        : null;
    const resetBaseUrl = headerOrigin || (await resolveTenantDefaultOrigin(basePrisma, req.tenant.id, req));

    await requestAdminPasswordReset({
      prismaClient: getTenantDb(req),
      tenant: req.tenant,
      email: emailCheck.email,
      resetBaseUrl,
      ip: req.ip || ''
    });

    res.json({
      message:
        'Si existe una cuenta corporativa activa asociada a ese correo, recibirás un enlace de recuperación válido por 15 minutos.'
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/admin/reset-password
export async function resetAdminPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { token, newPassword } = req.body as { token: string; newPassword: string };

    await confirmAdminPasswordReset({
      prismaClient: getTenantDb(req),
      rawToken: token,
      newPassword,
      ip: req.ip || ''
    });

    clearSessionCookie(res);
    res.json({
      message: 'Contraseña restablecida exitosamente. Todas las sesiones anteriores fueron invalidadas.',
      sessionRevoked: true
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/change-password y POST /api/admin/change-password
export async function changeAdminPasswordHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw AppError.unauthorized('Debes iniciar sesión para cambiar tu contraseña.');
    }

    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };

    await changeAdminPassword({
      prismaClient: getTenantDb(req),
      userId: req.user.id,
      currentPassword,
      newPassword,
      ip: req.ip || ''
    });

    clearSessionCookie(res);
    res.json({
      message:
        'Contraseña actualizada exitosamente. Todas las sesiones activas han sido cerradas; vuelve a iniciar sesión.',
      sessionRevoked: true
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/auth/verify-email?token=...
export async function verifyClientEmailToken(req: Request, res: Response): Promise<void> {
  const frontendUrl = resolveFrontendBaseUrl(req);
  const rawToken = String(req.query?.token || '');

  try {
    const result = await consumeEmailVerificationToken(rawToken);
    if (!result.ok) {
      const code = result.reason === 'expired' ? 'expired' : 'invalid';
      res.redirect(`${frontendUrl}/perfil.html?verified=${code}`);
      return;
    }
    res.redirect(`${frontendUrl}/perfil.html?verified=1`);
  } catch (err) {
    console.error('Error en verifyClientEmailToken:', (err as Error).message);
    res.redirect(`${frontendUrl}/perfil.html?verified=invalid`);
  }
}

// POST /api/auth/resend-verification
export async function resendVerificationEmail(req: Request, res: Response): Promise<void> {
  try {
    const db = getTenantDb(req);
    const userId = req.user?.id;
    const user = await db.user.findUnique({
      where: { id: userId },
      select: USER_PUBLIC_SELECT
    });

    if (!user) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }

    if (user.emailVerified) {
      res.json({
        message: 'Tu correo electrónico ya se encuentra verificado.',
        alreadyVerified: true,
        emailSent: false
      });
      return;
    }

    const ttlMinutes = 30;
    const { rawToken } = await createEmailVerificationToken(user.id, ttlMinutes);
    const frontendUrl = resolveFrontendBaseUrl(req);
    const backendUrl = resolveBackendBaseUrl(req);
    const verificationUrl = `${backendUrl}/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`;

    const emailRes = await sendWelcomeEmail(user, {
      baseUrl: frontendUrl,
      verificationUrl,
      ttlMinutes,
      isEmailVerified: false
    });

    res.json({
      message: emailRes.emailSent
        ? `Enviamos un nuevo enlace de verificación a ${user.email} (válido por 30 minutos).`
        : emailRes.error || 'No se pudo enviar el correo de verificación en este momento.',
      emailSent: Boolean(emailRes.emailSent),
      emailSimulated: Boolean(emailRes.simulated),
      emailMode: emailRes.mode || 'none',
      emailError: emailRes.error || null
    });
  } catch (err) {
    console.error('Error en resendVerificationEmail:', (err as Error).message);
    res.status(500).json({ error: 'No se pudo reenviar el correo de verificación.' });
  }
}

// GET /api/auth/unsubscribe-marketing?token=...
export async function unsubscribeMarketingByToken(req: Request, res: Response): Promise<void> {
  const frontendUrl = resolveFrontendBaseUrl(req);
  const rawToken = String(req.query?.token || '').trim();

  try {
    const verified = verifyMarketingUnsubscribeToken(rawToken);
    if (!verified.ok || !verified.userId) {
      res.redirect(`${frontendUrl}/perfil.html?unsubscribed=invalid`);
      return;
    }

    const db = getTenantDb(req);
    const now = new Date();
    const existing = await db.user.findUnique({
      where: { id: verified.userId },
      select: { id: true, isActive: true }
    });
    if (!existing || existing.isActive === false) {
      res.redirect(`${frontendUrl}/perfil.html?unsubscribed=invalid`);
      return;
    }

    await db.user.update({
      where: { id: existing.id },
      data: {
        marketingOptIn: false,
        marketingOptOutAt: now,
        privacyConsentVersion: '2026-CL-21719'
      }
    });

    await logAuditAction({
      tenantId: req.tenantId || req.tenant?.id || null,
      userId: verified.userId,
      branchId: null,
      action: 'REVOKE_MARKETING_CONSENT',
      details: 'Titular revocó comunicaciones de fidelización mediante enlace directo (Ley N° 21.719).'
    });

    res.redirect(`${frontendUrl}/perfil.html?unsubscribed=1`);
  } catch (err) {
    console.error('Error en unsubscribeMarketingByToken:', (err as Error).message);
    res.redirect(`${frontendUrl}/perfil.html?unsubscribed=invalid`);
  }
}

// POST /api/auth/logout
export function logout(_req: Request, res: Response): void {
  clearSessionCookie(res);
  res.json({ message: 'Sesión cerrada exitosamente.' });
}
