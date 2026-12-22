import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createSeedState } from './fixtures.ts';
import type { StubDatabaseState, StoredUserRecord, TenantSeedData } from './fixtures.ts';
import type {
  AdminRole,
  AuthUserDto,
  BranchDto,
  CanonicalRole,
  CartItem,
  CategoryDto,
  CouponDto,
  DeliveryType,
  DteBillingInfo,
  EnabledModules,
  EnabledPaymentMethodDto,
  FaqDto,
  IntegrationProvider,
  LegacyRoleAlias,
  LoyaltyGrantDto,
  ManualPaymentMethodCode,
  ModifierGroupDto,
  ModifierOptionDto,
  OrderDto,
  OrderItemDto,
  OrderStatus,
  PaymentMethodCode,
  PolicyDto,
  ProductDto,
  RecordedRequest,
  SelectedOptionRef,
  StoreBootstrapPayload,
  StoreStatusDto,
  StubController,
  StubTestModes,
  SupportTicketDto,
  TenantBranding
} from './types.ts';

interface SessionRecord {
  userId: string;
  tenantId: string;
  tokenVersion: number;
}

interface ResetTokenRecord {
  email: string;
  tenantId: string;
  expiresAt: number;
  used: boolean;
}

const GUEST_SECRET = 'e2e-deterministic-guest-hmac-secret';
const CANONICAL_ROLE_SET = new Set<CanonicalRole>([
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR',
  'CLIENT'
]);

export function normalizeRole(role: unknown): CanonicalRole {
  if (typeof role !== 'string') return 'CLIENT';
  const upper = role.trim().toUpperCase() as CanonicalRole | LegacyRoleAlias | string;
  if (upper === 'SUPER_ADMIN' || upper === 'ADMIN') return 'TENANT_ADMIN';
  if (CANONICAL_ROLE_SET.has(upper as CanonicalRole)) return upper as CanonicalRole;
  return 'CLIENT';
}

const TENANT_ADMIN_ROLES: CanonicalRole[] = ['PLATFORM_ADMIN', 'TENANT_ADMIN'];
const ADMIN_ROLES: CanonicalRole[] = ['PLATFORM_ADMIN', 'TENANT_ADMIN', 'BRANCH_ADMIN'];
const OPERATIONAL_ROLES: CanonicalRole[] = [
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR'
];

const FORBIDDEN_PUBLIC_SECRET_KEYS = new Set([
  'accessToken',
  'webhookSecret',
  'apiKey',
  'googleMapsServerKey',
  'resendApiKey',
  'smtpPass',
  'certificateBase64',
  'certificatePassword',
  'cafBoletaXml',
  'cafFacturaXml'
]);

const PICKUP_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  RECEIVED: ['COOKING', 'READY', 'CANCELLED'],
  COOKING: ['READY', 'CANCELLED'],
  READY: ['DELIVERED', 'COOKING', 'CANCELLED'],
  ON_WAY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: []
};

const DELIVERY_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  RECEIVED: ['COOKING', 'READY', 'ON_WAY', 'CANCELLED'],
  COOKING: ['ON_WAY', 'READY', 'CANCELLED'],
  READY: ['ON_WAY', 'DELIVERED', 'COOKING', 'CANCELLED'],
  ON_WAY: ['DELIVERED', 'READY', 'COOKING', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: []
};

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidMod11Rut(raw: string): boolean {
  const cleaned = raw.replace(/[^0-9kK]/g, '').toUpperCase();
  if (cleaned.length < 7 || cleaned.length > 10) return false;
  const body = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);
  let sum = 0;
  let weight = 2;
  for (let i = body.length - 1; i >= 0; i -= 1) {
    sum += Number(body[i]) * weight;
    weight = weight === 7 ? 2 : weight + 1;
  }
  const rem = 11 - (sum % 11);
  const expected = rem === 11 ? '0' : rem === 10 ? 'K' : String(rem);
  return dv === expected;
}

function signGuestToken(orderId: string): string {
  return crypto.createHmac('sha256', GUEST_SECRET).update(orderId).digest('hex');
}

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch (_err) {
        result[key] = val;
      }
    }
  }
  return result;
}

function normalizeHost(rawHost: string | undefined): string {
  if (!rawHost) return '';
  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? '';
  return first.replace(/:\d+$/, '').replace(/\.+$/, '');
}

function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '';
}

function getHeaderString(req: http.IncomingMessage, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return val;
}

async function readRawBody(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const buf = await readRawBody(req);
  if (buf.length === 0) return {};
  const text = buf.toString('utf8').trim();
  if (!text) return {};
  const parsed = JSON.parse(text) as unknown;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return {};
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders?: Record<string, string | string[]>
): void {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(body);
}

function sanitizeUser(u: AuthUserDto): AuthUserDto {
  return { ...u, role: normalizeRole(u.role) };
}

function sendRedirect(
  res: http.ServerResponse,
  location: string,
  extraHeaders?: Record<string, string | string[]>
): void {
  res.statusCode = 302;
  res.setHeader('Location', location);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end();
}

function normalizeSelectedRefs(
  list: Array<SelectedOptionRef | string> | undefined
): SelectedOptionRef[] | undefined {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  return list.map((item) => (typeof item === 'string' ? { id: item } : item));
}

function isStrongPassword(password: string): boolean {
  return password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password);
}

export class StubBackend {
  private server: http.Server | null = null;
  private db: StubDatabaseState = createSeedState();
  private sessions = new Map<string, SessionRecord>();
  private resetTokens = new Map<string, ResetTokenRecord>();
  private lastResetTokenByEmail = new Map<string, string>();
  private requests: RecordedRequest[] = [];
  private modes: StubTestModes = {
    captchaEnabled: false,
    turnstileSiteKey: '1x00000000000000000000AA',
    mediaUploadUnavailable: false,
    forceNextKanbanConflict: false,
    dteRetryFail: false,
    simulateGoogleOAuthConfigured: true,
    failBootstrapWith500: false
  };
  private port = 0;

  async start(preferredPort = 0): Promise<number> {
    if (this.server) return this.port;
    const srv = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(preferredPort, '127.0.0.1', () => {
        srv.off('error', reject);
        resolve();
      });
    });
    this.server = srv;
    this.port = (srv.address() as AddressInfo).port;
    return this.port;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    srv.closeAllConnections();
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  getPort(): number {
    return this.port;
  }

  getBaseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  getController(): StubController {
    return {
      baseUrl: this.getBaseUrl(),
      reset: () => this.reset(),
      setModes: (modes) => this.setModes(modes),
      getModes: () => ({ ...this.modes }),
      updateTenantModules: (tenantSlug, patch) => this.updateTenantModules(tenantSlug, patch),
      updateTenantBranding: (tenantSlug, patch) => this.updateTenantBranding(tenantSlug, patch),
      updateStoreStatus: (tenantSlug, patch) => this.updateStoreStatus(tenantSlug, patch),
      setGoogleMapsPublicKey: (tenantSlug, key) => this.setGoogleMapsPublicKey(tenantSlug, key),
      getLastResetToken: (email) => this.lastResetTokenByEmail.get(email.toLowerCase()) ?? null,
      getRequests: () => [...this.requests],
      clearRequests: () => {
        this.requests = [];
      }
    };
  }

  reset(): void {
    this.db = createSeedState();
    this.sessions.clear();
    this.resetTokens.clear();
    this.lastResetTokenByEmail.clear();
    this.requests = [];
    this.modes = {
      captchaEnabled: false,
      turnstileSiteKey: '1x00000000000000000000AA',
      mediaUploadUnavailable: false,
      forceNextKanbanConflict: false,
      dteRetryFail: false,
      simulateGoogleOAuthConfigured: true,
      failBootstrapWith500: false
    };
  }

  setModes(patch: Partial<StubTestModes>): void {
    this.modes = { ...this.modes, ...patch };
  }

  updateTenantModules(tenantSlug: string, patch: Partial<EnabledModules>): void {
    const t = this.db.tenants[tenantSlug];
    if (!t) throw new Error(`Unknown tenant slug: ${tenantSlug}`);
    t.enabledModules = { ...t.enabledModules, ...patch };
  }

  updateTenantBranding(tenantSlug: string, patch: Partial<TenantBranding>): void {
    const t = this.db.tenants[tenantSlug];
    if (!t) throw new Error(`Unknown tenant slug: ${tenantSlug}`);
    t.branding = {
      ...t.branding,
      ...patch,
      colors: patch.colors ? { ...t.branding.colors, ...patch.colors } : t.branding.colors
    };
  }

  updateStoreStatus(tenantSlug: string, patch: Partial<StoreStatusDto>): void {
    const t = this.db.tenants[tenantSlug];
    if (!t) throw new Error(`Unknown tenant slug: ${tenantSlug}`);
    t.storeStatus = { ...t.storeStatus, ...patch };
  }

  setGoogleMapsPublicKey(tenantSlug: string, key: string | null): void {
    const t = this.db.tenants[tenantSlug];
    if (!t) throw new Error(`Unknown tenant slug: ${tenantSlug}`);
    const existing = t.integrations.find((item) => item.provider === 'GOOGLE_MAPS');
    if (existing) {
      existing.configPublicJson = { ...existing.configPublicJson, googleMapsPublicKey: key };
      existing.isActive = Boolean(key);
    } else if (key) {
      t.integrations.push({
        id: 'int-maps-dyn',
        tenantId: t.tenant.id,
        branchId: null,
        provider: 'GOOGLE_MAPS',
        mode: 'PRODUCTION',
        configPublicJson: { googleMapsPublicKey: key, country: 'cl' },
        hasSecrets: false,
        configuredSecretKeys: [],
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
  }

  private resolveTenant(req: http.IncomingMessage): {
    tenantData: TenantSeedData | null;
    errorStatus?: number;
    errorPayload?: Record<string, unknown>;
    resolvedDomain?: string;
  } {
    const fwdHost = normalizeHost(getHeaderString(req, 'x-forwarded-host'));
    const tenantHostHeader = normalizeHost(getHeaderString(req, 'x-tenant-host'));
    const rawHost = normalizeHost(getHeaderString(req, 'host'));
    const originHeader = getHeaderString(req, 'origin');
    let originHost = '';
    if (originHeader) {
      try {
        originHost = normalizeHost(new URL(originHeader).hostname);
      } catch (_err) {
        originHost = '';
      }
    }
    const devSlug = getHeaderString(req, 'x-tenant-slug')?.trim().toLowerCase() ?? '';

    const candidateHost = !isLoopbackHost(fwdHost)
      ? fwdHost
      : !isLoopbackHost(tenantHostHeader)
        ? tenantHostHeader
        : !isLoopbackHost(rawHost)
          ? rawHost
          : !isLoopbackHost(originHost)
            ? originHost
            : '';

    let matched: TenantSeedData | null = null;
    let resolvedDomain = candidateHost || 'localhost';

    if (candidateHost) {
      for (const td of Object.values(this.db.tenants)) {
        if (td.domains.includes(candidateHost)) {
          matched = td;
          break;
        }
      }
      if (!matched) {
        return {
          tenantData: null,
          errorStatus: 404,
          errorPayload: { error: 'Tenant no encontrado para este dominio.', code: 'TENANT_NOT_FOUND' }
        };
      }
    } else if (devSlug) {
      if (!/^[a-z0-9-]+$/.test(devSlug) || !this.db.tenants[devSlug]) {
        return {
          tenantData: null,
          errorStatus: 404,
          errorPayload: { error: 'Tenant no encontrado para este dominio.', code: 'TENANT_NOT_FOUND' }
        };
      }
      matched = this.db.tenants[devSlug];
      resolvedDomain = `${devSlug}.local`;
    } else {
      matched = this.db.tenants['1010-sushi'] ?? null;
    }

    if (!matched) {
      return {
        tenantData: null,
        errorStatus: 404,
        errorPayload: { error: 'Tenant no encontrado para este dominio.', code: 'TENANT_NOT_FOUND' }
      };
    }

    if (matched.tenant.status === 'SUSPENDED') {
      return {
        tenantData: null,
        errorStatus: 403,
        errorPayload: {
          error: 'Esta tienda se encuentra temporalmente suspendida.',
          code: 'TENANT_SUSPENDED'
        }
      };
    }

    return { tenantData: matched, resolvedDomain };
  }

  private resolveSessionUser(
    req: http.IncomingMessage,
    tenantData: TenantSeedData
  ): {
    record: StoredUserRecord | null;
    errorStatus?: number;
    errorPayload?: Record<string, unknown>;
    clearCookie?: boolean;
  } {
    const cookies = parseCookies(getHeaderString(req, 'cookie'));
    const token = cookies.sushi_session;
    if (!token) return { record: null };

    const sess = this.sessions.get(token);
    if (!sess) {
      return {
        record: null,
        errorStatus: 401,
        errorPayload: { error: 'Sesión inválida o expirada.', code: 'INVALID_TOKEN', authenticated: false },
        clearCookie: true
      };
    }
    if (sess.tenantId !== tenantData.tenant.id) {
      return {
        record: null,
        errorStatus: 403,
        errorPayload: {
          error: 'El token de sesión no corresponde a este tenant.',
          code: 'TENANT_TOKEN_MISMATCH',
          authenticated: false
        }
      };
    }
    const found = tenantData.users.find((u) => u.user.id === sess.userId) ?? null;
    if (!found) {
      return {
        record: null,
        errorStatus: 401,
        errorPayload: { error: 'Sesión inválida o expirada.', code: 'INVALID_TOKEN', authenticated: false },
        clearCookie: true
      };
    }
    if (found.tokenVersion !== sess.tokenVersion) {
      return {
        record: null,
        errorStatus: 401,
        errorPayload: {
          error: 'La sesión fue revocada. Por favor inicia sesión nuevamente.',
          code: 'TOKEN_REVOKED',
          authenticated: false
        },
        clearCookie: true
      };
    }
    if (found.user.isActive === false) {
      return {
        record: null,
        errorStatus: 403,
        errorPayload: { error: 'Cuenta suspendida o inactiva.', code: 'ACCOUNT_INACTIVE', authenticated: false },
        clearCookie: true
      };
    }
    return { record: found };
  }

  private createSessionCookie(userRecord: StoredUserRecord, tenantId: string): string {
    const token = `sess_${crypto.randomBytes(16).toString('hex')}`;
    this.sessions.set(token, {
      userId: userRecord.user.id,
      tenantId,
      tokenVersion: userRecord.tokenVersion
    });
    return `sushi_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`;
  }

  private clearSessionCookieHeader(): string {
    return 'sushi_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  }

  private verifyCsrf(req: http.IncomingMessage, pathname: string): boolean {
    const method = (req.method || 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
    if (/^\/api\/payments\/(mp\/webhook|tbk\/commit)/.test(pathname)) return true;
    const cookies = parseCookies(getHeaderString(req, 'cookie'));
    if (cookies.sushi_session) {
      const xrw = getHeaderString(req, 'x-requested-with');
      if (!xrw || xrw.trim().length === 0) {
        return false;
      }
    }
    return true;
  }

  private buildBootstrap(tenantData: TenantSeedData, resolvedDomain: string): StoreBootstrapPayload {
    const mapsInt = tenantData.integrations.find((i) => i.provider === 'GOOGLE_MAPS' && i.isActive);
    const mapsKey =
      mapsInt && typeof mapsInt.configPublicJson.googleMapsPublicKey === 'string'
        ? mapsInt.configPublicJson.googleMapsPublicKey
        : null;
    const dteInt = tenantData.integrations.find((i) => i.provider === 'DTE_SII' && i.isActive);
    const mpInt = tenantData.integrations.find((i) => i.provider === 'MERCADOPAGO' && i.isActive);
    const tbkInt = tenantData.integrations.find((i) => i.provider === 'TRANSBANK' && i.isActive);

    const paymentMethods: EnabledPaymentMethodDto[] = [];
    if (tenantData.enabledModules.mercadopago) {
      paymentMethods.push({
        code: 'MERCADOPAGO',
        label: 'Mercado Pago',
        type: 'ONLINE',
        mode: mpInt?.mode ?? 'SANDBOX',
        configured: Boolean(mpInt),
        publicKey: typeof mpInt?.configPublicJson.publicKey === 'string' ? mpInt.configPublicJson.publicKey : null
      });
    }
    if (tenantData.enabledModules.transbank) {
      paymentMethods.push({
        code: 'TRANSBANK',
        label: 'Webpay Plus (Transbank)',
        type: 'ONLINE',
        mode: tbkInt?.mode ?? 'SANDBOX',
        configured: Boolean(tbkInt),
        publicKey: null
      });
    }
    if (tenantData.enabledModules.cash) {
      paymentMethods.push({ code: 'EFECTIVO', label: 'Efectivo', type: 'OFFLINE' });
    }
    if (tenantData.enabledModules.transfer) {
      paymentMethods.push({ code: 'TRANSFERENCIA', label: 'Transferencia', type: 'OFFLINE' });
    }

    const openBranches = tenantData.branches.filter((b) => b.isOpen);

    return {
      tenant: { ...tenantData.tenant, resolvedDomain },
      branding: tenantData.branding,
      storeStatus: tenantData.storeStatus,
      branches: openBranches,
      totalBranchesCount: tenantData.branches.length,
      pausedBranchesCount: tenantData.branches.length - openBranches.length,
      paymentMethods,
      googleMapsPublicKey: mapsKey,
      integrations: {
        googleMapsPublicKey: mapsKey,
        googleMapsEnabled: Boolean(mapsInt),
        dteSiiEnabled: tenantData.enabledModules.dteSii,
        dteSiiConfigured: Boolean(dteInt),
        activeProviders: tenantData.integrations.filter((i) => i.isActive).map((i) => i.provider)
      },
      i18n: {
        defaultLocale: 'es',
        supportedLocales: tenantData.enabledModules.multiLang ? ['es', 'en', 'pt', 'ht'] : ['es']
      },
      enabledModules: tenantData.enabledModules,
      generatedAt: new Date().toISOString()
    };
  }

  private getEffectiveCatalog(tenantData: TenantSeedData, branchId: string | null) {
    const products: ProductDto[] = tenantData.products.map((prod) => {
      const bp = branchId
        ? tenantData.branchProducts.find((item) => item.branchId === branchId && item.productId === prod.id) ?? null
        : null;
      const effectivePrice = bp?.customPrice ?? prod.basePrice ?? prod.price;
      const effectiveAvailable =
        prod.globalAvailable !== false && prod.isAvailable && (bp ? bp.isAvailable && !bp.isPaused : true);
      const modifierGroups = prod.modifierGroups.map((pmg) => {
        const freshGroup = tenantData.modifierGroups.find((g) => g.id === pmg.groupId) ?? pmg.group;
        return { ...pmg, group: freshGroup };
      });
      return {
        ...prod,
        price: effectivePrice,
        basePrice: prod.basePrice ?? prod.price,
        isAvailable: effectiveAvailable,
        branchProduct: bp,
        modifierGroups
      };
    });

    return {
      categories: [...tenantData.categories].sort((a, b) => a.sortOrder - b.sortOrder),
      products,
      featuredSlides: products.filter((p) => p.isFeaturedSlide && p.isAvailable),
      branchId,
      customBuilderEnabled: tenantData.enabledModules.customBuilder,
      catalogOptions: tenantData.catalogOptions
    };
  }

  private computeDeliveryQuote(tenantData: TenantSeedData, body: Record<string, unknown>) {
    const branchId = typeof body.branchId === 'string' ? body.branchId : null;
    const branch = branchId
      ? tenantData.branches.find((b) => b.id === branchId)
      : tenantData.branches.find((b) => b.isOpen) ?? tenantData.branches[0];

    if (!branch) {
      return { status: 404, payload: { error: 'Sucursal no encontrada.', code: 'BRANCH_NOT_FOUND' } };
    }

    const latRaw = body.destinationLat ?? body.lat;
    const lngRaw = body.destinationLng ?? body.lng;
    const lat = typeof latRaw === 'number' ? latRaw : null;
    const lng = typeof lngRaw === 'number' ? lngRaw : null;

    const weatherActive = tenantData.storeStatus.weatherSurchargeActive;
    const weatherAmount = weatherActive ? tenantData.storeStatus.weatherSurchargeAmount : 0;

    if (lat === null || lng === null || branch.lat === null || branch.lng === null) {
      return {
        status: 200,
        payload: {
          deliverable: false,
          hasCoordinates: false,
          code: 'COORDINATES_REQUIRED',
          branchId: branch.id,
          branchCommune: branch.commune,
          distanceKm: null,
          durationMinutes: null,
          baseRadiusKm: branch.deliveryBaseRadiusKm,
          maxRadiusKm: branch.deliveryMaxRadiusKm,
          baseFee: branch.deliveryBaseFee,
          extraPerKm: branch.deliveryExtraPerKm,
          extraKm: 0,
          extraFee: 0,
          weatherSurchargeActive: weatherActive,
          weatherSurcharge: weatherAmount,
          fee: null,
          source: 'COORDINATES_REQUIRED',
          message: 'Selecciona tu dirección en el mapa para calcular el costo de despacho.'
        }
      };
    }

    const dist = Number((haversineKm(branch.lat, branch.lng, lat, lng) * 1.25).toFixed(2));
    const deliverable = dist <= branch.deliveryMaxRadiusKm;
    const extraKm = Math.max(0, Math.ceil(dist - branch.deliveryBaseRadiusKm));
    const extraFee = extraKm * branch.deliveryExtraPerKm;
    const totalFee = branch.deliveryBaseFee + extraFee + weatherAmount;

    return {
      status: 200,
      payload: {
        deliverable,
        hasCoordinates: true,
        code: deliverable ? undefined : 'OUT_OF_DELIVERY_RADIUS',
        branchId: branch.id,
        branchCommune: branch.commune,
        distanceKm: dist,
        durationMinutes: Math.max(12, Math.round(dist * 4 + 10)),
        baseRadiusKm: branch.deliveryBaseRadiusKm,
        maxRadiusKm: branch.deliveryMaxRadiusKm,
        baseFee: branch.deliveryBaseFee,
        extraPerKm: branch.deliveryExtraPerKm,
        extraKm,
        extraFee,
        weatherSurchargeActive: weatherActive,
        weatherSurcharge: weatherAmount,
        fee: deliverable ? totalFee : null,
        source: 'HAVERSINE_FALLBACK',
        message: deliverable
          ? 'Despacho disponible para tu ubicación.'
          : 'Tu dirección supera el radio máximo de despacho del local.'
      }
    };
  }

  private validateTurnstile(token: unknown): boolean {
    if (!this.modes.captchaEnabled) return true;
    return typeof token === 'string' && token.trim().length > 0 && token !== 'INVALID_TURNSTILE';
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = (req.method || 'GET').toUpperCase();
    const fullUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = fullUrl.pathname;

    let recordedTenantSlug: string | null = null;
    const recordAndSend = (status: number, payload: unknown, headers?: Record<string, string | string[]>) => {
      this.requests.push({
        method,
        path: pathname,
        host: getHeaderString(req, 'x-forwarded-host') || getHeaderString(req, 'host') || '',
        tenantSlug: recordedTenantSlug,
        status,
        timestamp: new Date().toISOString()
      });
      sendJson(res, status, payload, headers);
    };

    try {
      if (pathname === '/api/health' && method === 'GET') {
        recordAndSend(200, {
          ok: true,
          service: '1010 Sushi Express Store API',
          timestamp: new Date().toISOString()
        });
        return;
      }

      if (!this.verifyCsrf(req, pathname)) {
        recordAndSend(403, { error: 'Solicitud bloqueada por protección CSRF.' });
        return;
      }

      const recordAndRedirect = (location: string, extraHeaders?: Record<string, string | string[]>) => {
        this.requests.push({
          method,
          path: pathname,
          host: getHeaderString(req, 'x-forwarded-host') || getHeaderString(req, 'host') || '',
          tenantSlug: recordedTenantSlug,
          status: 302,
          timestamp: new Date().toISOString()
        });
        sendRedirect(res, location, extraHeaders);
      };

      const resolveReturnBase = (explicit?: string | null): string => {
        const candidate = (explicit || '').trim();
        if (candidate && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(candidate)) {
          return candidate.replace(/\/$/, '');
        }
        const origin = getHeaderString(req, 'origin');
        if (origin && /^https?:\/\//i.test(origin)) return origin.replace(/\/$/, '');
        return 'http://127.0.0.1:3012';
      };

      // Pre-resolveTenant routes (per backend/src/app.js:111-122)
      if (pathname === '/api/platform/me' && method === 'GET') {
        const cookies = parseCookies(getHeaderString(req, 'cookie'));
        const token = cookies.sushi_session;
        if (!token) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED', authenticated: false });
          return;
        }
        const sess = this.sessions.get(token);
        if (!sess) {
          recordAndSend(401, { error: 'Sesión inválida o expirada.', code: 'INVALID_TOKEN', authenticated: false });
          return;
        }
        let foundUser: StoredUserRecord | null = null;
        for (const td of Object.values(this.db.tenants)) {
          if (td.tenant.id === sess.tenantId) {
            foundUser = td.users.find((u) => u.user.id === sess.userId) ?? null;
            recordedTenantSlug = td.tenant.slug;
            break;
          }
        }
        if (!foundUser || foundUser.tokenVersion !== sess.tokenVersion) {
          recordAndSend(401, { error: 'Sesión inválida o expirada.', code: 'INVALID_TOKEN', authenticated: false });
          return;
        }
        if (foundUser.user.isActive === false) {
          recordAndSend(403, { error: 'Cuenta suspendida o inactiva.', code: 'ACCOUNT_INACTIVE', authenticated: false });
          return;
        }
        if (normalizeRole(foundUser.user.role) !== 'PLATFORM_ADMIN') {
          recordAndSend(403, { error: 'Acceso exclusivo plataforma.', code: 'FORBIDDEN' });
          return;
        }
        recordAndSend(200, { authenticated: true, scope: 'PLATFORM', user: sanitizeUser(foundUser.user) });
        return;
      }

      if (pathname === '/api/auth/google/callback' && method === 'GET') {
        const stateParam = fullUrl.searchParams.get('state') || '';
        const codeParam = fullUrl.searchParams.get('code') || '';
        const oauthError = fullUrl.searchParams.get('error') || '';
        const returnOrigin = resolveReturnBase(fullUrl.searchParams.get('returnOrigin'));
        if (!stateParam) {
          recordAndSend(400, { error: 'Estado OAuth inválido o expirado.', code: 'OAUTH_STATE_INVALID' });
          return;
        }
        if (oauthError) {
          recordAndRedirect(`${returnOrigin}/perfil.html?error=oauth_cancelled`);
          return;
        }
        if (!codeParam) {
          recordAndRedirect(`${returnOrigin}/perfil.html?error=missing_code`);
          return;
        }
        const tenantSlug = stateParam.includes(':') ? stateParam.split(':')[0] || '1010-sushi' : '1010-sushi';
        const td = this.db.tenants[tenantSlug] ?? this.db.tenants['1010-sushi'];
        if (!td || td.tenant.status === 'SUSPENDED') {
          recordAndSend(403, { error: 'Tenant inexistente o suspendido.', code: 'TENANT_SUSPENDED' });
          return;
        }
        recordedTenantSlug = td.tenant.slug;
        const clientRec = td.users.find((u) => normalizeRole(u.user.role) === 'CLIENT' && u.user.isActive !== false);
        if (!clientRec) {
          recordAndRedirect(`${returnOrigin}/perfil.html?error=account_suspended`);
          return;
        }
        const cookie = this.createSessionCookie(clientRec, td.tenant.id);
        recordAndRedirect(`${returnOrigin}/perfil.html?login=success`, { 'Set-Cookie': cookie });
        return;
      }

      const mpWebhookTenantMatch = pathname.match(/^\/api\/payments\/mp\/webhook\/([^/]+)$/);
      if (mpWebhookTenantMatch && method === 'POST') {
        const tenantId = decodeURIComponent(mpWebhookTenantMatch[1] ?? '');
        const td = Object.values(this.db.tenants).find((t) => t.tenant.id === tenantId);
        if (!td) {
          recordAndSend(404, { error: 'Tenant no encontrado.', code: 'TENANT_NOT_FOUND' });
          return;
        }
        if (td.tenant.status === 'SUSPENDED') {
          recordAndSend(403, { error: 'Tenant suspendido.', code: 'TENANT_SUSPENDED' });
          return;
        }
        recordedTenantSlug = td.tenant.slug;
        if (getHeaderString(req, 'x-signature') === 'invalid') {
          recordAndSend(401, { error: 'Firma webhook inválida.', code: 'INVALID_WEBHOOK_SIGNATURE' });
          return;
        }
        const body = await readJsonBody(req);
        const orderId = typeof body.orderId === 'string' ? body.orderId : '';
        if (orderId) {
          const ord = td.orders.find((o) => o.id === orderId);
          if (ord) {
            ord.paymentStatus = 'PAID';
            ord.orderStatus = ord.orderStatus === 'RECEIVED' ? 'COOKING' : ord.orderStatus;
            ord.paidAt = ord.paidAt || new Date().toISOString();
          }
        }
        td.webhookEvents.unshift({
          id: `wh-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: td.tenant.id,
          provider: 'MERCADOPAGO',
          externalEventId: `mp-evt-${Date.now()}`,
          eventType: typeof body.type === 'string' ? body.type : 'payment.updated',
          payloadHash: crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12),
          status: 'PROCESSED',
          processedAt: new Date().toISOString(),
          errorMessage: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        recordAndSend(200, { received: true, status: 'PROCESSED' });
        return;
      }

      const tbkCommitTenantMatch = pathname.match(/^\/api\/payments\/tbk\/commit\/([^/]+)$/);
      if (tbkCommitTenantMatch && (method === 'GET' || method === 'POST')) {
        const tenantId = decodeURIComponent(tbkCommitTenantMatch[1] ?? '');
        const td = Object.values(this.db.tenants).find((t) => t.tenant.id === tenantId);
        if (!td) {
          recordAndSend(404, { error: 'Tenant no encontrado.', code: 'TENANT_NOT_FOUND' });
          return;
        }
        if (td.tenant.status === 'SUSPENDED') {
          recordAndSend(403, { error: 'Tenant suspendido.', code: 'TENANT_SUSPENDED' });
          return;
        }
        recordedTenantSlug = td.tenant.slug;
        const body = method === 'POST' ? await readJsonBody(req).catch(() => ({})) : {};
        const tokenWs = fullUrl.searchParams.get('token_ws') || (typeof body.token_ws === 'string' ? body.token_ws : '');
        const tbkAbort = fullUrl.searchParams.get('TBK_TOKEN') || (typeof body.TBK_TOKEN === 'string' ? body.TBK_TOKEN : '');
        const returnBase = resolveReturnBase(fullUrl.searchParams.get('returnBase'));
        if (tbkAbort || !tokenWs) {
          recordAndRedirect(`${returnBase}/checkout.html?payment=failed`);
          return;
        }
        const orderId = fullUrl.searchParams.get('orderId') || (typeof body.orderId === 'string' ? body.orderId : '');
        const ord = td.orders.find((o) => o.id === orderId || o.externalReference === tokenWs);
        if (ord) {
          ord.paymentStatus = 'PAID';
          ord.orderStatus = ord.orderStatus === 'RECEIVED' ? 'COOKING' : ord.orderStatus;
          ord.paidAt = ord.paidAt || new Date().toISOString();
          recordAndRedirect(`${returnBase}/pedidos.html?orderId=${encodeURIComponent(ord.id)}&payment=success`);
          return;
        }
        recordAndRedirect(`${returnBase}/pedidos.html?payment=success`);
        return;
      }

      const resolved = this.resolveTenant(req);
      if (!resolved.tenantData) {
        recordAndSend(resolved.errorStatus ?? 404, resolved.errorPayload ?? { error: 'Tenant no encontrado.' });
        return;
      }
      const tenantData = resolved.tenantData;
      recordedTenantSlug = tenantData.tenant.slug;
      const resolvedDomain = resolved.resolvedDomain ?? 'localhost';

      // ==================== Store Routes ====================
      if (pathname === '/api/store/bootstrap' && method === 'GET') {
        if (this.modes.failBootstrapWith500) {
          recordAndSend(500, { error: 'Simulated bootstrap outage' });
          return;
        }
        const payload = this.buildBootstrap(tenantData, resolvedDomain);
        recordAndSend(200, payload, {
          'Cache-Control': 'no-store',
          Vary: 'Host, Origin'
        });
        return;
      }

      if (pathname === '/api/store/status' && method === 'GET') {
        recordAndSend(200, {
          ...tenantData.storeStatus,
          branches: tenantData.branches,
          faqs: tenantData.faqs.filter((f) => f.isActive),
          policies: tenantData.policies.filter((p) => p.isActive)
        });
        return;
      }

      if (pathname === '/api/store/maps-config' && method === 'GET') {
        const mapsInt = tenantData.integrations.find((i) => i.provider === 'GOOGLE_MAPS' && i.isActive);
        const key =
          mapsInt && typeof mapsInt.configPublicJson.googleMapsPublicKey === 'string'
            ? mapsInt.configPublicJson.googleMapsPublicKey
            : null;
        recordAndSend(200, { enabled: Boolean(key), publicKey: key, country: 'cl' });
        return;
      }

      if (pathname === '/api/store/delivery-quote' && method === 'POST') {
        const body = await readJsonBody(req);
        const quote = this.computeDeliveryQuote(tenantData, body);
        recordAndSend(quote.status, quote.payload);
        return;
      }

      if (pathname === '/api/store/branches' && method === 'GET') {
        recordAndSend(200, { branches: tenantData.branches });
        return;
      }

      if (pathname === '/api/store/branches' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const address = typeof body.address === 'string' ? body.address.trim() : '';
        const commune = typeof body.commune === 'string' ? body.commune.trim() : '';
        if (!name || !address || !commune) {
          recordAndSend(400, { error: 'Nombre, dirección y comuna son obligatorios.', code: 'VALIDATION_ERROR' });
          return;
        }
        const newBranch: BranchDto = {
          id: `branch-${crypto.randomBytes(4).toString('hex')}`,
          name,
          address,
          commune,
          phone: typeof body.phone === 'string' ? body.phone : '+56900000000',
          whatsapp: typeof body.whatsapp === 'string' ? body.whatsapp : '+56900000000',
          scheduleText: typeof body.scheduleText === 'string' ? body.scheduleText : '12:00 - 23:00',
          weeklyAvailability:
            typeof body.weeklyAvailability === 'string' ? body.weeklyAvailability : 'Lunes a Domingo 12:00 a 23:00',
          mapsUrl: typeof body.mapsUrl === 'string' ? body.mapsUrl : '',
          lat: typeof body.lat === 'number' ? body.lat : -34.17,
          lng: typeof body.lng === 'number' ? body.lng : -70.74,
          deliveryBaseFee: typeof body.deliveryBaseFee === 'number' ? body.deliveryBaseFee : 1500,
          deliveryBaseRadiusKm: typeof body.deliveryBaseRadiusKm === 'number' ? body.deliveryBaseRadiusKm : 3,
          deliveryExtraPerKm: typeof body.deliveryExtraPerKm === 'number' ? body.deliveryExtraPerKm : 400,
          deliveryMaxRadiusKm: typeof body.deliveryMaxRadiusKm === 'number' ? body.deliveryMaxRadiusKm : 10,
          isOpen: typeof body.isOpen === 'boolean' ? body.isOpen : true,
          createdAt: new Date().toISOString()
        };
        tenantData.branches.push(newBranch);
        for (const prod of tenantData.products) {
          tenantData.branchProducts.push({
            id: `bp-${newBranch.id}-${prod.id}`,
            tenantId: tenantData.tenant.id,
            branchId: newBranch.id,
            productId: prod.id,
            isAvailable: true,
            customPrice: null,
            isPaused: false
          });
        }
        recordAndSend(201, { message: 'Sucursal creada exitosamente.', branch: newBranch });
        return;
      }

      const branchDeliveryMatch = pathname.match(/^\/api\/store\/branches\/([^/]+)\/delivery-config$/);
      if (branchDeliveryMatch && method === 'PATCH') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const branchId = decodeURIComponent(branchDeliveryMatch[1]);
        if (auth.user.role === 'BRANCH_ADMIN' && auth.user.branchId !== branchId) {
          recordAndSend(403, { error: 'No puedes editar otra sucursal.', code: 'FORBIDDEN' });
          return;
        }
        const branch = tenantData.branches.find((b) => b.id === branchId);
        if (!branch) {
          recordAndSend(404, { error: 'Sucursal no encontrada.', code: 'BRANCH_NOT_FOUND' });
          return;
        }
        const body = await readJsonBody(req);
        const nextBaseRadius =
          typeof body.deliveryBaseRadiusKm === 'number' ? body.deliveryBaseRadiusKm : branch.deliveryBaseRadiusKm;
        const nextMaxRadius =
          typeof body.deliveryMaxRadiusKm === 'number' ? body.deliveryMaxRadiusKm : branch.deliveryMaxRadiusKm;
        if (nextBaseRadius < 0.5 || nextMaxRadius < nextBaseRadius || nextMaxRadius > 50) {
          recordAndSend(400, {
            error: 'El radio máximo debe ser mayor o igual al radio base (0.5 a 50 km).',
            code: 'VALIDATION_ERROR'
          });
          return;
        }
        branch.deliveryBaseRadiusKm = nextBaseRadius;
        branch.deliveryMaxRadiusKm = nextMaxRadius;
        if (typeof body.deliveryBaseFee === 'number') branch.deliveryBaseFee = body.deliveryBaseFee;
        if (typeof body.deliveryExtraPerKm === 'number') branch.deliveryExtraPerKm = body.deliveryExtraPerKm;
        if (typeof body.weatherSurchargeActive === 'boolean') {
          tenantData.storeStatus.weatherSurchargeActive = body.weatherSurchargeActive;
        }
        if (typeof body.weatherSurchargeAmount === 'number') {
          tenantData.storeStatus.weatherSurchargeAmount = body.weatherSurchargeAmount;
        }
        recordAndSend(200, {
          message: 'Configuración de delivery actualizada.',
          branch,
          status: tenantData.storeStatus
        });
        return;
      }

      const branchMatch = pathname.match(/^\/api\/store\/branches\/([^/]+)$/);
      if (branchMatch && (method === 'PUT' || method === 'DELETE')) {
        const branchId = decodeURIComponent(branchMatch[1]);
        if (method === 'DELETE') {
          const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
          if (!auth.ok) {
            recordAndSend(auth.status, auth.payload);
            return;
          }
          const idx = tenantData.branches.findIndex((b) => b.id === branchId);
          if (idx === -1) {
            recordAndSend(404, { error: 'Sucursal no encontrada.', code: 'BRANCH_NOT_FOUND' });
            return;
          }
          tenantData.branches.splice(idx, 1);
          recordAndSend(200, { message: 'Sucursal eliminada.' });
          return;
        }
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        if (auth.user.role === 'BRANCH_ADMIN' && auth.user.branchId !== branchId) {
          recordAndSend(403, { error: 'No puedes editar otra sucursal.', code: 'FORBIDDEN' });
          return;
        }
        const branch = tenantData.branches.find((b) => b.id === branchId);
        if (!branch) {
          recordAndSend(404, { error: 'Sucursal no encontrada.', code: 'BRANCH_NOT_FOUND' });
          return;
        }
        const body = await readJsonBody(req);
        if (typeof body.phone === 'string') branch.phone = body.phone;
        if (typeof body.whatsapp === 'string') branch.whatsapp = body.whatsapp;
        if (typeof body.isOpen === 'boolean') branch.isOpen = body.isOpen;
        if (TENANT_ADMIN_ROLES.includes(auth.user.role)) {
          if (typeof body.name === 'string') branch.name = body.name;
          if (typeof body.address === 'string') branch.address = body.address;
          if (typeof body.commune === 'string') branch.commune = body.commune;
          if (typeof body.scheduleText === 'string') branch.scheduleText = body.scheduleText;
        }
        recordAndSend(200, { message: 'Sucursal actualizada.', branch });
        return;
      }

      if (pathname === '/api/store/faqs') {
        if (method === 'GET') {
          const includeInactive = fullUrl.searchParams.get('includeInactive') === 'true' || fullUrl.searchParams.get('includeInactive') === '1';
          const faqs = includeInactive ? tenantData.faqs : tenantData.faqs.filter((f) => f.isActive);
          recordAndSend(200, { faqs: [...faqs].sort((a, b) => a.sortOrder - b.sortOrder) });
          return;
        }
        if (method === 'PUT') {
          const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
          if (!auth.ok) {
            recordAndSend(auth.status, auth.payload);
            return;
          }
          const body = await readJsonBody(req);
          if (!Array.isArray(body.faqs)) {
            recordAndSend(400, { error: 'Formato de FAQs inválido.', code: 'VALIDATION_ERROR' });
            return;
          }
          tenantData.faqs = body.faqs as FaqDto[];
          recordAndSend(200, { message: 'FAQs guardadas.', faqs: tenantData.faqs });
          return;
        }
      }

      if (pathname === '/api/store/policies') {
        if (method === 'GET') {
          const includeInactive = fullUrl.searchParams.get('includeInactive') === 'true' || fullUrl.searchParams.get('includeInactive') === '1';
          const policies = includeInactive
            ? tenantData.policies
            : tenantData.policies.filter((p) => p.isActive);
          recordAndSend(200, { policies: [...policies].sort((a, b) => a.sortOrder - b.sortOrder) });
          return;
        }
        if (method === 'PUT') {
          const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
          if (!auth.ok) {
            recordAndSend(auth.status, auth.payload);
            return;
          }
          const body = await readJsonBody(req);
          if (!Array.isArray(body.policies)) {
            recordAndSend(400, { error: 'Formato de políticas inválido.', code: 'VALIDATION_ERROR' });
            return;
          }
          tenantData.policies = body.policies as PolicyDto[];
          recordAndSend(200, { message: 'Políticas guardadas.', policies: tenantData.policies });
          return;
        }
      }

      if (pathname === '/api/store/coupons/validate' && method === 'POST') {
        const sess = this.resolveSessionUser(req, tenantData);
        const body = await readJsonBody(req);
        const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
        const subtotal = typeof body.subtotal === 'number' ? body.subtotal : 0;
        const coupon = tenantData.coupons.find((c) => c.code === code && c.isActive);
        if (!coupon) {
          recordAndSend(404, { error: 'Cupón no válido o inexistente.', code: 'COUPON_NOT_FOUND' });
          return;
        }
        if (coupon.assignedUserId) {
          if (!sess.record) {
            recordAndSend(401, { error: 'Inicia sesión para usar este cupón personal.', code: 'UNAUTHORIZED' });
            return;
          }
          if (sess.record.user.id !== coupon.assignedUserId) {
            recordAndSend(403, { error: 'Este cupón pertenece a otro usuario.', code: 'FORBIDDEN' });
            return;
          }
        }
        if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
          recordAndSend(400, { error: 'Este cupón ha expirado.', code: 'COUPON_EXPIRED' });
          return;
        }
        if (coupon.maxUses !== null && (coupon.usageCount ?? 0) >= coupon.maxUses) {
          recordAndSend(400, { error: 'Este cupón alcanzó el máximo de usos.', code: 'COUPON_MAX_USES' });
          return;
        }
        if (coupon.minOrderAmount !== null && subtotal < coupon.minOrderAmount) {
          recordAndSend(400, {
            error: `El monto mínimo para este cupón es $${coupon.minOrderAmount}.`,
            code: 'COUPON_MIN_AMOUNT'
          });
          return;
        }
        recordAndSend(200, { valid: true, coupon });
        return;
      }

      if (pathname === '/api/store/coupons' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        recordAndSend(200, { coupons: tenantData.coupons });
        return;
      }

      if (pathname === '/api/store/coupons' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
        const discountType = body.discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
        const discountValue = typeof body.discountValue === 'number' ? body.discountValue : 0;
        if (!code || discountValue <= 0 || (discountType === 'PERCENT' && discountValue > 100)) {
          recordAndSend(400, { error: 'Datos de cupón inválidos.', code: 'VALIDATION_ERROR' });
          return;
        }
        if (tenantData.coupons.some((c) => c.code === code)) {
          recordAndSend(409, { error: 'Ya existe un cupón con ese código.', code: 'UNIQUE_CONSTRAINT' });
          return;
        }
        const created: CouponDto = {
          id: `coup-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          code,
          description: typeof body.description === 'string' ? body.description : null,
          discountType,
          discountValue,
          minOrderAmount: typeof body.minOrderAmount === 'number' ? body.minOrderAmount : null,
          assignedUserId: null,
          maxUses: typeof body.maxUses === 'number' ? body.maxUses : null,
          isActive: true,
          expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : null,
          createdAt: new Date().toISOString(),
          usageCount: 0
        };
        tenantData.coupons.push(created);
        recordAndSend(201, { message: 'Cupón creado.', coupon: created });
        return;
      }

      const couponDelMatch = pathname.match(/^\/api\/store\/coupons\/([^/]+)$/);
      if (couponDelMatch && method === 'DELETE') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const id = decodeURIComponent(couponDelMatch[1]);
        const idx = tenantData.coupons.findIndex((c) => c.id === id);
        if (idx === -1) {
          recordAndSend(404, { error: 'Cupón no encontrado.', code: 'COUPON_NOT_FOUND' });
          return;
        }
        tenantData.coupons.splice(idx, 1);
        recordAndSend(200, { message: 'Cupón eliminado.' });
        return;
      }

      if (pathname === '/api/store/settings' && method === 'PUT') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const branchIdQuery = fullUrl.searchParams.get('branchId');
        const targetBranchId =
          typeof body.branchId === 'string' ? body.branchId : branchIdQuery;

        if (targetBranchId) {
          if (auth.user.role === 'BRANCH_ADMIN' && auth.user.branchId !== targetBranchId) {
            recordAndSend(403, { error: 'No autorizado para esta sucursal.', code: 'FORBIDDEN' });
            return;
          }
          const branch = tenantData.branches.find((b) => b.id === targetBranchId);
          if (!branch) {
            recordAndSend(404, { error: 'Sucursal no encontrada.', code: 'BRANCH_NOT_FOUND' });
            return;
          }
          if (typeof body.isOpen === 'boolean') branch.isOpen = body.isOpen;
          if (typeof body.isManuallyPaused === 'boolean') branch.isOpen = !body.isManuallyPaused;
          recordAndSend(200, {
            message: 'Estado de sucursal actualizado.',
            branch,
            status: tenantData.storeStatus
          });
          return;
        }

        if (!TENANT_ADMIN_ROLES.includes(auth.user.role)) {
          recordAndSend(403, { error: 'Solo el administrador del comercio puede modificar ajustes globales.', code: 'FORBIDDEN' });
          return;
        }
        if (typeof body.isManuallyPaused === 'boolean') {
          tenantData.storeStatus.isManuallyPaused = body.isManuallyPaused;
          tenantData.storeStatus.isOpen = !body.isManuallyPaused;
        }
        if (typeof body.isOpen === 'boolean') {
          tenantData.storeStatus.isOpen = body.isOpen;
          tenantData.storeStatus.isManuallyPaused = !body.isOpen;
        }
        if (typeof body.openTime === 'string') tenantData.storeStatus.openTime = body.openTime;
        if (typeof body.closeTime === 'string') tenantData.storeStatus.closeTime = body.closeTime;
        if (typeof body.deliveryFixedPrice === 'number') {
          tenantData.storeStatus.deliveryFixedPrice = body.deliveryFixedPrice;
        }
        if (typeof body.weatherSurchargeActive === 'boolean') {
          tenantData.storeStatus.weatherSurchargeActive = body.weatherSurchargeActive;
        }
        if (typeof body.weatherSurchargeAmount === 'number') {
          tenantData.storeStatus.weatherSurchargeAmount = body.weatherSurchargeAmount;
        }
        if (typeof body.junaebAcceptedText === 'string') {
          tenantData.storeStatus.junaebAcceptedText = body.junaebAcceptedText;
        }
        if (body.logoUrl !== undefined) {
          tenantData.branding.logoUrl = typeof body.logoUrl === 'string' ? body.logoUrl : null;
        }
        if (body.faviconUrl !== undefined) {
          tenantData.branding.faviconUrl = typeof body.faviconUrl === 'string' ? body.faviconUrl : null;
        }
        if (body.colorsJson && typeof body.colorsJson === 'object') {
          tenantData.branding.colors = {
            ...tenantData.branding.colors,
            ...(body.colorsJson as Record<string, string>)
          };
        }
        if (typeof body.fontFamily === 'string') {
          tenantData.branding.fontFamily = body.fontFamily;
        }
        if (body.enabledModulesJson && typeof body.enabledModulesJson === 'object') {
          tenantData.enabledModules = {
            ...tenantData.enabledModules,
            ...(body.enabledModulesJson as Partial<EnabledModules>)
          };
        }
        recordAndSend(200, {
          message: 'Configuración guardada.',
          settings: tenantData.storeStatus,
          status: tenantData.storeStatus
        });
        return;
      }

      if (pathname === '/api/store/branding/upload' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        await readRawBody(req);
        if (this.modes.mediaUploadUnavailable) {
          recordAndSend(503, { error: 'Almacenamiento de imágenes no configurado.', code: 'MEDIA_STORAGE_NOT_CONFIGURED' });
          return;
        }
        const sha = crypto.randomBytes(16).toString('hex');
        recordAndSend(201, {
          message: 'Imagen subida.',
          assetType: 'logo',
          media: {
            url: `https://cdn.e2e.local/branding/${sha}.png`,
            objectKey: `branding/${sha}.png`,
            provider: 'r2',
            mimeType: 'image/png',
            sizeBytes: 1024,
            sha256: sha
          }
        });
        return;
      }

      // ==================== Catalog & Modifiers Routes ====================
      if (pathname === '/api/products' && method === 'GET') {
        const branchId = fullUrl.searchParams.get('branchId');
        recordAndSend(200, this.getEffectiveCatalog(tenantData, branchId));
        return;
      }

      if (pathname === '/api/products/options' && method === 'GET') {
        recordAndSend(200, {
          customBuilderEnabled: tenantData.enabledModules.customBuilder,
          catalogOptions: tenantData.catalogOptions,
          modifierGroups: tenantData.modifierGroups
        });
        return;
      }

      if (pathname === '/api/products/options' && method === 'PUT') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        if (!tenantData.enabledModules.customBuilder) {
          recordAndSend(403, { error: 'Módulo customBuilder deshabilitado.', code: 'MODULE_DISABLED' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.catalogOptions && typeof body.catalogOptions === 'object') {
          tenantData.catalogOptions = body.catalogOptions as typeof tenantData.catalogOptions;
        }
        recordAndSend(200, { message: 'Opciones actualizadas.', catalogOptions: tenantData.catalogOptions });
        return;
      }

      if (pathname === '/api/products/media/upload' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        await readRawBody(req);
        if (this.modes.mediaUploadUnavailable) {
          recordAndSend(503, { error: 'Almacenamiento de imágenes no configurado.', code: 'MEDIA_STORAGE_NOT_CONFIGURED' });
          return;
        }
        const sha = crypto.randomBytes(16).toString('hex');
        recordAndSend(201, {
          message: 'Imagen de producto subida.',
          media: {
            url: `https://cdn.e2e.local/products/${sha}.png`,
            objectKey: `products/${sha}.png`,
            provider: 'r2',
            mimeType: 'image/png',
            sizeBytes: 2048,
            sha256: sha
          }
        });
        return;
      }

      if (pathname === '/api/products/categories' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name) {
          recordAndSend(400, { error: 'Nombre de categoría obligatorio.', code: 'VALIDATION_ERROR' });
          return;
        }
        const created: CategoryDto = {
          id: `cat-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          name,
          slug: typeof body.slug === 'string' ? body.slug : name.toLowerCase().replace(/\s+/g, '-'),
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : tenantData.categories.length + 1
        };
        tenantData.categories.push(created);
        recordAndSend(201, { message: 'Categoría creada.', category: created });
        return;
      }

      const catMatch = pathname.match(/^\/api\/products\/categories\/([^/]+)$/);
      if (catMatch && (method === 'PUT' || method === 'DELETE')) {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const catId = decodeURIComponent(catMatch[1]);
        const idx = tenantData.categories.findIndex((c) => c.id === catId);
        if (idx === -1) {
          recordAndSend(404, { error: 'Categoría no encontrada.', code: 'CATEGORY_NOT_FOUND' });
          return;
        }
        if (method === 'DELETE') {
          if (tenantData.products.some((p) => p.categoryId === catId)) {
            recordAndSend(400, { error: 'La categoría tiene productos asociados.', code: 'CATEGORY_HAS_PRODUCTS' });
            return;
          }
          tenantData.categories.splice(idx, 1);
          recordAndSend(200, { message: 'Categoría eliminada.' });
          return;
        }
        const body = await readJsonBody(req);
        if (typeof body.name === 'string') tenantData.categories[idx].name = body.name;
        if (typeof body.sortOrder === 'number') tenantData.categories[idx].sortOrder = body.sortOrder;
        recordAndSend(200, { message: 'Categoría actualizada.', category: tenantData.categories[idx] });
        return;
      }

      if (pathname === '/api/products/modifier-groups' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const groups = tenantData.modifierGroups.map((g) => ({
          ...g,
          assignedProductsCount: tenantData.products.filter((p) => p.modifierGroups.some((pmg) => pmg.groupId === g.id)).length
        }));
        recordAndSend(200, { modifierGroups: groups });
        return;
      }

      if (pathname === '/api/products/modifier-groups' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const selectionType = body.selectionType === 'MULTIPLE' ? 'MULTIPLE' : 'SINGLE';
        const minSelect = typeof body.minSelect === 'number' ? body.minSelect : selectionType === 'SINGLE' ? 1 : 0;
        const maxSelect = typeof body.maxSelect === 'number' ? body.maxSelect : 1;
        if (!name || (selectionType === 'SINGLE' && (minSelect > 1 || maxSelect !== 1)) || maxSelect < minSelect || maxSelect < 1) {
          recordAndSend(400, { error: 'Reglas de grupo modificador inválidas.', code: 'INVALID_MODIFIER_RULES' });
          return;
        }
        const groupId = `modgrp-${crypto.randomBytes(4).toString('hex')}`;
        const rawOpts = Array.isArray(body.options) ? body.options : [];
        const options: ModifierOptionDto[] = rawOpts.map((opt, idx) => {
          const rec = opt as Record<string, unknown>;
          return {
            id: `modopt-${crypto.randomBytes(4).toString('hex')}`,
            tenantId: tenantData.tenant.id,
            groupId,
            name: typeof rec.name === 'string' ? rec.name : `Opción ${idx + 1}`,
            priceDelta: typeof rec.priceDelta === 'number' ? rec.priceDelta : 0,
            isAvailable: typeof rec.isAvailable === 'boolean' ? rec.isAvailable : true,
            sortOrder: typeof rec.sortOrder === 'number' ? rec.sortOrder : idx + 1
          };
        });
        const created: ModifierGroupDto = {
          id: groupId,
          tenantId: tenantData.tenant.id,
          name,
          selectionType,
          minSelect,
          maxSelect,
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : tenantData.modifierGroups.length + 1,
          options
        };
        tenantData.modifierGroups.push(created);
        recordAndSend(201, { message: 'Grupo modificador creado.', modifierGroup: created });
        return;
      }

      const modGroupOptsMatch = pathname.match(/^\/api\/products\/modifier-groups\/([^/]+)\/options$/);
      if (modGroupOptsMatch && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const groupId = decodeURIComponent(modGroupOptsMatch[1]);
        const group = tenantData.modifierGroups.find((g) => g.id === groupId);
        if (!group) {
          recordAndSend(404, { error: 'Grupo no encontrado.', code: 'MODIFIER_GROUP_NOT_FOUND' });
          return;
        }
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const priceDelta = typeof body.priceDelta === 'number' ? body.priceDelta : 0;
        if (!name || priceDelta < 0) {
          recordAndSend(400, { error: 'Opción inválida.', code: 'VALIDATION_ERROR' });
          return;
        }
        const opt: ModifierOptionDto = {
          id: `modopt-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          groupId,
          name,
          priceDelta,
          isAvailable: typeof body.isAvailable === 'boolean' ? body.isAvailable : true,
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : group.options.length + 1
        };
        group.options.push(opt);
        recordAndSend(201, { message: 'Opción agregada.', modifierOption: opt });
        return;
      }

      const modGroupMatch = pathname.match(/^\/api\/products\/modifier-groups\/([^/]+)$/);
      if (modGroupMatch) {
        const groupId = decodeURIComponent(modGroupMatch[1]);
        const idx = tenantData.modifierGroups.findIndex((g) => g.id === groupId);
        if (method === 'GET') {
          const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
          if (!auth.ok) {
            recordAndSend(auth.status, auth.payload);
            return;
          }
          if (idx === -1) {
            recordAndSend(404, { error: 'Grupo no encontrado.', code: 'MODIFIER_GROUP_NOT_FOUND' });
            return;
          }
          recordAndSend(200, { modifierGroup: tenantData.modifierGroups[idx] });
          return;
        }
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        if (idx === -1) {
          recordAndSend(404, { error: 'Grupo no encontrado.', code: 'MODIFIER_GROUP_NOT_FOUND' });
          return;
        }
        if (method === 'DELETE') {
          tenantData.modifierGroups.splice(idx, 1);
          for (const p of tenantData.products) {
            p.modifierGroups = p.modifierGroups.filter((pmg) => pmg.groupId !== groupId);
          }
          recordAndSend(200, { message: 'Grupo eliminado.' });
          return;
        }
        if (method === 'PUT' || method === 'PATCH') {
          const body = await readJsonBody(req);
          const grp = tenantData.modifierGroups[idx];
          if (typeof body.name === 'string') grp.name = body.name;
          if (body.selectionType === 'SINGLE' || body.selectionType === 'MULTIPLE') {
            grp.selectionType = body.selectionType;
          }
          if (typeof body.minSelect === 'number') grp.minSelect = body.minSelect;
          if (typeof body.maxSelect === 'number') grp.maxSelect = body.maxSelect;
          recordAndSend(200, { message: 'Grupo actualizado.', modifierGroup: grp });
          return;
        }
      }

      const modOptMatch = pathname.match(/^\/api\/products\/modifier-options\/([^/]+)$/);
      if (modOptMatch && (method === 'PUT' || method === 'PATCH' || method === 'DELETE')) {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const optId = decodeURIComponent(modOptMatch[1]);
        for (const grp of tenantData.modifierGroups) {
          const optIdx = grp.options.findIndex((o) => o.id === optId);
          if (optIdx !== -1) {
            if (method === 'DELETE') {
              grp.options.splice(optIdx, 1);
              recordAndSend(200, { message: 'Opción eliminada.' });
              return;
            }
            const body = await readJsonBody(req);
            if (typeof body.name === 'string') grp.options[optIdx].name = body.name;
            if (typeof body.priceDelta === 'number') grp.options[optIdx].priceDelta = body.priceDelta;
            if (typeof body.isAvailable === 'boolean') grp.options[optIdx].isAvailable = body.isAvailable;
            recordAndSend(200, { message: 'Opción actualizada.', modifierOption: grp.options[optIdx] });
            return;
          }
        }
        recordAndSend(404, { error: 'Opción no encontrada.', code: 'MODIFIER_OPTION_NOT_FOUND' });
        return;
      }

      if (pathname === '/api/products' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const categoryId = typeof body.categoryId === 'string' ? body.categoryId : '';
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const price = typeof body.price === 'number' ? body.price : -1;
        const cat = tenantData.categories.find((c) => c.id === categoryId);
        if (!cat) {
          recordAndSend(404, { error: 'Categoría no encontrada.', code: 'CATEGORY_NOT_FOUND' });
          return;
        }
        if (!name || price < 0) {
          recordAndSend(400, { error: 'Nombre y precio válido son obligatorios.', code: 'VALIDATION_ERROR' });
          return;
        }
        const modIds = Array.isArray(body.modifierGroupIds) ? (body.modifierGroupIds as string[]) : [];
        const assignedGroups = modIds
          .map((gid, i) => {
            const grp = tenantData.modifierGroups.find((g) => g.id === gid);
            return grp ? { id: `pmg-${crypto.randomBytes(3).toString('hex')}`, groupId: gid, sortOrder: i + 1, group: grp } : null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const created: ProductDto = {
          id: `prod-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          categoryId,
          category: cat,
          name,
          description: typeof body.description === 'string' ? body.description : '',
          price,
          basePrice: price,
          imageUrl: typeof body.imageUrl === 'string' && body.imageUrl ? body.imageUrl : '/assets/logo.png',
          isFeaturedSlide: Boolean(body.isFeaturedSlide),
          isAvailable: body.isAvailable !== false,
          globalAvailable: body.isAvailable !== false,
          allowIngredientSwap: Boolean(body.allowIngredientSwap),
          optionsJson: (body.optionsJson as ProductDto['optionsJson']) ?? null,
          modifierGroups: assignedGroups,
          createdAt: new Date().toISOString()
        };
        tenantData.products.push(created);
        for (const b of tenantData.branches) {
          tenantData.branchProducts.push({
            id: `bp-${b.id}-${created.id}`,
            tenantId: tenantData.tenant.id,
            branchId: b.id,
            productId: created.id,
            isAvailable: created.isAvailable,
            customPrice: null,
            isPaused: false
          });
        }
        recordAndSend(201, { message: 'Producto creado.', product: created });
        return;
      }

      const prodModDetachMatch = pathname.match(/^\/api\/products\/([^/]+)\/modifier-groups\/([^/]+)$/);
      if (prodModDetachMatch && (method === 'POST' || method === 'DELETE')) {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const productId = decodeURIComponent(prodModDetachMatch[1]);
        const groupId = decodeURIComponent(prodModDetachMatch[2]);
        const prod = tenantData.products.find((p) => p.id === productId);
        if (!prod) {
          recordAndSend(404, { error: 'Producto no encontrado.', code: 'PRODUCT_NOT_FOUND' });
          return;
        }
        if (method === 'DELETE') {
          prod.modifierGroups = prod.modifierGroups.filter((pmg) => pmg.groupId !== groupId);
          recordAndSend(200, { message: 'Grupo desvinculado.' });
          return;
        }
        const grp = tenantData.modifierGroups.find((g) => g.id === groupId);
        if (!grp) {
          recordAndSend(404, { error: 'Grupo no encontrado.', code: 'MODIFIER_GROUP_NOT_FOUND' });
          return;
        }
        const assignment = {
          id: `pmg-${crypto.randomBytes(3).toString('hex')}`,
          groupId,
          sortOrder: prod.modifierGroups.length + 1,
          group: grp
        };
        prod.modifierGroups.push(assignment);
        recordAndSend(201, { message: 'Grupo asignado.', assignment });
        return;
      }

      const prodModMatch = pathname.match(/^\/api\/products\/([^/]+)\/modifier-groups$/);
      if (prodModMatch && (method === 'GET' || method === 'PUT')) {
        const productId = decodeURIComponent(prodModMatch[1]);
        const prod = tenantData.products.find((p) => p.id === productId);
        if (method === 'GET') {
          const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
          if (!auth.ok) {
            recordAndSend(auth.status, auth.payload);
            return;
          }
          if (!prod) {
            recordAndSend(404, { error: 'Producto no encontrado.', code: 'PRODUCT_NOT_FOUND' });
            return;
          }
          recordAndSend(200, { modifierGroups: prod.modifierGroups });
          return;
        }
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        if (!prod) {
          recordAndSend(404, { error: 'Producto no encontrado.', code: 'PRODUCT_NOT_FOUND' });
          return;
        }
        const body = await readJsonBody(req);
        const groupEntries: Array<{ groupId: string; sortOrder: number }> = Array.isArray(body.groups)
          ? (body.groups as Array<{ groupId?: string; sortOrder?: number }>)
              .filter((g) => typeof g.groupId === 'string')
              .map((g, i) => ({ groupId: g.groupId as string, sortOrder: typeof g.sortOrder === 'number' ? g.sortOrder : i + 1 }))
          : Array.isArray(body.groupIds)
            ? (body.groupIds as string[]).map((gid, i) => ({ groupId: gid, sortOrder: i + 1 }))
            : [];
        prod.modifierGroups = groupEntries
          .map((entry) => {
            const grp = tenantData.modifierGroups.find((g) => g.id === entry.groupId);
            return grp
              ? {
                  id: `pmg-${crypto.randomBytes(3).toString('hex')}`,
                  groupId: entry.groupId,
                  sortOrder: entry.sortOrder,
                  group: grp
                }
              : null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);
        recordAndSend(200, { message: 'Grupos actualizados.', modifierGroups: prod.modifierGroups });
        return;
      }

      const prodAvailMatch = pathname.match(/^\/api\/products\/([^/]+)\/availability$/);
      if (prodAvailMatch && method === 'PATCH') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const productId = decodeURIComponent(prodAvailMatch[1]);
        const prod = tenantData.products.find((p) => p.id === productId);
        if (!prod) {
          recordAndSend(404, { error: 'Producto no encontrado.', code: 'PRODUCT_NOT_FOUND' });
          return;
        }
        const body = await readJsonBody(req);
        const branchId = typeof body.branchId === 'string' ? body.branchId : null;
        if (branchId) {
          if (auth.user.role === 'BRANCH_ADMIN' && auth.user.branchId !== branchId) {
            recordAndSend(403, { error: 'No autorizado para otra sucursal.', code: 'FORBIDDEN' });
            return;
          }
          if (body.customPrice !== undefined && !TENANT_ADMIN_ROLES.includes(auth.user.role)) {
            recordAndSend(403, { error: 'Solo TENANT_ADMIN puede fijar precios personalizados.', code: 'FORBIDDEN' });
            return;
          }
          let bp = tenantData.branchProducts.find((item) => item.branchId === branchId && item.productId === productId);
          if (!bp) {
            bp = {
              id: `bp-${branchId}-${productId}`,
              tenantId: tenantData.tenant.id,
              branchId,
              productId,
              isAvailable: true,
              customPrice: null,
              isPaused: false
            };
            tenantData.branchProducts.push(bp);
          }
          if (typeof body.isAvailable === 'boolean') bp.isAvailable = body.isAvailable;
          if (typeof body.isPaused === 'boolean') bp.isPaused = body.isPaused;
          if (body.customPrice === null || typeof body.customPrice === 'number') {
            bp.customPrice = body.customPrice as number | null;
          }
          recordAndSend(200, { message: 'Disponibilidad de sucursal actualizada.', branchProduct: bp });
          return;
        }
        if (!TENANT_ADMIN_ROLES.includes(auth.user.role)) {
          recordAndSend(403, { error: 'Solo TENANT_ADMIN puede cambiar disponibilidad global.', code: 'FORBIDDEN' });
          return;
        }
        if (typeof body.isAvailable === 'boolean') {
          prod.isAvailable = body.isAvailable;
          prod.globalAvailable = body.isAvailable;
        }
        recordAndSend(200, { message: 'Disponibilidad global actualizada.', product: prod });
        return;
      }

      const prodMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
      if (prodMatch && (method === 'PUT' || method === 'DELETE')) {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const productId = decodeURIComponent(prodMatch[1]);
        const idx = tenantData.products.findIndex((p) => p.id === productId);
        if (idx === -1) {
          recordAndSend(404, { error: 'Producto no encontrado.', code: 'PRODUCT_NOT_FOUND' });
          return;
        }
        if (method === 'DELETE') {
          const referencedInOrder = tenantData.orders.some((o) =>
            o.items.some((item) => item.productId === productId)
          );
          if (referencedInOrder) {
            tenantData.products[idx].isAvailable = false;
            tenantData.products[idx].globalAvailable = false;
            recordAndSend(200, { message: 'Producto archivado por historial de órdenes.', archived: true });
            return;
          }
          tenantData.products.splice(idx, 1);
          recordAndSend(200, { message: 'Producto eliminado.', archived: false });
          return;
        }
        const body = await readJsonBody(req);
        const prod = tenantData.products[idx];
        if (typeof body.categoryId === 'string' && body.categoryId.trim()) {
          const cat = tenantData.categories.find((c) => c.id === body.categoryId);
          if (!cat) {
            recordAndSend(404, { error: 'Categoría no encontrada.', code: 'CATEGORY_NOT_FOUND' });
            return;
          }
          prod.categoryId = cat.id;
          prod.category = cat;
        }
        if (typeof body.name === 'string') prod.name = body.name;
        if (typeof body.description === 'string') prod.description = body.description;
        if (typeof body.price === 'number') {
          if (body.price < 0) {
            recordAndSend(400, { error: 'Precio inválido.', code: 'VALIDATION_ERROR' });
            return;
          }
          prod.price = body.price;
          prod.basePrice = body.price;
        }
        if (typeof body.imageUrl === 'string') prod.imageUrl = body.imageUrl;
        if (typeof body.isFeaturedSlide === 'boolean') prod.isFeaturedSlide = body.isFeaturedSlide;
        if (typeof body.allowIngredientSwap === 'boolean') prod.allowIngredientSwap = body.allowIngredientSwap;
        if (body.optionsJson !== undefined) {
          prod.optionsJson =
            body.optionsJson && typeof body.optionsJson === 'object'
              ? { ...(prod.optionsJson ?? {}), ...(body.optionsJson as Record<string, unknown>) }
              : null;
        }
        if (body.discountBadge !== undefined) {
          prod.optionsJson = {
            ...(prod.optionsJson ?? {}),
            discountBadge: typeof body.discountBadge === 'string' ? body.discountBadge : null
          };
        }
        if (body.oldPrice !== undefined) {
          const parsedOld = body.oldPrice === null || body.oldPrice === '' ? null : Number(body.oldPrice);
          prod.optionsJson = {
            ...(prod.optionsJson ?? {}),
            oldPrice: typeof parsedOld === 'number' && !Number.isNaN(parsedOld) ? parsedOld : null
          };
        }
        if (typeof body.isAvailable === 'boolean') {
          prod.isAvailable = body.isAvailable;
          prod.globalAvailable = body.isAvailable;
        }
        if (Array.isArray(body.modifierGroupIds)) {
          prod.modifierGroups = (body.modifierGroupIds as string[])
            .map((gid, i) => {
              const grp = tenantData.modifierGroups.find((g) => g.id === gid);
              return grp ? { id: `pmg-${crypto.randomBytes(3).toString('hex')}`, groupId: gid, sortOrder: i + 1, group: grp } : null;
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
        }
        recordAndSend(200, { message: 'Producto actualizado.', product: prod });
        return;
      }

      // ==================== Auth Routes ====================
      if (pathname === '/api/auth/captcha-config' && method === 'GET') {
        recordAndSend(200, {
          enabled: this.modes.captchaEnabled,
          siteKey: this.modes.captchaEnabled ? this.modes.turnstileSiteKey : ''
        });
        return;
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(200, {
            authenticated: false,
            googleOAuthConfigured: this.modes.simulateGoogleOAuthConfigured,
            user: null
          });
          return;
        }
        const needsOnboarding =
          normalizeRole(sess.record.user.role) === 'CLIENT' &&
          (!sess.record.user.phone || sess.record.addresses.length === 0);
        recordAndSend(200, {
          authenticated: true,
          googleOAuthConfigured: this.modes.simulateGoogleOAuthConfigured,
          needsOnboarding,
          user: { ...sanitizeUser(sess.record.user), addresses: sess.record.addresses }
        });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const token = body.turnstileToken ?? body['cf-turnstile-response'];
        const userRec = tenantData.users.find((u) => u.user.email.toLowerCase() === email);
        if (!userRec) {
          recordAndSend(401, { error: 'Credenciales inválidas.', code: 'INVALID_CREDENTIALS' });
          return;
        }
        if (userRec.lockedUntil && userRec.lockedUntil > Date.now()) {
          recordAndSend(
            423,
            {
              error: 'Cuenta bloqueada temporalmente.',
              code: 'ACCOUNT_LOCKED',
              lockedUntil: new Date(userRec.lockedUntil).toISOString(),
              retryAfterSeconds: 900
            },
            { 'Retry-After': '900' }
          );
          return;
        }
        if (userRec.failedAttempts >= 2 && !this.validateTurnstile(token)) {
          recordAndSend(400, {
            error: 'Verificación de seguridad requerida.',
            code: 'CAPTCHA_REQUIRED',
            requiresCaptcha: true
          });
          return;
        }
        if (userRec.password !== password) {
          userRec.failedAttempts += 1;
          if (userRec.failedAttempts >= 5) {
            userRec.lockedUntil = Date.now() + 900_000;
            recordAndSend(
              423,
              {
                error: 'Demasiados intentos fallidos.',
                code: 'ACCOUNT_LOCKED',
                lockedUntil: new Date(userRec.lockedUntil).toISOString(),
                retryAfterSeconds: 900
              },
              { 'Retry-After': '900' }
            );
            return;
          }
          recordAndSend(401, {
            error: 'Credenciales inválidas.',
            code: 'INVALID_CREDENTIALS',
            requiresCaptcha: userRec.failedAttempts >= 2
          });
          return;
        }
        if (userRec.user.isActive === false) {
          recordAndSend(403, { error: 'Cuenta suspendida o inactiva.', code: 'ACCOUNT_INACTIVE' });
          return;
        }
        userRec.failedAttempts = 0;
        userRec.lockedUntil = null;
        const cookie = this.createSessionCookie(userRec, tenantData.tenant.id);
        recordAndSend(200, { message: 'Sesión iniciada.', user: sanitizeUser(userRec.user) }, { 'Set-Cookie': cookie });
        return;
      }

      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await readJsonBody(req);
        const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
        const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const token = body.turnstileToken ?? body['cf-turnstile-response'];
        if (!this.validateTurnstile(token)) {
          recordAndSend(400, {
            error: 'Completa la verificación Turnstile.',
            code: 'CAPTCHA_FAILED',
            requiresCaptcha: true
          });
          return;
        }
        if (!firstName || !email.includes('@') || password.length < 8) {
          recordAndSend(400, { error: 'Datos de registro inválidos.', code: 'VALIDATION_ERROR' });
          return;
        }
        if (tenantData.users.some((u) => u.user.email.toLowerCase() === email)) {
          recordAndSend(409, { error: 'El correo ya está registrado.', code: 'UNIQUE_CONSTRAINT' });
          return;
        }
        const createdUser: StoredUserRecord = {
          user: {
            id: `usr-${crypto.randomBytes(4).toString('hex')}`,
            tenantId: tenantData.tenant.id,
            email,
            emailVerified: false,
            firstName,
            lastName,
            marketingOptIn: Boolean(body.marketingOptIn),
            marketingOptInAt: body.marketingOptIn ? new Date().toISOString() : null,
            role: 'CLIENT',
            branchId: null,
            isActive: true,
            createdAt: new Date().toISOString()
          },
          password,
          tokenVersion: 1,
          failedAttempts: 0,
          lockedUntil: null,
          addresses: []
        };
        tenantData.users.push(createdUser);
        const cookie = this.createSessionCookie(createdUser, tenantData.tenant.id);
        recordAndSend(
          201,
          {
            message: 'Cuenta creada exitosamente.',
            user: sanitizeUser(createdUser.user),
            emailSent: true,
            emailSimulated: true,
            emailMode: 'SIMULATED',
            emailError: null
          },
          { 'Set-Cookie': cookie }
        );
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const cookies = parseCookies(getHeaderString(req, 'cookie'));
        if (cookies.sushi_session) {
          this.sessions.delete(cookies.sushi_session);
        }
        recordAndSend(200, { message: 'Sesión cerrada exitosamente.' }, { 'Set-Cookie': this.clearSessionCookieHeader() });
        return;
      }

      if (pathname === '/api/auth/resend-verification' && method === 'POST') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        recordAndSend(200, {
          message: 'Correo de verificación reenviado.',
          alreadyVerified: Boolean(sess.record.user.emailVerified),
          emailSent: true,
          emailSimulated: true,
          emailMode: 'SIMULATED',
          emailError: null
        });
        return;
      }

      if (pathname === '/api/auth/google' && method === 'GET') {
        const rawOrigin = fullUrl.searchParams.get('returnOrigin');
        if (rawOrigin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(rawOrigin)) {
          recordAndSend(400, {
            error: 'El origen de retorno no está autorizado para este tenant.',
            code: 'INVALID_RETURN_ORIGIN'
          });
          return;
        }
        const returnOrigin = resolveReturnBase(rawOrigin);
        if (!this.modes.simulateGoogleOAuthConfigured) {
          recordAndRedirect(`${returnOrigin}/perfil.html?oauth=unconfigured`);
          return;
        }
        const state = `${tenantData.tenant.slug}:${crypto.randomBytes(8).toString('hex')}`;
        recordAndRedirect(
          `https://accounts.google.com/o/oauth2/v2/auth?client_id=e2e-stub&redirect_uri=${encodeURIComponent(`${returnOrigin}/api/auth/google/callback`)}&response_type=code&state=${encodeURIComponent(state)}`
        );
        return;
      }

      if (pathname === '/api/auth/dev-login' && method === 'GET') {
        const modeParam = (fullUrl.searchParams.get('mode') || 'complete').toLowerCase().trim();
        const isNewMode = modeParam === 'new';
        const returnOrigin = resolveReturnBase(fullUrl.searchParams.get('returnOrigin'));
        const email = isNewMode ? 'dev.new@sushi1010.local' : 'dev.complete@sushi1010.local';
        let userRec = tenantData.users.find((u) => u.user.email.toLowerCase() === email);
        if (!userRec) {
          userRec = {
            user: {
              id: `usr-dev-${crypto.randomBytes(3).toString('hex')}`,
              tenantId: tenantData.tenant.id,
              email,
              emailVerified: true,
              firstName: isNewMode ? 'Cliente' : 'Valentina',
              lastName: isNewMode ? 'Nuevo QA' : 'Soto QA',
              phone: isNewMode ? undefined : '+56987654321',
              gender: isNewMode ? undefined : 'Femenino',
              role: 'CLIENT',
              branchId: null,
              isActive: true,
              createdAt: new Date().toISOString()
            },
            password: 'DevPassword1!',
            tokenVersion: 1,
            failedAttempts: 0,
            lockedUntil: null,
            addresses: isNewMode
              ? []
              : [
                  {
                    id: `addr-dev-${crypto.randomBytes(3).toString('hex')}`,
                    tenantId: tenantData.tenant.id,
                    label: 'Casa',
                    streetAndNumber: 'San Martín 120, Rancagua',
                    apartmentOrFloor: 'Depto 302',
                    deliveryNotes: 'Conserjería',
                    lat: -34.1708,
                    lng: -70.7444,
                    isDefault: true
                  }
                ]
          };
          tenantData.users.push(userRec);
        }
        const cookie = this.createSessionCookie(userRec, tenantData.tenant.id);
        recordAndRedirect(`${returnOrigin}/perfil.html`, { 'Set-Cookie': cookie });
        return;
      }

      if (pathname === '/api/auth/verify-email' && method === 'GET') {
        const tok = (fullUrl.searchParams.get('token') || '').trim();
        const returnOrigin = resolveReturnBase(fullUrl.searchParams.get('returnOrigin'));
        if (tok === 'expired') {
          recordAndRedirect(`${returnOrigin}/perfil.html?verified=expired`);
          return;
        }
        const matchedUser =
          tenantData.users.find((u) => u.user.id === tok || u.user.email.toLowerCase() === tok.toLowerCase()) ??
          (tok === 'valid' ? tenantData.users.find((u) => normalizeRole(u.user.role) === 'CLIENT') : undefined);
        if (!matchedUser) {
          recordAndRedirect(`${returnOrigin}/perfil.html?verified=invalid`);
          return;
        }
        matchedUser.user.emailVerified = true;
        recordAndRedirect(`${returnOrigin}/perfil.html?verified=1`);
        return;
      }

      if (pathname === '/api/auth/unsubscribe-marketing' && method === 'GET') {
        const tok = (fullUrl.searchParams.get('token') || '').trim();
        const returnOrigin = resolveReturnBase(fullUrl.searchParams.get('returnOrigin'));
        const matchedUser =
          tenantData.users.find((u) => u.user.id === tok || u.user.email.toLowerCase() === tok.toLowerCase()) ??
          (tok === 'valid' ? tenantData.users.find((u) => normalizeRole(u.user.role) === 'CLIENT') : undefined);
        if (!matchedUser || matchedUser.user.isActive === false) {
          recordAndRedirect(`${returnOrigin}/perfil.html?unsubscribed=invalid`);
          return;
        }
        matchedUser.user.marketingOptIn = false;
        matchedUser.user.marketingOptOutAt = new Date().toISOString();
        matchedUser.user.privacyConsentVersion = '2026-CL-21719';
        tenantData.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(4).toString('hex')}`,
          branchId: null,
          action: 'REVOKE_MARKETING_CONSENT',
          details: 'Titular revocó comunicaciones de fidelización mediante enlace directo (Ley N° 21.719).',
          userEmail: matchedUser.user.email,
          branchCommune: 'Global',
          createdAt: new Date().toISOString()
        });
        recordAndRedirect(`${returnOrigin}/perfil.html?unsubscribed=1`);
        return;
      }

      if ((pathname === '/api/auth/admin/login' || pathname === '/api/auth/admin-login') && method === 'POST') {
        const body = await readJsonBody(req);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const token = body.turnstileToken ?? body['cf-turnstile-response'];
        if (!this.validateTurnstile(token)) {
          recordAndSend(400, {
            error: 'Completa la verificación Cloudflare Turnstile.',
            code: 'CAPTCHA_FAILED',
            requiresCaptcha: true
          });
          return;
        }
        const userRec = tenantData.users.find((u) => u.user.email.toLowerCase() === email);
        if (!userRec) {
          recordAndSend(401, { error: 'Credenciales inválidas.', code: 'INVALID_CREDENTIALS' });
          return;
        }
        if (userRec.lockedUntil && userRec.lockedUntil > Date.now()) {
          recordAndSend(
            423,
            {
              error: 'Cuenta bloqueada temporalmente.',
              code: 'ACCOUNT_LOCKED',
              lockedUntil: new Date(userRec.lockedUntil).toISOString(),
              retryAfterSeconds: 900
            },
            { 'Retry-After': '900' }
          );
          return;
        }
        if (!OPERATIONAL_ROLES.includes(normalizeRole(userRec.user.role))) {
          recordAndSend(403, { error: 'Acceso denegado para rol cliente.', code: 'FORBIDDEN' });
          return;
        }
        if (userRec.password !== password) {
          userRec.failedAttempts += 1;
          if (userRec.failedAttempts >= 5) {
            userRec.lockedUntil = Date.now() + 900_000;
            recordAndSend(
              423,
              {
                error: 'Cuenta bloqueada por múltiples intentos.',
                code: 'ACCOUNT_LOCKED',
                lockedUntil: new Date(userRec.lockedUntil).toISOString(),
                retryAfterSeconds: 900
              },
              { 'Retry-After': '900' }
            );
            return;
          }
          recordAndSend(401, { error: 'Credenciales inválidas.', code: 'INVALID_CREDENTIALS' });
          return;
        }
        if (userRec.user.isActive === false) {
          recordAndSend(403, { error: 'Cuenta suspendida o inactiva.', code: 'ACCOUNT_INACTIVE' });
          return;
        }
        userRec.failedAttempts = 0;
        userRec.lockedUntil = null;
        const cookie = this.createSessionCookie(userRec, tenantData.tenant.id);
        recordAndSend(200, { message: 'Acceso corporativo exitoso.', user: sanitizeUser(userRec.user) }, { 'Set-Cookie': cookie });
        return;
      }

      if ((pathname === '/api/auth/admin/forgot-password' || pathname === '/api/auth/admin-forgot-password') && method === 'POST') {
        const body = await readJsonBody(req);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const token = body.turnstileToken ?? body['cf-turnstile-response'];
        if (!this.validateTurnstile(token)) {
          recordAndSend(400, {
            error: 'Completa la verificación Cloudflare Turnstile.',
            code: 'CAPTCHA_FAILED',
            requiresCaptcha: true
          });
          return;
        }
        const userRec = tenantData.users.find(
          (u) => u.user.email.toLowerCase() === email && OPERATIONAL_ROLES.includes(normalizeRole(u.user.role))
        );
        if (userRec) {
          const resetToken = crypto.randomBytes(32).toString('hex');
          this.resetTokens.set(resetToken, {
            email,
            tenantId: tenantData.tenant.id,
            expiresAt: Date.now() + 15 * 60_000,
            used: false
          });
          this.lastResetTokenByEmail.set(email, resetToken);
        }
        recordAndSend(200, {
          message: 'Si el correo corresponde a una cuenta habilitada, recibirás un enlace en minutos.'
        });
        return;
      }

      if ((pathname === '/api/auth/admin/reset-password' || pathname === '/api/auth/admin-reset-password') && method === 'POST') {
        const body = await readJsonBody(req);
        const token = typeof body.token === 'string' ? body.token.trim() : '';
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        const rec = this.resetTokens.get(token);
        if (!rec || rec.tenantId !== tenantData.tenant.id) {
          recordAndSend(400, { error: 'Token de recuperación inválido.', code: 'INVALID_RESET_TOKEN' });
          return;
        }
        if (rec.used) {
          recordAndSend(400, { error: 'Este token ya fue utilizado.', code: 'RESET_TOKEN_USED' });
          return;
        }
        if (rec.expiresAt < Date.now()) {
          recordAndSend(400, { error: 'El token expiró.', code: 'RESET_TOKEN_EXPIRED' });
          return;
        }
        if (!isStrongPassword(newPassword)) {
          recordAndSend(400, {
            error: 'La contraseña debe tener al menos 8 caracteres, mayúscula, minúscula y número.',
            code: 'VALIDATION_ERROR'
          });
          return;
        }
        const userRec = tenantData.users.find((u) => u.user.email.toLowerCase() === rec.email);
        if (!userRec) {
          recordAndSend(400, { error: 'Usuario no encontrado.', code: 'INVALID_RESET_TOKEN' });
          return;
        }
        userRec.password = newPassword;
        userRec.tokenVersion += 1;
        rec.used = true;
        recordAndSend(
          200,
          { message: 'Contraseña restablecida.', sessionRevoked: true },
          { 'Set-Cookie': this.clearSessionCookieHeader() }
        );
        return;
      }

      if ((pathname === '/api/auth/change-password' || pathname === '/api/admin/change-password') && method === 'POST') {
        const auth = this.requireRole(req, tenantData, OPERATIONAL_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        if (auth.record.password !== currentPassword) {
          recordAndSend(401, { error: 'Contraseña actual incorrecta.', code: 'INVALID_CURRENT_PASSWORD' });
          return;
        }
        if (currentPassword === newPassword) {
          recordAndSend(400, { error: 'La nueva contraseña debe ser distinta a la actual.', code: 'SAME_PASSWORD' });
          return;
        }
        if (!isStrongPassword(newPassword)) {
          recordAndSend(400, { error: 'Contraseña débil.', code: 'VALIDATION_ERROR' });
          return;
        }
        auth.record.password = newPassword;
        auth.record.tokenVersion += 1;
        recordAndSend(
          200,
          { message: 'Contraseña actualizada.', sessionRevoked: true },
          { 'Set-Cookie': this.clearSessionCookieHeader() }
        );
        return;
      }

      // ==================== Orders & Payments Routes ====================
      if (pathname === '/api/orders/checkout' && method === 'POST') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!tenantData.storeStatus.isOpen || tenantData.storeStatus.isManuallyPaused) {
          recordAndSend(403, { error: 'La tienda se encuentra cerrada.', storeStatus: tenantData.storeStatus });
          return;
        }
        const body = await readJsonBody(req);
        if (body.acceptedTerms !== true || body.acceptedPrivacy !== true) {
          recordAndSend(400, {
            error: 'Debes aceptar los Términos y Condiciones y la Política de Privacidad.',
            code: 'VALIDATION_ERROR'
          });
          return;
        }
        const items = Array.isArray(body.items) ? (body.items as CartItem[]) : [];
        if (items.length === 0) {
          recordAndSend(400, { error: 'Tu carrito está vacío.', code: 'VALIDATION_ERROR' });
          return;
        }
        const deliveryType: DeliveryType = body.deliveryType === 'PICKUP' ? 'PICKUP' : 'DELIVERY';
        const branchId = typeof body.branchId === 'string' ? body.branchId : tenantData.branches[0]?.id ?? '';
        const branch = tenantData.branches.find((b) => b.id === branchId);
        if (!branch) {
          recordAndSend(404, { error: 'Sucursal no encontrada.', code: 'BRANCH_NOT_FOUND' });
          return;
        }
        if (!branch.isOpen) {
          recordAndSend(403, { error: 'La sucursal seleccionada está pausada.', code: 'BRANCH_PAUSED' });
          return;
        }

        const addrObj = (body.address && typeof body.address === 'object' ? body.address : {}) as Record<string, unknown>;
        let deliveryFee = 0;
        if (deliveryType === 'DELIVERY') {
          const quote = this.computeDeliveryQuote(tenantData, {
            branchId: branch.id,
            lat: typeof addrObj.lat === 'number' ? addrObj.lat : branch.lat,
            lng: typeof addrObj.lng === 'number' ? addrObj.lng : branch.lng
          });
          const qPayload = quote.payload as Record<string, unknown>;
          if (!qPayload.deliverable) {
            recordAndSend(400, { error: 'Fuera de radio de reparto.', deliveryQuote: qPayload });
            return;
          }
          deliveryFee = typeof qPayload.fee === 'number' ? qPayload.fee : branch.deliveryBaseFee;
        }

        if (body.dteType === 'FACTURA') {
          const billing = body.billing as DteBillingInfo | null | undefined;
          if (
            !billing ||
            !isValidMod11Rut(billing.rut) ||
            billing.razonSocial.trim().length < 2 ||
            billing.giro.trim().length < 3 ||
            billing.direccion.trim().length < 4 ||
            billing.comuna.trim().length < 2
          ) {
            recordAndSend(400, { error: 'Datos de facturación SII inválidos.', code: 'VALIDATION_ERROR' });
            return;
          }
        }

        let subtotal = 0;
        const orderId = `ord-${crypto.randomBytes(4).toString('hex')}`;
        const orderItems: OrderItemDto[] = [];
        for (const item of items) {
          const catalogView = this.getEffectiveCatalog(tenantData, branch.id);
          const prod = catalogView.products.find((p) => p.id === item.productId);
          if (!prod || !prod.isAvailable) {
            recordAndSend(400, { error: `Producto no disponible: ${item.productId}`, code: 'PRODUCT_UNAVAILABLE' });
            return;
          }
          const modDelta = (item.selectedModifiers ?? []).reduce((acc, m) => acc + (m.priceDelta || 0), 0);
          const addonDelta = (item.selectedAddons ?? []).reduce((acc, a) => {
            if (typeof a === 'object' && typeof a.price === 'number') return acc + a.price;
            return acc;
          }, 0);
          const unitPrice = prod.price + modDelta + addonDelta;
          subtotal += unitPrice * item.quantity;
          orderItems.push({
            id: `oi-${crypto.randomBytes(3).toString('hex')}`,
            orderId,
            productId: prod.id,
            productName: prod.name,
            unitPrice,
            quantity: item.quantity,
            customizationsJson: {
              selectedModifiers: item.selectedModifiers,
              rollBreakdown: item.rollBreakdown,
              includedExtras: item.includedExtras,
              selectedFillings: normalizeSelectedRefs(item.selectedFillings),
              selectedAddons: normalizeSelectedRefs(item.selectedAddons),
              notes: item.notes
            }
          });
        }

        let discountTotal = 0;
        const couponCode = typeof body.couponCode === 'string' && body.couponCode.trim() ? body.couponCode.trim().toUpperCase() : null;
        if (couponCode) {
          const coup = tenantData.coupons.find((c) => c.code === couponCode && c.isActive);
          if (!coup) {
            recordAndSend(400, { error: 'Cupón inválido.', code: 'COUPON_INVALID' });
            return;
          }
          if (coup.assignedUserId) {
            if (!sess.record) {
              recordAndSend(401, { error: 'Inicia sesión para usar este cupón personal.', code: 'UNAUTHORIZED' });
              return;
            }
            if (sess.record.user.id !== coup.assignedUserId) {
              recordAndSend(403, { error: 'Este cupón pertenece a otro usuario.', code: 'FORBIDDEN' });
              return;
            }
          }
          if (coup.expiresAt && new Date(coup.expiresAt).getTime() < Date.now()) {
            recordAndSend(400, { error: 'Este cupón ha expirado.', code: 'COUPON_EXPIRED' });
            return;
          }
          if (coup.maxUses !== null && (coup.usageCount ?? 0) >= coup.maxUses) {
            recordAndSend(400, { error: 'Este cupón alcanzó el máximo de usos.', code: 'COUPON_MAX_USES' });
            return;
          }
          if (coup.minOrderAmount !== null && subtotal < coup.minOrderAmount) {
            recordAndSend(400, {
              error: `El monto mínimo para este cupón es $${coup.minOrderAmount}.`,
              code: 'COUPON_MIN_AMOUNT'
            });
            return;
          }
          coup.usageCount = (coup.usageCount ?? 0) + 1;
          discountTotal =
            coup.discountType === 'PERCENT'
              ? Math.round((subtotal * coup.discountValue) / 100)
              : Math.min(subtotal, coup.discountValue);
        }

        const totalAmount = Math.max(0, subtotal - discountTotal + deliveryFee);
        const orderNumber = this.db.nextOrderNumber++;
        const rawMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.toUpperCase() : 'MERCADOPAGO';
        const paymentMethod: PaymentMethodCode =
          rawMethod === 'TRANSBANK' || rawMethod === 'EFECTIVO' || rawMethod === 'TRANSFERENCIA'
            ? rawMethod
            : 'MERCADOPAGO';
        const guestToken = signGuestToken(orderId);
        const mpOrderId = paymentMethod === 'MERCADOPAGO' ? `MP-${orderNumber}` : null;
        const isOnlineGateway = paymentMethod === 'MERCADOPAGO' || paymentMethod === 'TRANSBANK';

        const order: OrderDto = {
          id: orderId,
          tenantId: tenantData.tenant.id,
          orderNumber,
          userId: sess.record?.user.id ?? null,
          branchId: branch.id,
          channel: 'WEB',
          deliveryType,
          deliveryFee,
          addressSnapshotJson: {
            ...addrObj,
            branchName: branch.name,
            branchCommune: branch.commune
          },
          subtotal,
          discountTotal,
          totalAmount,
          couponCode,
          paymentMethod,
          paymentStatus: 'PENDING',
          orderStatus: 'RECEIVED',
          externalReference: `ORD${orderNumber}`,
          customerNotes: typeof body.customerNotes === 'string' ? body.customerNotes : null,
          dteType: body.dteType === 'FACTURA' ? 'FACTURA' : 'BOLETA',
          dteStatus: 'PENDING',
          dteFolio: null,
          dteEnvironment: 'CERTIFICACION',
          dteBillingJson: body.dteType === 'FACTURA' ? ((body.billing as DteBillingInfo) ?? null) : null,
          dteProvider: 'openfactura',
          dteIssuedAt: null,
          dteError: null,
          createdAt: new Date().toISOString(),
          paidAt: null,
          readyAt: null,
          deliveredAt: null,
          version: 1,
          hasDtePdf: false,
          hasDteXml: false,
          branch,
          items: orderItems
        };
        tenantData.orders.unshift(order);

        recordAndSend(201, {
          message: 'Pedido creado.',
          orderId,
          orderNumber,
          guestToken,
          mpOrderId,
          branchId: branch.id,
          subtotal,
          discountTotal,
          deliveryFee,
          totalAmount,
          paymentMethod,
          isSimulated: isOnlineGateway,
          redirectUrl: isOnlineGateway
            ? `/pedidos?orderId=${orderId}&token=${guestToken}&payment=success&payment_id=sim-${orderNumber}`
            : `/pedidos?orderId=${orderId}&token=${guestToken}&payment=pending`
        });
        return;
      }

      if (pathname === '/api/orders/my-orders' && method === 'GET') {
        const sess = this.resolveSessionUser(req, tenantData);
        const idsParam = fullUrl.searchParams.get('ids') || '';
        const activeOnly = fullUrl.searchParams.get('activeOnly') === 'true' || fullUrl.searchParams.get('activeOnly') === '1';
        const allowedGuestIds = new Set<string>();
        for (const pair of idsParam.split(',')) {
          const [oid, tok] = pair.split(':');
          if (oid && tok && signGuestToken(oid) === tok) {
            allowedGuestIds.add(oid);
          }
        }
        const matching = tenantData.orders.filter(
          (o) => (sess.record && o.userId === sess.record.user.id) || allowedGuestIds.has(o.id)
        );
        const activeOrder =
          matching.find((o) => o.orderStatus !== 'DELIVERED' && o.orderStatus !== 'CANCELLED') ?? null;
        if (activeOnly) {
          recordAndSend(200, { activeOrder });
          return;
        }
        const page = Math.max(1, Number(fullUrl.searchParams.get('page') || 1));
        const limit = Math.max(1, Number(fullUrl.searchParams.get('limit') || 20));
        const sliced = matching.slice((page - 1) * limit, page * limit);
        recordAndSend(200, {
          activeOrder,
          orders: sliced,
          pagination: {
            page,
            limit,
            total: matching.length,
            totalPages: Math.max(1, Math.ceil(matching.length / limit)),
            hasMore: page * limit < matching.length
          }
        });
        return;
      }

      if (pathname === '/api/orders/admin/all' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, OPERATIONAL_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const enforcedBranchId = auth.user.branchId ?? null;
        const queryBranch = fullUrl.searchParams.get('branchId');
        const effectiveBranchId = enforcedBranchId || queryBranch || null;

        const paidActive = tenantData.orders.filter(
          (o) =>
            o.paymentStatus === 'PAID' &&
            o.orderStatus !== 'DELIVERED' &&
            o.orderStatus !== 'CANCELLED' &&
            (!effectiveBranchId || o.branchId === effectiveBranchId)
        );
        const branchRanking = TENANT_ADMIN_ROLES.includes(auth.user.role)
          ? tenantData.branches.map((b) => {
              const bOrders = tenantData.orders.filter((o) => o.branchId === b.id && o.paymentStatus === 'PAID');
              return {
                branchId: b.id,
                name: b.name,
                commune: b.commune,
                isOpen: b.isOpen,
                ordersCount: bOrders.length,
                revenueCLP: bOrders.reduce((sum, o) => sum + o.totalAmount, 0)
              };
            })
          : [];
        const totalSalesCLP = paidActive.reduce((s, o) => s + o.totalAmount, 0);
        recordAndSend(200, {
          enforcedBranchId,
          selectedBranchId: effectiveBranchId ?? 'ALL',
          kpis: {
            totalSalesCLP,
            activeOrdersCount: paidActive.length,
            averageTicketCLP: paidActive.length ? Math.round(totalSalesCLP / paidActive.length) : 0,
            totalOrdersCount: paidActive.length
          },
          branchRanking,
          orders: paidActive
        });
        return;
      }

      const adminOrderStatusMatch = pathname.match(/^\/api\/orders\/admin\/([^/]+)\/status$/);
      if (adminOrderStatusMatch && method === 'PATCH') {
        const auth = this.requireRole(req, tenantData, OPERATIONAL_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const orderId = decodeURIComponent(adminOrderStatusMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.', code: 'ORDER_NOT_FOUND' });
          return;
        }
        if (auth.user.branchId && order.branchId !== auth.user.branchId) {
          recordAndSend(403, { error: 'Acceso denegado a otra sucursal.', code: 'FORBIDDEN' });
          return;
        }
        const body = await readJsonBody(req);
        if (this.modes.forceNextKanbanConflict) {
          this.modes.forceNextKanbanConflict = false;
          recordAndSend(409, {
            error: 'El pedido fue modificado por otro operador. Actualizando tablero...',
            code: 'ORDER_VERSION_CONFLICT'
          });
          return;
        }
        if (typeof body.version === 'number' && body.version !== order.version) {
          recordAndSend(409, {
            error: 'El pedido fue modificado por otro operador. Actualizando tablero...',
            code: 'ORDER_VERSION_CONFLICT'
          });
          return;
        }
        if (typeof body.orderStatus === 'string') {
          const nextStatus = body.orderStatus as OrderStatus;
          const allowed =
            order.deliveryType === 'PICKUP'
              ? PICKUP_TRANSITIONS[order.orderStatus]
              : DELIVERY_TRANSITIONS[order.orderStatus];
          if (!allowed.includes(nextStatus)) {
            recordAndSend(400, {
              error: `Transición no permitida de ${order.orderStatus} a ${nextStatus}.`,
              code: 'INVALID_STATUS_TRANSITION'
            });
            return;
          }
          order.orderStatus = nextStatus;
          if (nextStatus === 'READY') order.readyAt = new Date().toISOString();
          if (nextStatus === 'DELIVERED') order.deliveredAt = new Date().toISOString();
        }
        if (body.paymentStatus === 'PAID' || body.paymentStatus === 'PENDING' || body.paymentStatus === 'FAILED') {
          order.paymentStatus = body.paymentStatus;
        }
        order.version += 1;
        tenantData.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(4).toString('hex')}`,
          branchId: order.branchId,
          action: 'ORDER_STATUS_UPDATED',
          details: `Pedido #${order.orderNumber} -> ${order.orderStatus}`,
          userEmail: auth.user.email,
          branchCommune: order.branch?.commune ?? 'Global',
          createdAt: new Date().toISOString()
        });
        const phone = typeof order.addressSnapshotJson?.customerPhone === 'string' ? order.addressSnapshotJson.customerPhone : '';
        recordAndSend(200, {
          message: 'Estado actualizado.',
          order,
          emailSent: true,
          emailSimulated: true,
          emailMode: 'SIMULATED',
          emailError: null,
          hasCustomerPhone: Boolean(phone),
          whatsappUrl: phone ? `https://wa.me/${phone.replace(/\D/g, '')}` : null,
          whatsappMessage: `Tu pedido #${order.orderNumber} ahora está ${order.orderStatus}`
        });
        return;
      }

      const adminOrderResendMatch = pathname.match(/^\/api\/orders\/admin\/([^/]+)\/resend-email$/);
      if (adminOrderResendMatch && method === 'POST') {
        const auth = this.requireRole(req, tenantData, OPERATIONAL_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const orderId = decodeURIComponent(adminOrderResendMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.' });
          return;
        }
        const email = typeof order.addressSnapshotJson?.customerEmail === 'string' ? order.addressSnapshotJson.customerEmail : '';
        if (!email) {
          recordAndSend(400, { error: 'El pedido no tiene correo registrado.' });
          return;
        }
        recordAndSend(200, {
          message: 'Correo reenviado.',
          emailSent: true,
          emailSimulated: true,
          emailMode: 'SIMULATED',
          emailError: null
        });
        return;
      }

      const adminOrderDteMatch = pathname.match(/^\/api\/orders\/admin\/([^/]+)\/dte\/retry$/);
      if (adminOrderDteMatch && method === 'POST') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        if (!tenantData.enabledModules.dteSii) {
          recordAndSend(403, { error: 'Módulo DTE SII deshabilitado.', code: 'DTE_MODULE_DISABLED' });
          return;
        }
        const orderId = decodeURIComponent(adminOrderDteMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.' });
          return;
        }
        if (auth.user.branchId && order.branchId !== auth.user.branchId) {
          recordAndSend(403, { error: 'No autorizado para emitir DTE de otra sucursal.', code: 'FORBIDDEN' });
          return;
        }
        if (order.paymentStatus !== 'PAID') {
          recordAndSend(400, { error: 'Solo se puede emitir DTE para pedidos pagados.', code: 'ORDER_NOT_PAID' });
          return;
        }
        if (this.modes.dteRetryFail) {
          recordAndSend(502, { error: 'Error al emitir DTE en proveedor SII.' });
          return;
        }
        order.dteStatus = 'ISSUED';
        order.dteFolio = (order.dteFolio ?? 9100) + 1;
        order.dteIssuedAt = new Date().toISOString();
        order.dteError = null;
        order.hasDtePdf = true;
        order.hasDteXml = true;
        recordAndSend(200, {
          message: 'DTE emitido correctamente.',
          folio: order.dteFolio,
          environment: 'CERTIFICACION',
          order
        });
        return;
      }

      const orderDtePdfMatch = pathname.match(/^\/api\/orders\/([^/]+)\/dte\/pdf$/);
      if (orderDtePdfMatch && method === 'GET') {
        const orderId = decodeURIComponent(orderDtePdfMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order || !order.hasDtePdf) {
          recordAndSend(404, { error: 'PDF DTE no disponible.' });
          return;
        }
        const guestTok = getHeaderString(req, 'x-guest-token') || fullUrl.searchParams.get('guestToken') || '';
        const sess = this.resolveSessionUser(req, tenantData);
        const authorized =
          (sess.record && (OPERATIONAL_ROLES.includes(normalizeRole(sess.record.user.role)) || order.userId === sess.record.user.id)) ||
          signGuestToken(order.id) === guestTok;
        if (!authorized) {
          recordAndSend(403, { error: 'Acceso denegado.', code: 'FORBIDDEN' });
          return;
        }
        const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');
        this.requests.push({
          method,
          path: pathname,
          host: getHeaderString(req, 'x-forwarded-host') || getHeaderString(req, 'host') || '',
          tenantSlug: recordedTenantSlug,
          status: 200,
          timestamp: new Date().toISOString()
        });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `inline; filename="${order.dteType.toLowerCase()}-${order.dteFolio ?? 0}.pdf"`
        );
        res.end(pdfBytes);
        return;
      }

      const orderRepeatMatch = pathname.match(/^\/api\/orders\/([^/]+)\/repeat$/);
      if (orderRepeatMatch && method === 'POST') {
        const orderId = decodeURIComponent(orderRepeatMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.' });
          return;
        }
        const guestTok = getHeaderString(req, 'x-guest-token') || fullUrl.searchParams.get('guestToken') || '';
        const sess = this.resolveSessionUser(req, tenantData);
        const authorized =
          (sess.record && (order.userId === sess.record.user.id || OPERATIONAL_ROLES.includes(normalizeRole(sess.record.user.role)))) ||
          signGuestToken(order.id) === guestTok;
        if (!authorized) {
          recordAndSend(403, { error: 'Acceso denegado.', code: 'FORBIDDEN' });
          return;
        }
        const body = await readJsonBody(req);
        const targetBranchId = typeof body.branchId === 'string' ? body.branchId : order.branchId;
        const catalogView = this.getEffectiveCatalog(tenantData, targetBranchId);
        const cartItems: CartItem[] = [];
        const unavailableItems: string[] = [];
        for (const oi of order.items) {
          const p = catalogView.products.find((prod) => prod.id === oi.productId);
          if (p && p.isAvailable) {
            cartItems.push({
              productId: oi.productId,
              quantity: oi.quantity,
              selectedModifiers: oi.customizationsJson?.selectedModifiers,
              rollBreakdown: oi.customizationsJson?.rollBreakdown,
              includedExtras: oi.customizationsJson?.includedExtras,
              selectedFillings: oi.customizationsJson?.selectedFillings,
              selectedAddons: oi.customizationsJson?.selectedAddons,
              notes: oi.customizationsJson?.notes
            });
          } else {
            unavailableItems.push(oi.productName);
          }
        }
        recordAndSend(200, { message: 'Ítems cargados al carrito.', cartItems, unavailableItems });
        return;
      }

      const singleOrderMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
      if (singleOrderMatch && method === 'GET') {
        const orderId = decodeURIComponent(singleOrderMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.' });
          return;
        }
        const guestTok = getHeaderString(req, 'x-guest-token') || fullUrl.searchParams.get('guestToken') || '';
        const sess = this.resolveSessionUser(req, tenantData);
        const authorized =
          (sess.record && (OPERATIONAL_ROLES.includes(normalizeRole(sess.record.user.role)) || order.userId === sess.record.user.id)) ||
          signGuestToken(order.id) === guestTok;
        if (!authorized) {
          recordAndSend(403, { error: 'No autorizado para ver este pedido.', code: 'FORBIDDEN' });
          return;
        }
        recordAndSend(200, { order });
        return;
      }

      if (pathname === '/api/payments/mp/confirm-return' && method === 'POST') {
        const body = await readJsonBody(req);
        const orderId = typeof body.orderId === 'string' ? body.orderId : '';
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.', code: 'ORDER_NOT_FOUND' });
          return;
        }
        const guestTok = getHeaderString(req, 'x-guest-token') || '';
        const sess = this.resolveSessionUser(req, tenantData);
        const authorized =
          (sess.record && order.userId === sess.record.user.id) || signGuestToken(order.id) === guestTok;
        if (!authorized) {
          recordAndSend(403, { error: 'No autorizado.', code: 'FORBIDDEN' });
          return;
        }
        if (order.paymentStatus === 'PAID') {
          recordAndSend(200, {
            confirmed: true,
            alreadyPaid: true,
            mpOrderId: order.externalReference,
            mpStatus: 'approved',
            order
          });
          return;
        }
        order.paymentStatus = 'PAID';
        order.orderStatus = 'COOKING';
        order.paidAt = new Date().toISOString();
        order.dteStatus = tenantData.enabledModules.dteSii ? 'ISSUED' : 'SKIPPED';
        order.dteFolio = tenantData.enabledModules.dteSii ? 9200 + order.orderNumber : null;
        order.hasDtePdf = tenantData.enabledModules.dteSii;
        recordAndSend(200, {
          confirmed: true,
          alreadyPaid: false,
          mpOrderId: order.externalReference,
          mpStatus: 'approved',
          statusDetail: 'accredited',
          order
        });
        return;
      }

      if (pathname === '/api/payments/mp/simulate' && method === 'GET') {
        const orderId = fullUrl.searchParams.get('orderId') || '';
        const decision = fullUrl.searchParams.get('decision') || '';
        const targetBase = resolveReturnBase(fullUrl.searchParams.get('returnBase'));
        if (!orderId) {
          recordAndRedirect(`${targetBase}/checkout.html?payment=failed`);
          return;
        }
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (decision === 'approved') {
          if (order) {
            order.paymentStatus = 'PAID';
            order.orderStatus = order.orderStatus === 'RECEIVED' ? 'COOKING' : order.orderStatus;
            order.paidAt = order.paidAt || new Date().toISOString();
          }
          recordAndRedirect(`${targetBase}/pedidos.html?orderId=${encodeURIComponent(orderId)}&payment=success`);
          return;
        }
        if (decision === 'pending') {
          recordAndRedirect(`${targetBase}/pedidos.html?orderId=${encodeURIComponent(orderId)}&payment=pending`);
          return;
        }
        if (decision === 'rejected') {
          if (order) {
            order.paymentStatus = 'FAILED';
          }
          recordAndRedirect(`${targetBase}/checkout.html?orderId=${encodeURIComponent(orderId)}&payment=failed`);
          return;
        }
        if (!order) {
          recordAndRedirect(`${targetBase}/checkout.html?payment=failed`);
          return;
        }
        this.requests.push({
          method,
          path: pathname,
          host: getHeaderString(req, 'x-forwarded-host') || getHeaderString(req, 'host') || '',
          tenantSlug: recordedTenantSlug,
          status: 200,
          timestamp: new Date().toISOString()
        });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html><body><h1>Simulador Mercado Pago</h1><p>Pedido #${order.orderNumber}</p></body></html>`);
        return;
      }

      if (pathname === '/api/payments/mp/webhook' && method === 'POST') {
        if (getHeaderString(req, 'x-signature') === 'invalid') {
          recordAndSend(401, { error: 'Firma webhook inválida.', code: 'INVALID_WEBHOOK_SIGNATURE' });
          return;
        }
        const body = await readJsonBody(req);
        const orderId = typeof body.orderId === 'string' ? body.orderId : '';
        if (orderId) {
          const ord = tenantData.orders.find((o) => o.id === orderId);
          if (ord) {
            ord.paymentStatus = 'PAID';
            ord.orderStatus = ord.orderStatus === 'RECEIVED' ? 'COOKING' : ord.orderStatus;
            ord.paidAt = ord.paidAt || new Date().toISOString();
          }
        }
        tenantData.webhookEvents.unshift({
          id: `wh-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          provider: 'MERCADOPAGO',
          externalEventId: `mp-evt-${Date.now()}`,
          eventType: typeof body.type === 'string' ? body.type : 'payment.updated',
          payloadHash: crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12),
          status: 'PROCESSED',
          processedAt: new Date().toISOString(),
          errorMessage: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        recordAndSend(200, { received: true, status: 'PROCESSED' });
        return;
      }

      if (pathname === '/api/payments/tbk/commit' && (method === 'GET' || method === 'POST')) {
        const body = method === 'POST' ? await readJsonBody(req).catch(() => ({})) : {};
        const tokenWs = fullUrl.searchParams.get('token_ws') || (typeof body.token_ws === 'string' ? body.token_ws : '');
        const tbkAbort = fullUrl.searchParams.get('TBK_TOKEN') || (typeof body.TBK_TOKEN === 'string' ? body.TBK_TOKEN : '');
        const targetBase = resolveReturnBase(fullUrl.searchParams.get('returnBase'));
        if (tbkAbort || !tokenWs) {
          recordAndRedirect(`${targetBase}/checkout.html?payment=failed`);
          return;
        }
        const orderId = fullUrl.searchParams.get('orderId') || (typeof body.orderId === 'string' ? body.orderId : '');
        const ord = tenantData.orders.find((o) => o.id === orderId || o.externalReference === tokenWs);
        if (ord) {
          ord.paymentStatus = 'PAID';
          ord.orderStatus = ord.orderStatus === 'RECEIVED' ? 'COOKING' : ord.orderStatus;
          ord.paidAt = ord.paidAt || new Date().toISOString();
          recordAndRedirect(`${targetBase}/pedidos.html?orderId=${encodeURIComponent(ord.id)}&payment=success`);
          return;
        }
        recordAndRedirect(`${targetBase}/pedidos.html?payment=success`);
        return;
      }

      // ==================== Users & Privacy (Ley 21.719) ====================
      if (pathname === '/api/users/profile') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        if (method === 'GET') {
          const redeemedIds = tenantData.redeemedCouponsByUser[sess.record.user.id] ?? [];
          const usedIds = tenantData.usedCouponsByUser[sess.record.user.id] ?? [];
          const coupons = tenantData.coupons
            .filter((c) => c.isActive && (!c.assignedUserId || c.assignedUserId === sess.record?.user.id || redeemedIds.includes(c.id)))
            .map((c) => ({ ...c, isUsed: usedIds.includes(c.id) }));
          const needsOnboarding = sess.record.user.role === 'CLIENT' && (!sess.record.user.phone || sess.record.addresses.length === 0);
          recordAndSend(200, {
            user: sanitizeUser(sess.record.user),
            addresses: sess.record.addresses,
            coupons,
            needsOnboarding
          });
          return;
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
          const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
          const rut = typeof body.rut === 'string' ? body.rut.trim() : '';
          if (!firstName || !phone) {
            recordAndSend(400, { error: 'Nombre y teléfono son obligatorios.', code: 'VALIDATION_ERROR' });
            return;
          }
          if (rut && !isValidMod11Rut(rut)) {
            recordAndSend(400, { error: 'RUT inválido.', code: 'VALIDATION_ERROR' });
            return;
          }
          sess.record.user.firstName = firstName;
          if (typeof body.lastName === 'string') sess.record.user.lastName = body.lastName;
          sess.record.user.phone = phone;
          if (rut) sess.record.user.rut = rut;
          if (typeof body.gender === 'string') sess.record.user.gender = body.gender;
          if (typeof body.birthDate === 'string') sess.record.user.birthDate = body.birthDate;
          if (typeof body.marketingOptIn === 'boolean') sess.record.user.marketingOptIn = body.marketingOptIn;
          recordAndSend(200, { message: 'Perfil actualizado.', user: sanitizeUser(sess.record.user) });
          return;
        }
      }

      if (pathname === '/api/users/onboarding' && method === 'POST') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        const body = await readJsonBody(req);
        const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
        const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
        const streetAndNumber = typeof body.streetAndNumber === 'string' ? body.streetAndNumber.trim() : '';
        if (!firstName || !phone || !streetAndNumber) {
          recordAndSend(400, { error: 'Completa nombre, teléfono y dirección.', code: 'VALIDATION_ERROR' });
          return;
        }
        if (typeof body.rut === 'string' && body.rut.trim() && !isValidMod11Rut(body.rut)) {
          recordAndSend(400, { error: 'RUT inválido.', code: 'VALIDATION_ERROR' });
          return;
        }
        sess.record.user.firstName = firstName;
        if (typeof body.lastName === 'string') sess.record.user.lastName = body.lastName;
        sess.record.user.phone = phone;
        if (typeof body.rut === 'string') sess.record.user.rut = body.rut;
        const addr = {
          id: `addr-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          userId: sess.record.user.id,
          label: typeof body.label === 'string' && body.label ? body.label : 'Casa',
          streetAndNumber,
          apartmentOrFloor: typeof body.apartmentOrFloor === 'string' ? body.apartmentOrFloor : null,
          deliveryNotes: typeof body.deliveryNotes === 'string' ? body.deliveryNotes : null,
          lat: typeof body.lat === 'number' ? body.lat : -34.1704,
          lng: typeof body.lng === 'number' ? body.lng : -70.7407,
          isDefault: true,
          createdAt: new Date().toISOString()
        };
        sess.record.addresses.forEach((a) => {
          a.isDefault = false;
        });
        sess.record.addresses.push(addr);
        recordAndSend(200, { message: 'Perfil completado.', user: sanitizeUser(sess.record.user), address: addr });
        return;
      }

      if (pathname === '/api/users/addresses' && method === 'POST') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        const body = await readJsonBody(req);
        const streetAndNumber = typeof body.streetAndNumber === 'string' ? body.streetAndNumber.trim() : '';
        if (!streetAndNumber) {
          recordAndSend(400, { error: 'Calle y número obligatorios.', code: 'VALIDATION_ERROR' });
          return;
        }
        const isDefault = Boolean(body.isDefault) || sess.record.addresses.length === 0;
        if (isDefault) {
          sess.record.addresses.forEach((a) => {
            a.isDefault = false;
          });
        }
        const addr = {
          id: `addr-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          userId: sess.record.user.id,
          label: typeof body.label === 'string' && body.label ? body.label : 'Dirección',
          streetAndNumber,
          apartmentOrFloor: typeof body.apartmentOrFloor === 'string' ? body.apartmentOrFloor : null,
          deliveryNotes: typeof body.deliveryNotes === 'string' ? body.deliveryNotes : null,
          lat: typeof body.lat === 'number' ? body.lat : -34.171,
          lng: typeof body.lng === 'number' ? body.lng : -70.741,
          isDefault,
          createdAt: new Date().toISOString()
        };
        sess.record.addresses.push(addr);
        recordAndSend(201, { message: 'Dirección agregada.', address: addr });
        return;
      }

      const addrDefaultMatch = pathname.match(/^\/api\/users\/addresses\/([^/]+)\/default$/);
      if (addrDefaultMatch && method === 'PATCH') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        const id = decodeURIComponent(addrDefaultMatch[1]);
        const target = sess.record.addresses.find((a) => a.id === id);
        if (!target) {
          recordAndSend(404, { error: 'Dirección no encontrada.' });
          return;
        }
        sess.record.addresses.forEach((a) => {
          a.isDefault = a.id === id;
        });
        recordAndSend(200, { message: 'Dirección principal actualizada.', address: target });
        return;
      }

      const addrDelMatch = pathname.match(/^\/api\/users\/addresses\/([^/]+)$/);
      if (addrDelMatch && method === 'DELETE') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        const id = decodeURIComponent(addrDelMatch[1]);
        const idx = sess.record.addresses.findIndex((a) => a.id === id);
        if (idx === -1) {
          recordAndSend(404, { error: 'Dirección no encontrada.' });
          return;
        }
        sess.record.addresses.splice(idx, 1);
        recordAndSend(200, { message: 'Dirección eliminada.' });
        return;
      }

      if (pathname === '/api/users/coupons/redeem' && method === 'POST') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        const body = await readJsonBody(req);
        const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
        const coupon = tenantData.coupons.find((c) => c.code === code && c.isActive);
        if (!coupon) {
          recordAndSend(404, { error: 'Cupón no encontrado.', code: 'COUPON_NOT_FOUND' });
          return;
        }
        if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
          recordAndSend(400, { error: 'Cupón expirado.', code: 'COUPON_EXPIRED' });
          return;
        }
        const list = tenantData.redeemedCouponsByUser[sess.record.user.id] ?? [];
        if (!list.includes(coupon.id)) list.push(coupon.id);
        tenantData.redeemedCouponsByUser[sess.record.user.id] = list;
        recordAndSend(200, { message: 'Cupón canjeado.', coupon });
        return;
      }

      if (pathname === '/api/users/privacy/marketing' && method === 'PATCH') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        const body = await readJsonBody(req);
        const optIn = Boolean(body.marketingOptIn);
        sess.record.user.marketingOptIn = optIn;
        if (optIn) {
          sess.record.user.marketingOptInAt = new Date().toISOString();
        } else {
          sess.record.user.marketingOptOutAt = new Date().toISOString();
        }
        recordAndSend(200, {
          message: 'Preferencias de privacidad actualizadas.',
          marketingOptIn: optIn,
          marketingOptInAt: sess.record.user.marketingOptInAt ?? null,
          marketingOptOutAt: sess.record.user.marketingOptOutAt ?? null,
          privacyConsentVersion: '2026-01'
        });
        return;
      }

      if (pathname === '/api/users/privacy/export' && method === 'GET') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        recordAndSend(
          200,
          {
            exportedAt: new Date().toISOString(),
            ley: 'Ley 21.719',
            user: sanitizeUser(sess.record.user),
            addresses: sess.record.addresses,
            orders: tenantData.orders.filter((o) => o.userId === sess.record?.user.id)
          },
          { 'Content-Disposition': 'attachment; filename="mis-datos-ley-21719.json"' }
        );
        return;
      }

      if (pathname === '/api/users/privacy/delete-account' && method === 'POST') {
        const sess = this.resolveSessionUser(req, tenantData);
        if (!sess.record) {
          recordAndSend(401, { error: 'No autenticado.', code: 'UNAUTHORIZED' });
          return;
        }
        if (OPERATIONAL_ROLES.includes(normalizeRole(sess.record.user.role))) {
          recordAndSend(403, { error: 'Las cuentas operativas no pueden autoeliminarse.', code: 'FORBIDDEN' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.confirmPhrase !== 'ELIMINAR MI CUENTA') {
          recordAndSend(400, {
            error: 'Debes escribir exactamente ELIMINAR MI CUENTA para confirmar.',
            code: 'INVALID_CONFIRM_PHRASE'
          });
          return;
        }
        sess.record.user.isActive = false;
        sess.record.user.email = `deleted_${sess.record.user.id}@anon.local`;
        sess.record.user.firstName = 'Usuario';
        sess.record.user.lastName = 'Eliminado';
        sess.record.tokenVersion += 1;
        recordAndSend(
          200,
          { message: 'Tu cuenta y datos personales han sido anonimizados conforme a la Ley 21.719.' },
          { 'Set-Cookie': this.clearSessionCookieHeader() }
        );
        return;
      }

      // ==================== Support Routes ====================
      if (pathname === '/api/support') {
        if (method === 'POST') {
          const body = await readJsonBody(req);
          if (!this.validateTurnstile(body.turnstileToken)) {
            recordAndSend(400, { error: 'Verificación de seguridad requerida.', code: 'CAPTCHA_FAILED' });
            return;
          }
          const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
          const email = typeof body.email === 'string' ? body.email.trim() : '';
          const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
          const message = typeof body.message === 'string' ? body.message.trim() : '';
          if (!firstName || !email.includes('@') || !phone || !message) {
            recordAndSend(400, { error: 'Completa todos los campos obligatorios.', code: 'VALIDATION_ERROR' });
            return;
          }
          const branchId = typeof body.branchId === 'string' ? body.branchId : null;
          const branch = branchId ? tenantData.branches.find((b) => b.id === branchId) ?? null : null;
          const ticket: SupportTicketDto = {
            id: `tkt-${crypto.randomBytes(4).toString('hex')}`,
            tenantId: tenantData.tenant.id,
            userId: null,
            reason: typeof body.reason === 'string' ? body.reason : 'Consulta general',
            branchId,
            firstName,
            lastName: typeof body.lastName === 'string' ? body.lastName : null,
            phone,
            email,
            orderOrigin: typeof body.orderOrigin === 'string' ? body.orderOrigin : 'DELIVERY',
            message,
            status: 'OPEN',
            createdAt: new Date().toISOString(),
            branch
          };
          tenantData.tickets.unshift(ticket);
          recordAndSend(201, { message: 'Recibimos tu mensaje. Nuestro equipo se pondrá en contacto pronto.', ticket });
          return;
        }
        if (method === 'GET') {
          const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
          if (!auth.ok) {
            recordAndSend(auth.status, auth.payload);
            return;
          }
          const enforcedBranchId = auth.user.branchId ?? null;
          const queryBranch = fullUrl.searchParams.get('branchId');
          const effectiveBranch = enforcedBranchId || (queryBranch && queryBranch !== 'ALL' ? queryBranch : null);
          const q = (fullUrl.searchParams.get('q') || '').trim().toLowerCase();
          const reasonFilter = (fullUrl.searchParams.get('reason') || '').trim().toLowerCase();
          const originFilter = (fullUrl.searchParams.get('origin') || '').trim().toLowerCase();
          const filtered = tenantData.tickets.filter((t) => {
            if (effectiveBranch && t.branchId !== effectiveBranch) return false;
            if (reasonFilter && reasonFilter !== 'all' && t.reason.toLowerCase() !== reasonFilter) return false;
            if (originFilter && originFilter !== 'all' && t.orderOrigin.toLowerCase() !== originFilter) return false;
            if (q && !`${t.firstName} ${t.email} ${t.message} ${t.reason}`.toLowerCase().includes(q)) return false;
            return true;
          });
          const page = Math.max(1, Number(fullUrl.searchParams.get('page') || 1));
          const limit = Math.max(1, Number(fullUrl.searchParams.get('limit') || 20));
          recordAndSend(200, {
            enforcedBranchId,
            selectedBranchId: effectiveBranch ?? 'ALL',
            tickets: filtered.slice((page - 1) * limit, page * limit),
            pagination: {
              page,
              limit,
              total: filtered.length,
              totalPages: Math.max(1, Math.ceil(filtered.length / limit))
            }
          });
          return;
        }
      }

      // ==================== Admin Routes ====================
      if (pathname === '/api/admin/orders/manual' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, OPERATIONAL_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        if (!tenantData.enabledModules.manualPos) {
          recordAndSend(403, { error: 'Módulo POS manual deshabilitado.', code: 'MODULE_DISABLED' });
          return;
        }
        const body = await readJsonBody(req);
        const items = Array.isArray(body.items) ? (body.items as CartItem[]) : [];
        if (items.length === 0) {
          recordAndSend(400, { error: 'Agrega al menos un producto.', code: 'VALIDATION_ERROR' });
          return;
        }
        const branchId = auth.user.branchId || (typeof body.branchId === 'string' ? body.branchId : tenantData.branches[0]?.id ?? '');
        const branch = tenantData.branches.find((b) => b.id === branchId);
        if (!branch) {
          recordAndSend(404, { error: 'Sucursal no encontrada.' });
          return;
        }
        const deliveryType: DeliveryType = body.deliveryType === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';
        if (deliveryType === 'DELIVERY' && !(typeof body.streetAndNumber === 'string' && body.streetAndNumber.trim())) {
          recordAndSend(400, { error: 'Ingresa dirección para delivery.', code: 'VALIDATION_ERROR' });
          return;
        }
        if (typeof body.registeredByRut === 'string' && body.registeredByRut.trim() && !isValidMod11Rut(body.registeredByRut)) {
          recordAndSend(400, { error: 'RUT de operador inválido.', code: 'VALIDATION_ERROR' });
          return;
        }
        let subtotal = 0;
        const orderId = `ord-${crypto.randomBytes(4).toString('hex')}`;
        const catalogView = this.getEffectiveCatalog(tenantData, branch.id);
        const orderItems: OrderItemDto[] = [];
        for (const item of items) {
          const prod = catalogView.products.find((p) => p.id === item.productId);
          if (!prod || !prod.isAvailable) {
            recordAndSend(400, { error: `Producto no disponible: ${item.productId}` });
            return;
          }
          const modDelta = (item.selectedModifiers ?? []).reduce((acc, m) => acc + (m.priceDelta || 0), 0);
          const unitPrice = prod.price + modDelta;
          subtotal += unitPrice * item.quantity;
          orderItems.push({
            id: `oi-${crypto.randomBytes(3).toString('hex')}`,
            orderId,
            productId: prod.id,
            productName: prod.name,
            unitPrice,
            quantity: item.quantity,
            customizationsJson: {
              selectedModifiers: item.selectedModifiers,
              rollBreakdown: item.rollBreakdown,
              notes: item.notes
            }
          });
        }
        const deliveryFee = deliveryType === 'DELIVERY' && typeof body.deliveryFee === 'number' ? body.deliveryFee : 0;
        const orderNumber = this.db.nextOrderNumber++;
        const order: OrderDto = {
          id: orderId,
          tenantId: tenantData.tenant.id,
          orderNumber,
          userId: null,
          branchId: branch.id,
          channel: (typeof body.channel === 'string' ? body.channel : 'PRESENCIAL') as OrderDto['channel'],
          registeredBy: auth.user.id,
          registeredByName: typeof body.registeredByName === 'string' ? body.registeredByName : auth.user.firstName,
          registeredByRut: typeof body.registeredByRut === 'string' ? body.registeredByRut : null,
          deliveryType,
          deliveryFee,
          addressSnapshotJson: {
            customerName: typeof body.customerName === 'string' ? body.customerName : 'Cliente Mesón',
            customerPhone: typeof body.customerPhone === 'string' ? body.customerPhone : '',
            streetAndNumber: typeof body.streetAndNumber === 'string' ? body.streetAndNumber : '',
            branchName: branch.name,
            branchCommune: branch.commune
          },
          subtotal,
          discountTotal: 0,
          totalAmount: subtotal + deliveryFee,
          couponCode: null,
          paymentMethod: (body.paymentMethod as ManualPaymentMethodCode) ?? 'EFECTIVO',
          paymentStatus: 'PAID',
          orderStatus: body.sendToKitchen === false ? 'DELIVERED' : 'COOKING',
          externalReference: null,
          customerNotes: typeof body.notes === 'string' ? body.notes : null,
          dteType: 'BOLETA',
          dteStatus: 'SKIPPED',
          dteFolio: null,
          dteEnvironment: null,
          dteBillingJson: null,
          dteProvider: null,
          dteIssuedAt: null,
          dteError: null,
          createdAt: new Date().toISOString(),
          paidAt: new Date().toISOString(),
          readyAt: null,
          deliveredAt: body.sendToKitchen === false ? new Date().toISOString() : null,
          version: 1,
          branch,
          items: orderItems
        };
        tenantData.orders.unshift(order);
        tenantData.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(4).toString('hex')}`,
          branchId: branch.id,
          action: 'MANUAL_ORDER_CREATED',
          details: `Venta POS #${order.orderNumber} ($${order.totalAmount})`,
          userEmail: auth.user.email,
          branchCommune: branch.commune,
          createdAt: new Date().toISOString()
        });
        recordAndSend(201, {
          message: 'Venta manual registrada.',
          emailSent: false,
          emailSimulated: true,
          emailMode: 'SIMULATED',
          emailError: null,
          order
        });
        return;
      }

      const adminOrderEditMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/);
      if (adminOrderEditMatch && method === 'PUT') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const orderId = decodeURIComponent(adminOrderEditMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.' });
          return;
        }
        if (auth.user.branchId && order.branchId !== auth.user.branchId) {
          recordAndSend(403, { error: 'No autorizado para editar pedidos de otra sucursal.', code: 'FORBIDDEN' });
          return;
        }
        if (order.channel === 'WEB') {
          recordAndSend(400, { error: 'No se pueden editar pedidos WEB en POS.', code: 'VALIDATION_ERROR' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.items !== undefined) {
          if (!Array.isArray(body.items) || body.items.length === 0) {
            recordAndSend(400, { error: 'Debes incluir al menos un producto.', code: 'VALIDATION_ERROR' });
            return;
          }
          const catalogView = this.getEffectiveCatalog(tenantData, order.branchId);
          let newSubtotal = 0;
          const updatedItems: OrderItemDto[] = [];
          for (const item of body.items as CartItem[]) {
            const prod = catalogView.products.find((p) => p.id === item.productId);
            if (!prod || !prod.isAvailable) {
              recordAndSend(400, { error: `Producto no disponible: ${item.productId}`, code: 'PRODUCT_UNAVAILABLE' });
              return;
            }
            const modDelta = (item.selectedModifiers ?? []).reduce((acc, m) => acc + (m.priceDelta || 0), 0);
            const addonDelta = (item.selectedAddons ?? []).reduce((acc, a) => {
              if (typeof a === 'object' && typeof a.price === 'number') return acc + a.price;
              return acc;
            }, 0);
            const unitPrice = prod.price + modDelta + addonDelta;
            newSubtotal += unitPrice * item.quantity;
            updatedItems.push({
              id: `oi-${crypto.randomBytes(3).toString('hex')}`,
              orderId: order.id,
              productId: prod.id,
              productName: prod.name,
              unitPrice,
              quantity: item.quantity,
              customizationsJson: {
                selectedModifiers: item.selectedModifiers,
                rollBreakdown: item.rollBreakdown,
                includedExtras: item.includedExtras,
                selectedFillings: normalizeSelectedRefs(item.selectedFillings),
                selectedAddons: normalizeSelectedRefs(item.selectedAddons),
                notes: item.notes
              }
            });
          }
          order.items = updatedItems;
          order.subtotal = newSubtotal;
        }
        if (body.deliveryType === 'PICKUP' || body.deliveryType === 'DELIVERY') {
          order.deliveryType = body.deliveryType;
        }
        if (typeof body.deliveryFee === 'number') {
          order.deliveryFee = body.deliveryFee;
        } else if (order.deliveryType === 'PICKUP') {
          order.deliveryFee = 0;
        }
        if (typeof body.channel === 'string') {
          order.channel = body.channel as OrderDto['channel'];
        }
        const snap = { ...(order.addressSnapshotJson ?? {}) };
        if (typeof body.customerName === 'string') snap.customerName = body.customerName;
        if (typeof body.customerPhone === 'string') snap.customerPhone = body.customerPhone;
        if (typeof body.customerEmail === 'string') snap.customerEmail = body.customerEmail;
        if (typeof body.streetAndNumber === 'string') snap.streetAndNumber = body.streetAndNumber;
        if (typeof body.apartmentOrFloor === 'string') snap.apartmentOrFloor = body.apartmentOrFloor;
        if (typeof body.deliveryNotes === 'string') snap.deliveryNotes = body.deliveryNotes;
        if (body.addressSnapshotJson && typeof body.addressSnapshotJson === 'object') {
          Object.assign(snap, body.addressSnapshotJson);
        }
        order.addressSnapshotJson = snap;
        if (typeof body.notes === 'string') order.customerNotes = body.notes;
        else if (typeof body.customerNotes === 'string') order.customerNotes = body.customerNotes;
        if (typeof body.paymentMethod === 'string') order.paymentMethod = body.paymentMethod;
        order.totalAmount = Math.max(0, order.subtotal - order.discountTotal + order.deliveryFee);
        order.version += 1;
        tenantData.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(4).toString('hex')}`,
          branchId: order.branchId,
          action: 'ORDER_EDIT',
          details: `Pedido POS #${order.orderNumber} editado ($${order.totalAmount})`,
          userEmail: auth.user.email,
          branchCommune: order.branch?.commune ?? 'Global',
          createdAt: new Date().toISOString()
        });
        recordAndSend(200, { message: 'Venta manual actualizada.', order });
        return;
      }

      if (pathname === '/api/admin/orders/history' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const enforcedBranchId = auth.user.branchId ?? null;
        const queryBranch = fullUrl.searchParams.get('branchId');
        const effectiveBranch = enforcedBranchId || (queryBranch && queryBranch !== 'ALL' ? queryBranch : null);
        const statusFilter = fullUrl.searchParams.get('status') || '';
        const deliveryFilter = fullUrl.searchParams.get('deliveryType') || '';
        const dateFrom = fullUrl.searchParams.get('dateFrom') || '';
        const dateTo = fullUrl.searchParams.get('dateTo') || '';
        const q = (fullUrl.searchParams.get('q') || '').trim().toLowerCase();

        const filtered = tenantData.orders.filter((o) => {
          if (effectiveBranch && o.branchId !== effectiveBranch) return false;
          if (statusFilter && statusFilter !== 'ALL' && o.orderStatus !== statusFilter) return false;
          if (deliveryFilter && deliveryFilter !== 'ALL' && o.deliveryType !== deliveryFilter) return false;
          if (dateFrom) {
            const fromMs = new Date(`${dateFrom}T00:00:00.000Z`).getTime();
            if (!Number.isNaN(fromMs) && new Date(o.createdAt).getTime() < fromMs) return false;
          }
          if (dateTo) {
            const toMs = new Date(`${dateTo}T23:59:59.999Z`).getTime();
            if (!Number.isNaN(toMs) && new Date(o.createdAt).getTime() > toMs) return false;
          }
          if (q) {
            const hay = `${o.orderNumber} ${o.addressSnapshotJson?.customerName ?? ''} ${o.addressSnapshotJson?.customerEmail ?? ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const page = Math.max(1, Number(fullUrl.searchParams.get('page') || 1));
        const limit = Math.max(1, Number(fullUrl.searchParams.get('limit') || 20));
        const rows = filtered.slice((page - 1) * limit, page * limit).map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          branchId: o.branchId,
          createdAt: o.createdAt,
          channel: o.channel,
          registeredBy: o.registeredBy ?? null,
          registeredByName: o.registeredByName ?? null,
          registeredByRut: o.registeredByRut ?? null,
          branchCommune: o.branch?.commune ?? '',
          branchName: o.branch?.name ?? '',
          customerName: String(o.addressSnapshotJson?.customerName ?? ''),
          customerPhone: String(o.addressSnapshotJson?.customerPhone ?? ''),
          customerEmail: String(o.addressSnapshotJson?.customerEmail ?? ''),
          streetAndNumber: String(o.addressSnapshotJson?.streetAndNumber ?? ''),
          apartmentOrFloor: String(o.addressSnapshotJson?.apartmentOrFloor ?? ''),
          deliveryNotes: String(o.addressSnapshotJson?.deliveryNotes ?? ''),
          deliveryType: o.deliveryType,
          deliveryFee: o.deliveryFee,
          subtotal: o.subtotal,
          discountTotal: o.discountTotal,
          totalAmount: o.totalAmount,
          couponCode: o.couponCode,
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus,
          orderStatus: o.orderStatus,
          externalReference: o.externalReference,
          customerNotes: o.customerNotes ?? '',
          paidAt: o.paidAt,
          readyAt: o.readyAt,
          deliveredAt: o.deliveredAt,
          items: o.items
        }));
        recordAndSend(200, {
          orders: rows,
          pagination: {
            page,
            limit,
            total: filtered.length,
            totalPages: Math.max(1, Math.ceil(filtered.length / limit))
          },
          enforcedBranchId
        });
        return;
      }

      const incidentMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/incident$/);
      if (incidentMatch && method === 'POST') {
        const auth = this.requireRole(req, tenantData, OPERATIONAL_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const orderId = decodeURIComponent(incidentMatch[1]);
        const order = tenantData.orders.find((o) => o.id === orderId);
        if (!order) {
          recordAndSend(404, { error: 'Pedido no encontrado.' });
          return;
        }
        const body = await readJsonBody(req);
        const note = typeof body.note === 'string' ? body.note.trim() : '';
        if (!note || note.length > 500) {
          recordAndSend(400, { error: 'La nota de incidencia debe tener entre 1 y 500 caracteres.', code: 'VALIDATION_ERROR' });
          return;
        }
        tenantData.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(4).toString('hex')}`,
          branchId: order.branchId,
          action: 'ORDER_INCIDENT_LOGGED',
          details: `Pedido #${order.orderNumber}: ${note}`,
          userEmail: auth.user.email,
          branchCommune: order.branch?.commune ?? 'Global',
          createdAt: new Date().toISOString()
        });
        recordAndSend(200, { message: 'Incidencia registrada.', orderNumber: order.orderNumber });
        return;
      }

      if (pathname === '/api/admin/analytics/history' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const enforcedBranchId = auth.user.branchId ?? null;
        const queryBranch = fullUrl.searchParams.get('branchId');
        const effectiveBranch = enforcedBranchId || (queryBranch && queryBranch !== 'ALL' ? queryBranch : null);
        const scopedOrders = tenantData.orders.filter(
          (o) => o.paymentStatus === 'PAID' && (!effectiveBranch || o.branchId === effectiveBranch)
        );
        const grossRevenueCLP = scopedOrders.reduce((s, o) => s + o.totalAmount, 0);
        const discountTotalCLP = scopedOrders.reduce((s, o) => s + o.discountTotal, 0);
        const deliveryRevenueCLP = scopedOrders.reduce((s, o) => s + o.deliveryFee, 0);
        const completed = scopedOrders.filter((o) => o.orderStatus === 'DELIVERED').length;

        const revenueByBranch = tenantData.branches
          .filter((b) => !effectiveBranch || b.id === effectiveBranch)
          .map((b) => {
            const bo = scopedOrders.filter((o) => o.branchId === b.id);
            return {
              branchId: b.id,
              branchName: b.name,
              commune: b.commune,
              revenueCLP: bo.reduce((s, o) => s + o.totalAmount, 0),
              ordersCount: bo.length
            };
          });

        recordAndSend(200, {
          enforcedBranchId,
          selectedBranchId: effectiveBranch ?? 'ALL',
          kpis: {
            grossRevenueCLP,
            discountTotalCLP,
            deliveryRevenueCLP,
            averageTicketCLP: scopedOrders.length ? Math.round(grossRevenueCLP / scopedOrders.length) : 0,
            completedOrdersCount: completed,
            cancelledOrdersCount: 0,
            avgPrepMinutes: 16
          },
          revenueByBranch,
          dailySeries: {
            labels: ['Hoy'],
            totalSeries: [grossRevenueCLP],
            byBranchSeries: {}
          },
          hourlyDistribution: {
            labels: ['12:00', '18:00', '21:00'],
            counts: [1, scopedOrders.length, 0]
          },
          deliverySplit: {
            deliveryCount: scopedOrders.filter((o) => o.deliveryType === 'DELIVERY').length,
            pickupCount: scopedOrders.filter((o) => o.deliveryType === 'PICKUP').length
          },
          paymentSplit: {
            mercadopagoCount: scopedOrders.filter((o) => o.paymentMethod === 'MERCADOPAGO').length,
            transbankCount: scopedOrders.filter((o) => o.paymentMethod === 'TRANSBANK').length
          },
          revenueByChannel: [
            {
              channel: 'WEB',
              revenueCLP: scopedOrders.filter((o) => o.channel === 'WEB').reduce((s, o) => s + o.totalAmount, 0),
              ordersCount: scopedOrders.filter((o) => o.channel === 'WEB').length
            },
            {
              channel: 'PRESENCIAL',
              revenueCLP: scopedOrders.filter((o) => o.channel !== 'WEB').reduce((s, o) => s + o.totalAmount, 0),
              ordersCount: scopedOrders.filter((o) => o.channel !== 'WEB').length
            }
          ],
          revenueByPaymentMethod: [
            { paymentMethod: 'MERCADOPAGO', revenueCLP: grossRevenueCLP, ordersCount: scopedOrders.length }
          ],
          topProducts: [{ productName: 'Promo 30 Piezas Mixtas', quantitySold: 2, revenueCLP: 29980 }],
          exportRows: scopedOrders.map((o) => ({
            orderNumber: o.orderNumber,
            date: o.createdAt.slice(0, 10),
            branch: o.branch?.commune ?? '',
            customer: String(o.addressSnapshotJson?.customerName ?? ''),
            phone: String(o.addressSnapshotJson?.customerPhone ?? ''),
            deliveryType: o.deliveryType,
            paymentMethod: o.paymentMethod,
            paymentStatus: o.paymentStatus,
            orderStatus: o.orderStatus,
            subtotal: o.subtotal,
            discountTotal: o.discountTotal,
            deliveryFee: o.deliveryFee,
            totalAmount: o.totalAmount
          })),
          exportRowsLimit: 500,
          auditLogs: tenantData.auditLogs.filter((a) => !effectiveBranch || a.branchId === effectiveBranch)
        });
        return;
      }

      if (pathname === '/api/admin/loyalty/overview' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const clients = tenantData.users.filter((u) => u.user.role === 'CLIENT' && u.user.isActive !== false);
        const withOptIn = clients.filter((c) => Boolean(c.user.marketingOptIn));
        recordAndSend(200, {
          todaySantiago: new Date().toISOString().slice(0, 10),
          period: (fullUrl.searchParams.get('period') as '30d' | '90d' | 'all') || '30d',
          branchScope: auth.user.branchId ?? 'ALL',
          summary: {
            totalActiveClients: clients.length,
            totalClientsWithOptIn: withOptIn.length,
            totalClientsWithoutOptIn: clients.length - withOptIn.length,
            optInRatePercent: clients.length ? Math.round((withOptIn.length / clients.length) * 100) : 0,
            birthdaysInWindowCount: clients.filter((c) => Boolean(c.user.birthDate)).length,
            birthdaysEligibleWithOptIn: withOptIn.filter((c) => Boolean(c.user.birthDate)).length,
            birthdaysAlreadyGrantedThisYear: 0,
            frequentCandidatesCount: withOptIn.length,
            grantsThisMonth: tenantData.loyaltyGrants.length
          },
          birthdays: clients
            .filter((c) => Boolean(c.user.birthDate))
            .map((c) => ({
              userId: c.user.id,
              fullName: `${c.user.firstName} ${c.user.lastName}`.trim(),
              firstName: c.user.firstName,
              email: c.user.email,
              phone: c.user.phone ?? '',
              birthDateIso: c.user.birthDate ?? '',
              birthdayLabel: 'Hoy',
              isBirthdayToday: true,
              daysUntilBirthday: 0,
              marketingOptIn: Boolean(c.user.marketingOptIn),
              marketingOptInAt: c.user.marketingOptInAt ?? null,
              paidOrdersCount: 2,
              totalSpentCLP: 26780,
              lastOrderAt: new Date().toISOString(),
              preferredBranchId: 'branch-rancagua',
              preferredBranchCommune: 'Rancagua',
              alreadyGrantedThisYear: tenantData.loyaltyGrants.some(
                (g) => g.userId === c.user.id && g.grantType === 'BIRTHDAY'
              ),
              thisYearGrant: null
            })),
          frequentCustomers: withOptIn.map((c) => ({
            userId: c.user.id,
            fullName: `${c.user.firstName} ${c.user.lastName}`.trim(),
            firstName: c.user.firstName,
            email: c.user.email,
            phone: c.user.phone ?? '',
            marketingOptIn: Boolean(c.user.marketingOptIn),
            ordersCount: 3,
            totalSpentCLP: 42000,
            avgTicketCLP: 14000,
            lastOrderAt: new Date().toISOString(),
            preferredBranchId: 'branch-rancagua',
            preferredBranchCommune: 'Rancagua',
            recentGrantsCount: 0,
            lastGrantAt: null,
            grantedThisMonth: false
          })),
          recentGrants: tenantData.loyaltyGrants
        });
        return;
      }

      if (pathname === '/api/admin/loyalty/grant' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const body = await readJsonBody(req);
        const userId = typeof body.userId === 'string' ? body.userId : '';
        const target = tenantData.users.find((u) => u.user.id === userId && u.user.role === 'CLIENT');
        if (!target) {
          recordAndSend(404, { error: 'Cliente no encontrado.' });
          return;
        }
        if (!target.user.marketingOptIn) {
          recordAndSend(403, {
            error: 'El cliente no ha autorizado comunicaciones de marketing (Ley 21.719).',
            code: 'MARKETING_OPT_IN_REQUIRED'
          });
          return;
        }
        const grantType = body.grantType === 'BIRTHDAY' ? 'BIRTHDAY' : 'FREQUENT_CUSTOMER';
        if (
          grantType === 'BIRTHDAY' &&
          tenantData.loyaltyGrants.some((g) => g.userId === userId && g.grantType === 'BIRTHDAY')
        ) {
          recordAndSend(409, { error: 'Ya se otorgó el beneficio de cumpleaños este año.', code: 'DUPLICATE_BIRTHDAY_GRANT' });
          return;
        }
        const code = `LOY${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const discountType = body.discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
        const discountValue = typeof body.discountValue === 'number' ? body.discountValue : 15;
        const coupon: CouponDto = {
          id: `coup-${crypto.randomBytes(4).toString('hex')}`,
          tenantId: tenantData.tenant.id,
          code,
          description: `Beneficio ${grantType}`,
          discountType,
          discountValue,
          minOrderAmount: null,
          assignedUserId: target.user.id,
          maxUses: 1,
          isActive: true,
          expiresAt: null
        };
        tenantData.coupons.push(coupon);
        const grant: LoyaltyGrantDto = {
          id: `loy-${crypto.randomBytes(4).toString('hex')}`,
          userId: target.user.id,
          recipientName: `${target.user.firstName} ${target.user.lastName}`.trim(),
          recipientEmail: target.user.email,
          approvedByName: auth.user.firstName,
          branchId: auth.user.branchId ?? 'branch-rancagua',
          branchCommune: 'Rancagua',
          grantType,
          periodKey: '2026-12',
          couponCode: code,
          discountType,
          discountValue,
          expiresAt: null,
          adminNote: typeof body.adminNote === 'string' ? body.adminNote : '',
          emailSent: true,
          couponUsed: false,
          couponActive: true,
          createdAt: new Date().toISOString()
        };
        tenantData.loyaltyGrants.unshift(grant);
        recordAndSend(201, {
          message: 'Beneficio otorgado.',
          grant,
          coupon,
          emailSent: true,
          emailSimulated: true,
          emailMode: 'SIMULATED',
          emailError: null,
          whatsappUrl: null
        });
        return;
      }

      if (pathname === '/api/admin/users') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        if (method === 'GET') {
          const users = tenantData.users
            .filter((u) => {
              const r = normalizeRole(u.user.role);
              return r !== 'PLATFORM_ADMIN' && r !== 'CLIENT';
            })
            .map((u) => sanitizeUser(u.user));
          recordAndSend(200, { users });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
          const password = typeof body.password === 'string' ? body.password : '';
          const role = normalizeRole(typeof body.role === 'string' ? body.role : 'STAFF');
          if (role === 'PLATFORM_ADMIN' || role === 'CLIENT') {
            recordAndSend(403, { error: 'Rol no permitido en creación de equipo.', code: 'FORBIDDEN' });
            return;
          }
          if (!email.includes('@') || !isStrongPassword(password)) {
            recordAndSend(400, { error: 'Correo o contraseña débil.', code: 'VALIDATION_ERROR' });
            return;
          }
          if (tenantData.users.some((u) => u.user.email.toLowerCase() === email)) {
            recordAndSend(409, { error: 'Correo duplicado.', code: 'UNIQUE_CONSTRAINT' });
            return;
          }
          const branchId = typeof body.branchId === 'string' ? body.branchId : null;
          if ((role === 'BRANCH_ADMIN' || role === 'STAFF' || role === 'KDS_OPERATOR') && !branchId) {
            recordAndSend(400, { error: 'Sucursal obligatoria para este rol.', code: 'VALIDATION_ERROR' });
            return;
          }
          const branch = branchId ? tenantData.branches.find((b) => b.id === branchId) : null;
          const newRec: StoredUserRecord = {
            user: {
              id: `usr-${crypto.randomBytes(4).toString('hex')}`,
              tenantId: tenantData.tenant.id,
              email,
              emailVerified: true,
              firstName: typeof body.firstName === 'string' ? body.firstName : 'Operador',
              lastName: typeof body.lastName === 'string' ? body.lastName : '',
              role: role as AdminRole,
              branchId,
              branchName: branch?.name ?? null,
              branchCommune: branch?.commune ?? null,
              isActive: true,
              createdAt: new Date().toISOString()
            },
            password,
            tokenVersion: 1,
            failedAttempts: 0,
            lockedUntil: null,
            addresses: []
          };
          tenantData.users.push(newRec);
          recordAndSend(201, { message: 'Usuario creado.', user: sanitizeUser(newRec.user) });
          return;
        }
      }

      const adminUserResetMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/reset-password$/);
      if (adminUserResetMatch && method === 'PATCH') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const uid = decodeURIComponent(adminUserResetMatch[1]);
        const target = tenantData.users.find((u) => u.user.id === uid && u.user.role !== 'PLATFORM_ADMIN');
        if (!target) {
          recordAndSend(404, { error: 'Usuario no encontrado.' });
          return;
        }
        const body = await readJsonBody(req);
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        if (!isStrongPassword(newPassword)) {
          recordAndSend(400, { error: 'Contraseña débil.', code: 'VALIDATION_ERROR' });
          return;
        }
        target.password = newPassword;
        target.tokenVersion += 1;
        recordAndSend(200, { message: 'Contraseña restablecida.' });
        return;
      }

      const adminUserToggleMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/toggle-active$/);
      if (adminUserToggleMatch && method === 'PATCH') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const uid = decodeURIComponent(adminUserToggleMatch[1]);
        if (uid === auth.user.id) {
          recordAndSend(400, { error: 'No puedes desactivar tu propia cuenta.', code: 'VALIDATION_ERROR' });
          return;
        }
        const target = tenantData.users.find((u) => u.user.id === uid && u.user.role !== 'PLATFORM_ADMIN');
        if (!target) {
          recordAndSend(404, { error: 'Usuario no encontrado.' });
          return;
        }
        const body = await readJsonBody(req);
        target.user.isActive = typeof body.isActive === 'boolean' ? body.isActive : !target.user.isActive;
        recordAndSend(200, { message: 'Estado actualizado.', user: sanitizeUser(target.user) });
        return;
      }

      if (pathname === '/api/admin/integrations' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        recordAndSend(200, { integrations: tenantData.integrations });
        return;
      }

      const intProviderMatch = pathname.match(/^\/api\/admin\/integrations\/([^/]+)$/);
      if (intProviderMatch) {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const param = decodeURIComponent(intProviderMatch[1]);
        if (method === 'GET') {
          const found = tenantData.integrations.find((i) => i.provider === param);
          if (!found) {
            recordAndSend(404, { error: 'Integración no encontrada.', code: 'INTEGRATION_NOT_FOUND' });
            return;
          }
          recordAndSend(200, { integration: found });
          return;
        }
        if (method === 'DELETE') {
          const idx = tenantData.integrations.findIndex((i) => i.id === param);
          if (idx === -1) {
            recordAndSend(404, { error: 'Integración no encontrada.', code: 'INTEGRATION_NOT_FOUND' });
            return;
          }
          tenantData.integrations.splice(idx, 1);
          recordAndSend(200, { message: 'Integración eliminada.' });
          return;
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const publicJson =
            body.configPublicJson && typeof body.configPublicJson === 'object'
              ? (body.configPublicJson as Record<string, unknown>)
              : {};
          for (const key of Object.keys(publicJson)) {
            if (FORBIDDEN_PUBLIC_SECRET_KEYS.has(key)) {
              recordAndSend(400, {
                error: `El campo secreto '${key}' no puede guardarse en configPublicJson.`,
                code: 'SECRET_IN_PUBLIC_CONFIG'
              });
              return;
            }
          }
          if (typeof publicJson.webhookBaseUrl === 'string' && !publicJson.webhookBaseUrl.startsWith('https://')) {
            recordAndSend(400, { error: 'webhookBaseUrl debe usar HTTPS.', code: 'VALIDATION_ERROR' });
            return;
          }
          const provider = param as IntegrationProvider;
          let existing = tenantData.integrations.find((i) => i.provider === provider);
          const secretsObj =
            body.secrets && typeof body.secrets === 'object' ? (body.secrets as Record<string, string | null>) : {};
          const secretKeys = Object.entries(secretsObj)
            .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
            .map(([k]) => k);
          if (!existing) {
            existing = {
              id: `int-${crypto.randomBytes(4).toString('hex')}`,
              tenantId: tenantData.tenant.id,
              branchId: null,
              provider,
              mode: body.mode === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX',
              configPublicJson: publicJson,
              hasSecrets: secretKeys.length > 0,
              configuredSecretKeys: secretKeys,
              isActive: body.isActive !== false,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
            tenantData.integrations.push(existing);
          } else {
            if (body.mode === 'PRODUCTION' || body.mode === 'SANDBOX') existing.mode = body.mode;
            if (typeof body.isActive === 'boolean') existing.isActive = body.isActive;
            existing.configPublicJson = { ...existing.configPublicJson, ...publicJson };
            if (secretKeys.length > 0) {
              existing.hasSecrets = true;
              existing.configuredSecretKeys = Array.from(new Set([...existing.configuredSecretKeys, ...secretKeys]));
            }
            existing.updatedAt = new Date().toISOString();
          }
          recordAndSend(200, { message: 'Integración guardada.', integration: existing });
          return;
        }
      }

      if (pathname === '/api/admin/webhooks' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        const providerFilter = fullUrl.searchParams.get('provider');
        const statusFilter = fullUrl.searchParams.get('status');
        const events = tenantData.webhookEvents.filter((e) => {
          if (providerFilter && e.provider !== providerFilter) return false;
          if (statusFilter && e.status !== statusFilter) return false;
          return true;
        });
        recordAndSend(200, { events });
        return;
      }

      if (pathname === '/api/admin/email/diagnostics' && method === 'GET') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        recordAndSend(200, {
          checkedAt: new Date().toISOString(),
          provider: {
            mode: 'RESEND',
            emailFrom: `pedidos@${tenantData.domains[2] || '1010sushiexpress.cl'}`,
            emailDomain: tenantData.domains[2] || '1010sushiexpress.cl',
            webhookConfigured: true,
            turnstileConfigured: this.modes.captchaEnabled
          },
          domain: tenantData.domains[2] || '1010sushiexpress.cl',
          checks: {
            spf: { status: 'ok', records: ['v=spf1 include:resend.com ~all'], errorCode: null },
            dkim: { status: 'ok', records: ['v=DKIM1; k=rsa; p=E2ESTUB'] },
            dmarc: { status: 'ok', policy: 'quarantine', records: ['v=DMARC1; p=quarantine;'] },
            webhookSecret: { status: 'ok' },
            turnstile: { status: this.modes.captchaEnabled ? 'ok' : 'warning' }
          },
          recommendedRecords: [],
          warnings: []
        });
        return;
      }

      if (pathname === '/api/admin/email/test' && method === 'POST') {
        const auth = this.requireRole(req, tenantData, TENANT_ADMIN_ROLES);
        if (!auth.ok) {
          recordAndSend(auth.status, auth.payload);
          return;
        }
        recordAndSend(200, {
          message: `Correo de prueba enviado a ${auth.user.email}.`,
          emailSent: true,
          emailSimulated: true,
          emailMode: 'SIMULATED',
          emailError: null
        });
        return;
      }

      recordAndSend(404, { error: 'Endpoint no encontrado.' });
    } catch (err) {
      recordAndSend(500, { error: err instanceof Error ? err.message : 'Internal stub error' });
    }
  }

  private requireRole(
    req: http.IncomingMessage,
    tenantData: TenantSeedData,
    allowedRoles: CanonicalRole[]
  ):
    | { ok: true; record: StoredUserRecord; user: AuthUserDto }
    | { ok: false; status: number; payload: Record<string, unknown> } {
    const sess = this.resolveSessionUser(req, tenantData);
    if (sess.errorStatus) {
      return { ok: false, status: sess.errorStatus, payload: sess.errorPayload ?? { error: 'No autenticado.' } };
    }
    if (!sess.record) {
      return {
        ok: false,
        status: 401,
        payload: { error: 'No autenticado. Por favor inicia sesión.', code: 'UNAUTHORIZED', authenticated: false }
      };
    }
    const role = normalizeRole(sess.record.user.role);
    if (!allowedRoles.includes(role)) {
      return { ok: false, status: 403, payload: { error: 'Permisos insuficientes.', code: 'FORBIDDEN' } };
    }
    if ((role === 'BRANCH_ADMIN' || role === 'STAFF' || role === 'KDS_OPERATOR') && !sess.record.user.branchId) {
      return {
        ok: false,
        status: 403,
        payload: { error: 'Tu cuenta operativa no tiene una sucursal asignada.', code: 'BRANCH_REQUIRED' }
      };
    }
    return { ok: true, record: sess.record, user: { ...sess.record.user, role } };
  }
}
