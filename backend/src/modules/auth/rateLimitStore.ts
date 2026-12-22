export interface RateLimitEntry {
  count: number;
  resetAt: number;
}

/**
 * Contrato pluggable para almacenamiento de contadores de rate limiting.
 * Permite migrar de memoria local a Redis / Upstash sin cambiar los middlewares ni rutas.
 */
export interface RateLimitStore {
  readonly driver: string;
  increment(key: string, windowMs: number): Promise<RateLimitEntry>;
  get(key: string): Promise<RateLimitEntry | null>;
  reset(key: string): Promise<void>;
  clear(): Promise<void>;
  close?(): Promise<void>;
}

export interface RateLimitStoreFactoryOptions {
  driver?: string;
  redisUrl?: string;
  maxBuckets?: number;
  cleanupIntervalMs?: number;
}

export type RateLimitStoreAdapter = (options: RateLimitStoreFactoryOptions) => RateLimitStore;

const DEFAULT_MAX_BUCKETS = 10_000;
const DEFAULT_CLEANUP_INTERVAL_MS = 60_000;

const registeredAdapters = new Map<string, RateLimitStoreAdapter>();
const activeStores = new Set<RateLimitStore>();
let warnedMissingExternalAdapter = false;

export class InMemoryRateLimitStore implements RateLimitStore {
  public readonly driver = 'memory';
  private readonly maxBuckets: number;
  private readonly buckets = new Map<string, RateLimitEntry>();
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor({
    maxBuckets = DEFAULT_MAX_BUCKETS,
    cleanupIntervalMs = DEFAULT_CLEANUP_INTERVAL_MS
  }: { maxBuckets?: number; cleanupIntervalMs?: number } = {}) {
    this.maxBuckets = Math.max(100, maxBuckets);
    this.cleanupTimer = setInterval(
      () => {
        this.evictExpired(Date.now());
      },
      Math.max(5_000, cleanupIntervalMs)
    );
    this.cleanupTimer.unref();
  }

  private evictExpired(now: number): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (now >= entry.resetAt) {
        this.buckets.delete(key);
      }
    }
  }

  private evictIfFull(now: number): void {
    if (this.buckets.size < this.maxBuckets) return;
    this.evictExpired(now);
    while (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  async increment(key: string, windowMs: number): Promise<RateLimitEntry> {
    const now = Date.now();
    const existing = this.buckets.get(key);
    let entry: RateLimitEntry;

    if (!existing || now >= existing.resetAt) {
      if (!existing) {
        this.evictIfFull(now);
      }
      entry = { count: 1, resetAt: now + Math.max(1_000, windowMs) };
    } else {
      entry = { count: existing.count + 1, resetAt: existing.resetAt };
    }

    this.buckets.set(key, entry);
    return { ...entry };
  }

  async get(key: string): Promise<RateLimitEntry | null> {
    const now = Date.now();
    const entry = this.buckets.get(key);
    if (!entry) return null;
    if (now >= entry.resetAt) {
      this.buckets.delete(key);
      return null;
    }
    return { ...entry };
  }

  async reset(key: string): Promise<void> {
    this.buckets.delete(key);
  }

  async clear(): Promise<void> {
    this.buckets.clear();
  }

  async close(): Promise<void> {
    clearInterval(this.cleanupTimer);
    this.buckets.clear();
  }
}

export function registerRateLimitStoreAdapter(driver: string, adapter: RateLimitStoreAdapter): void {
  const cleanDriver = String(driver || '')
    .trim()
    .toLowerCase();
  if (!cleanDriver || cleanDriver === 'memory') {
    throw new Error('No está permitido sobreescribir el driver base "memory".');
  }
  registeredAdapters.set(cleanDriver, adapter);
}

export function clearRateLimitStoreAdapters(): void {
  registeredAdapters.clear();
  warnedMissingExternalAdapter = false;
}

export function createRateLimitStore(options: RateLimitStoreFactoryOptions = {}): RateLimitStore {
  const requestedDriver = String(options.driver || process.env.RATE_LIMIT_STORE || 'memory')
    .trim()
    .toLowerCase();

  if (requestedDriver !== 'memory') {
    const adapter = registeredAdapters.get(requestedDriver);
    if (adapter) {
      const store = adapter(options);
      activeStores.add(store);
      return store;
    }

    if (!warnedMissingExternalAdapter) {
      warnedMissingExternalAdapter = true;
      console.warn(
        `[RATE_LIMIT] Driver "${requestedDriver}" solicitado sin adaptador registrado; usando InMemoryRateLimitStore como respaldo seguro.`
      );
    }
  }

  const store = new InMemoryRateLimitStore({
    maxBuckets: options.maxBuckets,
    cleanupIntervalMs: options.cleanupIntervalMs
  });
  activeStores.add(store);
  return store;
}

export async function resetAllRateLimitStores(): Promise<void> {
  await Promise.all(Array.from(activeStores).map((store) => store.clear()));
}
