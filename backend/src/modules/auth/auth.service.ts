import crypto from 'node:crypto';
import type { Request } from 'express';
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createTenantPrisma, type TenantPrismaClient } from '../../config/tenantPrisma';
import { AppError } from '../../shared/errors/AppError';
import { USER_PUBLIC_SELECT } from '../../shared/security/userSelect';
import type { CanonicalRole, ResolvedTenant } from '../../shared/types';
import { extractRequestHostname, isLoopbackHost, normalizeHostname } from '../tenants/resolveTenant';
import { isInternalRole, normalizeRole } from './rbac';
import { getJwtSecret } from './verifySession';

const { validateAndNormalizeEmail } = require('../../config/emailSecurity') as {
  validateAndNormalizeEmail: (raw: string) => { valid: boolean; email: string; reason?: string };
};
const { getGoogleOAuthClient } = require('../../config/googleAuth') as {
  getGoogleOAuthClient: () => {
    getToken: (code: string) => Promise<{ tokens: { id_token?: string | null } }>;
    setCredentials: (tokens: unknown) => void;
    verifyIdToken: (opts: { idToken: string; audience?: string }) => Promise<{
      getPayload: () =>
        | {
            sub?: string;
            email?: string;
            email_verified?: boolean;
            given_name?: string;
            name?: string;
            family_name?: string;
          }
        | undefined;
    }>;
  };
};
const { sendAdminPasswordResetEmail, sendWelcomeEmail } = require('../../config/mailer') as {
  sendAdminPasswordResetEmail: (
    user: { email: string; firstName: string },
    options: { tenantName: string; resetUrl: string; ttlMinutes: number; baseUrl: string }
  ) => Promise<{ emailSent: boolean; simulated: boolean; mode: string; error: string | null }>;
  sendWelcomeEmail: (
    user: Record<string, unknown>,
    options: Record<string, unknown>
  ) => Promise<{ emailSent: boolean; simulated: boolean; mode: string; error: string | null }>;
};

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const ACCOUNT_LOCKOUT_MINUTES = 15;
export const CLIENT_TURNSTILE_THRESHOLD = 2;
export const PASSWORD_RESET_TTL_MINUTES = 15;
export const BCRYPT_ROUNDS = 12;
export const OAUTH_STATE_COOKIE = 'sushi_oauth_state';

export type AuthDbClient = TenantPrismaClient;

export interface LockStatus {
  locked: boolean;
  retryAfterSeconds: number;
  lockedUntil: Date | null;
}

export interface FailedLoginResult {
  attempts: number;
  locked: boolean;
  lockedUntil: Date | null;
  requiresCaptcha: boolean;
}

export interface LockableUser {
  id: string;
  tenantId: string;
  branchId: string | null;
  email: string;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
}

export interface GoogleOAuthIdentity {
  googleId: string;
  email: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
}

export type GoogleOAuthIdentityResolver = (code: string) => Promise<GoogleOAuthIdentity>;

export interface PasswordResetDispatchNotice {
  userId: string;
  tenantId: string;
  email: string;
  rawToken: string;
  resetUrl: string;
  expiresAt: Date;
}

export type PasswordResetObserver = (notice: PasswordResetDispatchNotice) => void;

let customGoogleIdentityResolver: GoogleOAuthIdentityResolver | null = null;
let customPasswordResetObserver: PasswordResetObserver | null = null;

export function setGoogleOAuthIdentityResolverForTests(resolver: GoogleOAuthIdentityResolver | null): void {
  customGoogleIdentityResolver = resolver;
}

export function setPasswordResetObserverForTests(observer: PasswordResetObserver | null): void {
  customPasswordResetObserver = observer;
}

function hashTokenSha256(rawToken: string): string {
  return crypto
    .createHash('sha256')
    .update(String(rawToken || ''))
    .digest('hex');
}

export function isAccountLocked(
  user: { lockedUntil?: Date | string | null },
  now: Date = new Date()
): LockStatus {
  if (!user.lockedUntil) {
    return { locked: false, retryAfterSeconds: 0, lockedUntil: null };
  }

  const until = user.lockedUntil instanceof Date ? user.lockedUntil : new Date(user.lockedUntil);
  const diffMs = until.getTime() - now.getTime();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { locked: false, retryAfterSeconds: 0, lockedUntil: null };
  }

  return {
    locked: true,
    retryAfterSeconds: Math.max(1, Math.ceil(diffMs / 1000)),
    lockedUntil: until
  };
}

export async function recordLockedLoginAttempt(
  dbClient: AuthDbClient,
  user: Pick<LockableUser, 'id' | 'tenantId' | 'branchId' | 'email'>,
  ip = ''
): Promise<void> {
  try {
    await dbClient.auditLog.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        branchId: user.branchId ?? null,
        action: 'LOGIN_LOCKED_ATTEMPT',
        details: `Intento de acceso rechazado sobre cuenta bloqueada (${user.email}, ip=${ip || 'unknown'}).`
      }
    });
  } catch (err) {
    console.warn('No se pudo registrar LOGIN_LOCKED_ATTEMPT en AuditLog:', (err as Error).message);
  }
}

export async function recordFailedLoginAttempt(
  dbClient: AuthDbClient,
  user: LockableUser,
  { ip = '', context = 'login' }: { ip?: string; context?: string }
): Promise<FailedLoginResult> {
  const now = new Date();
  const lockExpired = Boolean(user.lockedUntil && new Date(user.lockedUntil) <= now);
  const previousAttempts = lockExpired ? 0 : Math.max(0, Number(user.failedLoginAttempts || 0));
  const nextAttempts = previousAttempts + 1;
  const locked = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
  const nextLockedUntil = locked ? new Date(now.getTime() + ACCOUNT_LOCKOUT_MINUTES * 60 * 1000) : null;

  await dbClient.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: nextAttempts,
        lockedUntil: nextLockedUntil
      }
    });

    await tx.auditLog.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        branchId: user.branchId ?? null,
        action: 'LOGIN_FAILED',
        details: `Intento fallido #${nextAttempts} en ${context} para ${user.email} (ip=${ip || 'unknown'}).`
      }
    });

    if (locked) {
      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          userId: user.id,
          branchId: user.branchId ?? null,
          action: 'ACCOUNT_LOCKED',
          details: `Cuenta ${user.email} bloqueada por ${ACCOUNT_LOCKOUT_MINUTES} minutos tras ${nextAttempts} intentos fallidos en ${context} (ip=${ip || 'unknown'}).`
        }
      });
    }
  });

  return {
    attempts: nextAttempts,
    locked,
    lockedUntil: nextLockedUntil,
    requiresCaptcha: nextAttempts >= CLIENT_TURNSTILE_THRESHOLD
  };
}

export async function resetLoginFailureState(
  dbClient: AuthDbClient,
  user: Pick<LockableUser, 'id' | 'failedLoginAttempts' | 'lockedUntil'>
): Promise<void> {
  if (Number(user.failedLoginAttempts || 0) === 0 && !user.lockedUntil) {
    return;
  }

  await dbClient.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null
    }
  });
}

export async function requestAdminPasswordReset(params: {
  prismaClient: AuthDbClient;
  tenant: ResolvedTenant;
  email: string;
  resetBaseUrl: string;
  ip?: string;
}): Promise<{ issued: boolean; expiresAt?: Date }> {
  const { prismaClient, tenant, email, resetBaseUrl, ip = '' } = params;
  const emailCheck = validateAndNormalizeEmail(email);
  if (!emailCheck.valid) {
    return { issued: false };
  }

  const user = await prismaClient.user.findFirst({
    where: { email: emailCheck.email },
    select: {
      id: true,
      tenantId: true,
      branchId: true,
      email: true,
      firstName: true,
      role: true,
      isActive: true,
      deletedAt: true
    }
  });

  if (!user || user.isActive === false || user.deletedAt !== null || !isInternalRole(user.role)) {
    return { issued: false };
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashTokenSha256(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

  await prismaClient.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { tenantId: tenant.id, userId: user.id, usedAt: null },
      data: { usedAt: now }
    });

    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tenantId: tenant.id,
        tokenHash,
        expiresAt
      }
    });

    await tx.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        branchId: user.branchId ?? null,
        action: 'PASSWORD_RESET_REQUESTED',
        details: `Solicitud de recuperación de contraseña corporativa para ${user.email} (ip=${ip || 'unknown'}).`
      }
    });
  });

  const cleanBaseUrl = resetBaseUrl.replace(/\/$/, '');
  const resetUrl = `${cleanBaseUrl}/admin-login.html?resetToken=${encodeURIComponent(rawToken)}`;

  if (customPasswordResetObserver) {
    customPasswordResetObserver({
      userId: user.id,
      tenantId: tenant.id,
      email: user.email,
      rawToken,
      resetUrl,
      expiresAt
    });
  }

  await sendAdminPasswordResetEmail(
    { email: user.email, firstName: user.firstName },
    {
      tenantName: tenant.name,
      resetUrl,
      ttlMinutes: PASSWORD_RESET_TTL_MINUTES,
      baseUrl: cleanBaseUrl
    }
  );

  return { issued: true, expiresAt };
}

export async function confirmAdminPasswordReset(params: {
  prismaClient: AuthDbClient;
  rawToken: string;
  newPassword: string;
  ip?: string;
}): Promise<{ userId: string; email: string }> {
  const cleanToken = String(params.rawToken || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(cleanToken)) {
    throw AppError.badRequest('El enlace o token de recuperación es inválido.', 'INVALID_RESET_TOKEN');
  }

  const tokenHash = hashTokenSha256(cleanToken.toLowerCase());
  const now = new Date();

  const record = await params.prismaClient.passwordResetToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          tenantId: true,
          branchId: true,
          email: true,
          role: true,
          isActive: true,
          deletedAt: true
        }
      }
    }
  });

  if (!record) {
    throw AppError.badRequest(
      'El enlace de recuperación es inválido o no corresponde a esta tienda.',
      'INVALID_RESET_TOKEN'
    );
  }
  if (record.usedAt) {
    throw AppError.badRequest('Este enlace de recuperación ya fue utilizado.', 'RESET_TOKEN_USED');
  }
  if (new Date(record.expiresAt) <= now) {
    throw AppError.badRequest(
      'El enlace de recuperación ha expirado. Solicita uno nuevo.',
      'RESET_TOKEN_EXPIRED'
    );
  }

  if (!record.user || record.user.isActive === false || record.user.deletedAt !== null) {
    throw AppError.forbidden('Cuenta suspendida o inactiva.', 'ACCOUNT_INACTIVE');
  }
  if (!isInternalRole(record.user.role)) {
    throw AppError.forbidden('Este flujo es exclusivo para cuentas corporativas.', 'FORBIDDEN');
  }

  const passwordHash = await bcrypt.hash(params.newPassword, BCRYPT_ROUNDS);

  await params.prismaClient.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: {
        id: record.id,
        usedAt: null,
        expiresAt: { gt: now }
      },
      data: { usedAt: now }
    });

    if (claimed.count !== 1) {
      throw AppError.badRequest('Este enlace de recuperación ya fue utilizado o expiró.', 'RESET_TOKEN_USED');
    }

    await tx.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: now }
    });

    await tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        tokenVersion: { increment: 1 },
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null
      }
    });

    await tx.auditLog.create({
      data: {
        tenantId: record.tenantId,
        userId: record.userId,
        branchId: record.user.branchId ?? null,
        action: 'PASSWORD_RESET_COMPLETED',
        details: `Contraseña corporativa restablecida por token temporal para ${record.user.email} (sesiones revocadas, ip=${params.ip || 'unknown'}).`
      }
    });
  });

  return { userId: record.userId, email: record.user.email };
}

export async function changeAdminPassword(params: {
  prismaClient: AuthDbClient;
  userId: string;
  currentPassword: string;
  newPassword: string;
  ip?: string;
}): Promise<{ tokenVersion: number }> {
  const { prismaClient, userId, currentPassword, newPassword, ip = '' } = params;

  const user = await prismaClient.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      tenantId: true,
      branchId: true,
      email: true,
      passwordHash: true,
      role: true,
      isActive: true,
      deletedAt: true,
      tokenVersion: true
    }
  });

  if (!user || user.isActive === false || user.deletedAt !== null) {
    throw AppError.forbidden('Cuenta suspendida o inactiva.', 'ACCOUNT_INACTIVE');
  }
  if (!isInternalRole(user.role)) {
    throw AppError.forbidden(
      'Solo cuentas administrativas u operativas pueden usar este flujo.',
      'FORBIDDEN'
    );
  }

  const currentValid = Boolean(
    user.passwordHash && (await bcrypt.compare(currentPassword, user.passwordHash))
  );
  if (!currentValid) {
    await prismaClient.auditLog
      .create({
        data: {
          tenantId: user.tenantId,
          userId: user.id,
          branchId: user.branchId ?? null,
          action: 'PASSWORD_CHANGE_FAILED',
          details: `Intento fallido de cambio de contraseña por clave actual inválida (${user.email}, ip=${ip || 'unknown'}).`
        }
      })
      .catch(() => {});

    throw AppError.unauthorized('La contraseña actual es incorrecta.', 'INVALID_CURRENT_PASSWORD');
  }

  if (currentPassword === newPassword) {
    throw AppError.badRequest(
      'La nueva contraseña debe ser diferente a la contraseña actual.',
      'SAME_PASSWORD'
    );
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const now = new Date();

  const updated = await prismaClient.$transaction(async (tx) => {
    const userUpdated = await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        tokenVersion: { increment: 1 },
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null
      },
      select: { id: true, tokenVersion: true }
    });

    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now }
    });

    await tx.auditLog.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        branchId: user.branchId ?? null,
        action: 'PASSWORD_CHANGED',
        details: `Contraseña cambiada desde panel admin para ${user.email}; todas las sesiones previas fueron invalidadas (tokenVersion=${userUpdated.tokenVersion}, ip=${ip || 'unknown'}).`
      }
    });

    return userUpdated;
  });

  return { tokenVersion: updated.tokenVersion };
}

/**
 * Valida que un origin de retorno pertenezca a un dominio registrado en TenantDomain para `tenantId`.
 */
export async function validateTenantReturnOrigin(
  baseClient: PrismaClient,
  tenantId: string,
  rawOrigin: string
): Promise<string | null> {
  const input = String(rawOrigin || '').trim();
  if (!input || input.includes('*')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd ? parsed.protocol !== 'https:' : !['http:', 'https:'].includes(parsed.protocol)) {
    return null;
  }

  const hostname = normalizeHostname(parsed.hostname);
  if (!hostname) {
    return null;
  }

  const domainRecord = await baseClient.tenantDomain.findFirst({
    where: {
      tenantId,
      domain: hostname
    },
    select: { id: true }
  });

  if (!domainRecord) {
    return null;
  }

  return parsed.origin;
}

export async function resolveTenantDefaultOrigin(
  baseClient: PrismaClient,
  tenantId: string,
  req: Request
): Promise<string> {
  const isProd = process.env.NODE_ENV === 'production';
  const reqHostRaw = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const reqHostName = extractRequestHostname(req);
  const reqPortMatch = reqHostRaw.match(/:(\d+)$/);
  const reqPort = reqPortMatch ? `:${reqPortMatch[1]}` : '';
  const proto = isProd ? 'https' : req.protocol === 'https' ? 'https' : 'http';

  const domainRecord = await baseClient.tenantDomain.findFirst({
    where: { tenantId },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    select: { domain: true }
  });

  if (!domainRecord) {
    throw AppError.badRequest(
      'El tenant no tiene dominios configurados para OAuth.',
      'TENANT_DOMAIN_NOT_CONFIGURED'
    );
  }

  const useReqPort =
    reqHostName && (reqHostName === domainRecord.domain || (isLoopbackHost(reqHostName) && reqPort))
      ? reqPort
      : '';

  return `${proto}://${domainRecord.domain}${useReqPort}`;
}

export interface SignedOAuthStatePayload {
  purpose: 'google_oauth_state';
  nonce: string;
  tenantId: string;
  tenantSlug: string;
  returnOrigin: string;
}

export function signOAuthState(params: {
  nonce: string;
  tenantId: string;
  tenantSlug: string;
  returnOrigin: string;
}): string {
  const payload: SignedOAuthStatePayload = {
    purpose: 'google_oauth_state',
    nonce: params.nonce,
    tenantId: params.tenantId,
    tenantSlug: params.tenantSlug,
    returnOrigin: params.returnOrigin
  };

  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '10m'
  });
}

export function verifyOAuthState(
  rawState: string,
  expectedNonce: string | undefined
): SignedOAuthStatePayload | null {
  if (!rawState || !expectedNonce) {
    return null;
  }

  try {
    const decoded = jwt.verify(rawState, getJwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || typeof decoded !== 'object') {
      return null;
    }

    const candidate = decoded as Record<string, unknown>;
    if (
      candidate.purpose !== 'google_oauth_state' ||
      typeof candidate.nonce !== 'string' ||
      candidate.nonce !== expectedNonce ||
      typeof candidate.tenantId !== 'string' ||
      !candidate.tenantId ||
      typeof candidate.tenantSlug !== 'string' ||
      typeof candidate.returnOrigin !== 'string' ||
      !candidate.returnOrigin
    ) {
      return null;
    }

    return {
      purpose: 'google_oauth_state',
      nonce: candidate.nonce,
      tenantId: candidate.tenantId,
      tenantSlug: candidate.tenantSlug,
      returnOrigin: candidate.returnOrigin
    };
  } catch {
    return null;
  }
}

export async function resolveGoogleOAuthIdentity(code: string): Promise<GoogleOAuthIdentity> {
  if (customGoogleIdentityResolver) {
    return customGoogleIdentityResolver(code);
  }

  const client = getGoogleOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  if (!tokens.id_token) {
    throw new Error('Google no devolvió id_token.');
  }

  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: process.env.GOOGLE_CLIENT_ID
  });

  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw new Error('Google devolvió un perfil incompleto.');
  }

  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase(),
    firstName: payload.given_name || payload.name || 'Cliente',
    lastName: payload.family_name || '',
    emailVerified: payload.email_verified !== false
  };
}

export async function assignWelcomeCoupon(prismaClient: AuthDbClient, userId: string): Promise<void> {
  if (!userId) return;
  const welcomeCoupon = await prismaClient.coupon.findFirst({ where: { code: 'BIENVENIDOSUSHI' } });
  if (welcomeCoupon) {
    await prismaClient.userCoupon
      .upsert({
        where: { userId_couponId: { userId, couponId: welcomeCoupon.id } },
        update: {},
        create: { userId, couponId: welcomeCoupon.id }
      })
      .catch(() => {});
  }
}

export async function upsertGoogleOAuthUserForTenant(params: {
  baseClient: PrismaClient;
  tenantId: string;
  identity: GoogleOAuthIdentity;
  returnOrigin: string;
}): Promise<{
  suspended: boolean;
  user: {
    id: string;
    tenantId: string;
    email: string;
    firstName: string;
    lastName: string | null;
    role: CanonicalRole;
    branchId: string | null;
    tokenVersion: number;
  } | null;
}> {
  const tenantDb = createTenantPrisma(params.baseClient, params.tenantId);

  let isNewlyRegistered = false;
  let user = await tenantDb.user.findFirst({
    where: {
      OR: [{ googleId: params.identity.googleId }, { email: params.identity.email }]
    },
    select: {
      ...USER_PUBLIC_SELECT,
      tokenVersion: true
    }
  });

  if (user && (user.isActive === false || user.deletedAt !== null)) {
    return { suspended: true, user: null };
  }

  if (!user) {
    isNewlyRegistered = true;
    user = await tenantDb.user.create({
      data: {
        tenantId: params.tenantId,
        googleId: params.identity.googleId,
        email: params.identity.email,
        firstName: params.identity.firstName,
        lastName: params.identity.lastName,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        role: 'CLIENT',
        tokenVersion: 0
      },
      select: {
        ...USER_PUBLIC_SELECT,
        tokenVersion: true
      }
    });

    await assignWelcomeCoupon(tenantDb, user.id);
  } else if (!user.googleId || !user.emailVerified) {
    user = await tenantDb.user.update({
      where: { id: user.id },
      data: {
        googleId: user.googleId || params.identity.googleId,
        emailVerified: true,
        emailVerifiedAt: user.emailVerifiedAt || new Date()
      },
      select: {
        ...USER_PUBLIC_SELECT,
        tokenVersion: true
      }
    });
  }

  if (isNewlyRegistered) {
    try {
      await sendWelcomeEmail(user, {
        baseUrl: params.returnOrigin,
        isEmailVerified: true
      });
    } catch (mailErr) {
      console.warn(
        '[EMAIL WARN] No se pudo enviar bienvenida tras Google OAuth:',
        (mailErr as Error).message
      );
    }
  }

  return {
    suspended: false,
    user: {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: normalizeRole(user.role),
      branchId: user.branchId ?? null,
      tokenVersion: user.tokenVersion
    }
  };
}
