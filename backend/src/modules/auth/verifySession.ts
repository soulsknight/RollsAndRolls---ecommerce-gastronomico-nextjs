import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import type { AuthUser, CanonicalRole } from '../../shared/types';
import { normalizeRole } from './rbac';
import { getCookieDomain, isDedicated } from '../../config/deployment';

const { prisma, basePrisma } = require('../../config/db') as {
  prisma: PrismaClient | null;
  basePrisma: PrismaClient | null;
};
const { getJwtSecret } = require('../../config/jwtSecret') as {
  getJwtSecret: () => string;
};

export const COOKIE_NAME = 'sushi_session';
export { getJwtSecret };

export interface SessionCookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'none' | 'lax';
  maxAge: number;
  path: string;
  /** Solo si COOKIE_DOMAIN está definido (M8.2). Debe coincidir al emitir y al borrar. */
  domain?: string;
}

export interface SessionJwtPayload {
  id: string;
  tenantId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: CanonicalRole;
  branchId: string | null;
  tokenVersion: number;
}

interface LiveSessionUserRecord {
  id: string;
  tenantId: string;
  email: string;
  firstName: string;
  lastName: string | null;
  role: string;
  branchId: string | null;
  isActive: boolean;
  tokenVersion: number;
  mustChangePassword: boolean;
  deletedAt: Date | null;
}

const SESSION_USER_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  branchId: true,
  isActive: true,
  tokenVersion: true,
  mustChangePassword: true,
  deletedAt: true
} as const;

export function getCookieOptions(): SessionCookieOptions {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
    ...(getCookieDomain() ? { domain: getCookieDomain() } : {})
  };
}

export function clearSessionCookie(res: Response): void {
  try {
    const opts = getCookieOptions();
    res.clearCookie(COOKIE_NAME, {
      httpOnly: opts.httpOnly,
      secure: opts.secure,
      sameSite: opts.sameSite,
      path: '/',
      ...(opts.domain ? { domain: opts.domain } : {})
    });
  } catch {
    /* no-op */
  }
}

export function isPlatformRoute(req: Request): boolean {
  const reqPath = String(req.originalUrl || req.url || '').split('?')[0];
  return reqPath === '/api/platform' || reqPath.startsWith('/api/platform/');
}

export function signSessionToken(user: {
  id: string;
  tenantId: string;
  email: string;
  firstName: string;
  lastName?: string | null;
  role: string;
  branchId?: string | null;
  tokenVersion: number;
}): string {
  if (!user.tenantId) {
    throw new Error('signSessionToken requiere tenantId válido.');
  }
  if (typeof user.tokenVersion !== 'number' || !Number.isInteger(user.tokenVersion)) {
    throw new Error('signSessionToken requiere tokenVersion entero válido.');
  }

  const payload: SessionJwtPayload = {
    id: user.id,
    tenantId: user.tenantId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName || '',
    role: normalizeRole(user.role),
    branchId: user.branchId ?? null,
    tokenVersion: user.tokenVersion
  };

  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '7d'
  });
}

function parseVerifiedJwtClaims(token: string): SessionJwtPayload | null {
  const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  if (!decoded || typeof decoded !== 'object') {
    return null;
  }

  const candidate = decoded as Record<string, unknown>;
  if (
    typeof candidate.id !== 'string' ||
    !candidate.id ||
    typeof candidate.tenantId !== 'string' ||
    !candidate.tenantId ||
    typeof candidate.role !== 'string' ||
    typeof candidate.tokenVersion !== 'number' ||
    !Number.isInteger(candidate.tokenVersion)
  ) {
    return null;
  }

  return {
    id: candidate.id,
    tenantId: candidate.tenantId,
    email: typeof candidate.email === 'string' ? candidate.email : '',
    firstName: typeof candidate.firstName === 'string' ? candidate.firstName : '',
    lastName: typeof candidate.lastName === 'string' ? candidate.lastName : '',
    role: normalizeRole(candidate.role),
    branchId: typeof candidate.branchId === 'string' ? candidate.branchId : null,
    tokenVersion: candidate.tokenVersion
  };
}

async function findLiveUserForSession(
  req: Request,
  userId: string,
  platformScope: boolean
): Promise<LiveSessionUserRecord | null> {
  const client = platformScope ? basePrisma : (req.prisma ?? prisma);
  if (!client) {
    const dbErr = new Error('DB_UNAVAILABLE') as Error & { code?: string };
    dbErr.code = 'DB_UNAVAILABLE';
    throw dbErr;
  }

  try {
    return (await client.user.findUnique({
      where: { id: userId },
      select: SESSION_USER_SELECT
    })) as LiveSessionUserRecord | null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('verifySession: no se pudo consultar el estado del usuario en PostgreSQL:', msg);
    const dbErr = new Error('DB_UNAVAILABLE') as Error & { code?: string };
    dbErr.code = 'DB_UNAVAILABLE';
    throw dbErr;
  }
}

function toAuthUser(record: LiveSessionUserRecord): AuthUser {
  return {
    id: record.id,
    tenantId: record.tenantId,
    email: record.email,
    firstName: record.firstName,
    lastName: record.lastName || '',
    role: normalizeRole(record.role),
    branchId: record.branchId ?? null,
    tokenVersion: record.tokenVersion,
    mustChangePassword: record.mustChangePassword === true
  };
}

/**
 * M8.1: con contraseña temporal activa, la sesión solo puede cambiar la contraseña
 * (/me y logout no pasan por verifySession). Se decide con el dato vivo de la base, no con el JWT.
 */
const PASSWORD_CHANGE_ALLOWED_PATHS = new Set(['/api/auth/change-password', '/api/admin/change-password']);

function isPasswordChangeAllowedPath(req: Request): boolean {
  const reqPath = String(req.originalUrl || req.url || '')
    .split('?')[0]
    .replace(/\/+$/, '');
  return PASSWORD_CHANGE_ALLOWED_PATHS.has(reqPath);
}

type SessionResolution =
  | { ok: true; user: AuthUser }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      clearCookie: boolean;
      retryable?: boolean;
    };

async function resolveAuthenticatedSession(req: Request, token: string): Promise<SessionResolution> {
  let claims: SessionJwtPayload | null = null;
  try {
    claims = parseVerifiedJwtClaims(token);
  } catch {
    claims = null;
  }

  if (!claims) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      error: 'Sesión inválida o expirada.',
      clearCookie: false
    };
  }

  // M8.2: en modo dedicado no existe el rol PLATFORM_ADMIN; se rechaza en cualquier ruta.
  if (isDedicated() && claims.role === 'PLATFORM_ADMIN') {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'El rol PLATFORM_ADMIN no está disponible en una instalación dedicada.',
      clearCookie: false
    };
  }

  const platformScope = isPlatformRoute(req);
  if (platformScope) {
    if (claims.role !== 'PLATFORM_ADMIN') {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        error: 'Acceso exclusivo para PLATFORM_ADMIN.',
        clearCookie: false
      };
    }
  } else if (!req.tenant?.id || claims.tenantId !== req.tenant.id) {
    return {
      ok: false,
      status: 403,
      code: 'TENANT_TOKEN_MISMATCH',
      error: 'El token de sesión no corresponde a este tenant.',
      clearCookie: false
    };
  }

  let currentUser: LiveSessionUserRecord | null = null;
  try {
    currentUser = await findLiveUserForSession(req, claims.id, platformScope);
  } catch (err) {
    if ((err as { code?: string } | null)?.code === 'DB_UNAVAILABLE') {
      return {
        ok: false,
        status: 503,
        code: 'DB_UNAVAILABLE',
        error: 'Servicio temporalmente no disponible. Intenta nuevamente en unos segundos.',
        clearCookie: false,
        retryable: true
      };
    }
    throw err;
  }

  if (!currentUser || currentUser.isActive === false || currentUser.deletedAt !== null) {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_INACTIVE',
      error: 'Cuenta suspendida o inactiva.',
      clearCookie: true
    };
  }

  if (isDedicated() && normalizeRole(currentUser.role) === 'PLATFORM_ADMIN') {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'El rol PLATFORM_ADMIN no está disponible en una instalación dedicada.',
      clearCookie: false
    };
  }

  if (!platformScope && currentUser.tenantId !== req.tenant?.id) {
    return {
      ok: false,
      status: 403,
      code: 'TENANT_TOKEN_MISMATCH',
      error: 'El token de sesión no corresponde a este tenant.',
      clearCookie: false
    };
  }

  if (platformScope && normalizeRole(currentUser.role) !== 'PLATFORM_ADMIN') {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'Acceso exclusivo para PLATFORM_ADMIN.',
      clearCookie: false
    };
  }

  if (currentUser.tokenVersion !== claims.tokenVersion) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_REVOKED',
      error: 'La sesión fue revocada. Por favor inicia sesión nuevamente.',
      clearCookie: true
    };
  }

  return { ok: true, user: toAuthUser(currentUser) };
}

export async function verifySession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const token = cookies?.[COOKIE_NAME];

  if (!token) {
    res.status(401).json({
      error: 'No autenticado. Por favor inicia sesión.',
      code: 'UNAUTHORIZED',
      authenticated: false
    });
    return;
  }

  try {
    const resolved = await resolveAuthenticatedSession(req, token);
    if (!resolved.ok) {
      if (resolved.clearCookie) {
        clearSessionCookie(res);
      }
      res.status(resolved.status).json({
        error: resolved.error,
        code: resolved.code,
        authenticated: false,
        ...(resolved.retryable ? { retryable: true } : {})
      });
      return;
    }

    if (resolved.user.mustChangePassword && !isPasswordChangeAllowedPath(req)) {
      res.status(403).json({
        error: 'Debes cambiar tu contraseña temporal antes de continuar.',
        code: 'PASSWORD_CHANGE_REQUIRED',
        authenticated: true,
        mustChangePassword: true
      });
      return;
    }

    req.user = resolved.user;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const token = cookies?.[COOKIE_NAME];

  if (!token) {
    req.user = null;
    next();
    return;
  }

  try {
    const resolved = await resolveAuthenticatedSession(req, token);
    if (!resolved.ok) {
      if (resolved.clearCookie) {
        clearSessionCookie(res);
      }
      req.user = null;
      next();
      return;
    }

    // M8.1: con contraseña temporal pendiente la sesión no participa en rutas públicas (excepto /me).
    const isMeRoute = String(req.originalUrl || req.url || '').split('?')[0] === '/api/auth/me';
    req.user = resolved.user.mustChangePassword && !isMeRoute ? null : resolved.user;
    next();
  } catch {
    req.user = null;
    next();
  }
}
