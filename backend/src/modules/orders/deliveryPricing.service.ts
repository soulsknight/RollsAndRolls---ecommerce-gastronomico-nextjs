// ==========================================================================
// deliveryPricing.service.ts - Cotización dinámica de delivery por tenant
// (Google Routes API con credenciales del tenant + fallback Haversine controlado)
// ==========================================================================

import { getCurrentTenantId } from '../../config/tenantPrisma';
import { resolveGoogleMapsCredentials } from '../tenants/tenantIntegrations.service';

const GOOGLE_ROUTES_ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const ROUTE_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutos
const ROUTE_CACHE_MAX_SIZE = 2000;
const ROAD_FALLBACK_FACTOR = 1.25;
const AVERAGE_URBAN_SPEED_KMH = 28;

export interface RouteDistanceResult {
  distanceKm: number;
  durationMinutes: number;
  source: 'GOOGLE_ROUTES' | 'HAVERSINE_FALLBACK';
  cached?: boolean;
}

export interface GoogleRoutesFetchParams {
  tenantId: string | null;
  branchId: string | null;
  serverKey: string;
  endpoint: string;
  body: Record<string, unknown>;
}

export interface GoogleRoutesFetchResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
}

export type GoogleRoutesFetcher = (params: GoogleRoutesFetchParams) => Promise<GoogleRoutesFetchResponse>;

export interface DeliveryBranchInput {
  id?: string | null;
  commune?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  deliveryBaseFee?: number | null;
  deliveryBaseRadiusKm?: number | null;
  deliveryExtraPerKm?: number | null;
  deliveryMaxRadiusKm?: number | null;
}

export interface DeliverySettingsInput {
  deliveryFixedPrice?: number | null;
  weatherSurchargeActive?: boolean | null;
  weatherSurchargeAmount?: number | null;
}

export interface DeliveryQuoteParams {
  tenantId?: string | null;
  branch: DeliveryBranchInput | null | undefined;
  destinationLat: unknown;
  destinationLng: unknown;
  settings?: DeliverySettingsInput | Record<string, unknown> | null;
  requireCoordinates?: boolean;
}

export interface DeliveryQuote {
  deliverable: boolean;
  hasCoordinates: boolean;
  code?: 'COORDINATES_REQUIRED';
  branchId: string | null;
  branchCommune: string;
  distanceKm: number | null;
  durationMinutes: number | null;
  baseRadiusKm: number;
  maxRadiusKm: number;
  baseFee: number;
  extraPerKm: number;
  extraKm: number;
  extraFee: number;
  weatherSurchargeActive: boolean;
  weatherSurcharge: number;
  fee: number | null;
  source: string;
  message: string;
}

// Caché en memoria por tenant y par origen-destino redondeado a 4 decimales (~11 m)
const routeDistanceCache = new Map<string, { savedAt: number; value: RouteDistanceResult }>();
let customGoogleRoutesFetcher: GoogleRoutesFetcher | null = null;

export function setGoogleRoutesFetcherForTests(fetcher: GoogleRoutesFetcher | null): void {
  customGoogleRoutesFetcher = typeof fetcher === 'function' ? fetcher : null;
}

export function clearRouteDistanceCache(): void {
  routeDistanceCache.clear();
}

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function isValidCoordinatePair(lat: number | null, lng: number | null): lat is number {
  return (
    lat !== null &&
    lng !== null &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function buildRouteCacheKey(
  tenantId: string | null,
  oLat: number,
  oLng: number,
  dLat: number,
  dLng: number
): string {
  const scope = tenantId ? String(tenantId).trim() : 'anon';
  return `${scope}:${oLat.toFixed(4)},${oLng.toFixed(4)}->${dLat.toFixed(4)},${dLng.toFixed(4)}`;
}

function getCachedRoute(key: string): RouteDistanceResult | null {
  const entry = routeDistanceCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > ROUTE_CACHE_TTL_MS) {
    routeDistanceCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedRoute(key: string, value: RouteDistanceResult): void {
  if (routeDistanceCache.size >= ROUTE_CACHE_MAX_SIZE) {
    const oldestKey = routeDistanceCache.keys().next().value;
    if (oldestKey) routeDistanceCache.delete(oldestKey);
  }
  routeDistanceCache.set(key, { savedAt: Date.now(), value });
}

function parseGoogleDurationMinutes(durationStr: unknown): number | null {
  if (!durationStr) return null;
  const match = String(durationStr).match(/^(\d+(?:\.\d+)?)s$/);
  if (!match) return null;
  return Math.max(1, Math.round(Number(match[1]) / 60));
}

function estimateDurationMinutes(distanceKm: number): number {
  return Math.max(5, Math.round((distanceKm / AVERAGE_URBAN_SPEED_KMH) * 60));
}

interface GoogleRoutesPayload {
  routes?: Array<{ distanceMeters?: number | string; duration?: string }>;
}

async function requestGoogleRoute(params: {
  tenantId: string | null;
  branchId: string | null;
  serverKey: string;
  body: Record<string, unknown>;
}): Promise<RouteDistanceResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res: GoogleRoutesFetchResponse = customGoogleRoutesFetcher
      ? await customGoogleRoutesFetcher({
          tenantId: params.tenantId,
          branchId: params.branchId,
          serverKey: params.serverKey,
          endpoint: GOOGLE_ROUTES_ENDPOINT,
          body: params.body
        })
      : await fetch(GOOGLE_ROUTES_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': params.serverKey,
            'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration'
          },
          body: JSON.stringify(params.body),
          signal: controller.signal
        });

    if (!res.ok) {
      const errText = res.text ? await res.text().catch(() => '') : '';
      console.warn(`[DeliveryPricing] Google Routes API HTTP ${res.status}:`, errText.slice(0, 180));
      return null;
    }

    const data = (await res.json()) as GoogleRoutesPayload;
    const firstRoute = Array.isArray(data?.routes) ? data.routes[0] : null;
    if (!firstRoute || !Number.isFinite(Number(firstRoute.distanceMeters))) return null;

    const distanceKm = Math.round((Number(firstRoute.distanceMeters) / 1000) * 100) / 100;
    const durationMinutes =
      parseGoogleDurationMinutes(firstRoute.duration) || estimateDurationMinutes(distanceKm);
    return { distanceKm, durationMinutes, source: 'GOOGLE_ROUTES' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[DeliveryPricing] Fallback Haversine tras error en Google Routes API:', message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function computeRouteDistance(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  options: { tenantId?: string | null; branchId?: string | null } = {}
): Promise<RouteDistanceResult> {
  const tenantId = options.tenantId || getCurrentTenantId() || null;
  const branchId = options.branchId || null;
  const cacheKey = buildRouteCacheKey(tenantId, originLat, originLng, destLat, destLng);
  const cached = getCachedRoute(cacheKey);
  if (cached) return { ...cached, cached: true };

  // Las credenciales de Maps son SIEMPRE del tenant (M6): jamás una llave global compartida.
  const mapsCredentials = tenantId ? await resolveGoogleMapsCredentials(tenantId, branchId) : null;
  const serverKey = (mapsCredentials?.serverKey || '').trim();

  if (serverKey) {
    const body = {
      origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
      destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE'
    };
    const googleResult = await requestGoogleRoute({ tenantId, branchId, serverKey, body });
    if (googleResult) {
      setCachedRoute(cacheKey, googleResult);
      return { ...googleResult, cached: false };
    }
  }

  // Fallback controlado: distancia Haversine × factor vial 1.25
  const rawKm = haversineDistanceKm(originLat, originLng, destLat, destLng);
  const distanceKm = Math.round(rawKm * ROAD_FALLBACK_FACTOR * 100) / 100;
  const fallback: RouteDistanceResult = {
    distanceKm,
    durationMinutes: estimateDurationMinutes(distanceKm),
    source: 'HAVERSINE_FALLBACK'
  };
  setCachedRoute(cacheKey, fallback);
  return { ...fallback, cached: false };
}

interface ResolvedTariff {
  baseFee: number;
  baseRadiusKm: number;
  extraPerKm: number;
  maxRadiusKm: number;
  weatherSurchargeActive: boolean;
  weatherSurcharge: number;
}

function resolveTariff(
  branch: DeliveryBranchInput | null | undefined,
  settings: Record<string, unknown>
): ResolvedTariff {
  const baseFee = Math.max(
    0,
    Math.round(Number(branch?.deliveryBaseFee ?? settings.deliveryFixedPrice ?? 1500))
  );
  const baseRadiusKm = Math.max(0.5, Number(branch?.deliveryBaseRadiusKm ?? 3.0));
  const extraPerKm = Math.max(0, Math.round(Number(branch?.deliveryExtraPerKm ?? 400)));
  const maxRadiusKm = Math.max(baseRadiusKm, Number(branch?.deliveryMaxRadiusKm ?? 12.0));
  const weatherSurchargeActive = Boolean(settings.weatherSurchargeActive);
  const weatherSurcharge = weatherSurchargeActive
    ? Math.max(0, Math.round(Number(settings.weatherSurchargeAmount ?? 500)))
    : 0;
  return { baseFee, baseRadiusKm, extraPerKm, maxRadiusKm, weatherSurchargeActive, weatherSurcharge };
}

/**
 * Calcula el costo de envío para un destino y sucursal según tarifa base, radio base,
 * recargo por km extra, radio máximo de cobertura y recargo por clima/contingencia.
 * AUD-29: con `requireCoordinates` rechaza destinos sin coordenadas válidas y fuera de cobertura.
 */
export async function calculateDeliveryQuote(params: DeliveryQuoteParams): Promise<DeliveryQuote> {
  const { branch, destinationLat, destinationLng, requireCoordinates = false } = params;
  const settings = (params.settings || {}) as Record<string, unknown>;
  const tariff = resolveTariff(branch, settings);
  const { baseFee, baseRadiusKm, extraPerKm, maxRadiusKm, weatherSurchargeActive, weatherSurcharge } = tariff;

  const common = {
    branchId: branch?.id || null,
    branchCommune: branch?.commune || '',
    baseRadiusKm,
    maxRadiusKm,
    baseFee,
    extraPerKm,
    weatherSurchargeActive
  };

  const originLat = toFiniteNumber(branch?.lat);
  const originLng = toFiniteNumber(branch?.lng);
  const destLat = toFiniteNumber(destinationLat);
  const destLng = toFiniteNumber(destinationLng);
  const hasValidOrigin = isValidCoordinatePair(originLat, originLng);
  const hasValidDest = isValidCoordinatePair(destLat, destLng);

  if (requireCoordinates && !hasValidDest) {
    return {
      ...common,
      deliverable: false,
      hasCoordinates: false,
      code: 'COORDINATES_REQUIRED',
      distanceKm: null,
      durationMinutes: null,
      extraKm: 0,
      extraFee: 0,
      weatherSurcharge,
      fee: null,
      source: 'COORDINATES_REQUIRED',
      message:
        'Debes seleccionar una dirección sugerida en el mapa para validar tu zona de cobertura de delivery.'
    };
  }

  if (!hasValidOrigin || !hasValidDest) {
    return {
      ...common,
      deliverable: true,
      hasCoordinates: false,
      distanceKm: null,
      durationMinutes: null,
      extraKm: 0,
      extraFee: 0,
      weatherSurcharge,
      fee: baseFee + weatherSurcharge,
      source: 'BASE_DEFAULT',
      message: 'Selecciona una dirección sugerida para calcular la distancia exacta de reparto.'
    };
  }

  const route = await computeRouteDistance(
    originLat as number,
    originLng as number,
    destLat as number,
    destLng as number,
    {
      tenantId: params.tenantId || getCurrentTenantId() || null,
      branchId: branch?.id || null
    }
  );
  const { distanceKm } = route;

  if (distanceKm > maxRadiusKm) {
    return {
      ...common,
      deliverable: false,
      hasCoordinates: true,
      distanceKm,
      durationMinutes: route.durationMinutes,
      extraKm: 0,
      extraFee: 0,
      weatherSurcharge: 0,
      fee: null,
      source: route.source,
      message: `Tu dirección está a ${distanceKm.toFixed(1)} km de ${
        branch?.commune || 'nuestro local'
      }, superando el radio máximo de reparto de ${maxRadiusKm} km. Puedes elegir Retiro en Local $0 o seleccionar otra sucursal.`
    };
  }

  const extraKm = distanceKm > baseRadiusKm ? Math.ceil(distanceKm - baseRadiusKm) : 0;
  const extraFee = extraKm * extraPerKm;

  return {
    ...common,
    deliverable: true,
    hasCoordinates: true,
    distanceKm,
    durationMinutes: route.durationMinutes,
    extraKm,
    extraFee,
    weatherSurcharge,
    fee: baseFee + extraFee + weatherSurcharge,
    source: route.source,
    message:
      extraKm > 0
        ? `Distancia estimada: ${distanceKm.toFixed(1)} km (${extraKm} km fuera de zona base de ${baseRadiusKm} km).`
        : `Dentro de la zona de tarifa base (${distanceKm.toFixed(1)} km de ${baseRadiusKm} km).`
  };
}
