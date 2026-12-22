import crypto from 'node:crypto';

const DEFAULT_CATALOG_CACHE_TTL_MS = 30_000;
const DEFAULT_BOOTSTRAP_CACHE_TTL_MS = 60_000;
const MAX_CACHE_TTL_MS = 3_600_000;
const DEFAULT_MAX_CACHE_ENTRIES = 1000;

export interface StorefrontCacheEntry<T> {
  value: T;
  etag: string;
  cacheTag: string;
  cachedAt: number;
  expiresAt: number;
}

const storefrontCache = new Map<string, StorefrontCacheEntry<unknown>>();

function parseTtlMs(rawVal: string | undefined, fallbackMs: number): number {
  if (rawVal === undefined || rawVal === '') return fallbackMs;
  const parsed = Number(rawVal);
  if (!Number.isFinite(parsed) || parsed < 0) return fallbackMs;
  return Math.min(Math.round(parsed), MAX_CACHE_TTL_MS);
}

export function getCatalogCacheTtlMs(): number {
  return parseTtlMs(process.env.CATALOG_CACHE_TTL_MS, DEFAULT_CATALOG_CACHE_TTL_MS);
}

export function getBootstrapCacheTtlMs(): number {
  return parseTtlMs(process.env.BOOTSTRAP_CACHE_TTL_MS, DEFAULT_BOOTSTRAP_CACHE_TTL_MS);
}

export function buildCatalogCacheKey(tenantId: string, branchId?: string | null): string {
  const normalizedBranch = branchId && String(branchId).trim() ? String(branchId).trim() : 'all';
  return `catalog:${tenantId}:${normalizedBranch}`;
}

export function buildBootstrapCacheKey(tenantId: string): string {
  return `bootstrap:${tenantId}`;
}

function computeWeakEtag(payload: unknown): string {
  const serialized = JSON.stringify(payload) ?? 'null';
  const digest = crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 16);
  return `W/"${digest}"`;
}

function getCacheEntry<T>(key: string): StorefrontCacheEntry<T> | null {
  const entry = storefrontCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    storefrontCache.delete(key);
    return null;
  }
  return entry as StorefrontCacheEntry<T>;
}

function setCacheEntry<T>(key: string, cacheTag: string, value: T, ttlMs: number): StorefrontCacheEntry<T> {
  const etag = computeWeakEtag(value);
  const now = Date.now();
  const entry: StorefrontCacheEntry<T> = {
    value,
    etag,
    cacheTag,
    cachedAt: now,
    expiresAt: now + ttlMs
  };

  if (ttlMs <= 0) {
    return entry;
  }

  if (storefrontCache.size >= DEFAULT_MAX_CACHE_ENTRIES && !storefrontCache.has(key)) {
    const oldestKey = storefrontCache.keys().next().value;
    if (oldestKey !== undefined) {
      storefrontCache.delete(oldestKey);
    }
  }

  storefrontCache.set(key, entry);
  return entry;
}

export function getCachedCatalog<T>(
  tenantId: string,
  branchId?: string | null
): StorefrontCacheEntry<T> | null {
  return getCacheEntry<T>(buildCatalogCacheKey(tenantId, branchId));
}

export function setCachedCatalog<T>(
  tenantId: string,
  branchId: string | null | undefined,
  value: T,
  ttlMs = getCatalogCacheTtlMs()
): StorefrontCacheEntry<T> {
  const key = buildCatalogCacheKey(tenantId, branchId);
  return setCacheEntry<T>(key, key, value, ttlMs);
}

export function getCachedBootstrap<T>(tenantId: string): StorefrontCacheEntry<T> | null {
  return getCacheEntry<T>(buildBootstrapCacheKey(tenantId));
}

export function setCachedBootstrap<T>(
  tenantId: string,
  value: T,
  ttlMs = getBootstrapCacheTtlMs()
): StorefrontCacheEntry<T> {
  const key = buildBootstrapCacheKey(tenantId);
  return setCacheEntry<T>(key, key, value, ttlMs);
}

export function invalidateTenantBootstrapCache(tenantId: string): void {
  if (!tenantId) return;
  storefrontCache.delete(buildBootstrapCacheKey(tenantId));
}

export function invalidateTenantCatalogCache(tenantId: string, branchId?: string | null): void {
  if (!tenantId) return;
  const cleanBranch = branchId && String(branchId).trim() ? String(branchId).trim() : null;
  if (cleanBranch) {
    storefrontCache.delete(buildCatalogCacheKey(tenantId, cleanBranch));
    storefrontCache.delete(buildCatalogCacheKey(tenantId, null));
  } else {
    const prefix = `catalog:${tenantId}:`;
    for (const key of storefrontCache.keys()) {
      if (key.startsWith(prefix)) {
        storefrontCache.delete(key);
      }
    }
  }
  invalidateTenantBootstrapCache(tenantId);
}

export function invalidateTenantStorefrontCache(tenantId: string, branchId?: string | null): void {
  invalidateTenantCatalogCache(tenantId, branchId);
  invalidateTenantBootstrapCache(tenantId);
}

export function clearStorefrontCache(): void {
  storefrontCache.clear();
}

export function getStorefrontCacheStats(): { size: number; keys: string[] } {
  return {
    size: storefrontCache.size,
    keys: Array.from(storefrontCache.keys())
  };
}
