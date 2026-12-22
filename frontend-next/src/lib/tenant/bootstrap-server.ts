import { cache } from 'react';
import { headers } from 'next/headers';
import type { StoreBootstrapPayload } from '@/types/api';

export interface ServerBootstrapResult {
  bootstrap: StoreBootstrapPayload;
  isFallback: boolean;
  tenantStatus: 'OK' | 'SUSPENDED';
}

const SLUG_REGEX = /^[a-z0-9-]+$/i;
const BOOTSTRAP_FETCH_TIMEOUT_MS = 2000;

export const DEFAULT_FALLBACK_BOOTSTRAP: StoreBootstrapPayload = {
  tenant: {
    id: 'fallback-tenant',
    slug: 'rollsandrolls',
    name: 'RollsAndRolls',
    legalName: 'RollsAndRolls',
    rut: null,
    status: 'ACTIVE',
    planCode: 'PRO',
    timezone: 'America/Santiago',
    currency: 'CLP',
    resolvedDomain: 'localhost'
  },
  branding: {
    logoUrl: '/assets/logo.png',
    faviconUrl: '/favicon.ico',
    colors: {
      primary: '#DF171E',
      secondary: '#141414',
      accent: '#F59E0B'
    },
    fontFamily: 'Inter'
  },
  storeStatus: {
    isOpen: true,
    isManuallyPaused: false,
    withinSchedule: true,
    openTime: '13:00',
    closeTime: '22:00',
    timezone: 'America/Santiago',
    deliveryFixedPrice: 2500,
    weatherSurchargeActive: false,
    weatherSurchargeAmount: 0,
    junaebAcceptedText: '',
    reason: ''
  },
  branches: [],
  totalBranchesCount: 0,
  pausedBranchesCount: 0,
  paymentMethods: [],
  googleMapsPublicKey: null,
  integrations: {
    googleMapsPublicKey: null,
    googleMapsEnabled: false,
    dteSiiEnabled: false,
    dteSiiConfigured: false,
    activeProviders: []
  },
  i18n: {
    defaultLocale: 'es',
    supportedLocales: ['es', 'en', 'pt', 'ht']
  },
  enabledModules: {
    delivery: true,
    pickup: true,
    mercadopago: true,
    transbank: true,
    cash: false,
    transfer: false,
    dteSii: false,
    loyalty: true,
    customBuilder: true,
    manualPos: true,
    kds: true,
    multiLang: true
  },
  generatedAt: new Date(0).toISOString()
};

const fetchBootstrapInternal = cache(async (): Promise<ServerBootstrapResult> => {
  const backendInternalUrl = (process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');

  let tenantHost = 'localhost';
  let devSlug: string | null = null;
  let middlewareStatus: string | null = null;

  try {
    const incomingHeaders = await headers();
    tenantHost =
      incomingHeaders.get('x-tenant-host') ||
      incomingHeaders.get('x-forwarded-host')?.split(',')[0]?.trim() ||
      incomingHeaders.get('host') ||
      'localhost';

    middlewareStatus = incomingHeaders.get('x-tenant-status');

    if (process.env.NODE_ENV !== 'production') {
      const candidateSlug = incomingHeaders.get('x-tenant-slug') || '';
      if (candidateSlug && SLUG_REGEX.test(candidateSlug.trim())) {
        devSlug = candidateSlug.trim().toLowerCase();
      }
    }
  } catch {
    // Static prerendering / build phase where headers() may throw
    return {
      bootstrap: DEFAULT_FALLBACK_BOOTSTRAP,
      isFallback: true,
      tenantStatus: 'OK'
    };
  }

  let res: Response | null = null;
  try {
    const requestHeaders: Record<string, string> = {
      'x-forwarded-host': tenantHost
    };
    if (devSlug) {
      requestHeaders['x-tenant-slug'] = devSlug;
    }

    res = await fetch(`${backendInternalUrl}/api/store/bootstrap`, {
      method: 'GET',
      headers: requestHeaders,
      cache: 'no-store',
      signal: AbortSignal.timeout(BOOTSTRAP_FETCH_TIMEOUT_MS)
    });

    if (!res.ok) {
      // Modo dedicado: tenant suspendido = 503 con código TENANT_SUSPENDED.
      const suspendedByCode =
        res.status === 503 &&
        ((await res.json().catch(() => null)) as { code?: string } | null)?.code === 'TENANT_SUSPENDED';
      return {
        bootstrap: DEFAULT_FALLBACK_BOOTSTRAP,
        isFallback: true,
        tenantStatus:
          res.status === 403 || suspendedByCode || middlewareStatus === 'SUSPENDED' ? 'SUSPENDED' : 'OK'
      };
    }

    const data = (await res.json()) as StoreBootstrapPayload;
    return {
      bootstrap: {
        ...DEFAULT_FALLBACK_BOOTSTRAP,
        ...data,
        tenant: {
          ...DEFAULT_FALLBACK_BOOTSTRAP.tenant,
          ...data.tenant
        },
        branding: {
          ...DEFAULT_FALLBACK_BOOTSTRAP.branding,
          ...data.branding,
          colors: {
            ...DEFAULT_FALLBACK_BOOTSTRAP.branding.colors,
            ...(data.branding?.colors || {})
          }
        },
        storeStatus: {
          ...DEFAULT_FALLBACK_BOOTSTRAP.storeStatus,
          ...data.storeStatus
        },
        i18n: {
          ...DEFAULT_FALLBACK_BOOTSTRAP.i18n,
          ...data.i18n
        },
        enabledModules: {
          ...DEFAULT_FALLBACK_BOOTSTRAP.enabledModules,
          ...data.enabledModules
        }
      },
      isFallback: false,
      tenantStatus: data.tenant?.status === 'SUSPENDED' ? 'SUSPENDED' : 'OK'
    };
  } catch {
    return {
      bootstrap: DEFAULT_FALLBACK_BOOTSTRAP,
      isFallback: true,
      tenantStatus: res?.status === 403 || middlewareStatus === 'SUSPENDED' ? 'SUSPENDED' : 'OK'
    };
  }
});

export async function getServerBootstrap(): Promise<ServerBootstrapResult> {
  return fetchBootstrapInternal();
}
