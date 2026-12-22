import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient, Tenant } from '@prisma/client';
import { AppError } from '../../shared/errors/AppError';
import type { ResolvedTenant } from '../../shared/types';
import { createTenantPrisma, runWithTenantContext } from '../../config/tenantPrisma';
import {
  DEDICATED_ALLOWED_TENANT_STATUSES,
  getDefaultTenantSlug,
  isDedicated
} from '../../config/deployment';

const DEFAULT_CACHE_TTL_MS = 60_000;
const DEFAULT_MAX_CACHE_ENTRIES = 500;
const VALID_HOSTNAME_RE = /^[a-z0-9.-]+$/;
const VALID_SLUG_RE = /^[a-z0-9-]+$/;

interface CacheEntry {
  tenant: ResolvedTenant;
  expiresAt: number;
}

export interface ResolveTenantOptions {
  prisma?: PrismaClient;
  ttlMs?: number;
  maxCacheEntries?: number;
}

const tenantCache = new Map<string, CacheEntry>();

export function clearTenantCache(): void {
  tenantCache.clear();
}

function getHeaderSingleValue(headerVal: string | string[] | undefined): string {
  if (!headerVal) return '';
  const first = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  return String(first || '')
    .split(',')[0]
    .trim();
}

export function normalizeHostname(raw: string | undefined): string | null {
  const input = String(raw || '').trim();
  if (!input || input.includes('*') || input.includes('@')) {
    return null;
  }

  let candidate = input;
  if (/^https?:\/\//i.test(candidate)) {
    try {
      candidate = new URL(candidate).hostname;
    } catch {
      return null;
    }
  } else {
    candidate = candidate.split('/')[0] || '';
  }

  candidate = candidate.trim().toLowerCase();

  if (candidate.startsWith('[')) {
    const endBracket = candidate.indexOf(']');
    if (endBracket === -1) return null;
    const inner = candidate.slice(1, endBracket);
    return inner === '::1' ? '::1' : null;
  }

  if (candidate === '::1') {
    return '::1';
  }

  const colonIdx = candidate.indexOf(':');
  if (colonIdx !== -1) {
    candidate = candidate.slice(0, colonIdx);
  }

  candidate = candidate.replace(/\.+$/, '');
  if (!candidate || !VALID_HOSTNAME_RE.test(candidate)) {
    return null;
  }

  return candidate;
}

export function extractOriginHostname(originHeader: string | undefined): string | null {
  const raw = String(originHeader || '').trim();
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null;
    }
    return normalizeHostname(parsed.hostname);
  } catch {
    return null;
  }
}

export function extractRequestHostname(req: Request): string | null {
  const forwardedHost = getHeaderSingleValue(req.headers['x-forwarded-host']);
  const hostHeader = getHeaderSingleValue(req.headers.host);
  return normalizeHostname(forwardedHost || hostHeader);
}

export function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function toResolvedTenant(tenant: Tenant, resolvedDomain?: string): ResolvedTenant {
  return {
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    legalName: tenant.legalName,
    rut: tenant.rut,
    status: tenant.status,
    planCode: tenant.planCode,
    timezone: tenant.timezone,
    currency: tenant.currency,
    ...(resolvedDomain ? { resolvedDomain } : {})
  };
}

function getCachedTenant(cacheKey: string): ResolvedTenant | null {
  const entry = tenantCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    tenantCache.delete(cacheKey);
    return null;
  }
  return entry.tenant;
}

function setCachedTenant(cacheKey: string, tenant: ResolvedTenant, ttlMs: number, maxEntries: number): void {
  if (ttlMs <= 0 || maxEntries <= 0) return;

  if (tenantCache.size >= maxEntries && !tenantCache.has(cacheKey)) {
    const oldestKey = tenantCache.keys().next().value;
    if (oldestKey !== undefined) {
      tenantCache.delete(oldestKey);
    }
  }

  tenantCache.set(cacheKey, {
    tenant,
    expiresAt: Date.now() + ttlMs
  });
}

function getDefaultBasePrisma(): PrismaClient | null {
  const db = require('../../config/db') as { basePrisma?: PrismaClient | null };
  return db.basePrisma ?? null;
}

async function findTenantByDomain(
  client: PrismaClient,
  domain: string,
  ttlMs: number,
  maxCacheEntries: number
): Promise<ResolvedTenant | null> {
  const cacheKey = `domain:${domain}`;
  const cached = getCachedTenant(cacheKey);
  if (cached) return cached;

  const domainRecord = await client.tenantDomain.findUnique({
    where: { domain },
    include: { tenant: true }
  });
  if (!domainRecord) return null;

  const resolved = toResolvedTenant(domainRecord.tenant, domainRecord.domain);
  setCachedTenant(cacheKey, resolved, ttlMs, maxCacheEntries);
  return resolved;
}

async function findTenantBySlug(
  client: PrismaClient,
  slug: string,
  ttlMs: number,
  maxCacheEntries: number
): Promise<ResolvedTenant | null> {
  const cacheKey = `slug:${slug}`;
  const cached = getCachedTenant(cacheKey);
  if (cached) return cached;

  const tenantRecord = await client.tenant.findUnique({
    where: { slug }
  });
  if (!tenantRecord) return null;

  const resolved = toResolvedTenant(tenantRecord);
  setCachedTenant(cacheKey, resolved, ttlMs, maxCacheEntries);
  return resolved;
}

/**
 * M8.2: en modo dedicado el tenant es fijo (DEFAULT_TENANT_SLUG) y no depende del Host/Origin.
 * Solo se usa si existe y está ACTIVE o TRIAL; SUSPENDED responde 503.
 */
async function resolveDedicatedTenant(
  client: PrismaClient,
  ttlMs: number,
  maxCacheEntries: number
): Promise<ResolvedTenant> {
  const slug = getDefaultTenantSlug();
  const tenant = slug ? await findTenantBySlug(client, slug, ttlMs, maxCacheEntries) : null;
  if (!tenant) {
    throw AppError.serviceUnavailable(
      'La instalación no tiene un tenant configurado. Revise DEFAULT_TENANT_SLUG y ejecute provision:tenant.',
      'TENANT_NOT_CONFIGURED'
    );
  }
  if (tenant.status === 'SUSPENDED') {
    throw AppError.serviceUnavailable(
      'Esta tienda se encuentra temporalmente suspendida.',
      'TENANT_SUSPENDED'
    );
  }
  if (!DEDICATED_ALLOWED_TENANT_STATUSES.includes(tenant.status)) {
    throw AppError.serviceUnavailable(
      'El tenant de esta instalación no está habilitado.',
      'TENANT_NOT_CONFIGURED'
    );
  }
  return tenant;
}

/**
 * Middleware estricto de resolución de Tenant en servidor.
 * Orden: Host/X-Forwarded-Host -> Origin -> X-Tenant-Slug (exclusivo NODE_ENV=development) -> localhost en no-prod.
 * Regla anti-IDOR: prohibido leer tenantId desde req.body o req.query.
 */
export function createResolveTenantMiddleware(options: ResolveTenantOptions = {}) {
  const ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const maxCacheEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;

  return async function resolveTenantMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const baseClient = options.prisma ?? getDefaultBasePrisma();
      if (!baseClient) {
        next(AppError.serviceUnavailable('Base de datos no disponible para resolver tenant.'));
        return;
      }

      if (isDedicated()) {
        const fixedTenant = await resolveDedicatedTenant(baseClient, ttlMs, maxCacheEntries);
        req.tenant = fixedTenant;
        req.tenantId = fixedTenant.id;
        req.prisma = createTenantPrisma(baseClient, fixedTenant.id);
        runWithTenantContext({ tenantId: fixedTenant.id, tenantSlug: fixedTenant.slug }, () => {
          next();
        });
        return;
      }

      const env = process.env.NODE_ENV;
      const isProd = env === 'production';
      const isDev = env === 'development';

      const reqHost = extractRequestHostname(req);
      const originHost = extractOriginHostname(getHeaderSingleValue(req.headers.origin));

      let resolvedTenant: ResolvedTenant | null = null;

      // 1. Host / X-Forwarded-Host (no loopback)
      if (reqHost && !isLoopbackHost(reqHost)) {
        resolvedTenant = await findTenantByDomain(baseClient, reqHost, ttlMs, maxCacheEntries);
      }

      // 2. Origin (no loopback)
      if (!resolvedTenant && originHost && !isLoopbackHost(originHost)) {
        resolvedTenant = await findTenantByDomain(baseClient, originHost, ttlMs, maxCacheEntries);
      }

      // 3. Fallback X-Tenant-Slug EXCLUSIVO en NODE_ENV=development
      if (!resolvedTenant && isDev) {
        const rawSlug = getHeaderSingleValue(req.headers['x-tenant-slug']).toLowerCase();
        if (rawSlug) {
          if (!VALID_SLUG_RE.test(rawSlug)) {
            next(AppError.notFound('Tenant no encontrado para este dominio.', 'TENANT_NOT_FOUND'));
            return;
          }
          resolvedTenant = await findTenantBySlug(baseClient, rawSlug, ttlMs, maxCacheEntries);
          if (!resolvedTenant) {
            next(AppError.notFound('Tenant no encontrado para este dominio.', 'TENANT_NOT_FOUND'));
            return;
          }
        }
      }

      // 4. Loopback local (localhost / 127.0.0.1 / ::1) solo fuera de producción
      if (
        !resolvedTenant &&
        !isProd &&
        ((reqHost && isLoopbackHost(reqHost)) || (originHost && isLoopbackHost(originHost)))
      ) {
        resolvedTenant = await findTenantByDomain(baseClient, 'localhost', ttlMs, maxCacheEntries);
      }

      if (!resolvedTenant) {
        next(AppError.notFound('Tenant no encontrado para este dominio.', 'TENANT_NOT_FOUND'));
        return;
      }

      if (resolvedTenant.status === 'SUSPENDED') {
        next(AppError.forbidden('Esta tienda se encuentra temporalmente suspendida.', 'TENANT_SUSPENDED'));
        return;
      }

      req.tenant = resolvedTenant;
      req.tenantId = resolvedTenant.id;
      req.prisma = createTenantPrisma(baseClient, resolvedTenant.id);

      runWithTenantContext({ tenantId: resolvedTenant.id, tenantSlug: resolvedTenant.slug }, () => {
        next();
      });
    } catch (err) {
      next(err);
    }
  };
}

export const resolveTenant = createResolveTenantMiddleware();
