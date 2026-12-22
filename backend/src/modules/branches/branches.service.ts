import { Prisma } from '@prisma/client';
import type { TenantPrismaClient } from '../../config/tenantPrisma';
import {
  getCachedBootstrap,
  invalidateTenantBootstrapCache,
  invalidateTenantStorefrontCache,
  setCachedBootstrap
} from '../../shared/cache/storefrontCache';
import { AppError } from '../../shared/errors/AppError';
import { hasUserAlreadyUsedCoupon } from '../orders/couponRedemption.service';
import { calculateDeliveryQuote } from '../orders/deliveryPricing.service';
import type {
  EnabledModulesConfig,
  EnabledPaymentMethodDto,
  IntegrationMode,
  IntegrationProvider,
  ResolvedTenant,
  StoreBootstrapPayload,
  SupportedLocale
} from '../../shared/types';
import { type ParsedUploadedMedia, uploadTenantImage } from '../catalog/mediaStorage.service';

const { logAuditAction } = require('../../config/db') as {
  logAuditAction: (params: {
    tenantId?: string | null;
    userId: string;
    branchId?: string | null;
    action: string;
    details: string;
  }) => Promise<void>;
};
const { evaluateStoreStatus, getStoreSettingsData } = require('../../middlewares/checkStoreOpen') as {
  evaluateStoreStatus: () => Promise<Record<string, unknown>>;
  getStoreSettingsData: (tenantIdOverride?: string | null) => Promise<Record<string, unknown>>;
};
const { getStoreContent, saveStoreContentPatch } = require('../../config/storeContentHelper') as {
  getStoreContent: (tenantIdOverride?: string | null) => Promise<{
    faqs: Array<Record<string, unknown>>;
    policies: Array<Record<string, unknown>>;
  }>;
  saveStoreContentPatch: (
    patch: Record<string, unknown>,
    tenantIdOverride?: string | null
  ) => Promise<{
    faqs: Array<Record<string, unknown>>;
    policies: Array<Record<string, unknown>>;
  }>;
};
const { PUBLIC_BRANCH_SELECT, sanitizeBranch } = require('../../config/branchSelect') as {
  PUBLIC_BRANCH_SELECT: {
    readonly id: true;
    readonly name: true;
    readonly address: true;
    readonly commune: true;
    readonly phone: true;
    readonly whatsapp: true;
    readonly scheduleText: true;
    readonly weeklyAvailability: true;
    readonly mapsUrl: true;
    readonly lat: true;
    readonly lng: true;
    readonly deliveryBaseFee: true;
    readonly deliveryBaseRadiusKm: true;
    readonly deliveryExtraPerKm: true;
    readonly deliveryMaxRadiusKm: true;
    readonly isOpen: true;
    readonly createdAt: true;
  };
  sanitizeBranch: (branch: Record<string, unknown> | null) => Record<string, unknown> | null;
};

const SUPPORTED_LOCALES: readonly SupportedLocale[] = ['es', 'en', 'pt', 'ht'] as const;
const SUPPORTED_LOCALE_SET = new Set<string>(SUPPORTED_LOCALES);

const DEFAULT_BRANDING_COLORS: Record<string, string> = {
  primary: '#DF171E',
  secondary: '#141414',
  accent: '#F59E0B'
};

const DEFAULT_ENABLED_MODULES: EnabledModulesConfig = {
  delivery: true,
  pickup: true,
  mercadopago: true,
  transbank: true,
  cash: true,
  transfer: false,
  dteSii: false,
  loyalty: false,
  customBuilder: false,
  manualPos: true,
  kds: true,
  multiLang: false
};

function asPlainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isPrismaNotFoundError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';
}

export function normalizeEnabledModules(rawJson: unknown): EnabledModulesConfig {
  const raw = asPlainObject(rawJson);
  const result: EnabledModulesConfig = { ...DEFAULT_ENABLED_MODULES };

  for (const key of Object.keys(DEFAULT_ENABLED_MODULES) as Array<keyof EnabledModulesConfig>) {
    if (typeof raw[key] === 'boolean') {
      result[key] = raw[key] as boolean;
    }
  }

  return result;
}

interface PublicIntegrationSnapshot {
  provider: string;
  mode: string;
  branchId: string | null;
  configPublicJson: unknown;
  isActive: boolean;
}

function pickPreferredActiveIntegration(
  integrations: readonly PublicIntegrationSnapshot[],
  provider: IntegrationProvider
): PublicIntegrationSnapshot | null {
  const active = integrations.filter((item) => item.provider === provider && item.isActive);
  if (active.length === 0) return null;
  return active.find((item) => item.branchId === null) ?? active[0] ?? null;
}

function extractPublicMapsConfig(integrations: readonly PublicIntegrationSnapshot[]): {
  publicKey: string | null;
  country: string;
} {
  const mapsIntegration = pickPreferredActiveIntegration(integrations, 'GOOGLE_MAPS');
  const publicJson = asPlainObject(mapsIntegration?.configPublicJson);
  const rawKey =
    typeof publicJson.googleMapsPublicKey === 'string' ? publicJson.googleMapsPublicKey.trim() : '';
  const rawCountry = typeof publicJson.country === 'string' ? publicJson.country.trim().toLowerCase() : '';
  return {
    publicKey: rawKey || null,
    country: /^[a-z]{2}$/.test(rawCountry) ? rawCountry : 'cl'
  };
}

export function resolveEnabledPaymentMethods(
  modules: EnabledModulesConfig,
  integrations: readonly PublicIntegrationSnapshot[] = []
): EnabledPaymentMethodDto[] {
  const hasGatewayRows = integrations.some(
    (item) => item.provider === 'MERCADOPAGO' || item.provider === 'TRANSBANK'
  );
  const activeMp = pickPreferredActiveIntegration(integrations, 'MERCADOPAGO');
  const activeTbk = pickPreferredActiveIntegration(integrations, 'TRANSBANK');

  const methods: EnabledPaymentMethodDto[] = [];
  if (modules.mercadopago) {
    if (!hasGatewayRows) {
      methods.push({
        code: 'MERCADOPAGO',
        label: 'Mercado Pago',
        type: 'ONLINE',
        configured: false
      });
    } else if (activeMp) {
      const mpJson = asPlainObject(activeMp.configPublicJson);
      const mpPublicKey = typeof mpJson.publicKey === 'string' ? mpJson.publicKey.trim() || null : null;
      methods.push({
        code: 'MERCADOPAGO',
        label: 'Mercado Pago',
        type: 'ONLINE',
        mode: activeMp.mode as IntegrationMode,
        configured: true,
        ...(mpPublicKey ? { publicKey: mpPublicKey } : {})
      });
    }
  }
  if (modules.transbank) {
    if (!hasGatewayRows) {
      methods.push({
        code: 'TRANSBANK',
        label: 'Webpay Plus (Transbank)',
        type: 'ONLINE',
        configured: false
      });
    } else if (activeTbk) {
      methods.push({
        code: 'TRANSBANK',
        label: 'Webpay Plus (Transbank)',
        type: 'ONLINE',
        mode: activeTbk.mode as IntegrationMode,
        configured: true
      });
    }
  }
  if (modules.cash) {
    methods.push({ code: 'EFECTIVO', label: 'Efectivo', type: 'OFFLINE' });
  }
  if (modules.transfer) {
    methods.push({ code: 'TRANSFERENCIA', label: 'Transferencia Bancaria', type: 'OFFLINE' });
  }
  return methods;
}

export function resolveI18nConfig(
  rawJson: unknown,
  modules: EnabledModulesConfig
): { defaultLocale: SupportedLocale; supportedLocales: SupportedLocale[] } {
  const raw = asPlainObject(rawJson);
  const rawDefault = typeof raw.defaultLocale === 'string' ? raw.defaultLocale.trim().toLowerCase() : '';
  const defaultLocale: SupportedLocale = SUPPORTED_LOCALE_SET.has(rawDefault)
    ? (rawDefault as SupportedLocale)
    : 'es';

  if (!modules.multiLang) {
    return {
      defaultLocale,
      supportedLocales: [defaultLocale]
    };
  }

  const rawSupported = Array.isArray(raw.supportedLocales)
    ? raw.supportedLocales
        .map((loc) => (typeof loc === 'string' ? loc.trim().toLowerCase() : ''))
        .filter((loc): loc is SupportedLocale => SUPPORTED_LOCALE_SET.has(loc))
    : [];

  const uniqueSupported = Array.from(new Set(rawSupported));
  if (uniqueSupported.length === 0) {
    return {
      defaultLocale,
      supportedLocales: [...SUPPORTED_LOCALES]
    };
  }

  if (!uniqueSupported.includes(defaultLocale)) {
    uniqueSupported.unshift(defaultLocale);
  }

  return {
    defaultLocale,
    supportedLocales: uniqueSupported
  };
}

function getCurrentTimeInTimezoneHHMM(timeZone: string): string {
  const safeTz = timeZone || 'America/Santiago';
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('es-CL', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
  } catch {
    formatter = new Intl.DateTimeFormat('es-CL', {
      timeZone: 'America/Santiago',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
  }
  const parts = formatter.formatToParts(new Date());
  const rawHour = parts.find((p) => p.type === 'hour')?.value || '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

function isTimeWithinRange(currentHHMM: string, openHHMM: string, closeHHMM: string): boolean {
  const toMinutes = (str: string) => {
    const [h, m] = String(str || '00:00')
      .split(':')
      .map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const curr = toMinutes(currentHHMM);
  const open = toMinutes(openHHMM);
  const close = toMinutes(closeHHMM);

  if (open === close) return true;
  if (open < close) {
    return curr >= open && curr <= close;
  }
  return curr >= open || curr <= close;
}

function sanitizeBrandingColors(rawColors: unknown): Record<string, string> {
  const obj = asPlainObject(rawColors);
  const colors: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v.trim()) {
      colors[k] = v.trim();
    }
  }
  return Object.keys(colors).length > 0 ? colors : { ...DEFAULT_BRANDING_COLORS };
}

export async function getStoreBootstrapData(db: TenantPrismaClient, tenant: ResolvedTenant) {
  const cached = getCachedBootstrap<StoreBootstrapPayload>(tenant.id);
  if (cached) {
    return {
      payload: cached.value,
      cacheHit: true,
      etag: cached.etag,
      cacheTag: cached.cacheTag
    };
  }

  const [settings, rawBranches, rawIntegrations] = await Promise.all([
    db.tenantSettings.findFirst(),
    db.branch.findMany({
      select: PUBLIC_BRANCH_SELECT,
      orderBy: { createdAt: 'asc' }
    }),
    db.tenantIntegration.findMany({
      select: {
        provider: true,
        mode: true,
        branchId: true,
        configPublicJson: true,
        isActive: true
      }
    })
  ]);

  const sanitizedBranches = rawBranches
    .map((b) => sanitizeBranch(b as unknown as Record<string, unknown>))
    .filter((b): b is Record<string, unknown> => b !== null);
  const activeBranches = sanitizedBranches.filter((b) => Boolean(b.isOpen));

  const openTime = settings?.openTime || '11:30';
  const closeTime = settings?.closeTime || '23:00';
  const isManuallyPaused = Boolean(settings?.isManuallyPaused);
  const currentTime = getCurrentTimeInTimezoneHHMM(tenant.timezone || 'America/Santiago');
  const withinSchedule = isTimeWithinRange(currentTime, openTime, closeTime);
  const isOpen = !isManuallyPaused && withinSchedule;

  let reason = 'Tienda Abierta';
  if (isManuallyPaused) {
    reason = 'Ventas pausadas temporalmente por alta demanda en cocina.';
  } else if (!withinSchedule) {
    reason = `Fuera de horario de atención (${openTime} a ${closeTime} hrs).`;
  }

  const enabledModules = normalizeEnabledModules(settings?.enabledModulesJson);
  const paymentMethods = resolveEnabledPaymentMethods(enabledModules, rawIntegrations);
  const mapsConfig = extractPublicMapsConfig(rawIntegrations);
  const activeDte = pickPreferredActiveIntegration(rawIntegrations, 'DTE_SII');
  const activeProviders = Array.from(
    new Set(
      rawIntegrations.filter((item) => item.isActive).map((item) => item.provider as IntegrationProvider)
    )
  );
  const i18n = resolveI18nConfig(settings?.enabledModulesJson, enabledModules);

  const payload: StoreBootstrapPayload = {
    tenant,
    branding: {
      logoUrl: settings?.logoUrl ?? null,
      faviconUrl: settings?.faviconUrl ?? null,
      colors: sanitizeBrandingColors(settings?.colorsJson),
      fontFamily: settings?.fontFamily || 'Inter'
    },
    storeStatus: {
      isOpen,
      isManuallyPaused,
      withinSchedule,
      openTime,
      closeTime,
      timezone: tenant.timezone || 'America/Santiago',
      currentLocalTime: currentTime,
      deliveryFixedPrice: Number(settings?.deliveryFixedPrice ?? 1500),
      weatherSurchargeActive: Boolean(settings?.weatherSurchargeActive),
      weatherSurchargeAmount: Number(settings?.weatherSurchargeAmount ?? 500),
      junaebAcceptedText: settings?.junaebAcceptedText || '',
      reason
    },
    branches: activeBranches,
    totalBranchesCount: sanitizedBranches.length,
    pausedBranchesCount: sanitizedBranches.length - activeBranches.length,
    paymentMethods,
    googleMapsPublicKey: mapsConfig.publicKey,
    integrations: {
      googleMapsPublicKey: mapsConfig.publicKey,
      googleMapsEnabled: Boolean(mapsConfig.publicKey),
      dteSiiEnabled: Boolean(enabledModules.dteSii),
      dteSiiConfigured: Boolean(enabledModules.dteSii && activeDte),
      activeProviders
    },
    i18n,
    enabledModules,
    generatedAt: new Date().toISOString()
  };

  const entry = setCachedBootstrap(tenant.id, payload);
  return {
    payload: entry.value,
    cacheHit: false,
    etag: entry.etag,
    cacheTag: entry.cacheTag
  };
}

export async function getMapsConfigData(db: TenantPrismaClient) {
  const integrations = await db.tenantIntegration.findMany({
    where: { provider: 'GOOGLE_MAPS', isActive: true },
    select: {
      provider: true,
      mode: true,
      branchId: true,
      configPublicJson: true,
      isActive: true
    }
  });
  const mapsConfig = extractPublicMapsConfig(integrations);
  return {
    enabled: Boolean(mapsConfig.publicKey),
    publicKey: mapsConfig.publicKey,
    country: mapsConfig.country
  };
}

export async function getDeliveryQuoteData(
  db: TenantPrismaClient,
  tenantId: string,
  input: {
    branchId?: string | null;
    lat?: unknown;
    lng?: unknown;
    destinationLat?: unknown;
    destinationLng?: unknown;
  }
) {
  const targetBranchId = input.branchId ? String(input.branchId).trim() : '';

  let branch = targetBranchId
    ? await db.branch.findUnique({
        where: { id: targetBranchId },
        select: PUBLIC_BRANCH_SELECT
      })
    : null;

  if (!branch) {
    branch = await db.branch.findFirst({
      orderBy: { createdAt: 'asc' },
      select: PUBLIC_BRANCH_SELECT
    });
  }

  if (!branch) {
    throw AppError.notFound('Sucursal no encontrada para cotizar delivery.', 'BRANCH_NOT_FOUND');
  }

  const settings = await getStoreSettingsData(tenantId);
  return calculateDeliveryQuote({
    tenantId,
    branch: branch as unknown as Record<string, unknown>,
    destinationLat: input.destinationLat ?? input.lat,
    destinationLng: input.destinationLng ?? input.lng,
    settings
  });
}

export async function getStoreStatusData(db: TenantPrismaClient, tenantId: string) {
  const [status, content, branches] = await Promise.all([
    evaluateStoreStatus(),
    getStoreContent(tenantId),
    db.branch.findMany({
      select: PUBLIC_BRANCH_SELECT,
      orderBy: { createdAt: 'asc' }
    })
  ]);

  const activeFaqs = (content.faqs || []).filter((f) => f.isActive !== false);
  const activePolicies = (content.policies || []).filter((p) => p.isActive !== false);

  return {
    ...status,
    branches,
    faqs: activeFaqs,
    policies: activePolicies
  };
}

export async function updateStoreSettingsData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  enforcedBranchId: string | null,
  input: {
    branchId?: string | null;
    isManuallyPaused?: boolean;
    isOpen?: boolean;
    openTime?: string;
    closeTime?: string;
    deliveryFixedPrice?: number;
    weatherSurchargeActive?: boolean;
    weatherSurchargeAmount?: number;
    junaebAcceptedText?: string;
    logoUrl?: string | null;
    faviconUrl?: string | null;
    colorsJson?: Record<string, string>;
    fontFamily?: string;
    enabledModulesJson?: Record<string, unknown>;
  }
) {
  const hasGlobalConfigFields =
    input.logoUrl !== undefined ||
    input.faviconUrl !== undefined ||
    input.colorsJson !== undefined ||
    input.fontFamily !== undefined ||
    input.enabledModulesJson !== undefined ||
    input.openTime !== undefined ||
    input.closeTime !== undefined ||
    input.deliveryFixedPrice !== undefined ||
    input.junaebAcceptedText !== undefined;

  if (enforcedBranchId && hasGlobalConfigFields) {
    throw AppError.forbidden(
      'Solo el Administrador del Tenant puede modificar la configuración global o de marca.',
      'FORBIDDEN'
    );
  }

  const rawBranchId = input.branchId;
  const targetBranchId =
    enforcedBranchId || (rawBranchId && rawBranchId !== 'ALL' ? String(rawBranchId).trim() : null);

  if (targetBranchId) {
    const nextBranchOpen =
      input.isOpen !== undefined
        ? Boolean(input.isOpen)
        : input.isManuallyPaused !== undefined
          ? !Boolean(input.isManuallyPaused)
          : true;

    let updatedBranch;
    try {
      updatedBranch = await db.branch.update({
        where: { id: targetBranchId },
        data: { isOpen: nextBranchOpen },
        select: PUBLIC_BRANCH_SELECT
      });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw AppError.notFound('Sucursal no encontrada.', 'BRANCH_NOT_FOUND');
      }
      throw err;
    }

    await logAuditAction({
      tenantId,
      userId,
      branchId: updatedBranch.id || targetBranchId,
      action: 'PAUSE_STORE',
      details: `${updatedBranch.commune || targetBranchId} ${
        nextBranchOpen ? 'reanudó ventas (Tienda Abierta)' : 'activó Switch de Pánico (Ventas Pausadas)'
      }`
    });

    invalidateTenantStorefrontCache(tenantId, targetBranchId);
    const status = await evaluateStoreStatus();
    return {
      message: `Sucursal ${updatedBranch.commune || ''}: ${
        nextBranchOpen ? 'Abierta para recibir pedidos' : 'Ventas pausadas temporalmente'
      }.`,
      branch: sanitizeBranch(updatedBranch as unknown as Record<string, unknown>),
      status
    };
  }

  const existingSettings = await db.tenantSettings.findFirst();
  const mergedColors =
    input.colorsJson !== undefined
      ? ({ ...asPlainObject(existingSettings?.colorsJson), ...input.colorsJson } as Prisma.InputJsonValue)
      : undefined;
  const mergedModules =
    input.enabledModulesJson !== undefined
      ? ({
          ...asPlainObject(existingSettings?.enabledModulesJson),
          ...input.enabledModulesJson
        } as Prisma.InputJsonValue)
      : undefined;

  const updated = await db.tenantSettings.upsert({
    where: { tenantId },
    update: {
      isManuallyPaused: input.isManuallyPaused,
      openTime: input.openTime !== undefined ? input.openTime.trim() : undefined,
      closeTime: input.closeTime !== undefined ? input.closeTime.trim() : undefined,
      deliveryFixedPrice:
        input.deliveryFixedPrice !== undefined
          ? Math.max(0, Math.round(input.deliveryFixedPrice))
          : undefined,
      weatherSurchargeActive: input.weatherSurchargeActive,
      weatherSurchargeAmount:
        input.weatherSurchargeAmount !== undefined
          ? Math.max(0, Math.round(input.weatherSurchargeAmount))
          : undefined,
      junaebAcceptedText:
        input.junaebAcceptedText !== undefined ? input.junaebAcceptedText.trim() : undefined,
      logoUrl: input.logoUrl,
      faviconUrl: input.faviconUrl,
      colorsJson: mergedColors,
      fontFamily: input.fontFamily !== undefined ? input.fontFamily.trim() : undefined,
      enabledModulesJson: mergedModules
    },
    create: {
      tenantId,
      isManuallyPaused: Boolean(input.isManuallyPaused),
      openTime: input.openTime || '11:30',
      closeTime: input.closeTime || '23:00',
      deliveryFixedPrice:
        input.deliveryFixedPrice !== undefined ? Math.max(0, Math.round(input.deliveryFixedPrice)) : 1500,
      weatherSurchargeActive: Boolean(input.weatherSurchargeActive),
      weatherSurchargeAmount:
        input.weatherSurchargeAmount !== undefined
          ? Math.max(0, Math.round(input.weatherSurchargeAmount))
          : 500,
      junaebAcceptedText: input.junaebAcceptedText || 'Sí, aceptamos tarjeta Junaeb en mesón.',
      logoUrl: input.logoUrl ?? null,
      faviconUrl: input.faviconUrl ?? null,
      colorsJson: mergedColors,
      fontFamily: input.fontFamily || 'Inter',
      enabledModulesJson: mergedModules
    }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'PAUSE_STORE',
    details:
      input.isManuallyPaused !== undefined
        ? `TenantAdmin ${
            updated.isManuallyPaused ? 'pausó ventas en TODA la cadena' : 'abrió ventas en TODA la cadena'
          }`
        : `TenantAdmin actualizó ajustes globales (Horario ${updated.openTime} - ${updated.closeTime})`
  });

  invalidateTenantStorefrontCache(tenantId);
  const status = await evaluateStoreStatus();
  return {
    message: 'Configuración global de la cadena actualizada.',
    settings: updated,
    status
  };
}

export async function getBranchesData(db: TenantPrismaClient) {
  return db.branch.findMany({
    select: PUBLIC_BRANCH_SELECT,
    orderBy: { createdAt: 'asc' }
  });
}

export async function createBranchData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  input: {
    name: string;
    address: string;
    commune: string;
    phone?: string;
    whatsapp?: string;
    scheduleText?: string;
    weeklyAvailability?: string;
    mapsUrl?: string;
    lat?: number | string | null;
    lng?: number | string | null;
    deliveryBaseFee?: number;
    deliveryBaseRadiusKm?: number;
    deliveryExtraPerKm?: number;
    deliveryMaxRadiusKm?: number;
    isOpen?: boolean;
  }
) {
  const cleanName = input.name.trim();
  const cleanAddress = input.address.trim();
  const cleanCommune = input.commune.trim();
  const finalMapsUrl =
    input.mapsUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${cleanAddress}, ${cleanCommune}, Chile`
    )}`;

  const cleanBaseFee = Math.max(0, Math.round(Number(input.deliveryBaseFee ?? 1500)));
  const cleanBaseRadius = Math.max(0.5, Number(input.deliveryBaseRadiusKm ?? 3.0));
  const cleanExtraPerKm = Math.max(0, Math.round(Number(input.deliveryExtraPerKm ?? 400)));
  const cleanMaxRadius = Math.max(cleanBaseRadius, Number(input.deliveryMaxRadiusKm ?? 12.0));

  const created = await db.$transaction(async (tx) => {
    const branch = await tx.branch.create({
      data: {
        tenantId,
        name: cleanName,
        address: cleanAddress,
        commune: cleanCommune,
        phone: String(input.phone || '').trim(),
        whatsapp: String(input.whatsapp || '').replace(/\D/g, ''),
        scheduleText: String(input.scheduleText || 'Lun a Dom 11:30 - 23:00').trim(),
        weeklyAvailability: String(input.weeklyAvailability || 'Lunes a Domingo').trim(),
        mapsUrl: finalMapsUrl,
        lat: input.lat !== null && input.lat !== undefined && input.lat !== '' ? Number(input.lat) : null,
        lng: input.lng !== null && input.lng !== undefined && input.lng !== '' ? Number(input.lng) : null,
        deliveryBaseFee: cleanBaseFee,
        deliveryBaseRadiusKm: cleanBaseRadius,
        deliveryExtraPerKm: cleanExtraPerKm,
        deliveryMaxRadiusKm: cleanMaxRadius,
        isOpen: Boolean(input.isOpen ?? true)
      },
      select: PUBLIC_BRANCH_SELECT
    });

    const allProds = await tx.product.findMany({ select: { id: true } });
    if (allProds.length > 0) {
      await tx.branchProduct.createMany({
        data: allProds.map((p) => ({
          tenantId,
          branchId: branch.id,
          productId: p.id,
          isAvailable: true,
          customPrice: null,
          isPaused: false
        })),
        skipDuplicates: true
      });
    }

    return branch;
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: created.id,
    action: 'CREATE_BRANCH',
    details: `TenantAdmin creó nueva sucursal: ${created.name} (${created.commune})`
  });

  invalidateTenantStorefrontCache(tenantId);
  return sanitizeBranch(created as unknown as Record<string, unknown>);
}

export async function updateBranchData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  branchId: string,
  enforcedBranchId: string | null,
  input: {
    name?: string;
    address?: string;
    commune?: string;
    phone?: string;
    whatsapp?: string;
    scheduleText?: string;
    weeklyAvailability?: string;
    mapsUrl?: string;
    lat?: number | string | null;
    lng?: number | string | null;
    isOpen?: boolean;
  }
) {
  const targetId = enforcedBranchId || branchId;
  if (enforcedBranchId && branchId !== enforcedBranchId) {
    throw AppError.forbidden('Solo puedes editar los datos de contacto de tu propia sucursal.', 'FORBIDDEN');
  }

  const rawUpdatePayload = enforcedBranchId
    ? {
        phone: input.phone !== undefined ? input.phone.trim() : undefined,
        whatsapp: input.whatsapp !== undefined ? input.whatsapp.replace(/\D/g, '') : undefined,
        isOpen: input.isOpen
      }
    : {
        name: input.name !== undefined ? input.name.trim() : undefined,
        address: input.address !== undefined ? input.address.trim() : undefined,
        commune: input.commune !== undefined ? input.commune.trim() : undefined,
        phone: input.phone !== undefined ? input.phone.trim() : undefined,
        whatsapp: input.whatsapp !== undefined ? input.whatsapp.replace(/\D/g, '') : undefined,
        scheduleText: input.scheduleText !== undefined ? input.scheduleText.trim() : undefined,
        weeklyAvailability:
          input.weeklyAvailability !== undefined ? input.weeklyAvailability.trim() : undefined,
        mapsUrl:
          input.mapsUrl !== undefined && input.mapsUrl.trim() !== ''
            ? input.mapsUrl.trim()
            : input.address !== undefined && input.commune !== undefined
              ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${input.address.trim()}, ${input.commune.trim()}, Chile`
                )}`
              : undefined,
        lat:
          input.lat !== undefined
            ? input.lat === null || input.lat === ''
              ? null
              : Number.isFinite(Number(input.lat))
                ? Number(input.lat)
                : undefined
            : undefined,
        lng:
          input.lng !== undefined
            ? input.lng === null || input.lng === ''
              ? null
              : Number.isFinite(Number(input.lng))
                ? Number(input.lng)
                : undefined
            : undefined,
        isOpen: input.isOpen
      };

  const updatePayload = Object.fromEntries(
    Object.entries(rawUpdatePayload).filter(([, val]) => val !== undefined)
  );

  const isOnlyOpenToggle =
    input.isOpen !== undefined &&
    input.phone === undefined &&
    input.whatsapp === undefined &&
    input.name === undefined &&
    input.address === undefined &&
    input.commune === undefined &&
    input.scheduleText === undefined &&
    input.weeklyAvailability === undefined &&
    input.mapsUrl === undefined &&
    input.lat === undefined &&
    input.lng === undefined;

  let updated;
  try {
    updated = await db.branch.update({
      where: { id: targetId },
      data: updatePayload,
      select: PUBLIC_BRANCH_SELECT
    });
  } catch (err) {
    if (isPrismaNotFoundError(err)) {
      throw AppError.notFound('Sucursal no encontrada.', 'BRANCH_NOT_FOUND');
    }
    throw err;
  }

  await logAuditAction({
    tenantId,
    userId,
    branchId: updated.id || targetId,
    action: isOnlyOpenToggle ? 'PAUSE_STORE' : 'UPDATE_BRANCH',
    details: isOnlyOpenToggle
      ? `${updated.commune} ${
          updated.isOpen ? 'reanudó ventas (Tienda Abierta)' : 'activó Switch de Pánico (Ventas Pausadas)'
        }`
      : `Actualización de datos en sucursal ${updated.commune} (Tel/WhatsApp: ${updated.phone})`
  });

  invalidateTenantStorefrontCache(tenantId, targetId);
  return sanitizeBranch(updated as unknown as Record<string, unknown>);
}

export async function updateBranchDeliveryConfigData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  branchId: string,
  enforcedBranchId: string | null,
  input: {
    deliveryBaseFee?: number;
    deliveryBaseRadiusKm?: number;
    deliveryExtraPerKm?: number;
    deliveryMaxRadiusKm?: number;
    weatherSurchargeActive?: boolean;
    weatherSurchargeAmount?: number;
  }
) {
  const targetId = enforcedBranchId || branchId;
  if (enforcedBranchId && branchId !== enforcedBranchId) {
    throw AppError.forbidden('Solo puedes modificar la zona de delivery de tu propia sucursal.', 'FORBIDDEN');
  }

  const parsedBaseFee =
    input.deliveryBaseFee !== undefined ? Math.max(0, Math.round(Number(input.deliveryBaseFee))) : undefined;
  const parsedBaseRadius =
    input.deliveryBaseRadiusKm !== undefined
      ? Math.round(Number(input.deliveryBaseRadiusKm) * 10) / 10
      : undefined;
  const parsedExtraPerKm =
    input.deliveryExtraPerKm !== undefined
      ? Math.max(0, Math.round(Number(input.deliveryExtraPerKm)))
      : undefined;
  const parsedMaxRadius =
    input.deliveryMaxRadiusKm !== undefined
      ? Math.round(Number(input.deliveryMaxRadiusKm) * 10) / 10
      : undefined;

  if (
    parsedBaseRadius !== undefined &&
    (!Number.isFinite(parsedBaseRadius) || parsedBaseRadius < 0.5 || parsedBaseRadius > 30)
  ) {
    throw AppError.badRequest('El radio de tarifa base debe estar entre 0.5 y 30 km.');
  }
  if (
    parsedMaxRadius !== undefined &&
    (!Number.isFinite(parsedMaxRadius) || parsedMaxRadius < 0.5 || parsedMaxRadius > 50)
  ) {
    throw AppError.badRequest('El radio máximo de reparto debe estar entre 0.5 y 50 km.');
  }
  if (parsedBaseRadius !== undefined && parsedMaxRadius !== undefined && parsedMaxRadius < parsedBaseRadius) {
    throw AppError.badRequest('El radio máximo de reparto no puede ser menor al radio de tarifa base.');
  }

  const existing = await db.branch.findUnique({
    where: { id: targetId },
    select: PUBLIC_BRANCH_SELECT
  });
  if (!existing) {
    throw AppError.notFound('Sucursal no encontrada.', 'BRANCH_NOT_FOUND');
  }

  const finalBaseRadius = parsedBaseRadius ?? Number(existing.deliveryBaseRadiusKm ?? 3.0);
  const finalMaxRadius = parsedMaxRadius ?? Number(existing.deliveryMaxRadiusKm ?? 12.0);
  if (finalMaxRadius < finalBaseRadius) {
    throw AppError.badRequest('El radio máximo de reparto no puede ser menor al radio de tarifa base.');
  }

  const branchData: Record<string, number> = {};
  if (parsedBaseFee !== undefined && Number.isFinite(parsedBaseFee))
    branchData.deliveryBaseFee = parsedBaseFee;
  if (parsedBaseRadius !== undefined) branchData.deliveryBaseRadiusKm = parsedBaseRadius;
  if (parsedExtraPerKm !== undefined && Number.isFinite(parsedExtraPerKm)) {
    branchData.deliveryExtraPerKm = parsedExtraPerKm;
  }
  if (parsedMaxRadius !== undefined) branchData.deliveryMaxRadiusKm = parsedMaxRadius;

  const updatedBranch = await db.branch.update({
    where: { id: targetId },
    data: branchData,
    select: PUBLIC_BRANCH_SELECT
  });

  let weatherUpdated = false;
  let currentWeatherActive = false;
  let currentWeatherAmount = 500;

  if (input.weatherSurchargeActive !== undefined || input.weatherSurchargeAmount !== undefined) {
    weatherUpdated = true;
    const nextWeatherActive =
      input.weatherSurchargeActive !== undefined ? Boolean(input.weatherSurchargeActive) : undefined;
    const nextWeatherAmount =
      input.weatherSurchargeAmount !== undefined
        ? Math.max(0, Math.round(Number(input.weatherSurchargeAmount)))
        : undefined;

    const updatedSettings = await db.tenantSettings.upsert({
      where: { tenantId },
      update: {
        weatherSurchargeActive: nextWeatherActive,
        weatherSurchargeAmount: nextWeatherAmount
      },
      create: {
        tenantId,
        weatherSurchargeActive: Boolean(nextWeatherActive),
        weatherSurchargeAmount: nextWeatherAmount ?? 500
      }
    });
    currentWeatherActive = Boolean(updatedSettings.weatherSurchargeActive);
    currentWeatherAmount = Number(updatedSettings.weatherSurchargeAmount ?? 500);
  }

  const weatherLogSuffix = weatherUpdated
    ? ` | Tarifa Clima: ${currentWeatherActive ? `ACTIVA +$${currentWeatherAmount}` : 'INACTIVA'}`
    : '';

  await logAuditAction({
    tenantId,
    userId,
    branchId: updatedBranch.id || targetId,
    action: 'UPDATE_DELIVERY_ZONE',
    details: `Zona Delivery ${updatedBranch.commune}: Base $${updatedBranch.deliveryBaseFee} hasta ${updatedBranch.deliveryBaseRadiusKm} km, +$${updatedBranch.deliveryExtraPerKm}/km extra, Máx ${updatedBranch.deliveryMaxRadiusKm} km${weatherLogSuffix}`
  });

  invalidateTenantStorefrontCache(tenantId, targetId);
  const status = await evaluateStoreStatus();
  return {
    message: `Configuración de zona delivery actualizada para ${updatedBranch.commune}.`,
    branch: sanitizeBranch(updatedBranch as unknown as Record<string, unknown>),
    status
  };
}

export async function deleteBranchData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string
): Promise<void> {
  const existing = await db.branch.findUnique({ where: { id }, select: PUBLIC_BRANCH_SELECT });
  if (!existing) {
    throw AppError.notFound('Sucursal no encontrada.', 'BRANCH_NOT_FOUND');
  }

  await db.branch.delete({ where: { id } });
  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'DELETE_BRANCH',
    details: `TenantAdmin eliminó sucursal: ${existing.name}`
  });

  invalidateTenantStorefrontCache(tenantId);
}

export async function getCouponsData(db: TenantPrismaClient) {
  return db.coupon.findMany({ orderBy: { createdAt: 'desc' } });
}

export async function createCouponData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  input: {
    code: string;
    description?: string;
    discountType?: 'PERCENT' | 'FIXED';
    discountValue: number;
    minOrderAmount?: number | null;
    maxUses?: number | null;
    expiresAt?: string | null;
  }
) {
  const cleanCode = input.code.toUpperCase().trim();
  const parsedMinAmount =
    input.minOrderAmount !== null && input.minOrderAmount !== undefined
      ? Math.max(0, Math.round(Number(input.minOrderAmount)))
      : null;
  const parsedMaxUses =
    input.maxUses !== null && input.maxUses !== undefined
      ? Math.max(1, Math.round(Number(input.maxUses)))
      : null;

  const created = await db.coupon.create({
    data: {
      tenantId,
      code: cleanCode,
      description: String(input.description || '').trim(),
      discountType: input.discountType === 'FIXED' ? 'FIXED' : 'PERCENT',
      discountValue: Math.round(Number(input.discountValue)),
      minOrderAmount: parsedMinAmount,
      maxUses: parsedMaxUses,
      isActive: true,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null
    }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'CREATE_COUPON',
    details: `TenantAdmin creó cupón global: ${created.code}`
  });

  return created;
}

export async function deleteCouponData(db: TenantPrismaClient, id: string): Promise<void> {
  try {
    await db.coupon.delete({ where: { id } });
  } catch (err) {
    if (isPrismaNotFoundError(err)) {
      throw AppError.notFound('Cupón no encontrado.', 'COUPON_NOT_FOUND');
    }
    throw err;
  }
}

export async function validateCouponCodeData(
  db: TenantPrismaClient,
  userId: string | null,
  input: { code: string; subtotal?: number }
) {
  const code = input.code.toUpperCase().trim();
  if (!code) {
    throw AppError.badRequest('Ingresa un código de cupón.');
  }

  const coupon = await db.coupon.findFirst({ where: { code } });
  if (!coupon || !coupon.isActive) {
    throw AppError.notFound('Cupón inválido o inactivo.');
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
    throw AppError.badRequest('Este cupón ha expirado.');
  }
  if (coupon.assignedUserId) {
    if (!userId) {
      throw AppError.unauthorized(
        'Este cupón es personal e intransferible. Inicia sesión en tu cuenta para aplicarlo.'
      );
    }
    if (userId !== coupon.assignedUserId) {
      throw AppError.forbidden('Este cupón es personal e intransferible y pertenece a otra cuenta.');
    }
  }

  if (userId) {
    const alreadyUsed = await hasUserAlreadyUsedCoupon(userId, coupon);
    if (alreadyUsed) {
      throw AppError.badRequest('Ya utilizaste este cupón en una compra anterior.');
    }
  }

  if (
    coupon.minOrderAmount != null &&
    input.subtotal !== undefined &&
    Number(input.subtotal) < Number(coupon.minOrderAmount)
  ) {
    throw AppError.badRequest(
      `Este cupón requiere una compra mínima de $${Number(coupon.minOrderAmount).toLocaleString('es-CL')} CLP.`
    );
  }

  return {
    valid: true,
    coupon: {
      id: coupon.id,
      code: coupon.code,
      description: coupon.description,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minOrderAmount: coupon.minOrderAmount ?? null,
      maxUses: coupon.maxUses ?? null
    }
  };
}

export async function getFaqsData(tenantId: string, includeInactive: boolean) {
  const content = await getStoreContent(tenantId);
  return includeInactive ? content.faqs : (content.faqs || []).filter((f) => f.isActive !== false);
}

export async function saveFaqsData(tenantId: string, userId: string, faqs: Array<Record<string, unknown>>) {
  const saved = await saveStoreContentPatch({ faqs }, tenantId);

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPDATE_FAQS',
    details: `TenantAdmin actualizó Preguntas Frecuentes (${saved.faqs.length} totales, ${
      saved.faqs.filter((f) => f.isActive).length
    } activas)`
  });

  invalidateTenantBootstrapCache(tenantId);
  return saved.faqs;
}

export async function getPoliciesData(tenantId: string, includeInactive: boolean) {
  const content = await getStoreContent(tenantId);
  return includeInactive ? content.policies : (content.policies || []).filter((p) => p.isActive !== false);
}

export async function savePoliciesData(
  tenantId: string,
  userId: string,
  policies: Array<Record<string, unknown>>
) {
  const saved = await saveStoreContentPatch({ policies }, tenantId);

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPDATE_POLICIES',
    details: `TenantAdmin actualizó Términos y Políticas (${saved.policies.length} totales, ${
      saved.policies.filter((p) => p.isActive).length
    } activas)`
  });

  invalidateTenantBootstrapCache(tenantId);
  return saved.policies;
}

export async function uploadBrandingMediaData(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  parsedMedia: ParsedUploadedMedia
) {
  const folder = parsedMedia.folder === 'products' ? 'products' : 'branding';
  const media = await uploadTenantImage({
    tenantId,
    folder,
    buffer: parsedMedia.buffer,
    declaredMimeType: parsedMedia.declaredMimeType
  });

  if (parsedMedia.assetType === 'logo' || parsedMedia.assetType === 'favicon') {
    const fieldPatch = parsedMedia.assetType === 'logo' ? { logoUrl: media.url } : { faviconUrl: media.url };

    await db.tenantSettings.upsert({
      where: { tenantId },
      update: fieldPatch,
      create: {
        tenantId,
        ...fieldPatch
      }
    });
    invalidateTenantStorefrontCache(tenantId);
  }

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPLOAD_BRANDING_MEDIA',
    details: `Asset de branding subido (${media.provider}): ${media.objectKey}${
      parsedMedia.assetType ? ` (${parsedMedia.assetType})` : ''
    }`
  });

  return {
    message: 'Imagen de marca subida correctamente.',
    media,
    ...(parsedMedia.assetType ? { assetType: parsedMedia.assetType } : {})
  };
}
