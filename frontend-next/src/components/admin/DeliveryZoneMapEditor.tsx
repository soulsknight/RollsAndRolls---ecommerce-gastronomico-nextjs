'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CloudRain,
  Info,
  Loader2,
  MapPin,
  Radar,
  Save
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import { hasGoogleMapsAuthFailed, loadGoogleMapsApi } from '@/lib/google-maps';
import type { BranchDto, StoreStatusDto } from '@/types/api';
import { formatCLP } from './admin-labels';

interface GoogleMapsLatLngLike {
  lat: () => number;
  lng: () => number;
}

interface GoogleMapsEventHandle {
  remove?: () => void;
}

interface GoogleMapsInstance {
  fitBounds?: (bounds: unknown) => void;
}

interface GoogleMapsCircleInstance {
  getRadius: () => number;
  setRadius: (radiusMeters: number) => void;
  getCenter: () => GoogleMapsLatLngLike | null | undefined;
  setCenter: (center: { lat: number; lng: number }) => void;
  getBounds: () => unknown;
  setMap: (map: GoogleMapsInstance | null) => void;
  addListener?: (eventName: string, handler: () => void) => GoogleMapsEventHandle;
}

interface GoogleMapsAdvancedMarker {
  map: GoogleMapsInstance | null;
}

interface GoogleMapsConstructorSet {
  Map?: new (el: HTMLElement, options: Record<string, unknown>) => GoogleMapsInstance;
  Circle?: new (options: Record<string, unknown>) => GoogleMapsCircleInstance;
  event?: {
    addListener?: (
      instance: unknown,
      eventName: string,
      handler: () => void
    ) => GoogleMapsEventHandle;
    removeListener?: (handle: GoogleMapsEventHandle) => void;
  };
  marker?: {
    AdvancedMarkerElement?: new (options: Record<string, unknown>) => GoogleMapsAdvancedMarker;
  };
}

export interface DeliveryZoneMapEditorProps {
  branches: BranchDto[];
  branchesLoading: boolean;
  activeBranchId: string;
  onSelectBranchId: (branchId: string) => void;
  isTenantAdminUser: boolean;
  lockedBranchId?: string | null;
  storeStatus: StoreStatusDto;
  onSaved: () => Promise<void>;
  sectionRef?: RefObject<HTMLElement | null>;
}

const DEFAULT_LAT = -34.1704;
const DEFAULT_LNG = -70.7407;

function createPinElement(): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.style.width = '34px';
  wrapper.style.height = '42px';
  wrapper.style.display = 'flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.justifyContent = 'center';

  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', '0 0 24 30');
  svg.setAttribute('width', '30');
  svg.setAttribute('height', '38');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute(
    'd',
    'M12 1C6.48 1 2 5.48 2 11c0 7.2 10 18 10 18s10-10.8 10-18C22 5.48 17.52 1 12 1z'
  );
  path.setAttribute('fill', '#c23610');
  path.setAttribute('stroke', '#ffffff');
  path.setAttribute('stroke-width', '2');

  const circle = document.createElementNS(svgNs, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '11');
  circle.setAttribute('r', '4');
  circle.setAttribute('fill', '#ffffff');

  svg.appendChild(path);
  svg.appendChild(circle);
  wrapper.appendChild(svg);
  return wrapper;
}

function clampRadius(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.round(Math.min(max, Math.max(min, value)) * 10) / 10;
}

export function DeliveryZoneMapEditor({
  branches,
  branchesLoading,
  activeBranchId,
  onSelectBranchId,
  isTenantAdminUser,
  lockedBranchId,
  storeStatus,
  onSaved,
  sectionRef
}: DeliveryZoneMapEditorProps) {
  const { googleMapsPublicKey } = useBootstrap();
  const { showToast } = useToast();
  const { t } = useI18n();

  const effectiveBranchList = useMemo(() => {
    if (isTenantAdminUser) {
      return branches;
    }
    if (!lockedBranchId) {
      return [];
    }
    return branches.filter((b) => b.id === lockedBranchId);
  }, [branches, isTenantAdminUser, lockedBranchId]);

  const activeBranch = useMemo(() => {
    if (effectiveBranchList.length === 0) {
      return null;
    }
    if (!isTenantAdminUser && lockedBranchId) {
      return effectiveBranchList.find((b) => b.id === lockedBranchId) ?? null;
    }
    return effectiveBranchList.find((b) => b.id === activeBranchId) ?? effectiveBranchList[0] ?? null;
  }, [effectiveBranchList, activeBranchId, isTenantAdminUser, lockedBranchId]);

  const [baseFeeStr, setBaseFeeStr] = useState('1500');
  const [extraPerKmStr, setExtraPerKmStr] = useState('400');
  const [baseRadiusStr, setBaseRadiusStr] = useState('3');
  const [maxRadiusStr, setMaxRadiusStr] = useState('12');
  const [weatherActive, setWeatherActive] = useState(false);
  const [weatherAmountStr, setWeatherAmountStr] = useState('500');

  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [mapAuthFailed, setMapAuthFailed] = useState<boolean>(() => hasGoogleMapsAuthFailed());
  const [mapLoadError, setMapLoadError] = useState(false);
  const [isMapReady, setIsMapReady] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapsInstance | null>(null);
  const baseCircleRef = useRef<GoogleMapsCircleInstance | null>(null);
  const maxCircleRef = useRef<GoogleMapsCircleInstance | null>(null);
  const markerRef = useRef<GoogleMapsAdvancedMarker | null>(null);
  const syncingFromMapRef = useRef(false);
  const programmaticRadiusUpdateRef = useRef(false);

  const branchSelectId = useId();
  const baseFeeId = useId();
  const extraPerKmId = useId();
  const baseRadiusRangeId = useId();
  const baseRadiusInputId = useId();
  const maxRadiusRangeId = useId();
  const maxRadiusInputId = useId();
  const weatherToggleId = useId();
  const weatherAmountId = useId();

  const parsedBaseRadius = useMemo(() => {
    const n = Number(baseRadiusStr);
    return Number.isFinite(n) ? clampRadius(n, 0.5, 30) : 3;
  }, [baseRadiusStr]);

  const parsedMaxRadius = useMemo(() => {
    const n = Number(maxRadiusStr);
    const clamped = Number.isFinite(n) ? clampRadius(n, 0.5, 50) : 12;
    return Math.max(parsedBaseRadius, clamped);
  }, [maxRadiusStr, parsedBaseRadius]);

  const latestRadiiRef = useRef({ base: parsedBaseRadius, max: parsedMaxRadius });
  latestRadiiRef.current = { base: parsedBaseRadius, max: parsedMaxRadius };

  useEffect(() => {
    if (!activeBranch) {
      return;
    }
    setBaseFeeStr(String(activeBranch.deliveryBaseFee ?? 1500));
    setExtraPerKmStr(String(activeBranch.deliveryExtraPerKm ?? 400));
    setBaseRadiusStr(String(activeBranch.deliveryBaseRadiusKm ?? 3));
    setMaxRadiusStr(String(activeBranch.deliveryMaxRadiusKm ?? 12));
    setFormError(null);
  }, [
    activeBranch,
    activeBranch?.id,
    activeBranch?.deliveryBaseFee,
    activeBranch?.deliveryExtraPerKm,
    activeBranch?.deliveryBaseRadiusKm,
    activeBranch?.deliveryMaxRadiusKm
  ]);

  useEffect(() => {
    setWeatherActive(Boolean(storeStatus.weatherSurchargeActive));
    setWeatherAmountStr(String(storeStatus.weatherSurchargeAmount ?? 500));
  }, [storeStatus.weatherSurchargeActive, storeStatus.weatherSurchargeAmount]);

  useEffect(() => {
    const handleAuthFailure = () => {
      setMapAuthFailed(true);
      setIsMapReady(false);
    };
    window.addEventListener('sushi1010:google-maps-auth-failure', handleAuthFailure);
    return () => {
      window.removeEventListener('sushi1010:google-maps-auth-failure', handleAuthFailure);
    };
  }, []);

  const branchIdForMap = activeBranch?.id ?? null;
  const branchLatForMap = activeBranch?.lat ?? null;
  const branchLngForMap = activeBranch?.lng ?? null;

  useEffect(() => {
    let cancelled = false;
    const handles: GoogleMapsEventHandle[] = [];
    let mapsEventApi: GoogleMapsConstructorSet['event'] | undefined;

    const cleanupMapObjects = () => {
      syncingFromMapRef.current = false;
      programmaticRadiusUpdateRef.current = false;
      for (const handle of handles) {
        if (handle.remove) {
          handle.remove();
        } else {
          mapsEventApi?.removeListener?.(handle);
        }
      }
      handles.length = 0;
      if (baseCircleRef.current) {
        baseCircleRef.current.setMap(null);
        baseCircleRef.current = null;
      }
      if (maxCircleRef.current) {
        maxCircleRef.current.setMap(null);
        maxCircleRef.current = null;
      }
      if (markerRef.current) {
        markerRef.current.map = null;
        markerRef.current = null;
      }
      mapInstanceRef.current = null;
      setIsMapReady(false);
    };

    if (!branchIdForMap || !googleMapsPublicKey || mapAuthFailed || hasGoogleMapsAuthFailed()) {
      cleanupMapObjects();
      return () => {
        cancelled = true;
      };
    }

    const container = mapContainerRef.current;
    if (!container) {
      return () => {
        cancelled = true;
      };
    }

    setMapLoadError(false);

    const initMap = async () => {
      try {
        const mapsRaw = await loadGoogleMapsApi(googleMapsPublicKey);
        if (cancelled) {
          return;
        }
        if (!mapsRaw || hasGoogleMapsAuthFailed()) {
          setMapLoadError(true);
          return;
        }

        const mapsObj = mapsRaw as unknown as GoogleMapsConstructorSet & {
          importLibrary?: (name: string) => Promise<Record<string, unknown>>;
        };

        let MapCtor = mapsObj.Map;
        let CircleCtor = mapsObj.Circle;
        let AdvancedMarkerCtor = mapsObj.marker?.AdvancedMarkerElement;
        mapsEventApi = mapsObj.event;

        if (mapsObj.importLibrary) {
          const mapsLib = (await mapsObj.importLibrary('maps')) as unknown as GoogleMapsConstructorSet;
          if (cancelled) {
            return;
          }
          MapCtor = mapsLib.Map ?? MapCtor;
          CircleCtor = mapsLib.Circle ?? CircleCtor;
          try {
            const markerLib = (await mapsObj.importLibrary('marker')) as unknown as {
              AdvancedMarkerElement?: new (
                options: Record<string, unknown>
              ) => GoogleMapsAdvancedMarker;
            };
            if (cancelled) {
              return;
            }
            AdvancedMarkerCtor = markerLib.AdvancedMarkerElement ?? AdvancedMarkerCtor;
          } catch {
            // AdvancedMarker optional
          }
        }

        if (!MapCtor || !CircleCtor) {
          setMapLoadError(true);
          return;
        }

        const lat =
          typeof branchLatForMap === 'number' && Number.isFinite(branchLatForMap)
            ? branchLatForMap
            : DEFAULT_LAT;
        const lng =
          typeof branchLngForMap === 'number' && Number.isFinite(branchLngForMap)
            ? branchLngForMap
            : DEFAULT_LNG;
        const center = { lat, lng };

        const map = new MapCtor(container, {
          center,
          zoom: 12,
          mapId: 'DEMO_MAP_ID',
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false
        });
        mapInstanceRef.current = map;

        if (AdvancedMarkerCtor) {
          markerRef.current = new AdvancedMarkerCtor({
            map,
            position: center,
            title: activeBranch?.name || 'Sucursal',
            content: createPinElement()
          });
        }

        const initialMaxKm = latestRadiiRef.current.max;
        const initialBaseKm = latestRadiiRef.current.base;

        const maxCircle = new CircleCtor({
          map,
          center,
          radius: initialMaxKm * 1000,
          strokeColor: '#006b54',
          strokeOpacity: 0.85,
          strokeWeight: 2,
          fillColor: '#006b54',
          fillOpacity: 0.08,
          editable: false,
          clickable: false
        });
        maxCircleRef.current = maxCircle;

        const baseCircle = new CircleCtor({
          map,
          center,
          radius: initialBaseKm * 1000,
          strokeColor: '#c23610',
          strokeOpacity: 0.95,
          strokeWeight: 2.5,
          fillColor: '#c23610',
          fillOpacity: 0.2,
          editable: true,
          draggable: false
        });
        baseCircleRef.current = baseCircle;

        const attachListener = (
          target: GoogleMapsCircleInstance,
          eventName: string,
          handler: () => void
        ) => {
          if (target.addListener) {
            handles.push(target.addListener(eventName, handler));
          } else if (mapsEventApi?.addListener) {
            handles.push(mapsEventApi.addListener(target, eventName, handler));
          }
        };

        attachListener(baseCircle, 'radius_changed', () => {
          if (programmaticRadiusUpdateRef.current) {
            return;
          }
          const radiusMeters = baseCircle.getRadius();
          if (!Number.isFinite(radiusMeters)) {
            return;
          }
          if (Math.abs(radiusMeters - latestRadiiRef.current.base * 1000) <= 1) {
            return;
          }
          const nextBaseKm = clampRadius(radiusMeters / 1000, 0.5, 30);
          if (nextBaseKm === latestRadiiRef.current.base) {
            return;
          }
          syncingFromMapRef.current = true;
          setBaseRadiusStr(String(nextBaseKm));
          setMaxRadiusStr((prev) => {
            const currentMax = Number(prev);
            if (!Number.isFinite(currentMax) || currentMax < nextBaseKm) {
              return String(nextBaseKm);
            }
            return prev;
          });
        });

        attachListener(baseCircle, 'center_changed', () => {
          const currentCenter = baseCircle.getCenter();
          if (!currentCenter) {
            return;
          }
          const dLat = Math.abs(currentCenter.lat() - center.lat);
          const dLng = Math.abs(currentCenter.lng() - center.lng);
          if (dLat > 0.0001 || dLng > 0.0001) {
            baseCircle.setCenter(center);
          }
        });

        const bounds = maxCircle.getBounds();
        if (bounds && map.fitBounds) {
          map.fitBounds(bounds);
        }

        setIsMapReady(true);
      } catch {
        if (!cancelled) {
          setMapLoadError(true);
        }
      }
    };

    void initMap();

    return () => {
      cancelled = true;
      cleanupMapObjects();
    };
    // Note: baseRadius and maxRadius are intentionally omitted so sliding inputs never recreates the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchIdForMap, branchLatForMap, branchLngForMap, googleMapsPublicKey, mapAuthFailed]);

  useEffect(() => {
    if (!isMapReady) {
      return;
    }

    const baseCircle = baseCircleRef.current;
    const maxCircle = maxCircleRef.current;

    if (syncingFromMapRef.current) {
      syncingFromMapRef.current = false;
    } else if (baseCircle) {
      const targetMeters = parsedBaseRadius * 1000;
      if (Math.abs(baseCircle.getRadius() - targetMeters) > 1) {
        programmaticRadiusUpdateRef.current = true;
        try {
          baseCircle.setRadius(targetMeters);
        } finally {
          programmaticRadiusUpdateRef.current = false;
        }
      }
    }

    if (maxCircle) {
      const targetMaxMeters = Math.max(parsedBaseRadius, parsedMaxRadius) * 1000;
      if (Math.abs(maxCircle.getRadius() - targetMaxMeters) > 1) {
        maxCircle.setRadius(targetMaxMeters);
      }
    }
  }, [parsedBaseRadius, parsedMaxRadius, isMapReady]);

  const showFallback = !googleMapsPublicKey || mapAuthFailed || mapLoadError;

  const radarInnerRadius = useMemo(() => {
    const ratio = Math.min(0.95, Math.max(0.15, parsedBaseRadius / Math.max(parsedMaxRadius, 1)));
    return Math.round(92 * ratio);
  }, [parsedBaseRadius, parsedMaxRadius]);

  const pricingPreview = useMemo(() => {
    const baseFeeNum = Math.max(0, Math.round(Number(baseFeeStr) || 0));
    const extraNum = Math.max(0, Math.round(Number(extraPerKmStr) || 0));
    const weatherNum = weatherActive ? Math.max(0, Math.round(Number(weatherAmountStr) || 0)) : 0;

    const tier1Total = baseFeeNum + weatherNum;
    const sampleExtraDist = Math.min(parsedMaxRadius, Math.ceil(parsedBaseRadius) + 2);
    const sampleExtraKm =
      sampleExtraDist > parsedBaseRadius ? Math.ceil(sampleExtraDist - parsedBaseRadius) : 0;
    const sampleTotal = baseFeeNum + sampleExtraKm * extraNum + weatherNum;

    return {
      tier1Total,
      weatherNum,
      sampleExtraDist,
      sampleExtraKm,
      sampleTotal,
      extraNum
    };
  }, [
    baseFeeStr,
    extraPerKmStr,
    weatherActive,
    weatherAmountStr,
    parsedBaseRadius,
    parsedMaxRadius
  ]);

  const handleBaseRadiusChange = (nextStr: string) => {
    setBaseRadiusStr(nextStr);
    const val = Number(nextStr);
    if (Number.isFinite(val) && val > 0) {
      const currentMax = Number(maxRadiusStr);
      if (Number.isFinite(currentMax) && val > currentMax) {
        setMaxRadiusStr(String(Math.min(50, val)));
      }
    }
  };

  const handleMaxRadiusChange = (nextStr: string) => {
    setMaxRadiusStr(nextStr);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeBranch) {
      return;
    }

    setFormError(null);

    const baseFee = Number(baseFeeStr);
    const extraPerKm = Number(extraPerKmStr);
    const baseRadius = Number(baseRadiusStr);
    const maxRadius = Number(maxRadiusStr);
    const weatherAmount = Number(weatherAmountStr);

    if (!Number.isFinite(baseFee) || baseFee < 0) {
      setFormError('La tarifa base debe ser un monto mayor o igual a 0.');
      return;
    }
    if (!Number.isFinite(extraPerKm) || extraPerKm < 0) {
      setFormError('El recargo por km extra debe ser mayor o igual a 0.');
      return;
    }
    if (!Number.isFinite(baseRadius) || baseRadius < 0.5 || baseRadius > 30) {
      setFormError('El radio base debe estar entre 0.5 km y 30 km.');
      return;
    }
    if (!Number.isFinite(maxRadius) || maxRadius < 0.5 || maxRadius > 50) {
      setFormError('El radio máximo de reparto debe estar entre 0.5 km y 50 km.');
      return;
    }
    if (maxRadius < baseRadius) {
      setFormError('El radio máximo de reparto debe ser mayor o igual al radio base.');
      return;
    }
    if (!Number.isFinite(weatherAmount) || weatherAmount < 0) {
      setFormError('El monto de recargo por clima debe ser mayor o igual a 0.');
      return;
    }

    setIsSaving(true);
    try {
      await storeApi.updateBranchDeliveryConfig(activeBranch.id, {
        deliveryBaseFee: Math.round(baseFee),
        deliveryExtraPerKm: Math.round(extraPerKm),
        deliveryBaseRadiusKm: clampRadius(baseRadius, 0.5, 30),
        deliveryMaxRadiusKm: clampRadius(maxRadius, 0.5, 50),
        weatherSurchargeActive: weatherActive,
        weatherSurchargeAmount: Math.round(weatherAmount)
      });

      await onSaved();
      showToast(`Zona de reparto de ${activeBranch.commune} actualizada.`, 'success');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section
      ref={sectionRef}
      className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-color)] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[var(--text-main)]">
              Zona de Reparto y Tarifas de Delivery
            </h2>
          </div>
          <p className="text-sm text-[var(--text-muted)]">
            {activeBranch
              ? `Editando cobertura para ${activeBranch.name} (${activeBranch.commune})`
              : 'Selecciona una sucursal para configurar sus radios y tarifas por kilómetro.'}
          </p>
        </div>

        <div className="w-full sm:w-72">
          <label
            htmlFor={branchSelectId}
            className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
          >
            Sucursal seleccionada
          </label>
          <select
            id={branchSelectId}
            value={activeBranch?.id ?? ''}
            onChange={(e) => onSelectBranchId(e.target.value)}
            disabled={!isTenantAdminUser || branchesLoading || effectiveBranchList.length === 0}
            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm font-medium text-[var(--text-main)] focus:border-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {effectiveBranchList.length === 0 ? (
              <option value="">Sin sucursales disponibles</option>
            ) : (
              effectiveBranchList.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name} — {branch.commune}
                  {branch.isOpen ? '' : ' (Pausada)'}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {branchesLoading && !activeBranch ? (
        <div className="flex min-h-[260px] items-center justify-center" role="status">
          <Loader2
            className="h-7 w-7 animate-spin text-[var(--color-primary-text)]"
            aria-hidden="true"
          />
        </div>
      ) : !activeBranch ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] p-4 text-sm text-[var(--color-warning)]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">No se encontró una sucursal asignada</p>
            <p className="mt-1 text-xs">
              {isTenantAdminUser
                ? 'Crea tu primera sucursal en el panel inferior para definir zonas de reparto.'
                : 'Tu cuenta de Admin Local no tiene una sucursal asignada o activa en el catálogo.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="relative h-[320px] w-full overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] md:h-[390px]">
              <div
                ref={mapContainerRef}
                className={showFallback ? 'hidden' : 'h-full w-full'}
                aria-label="Mapa interactivo de zonas de reparto"
              />

              {showFallback && (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center">
                  <svg
                    viewBox="0 0 220 220"
                    className="h-48 w-48"
                    role="img"
                    aria-label="Radar esquemático de cobertura de delivery"
                  >
                    <circle
                      cx="110"
                      cy="110"
                      r={92}
                      fill="rgba(0, 107, 84, 0.08)"
                      stroke="#006b54"
                      strokeWidth="2"
                      strokeDasharray="6 4"
                    />
                    <circle
                      cx="110"
                      cy="110"
                      r={radarInnerRadius}
                      fill="rgba(194, 54, 16, 0.18)"
                      stroke="#c23610"
                      strokeWidth="2.5"
                    />
                    <circle cx="110" cy="110" r="6" fill="#c23610" stroke="#ffffff" strokeWidth="2" />
                  </svg>

                  <div className="space-y-1">
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-main)]">
                      <Radar className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                      <span>
                        Vista Radar Esquemática — Base {parsedBaseRadius.toFixed(1)} km / Máx{' '}
                        {parsedMaxRadius.toFixed(1)} km
                      </span>
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Coordenadas del local:{' '}
                      {activeBranch.lat !== null && activeBranch.lng !== null
                        ? `${activeBranch.lat.toFixed(4)}, ${activeBranch.lng.toFixed(4)}`
                        : 'Sin coordenadas configuradas (usando centro referencial)'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-2 font-medium text-[var(--text-main)]">
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-[#c23610] bg-[#c23610]/30"
                    aria-hidden="true"
                  />
                  Zona Tarifa Base ({showFallback ? 'control deslizante' : 'editable en mapa'})
                </span>
                <span className="inline-flex items-center gap-2 font-medium text-[var(--text-main)]">
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-dashed border-[#006b54] bg-[#006b54]/20"
                    aria-hidden="true"
                  />
                  Radio Máximo de Reparto
                </span>
              </div>

              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {showFallback
                  ? mapAuthFailed || mapLoadError
                    ? 'Google Maps no disponible; usando radar proporcional.'
                    : 'Sin API key de Google Maps; usa los controles para ajustar radios.'
                  : 'Arrastra el borde naranja del mapa o usa los deslizadores.'}
              </span>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 lg:col-span-5" noValidate>
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={baseFeeId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  Tarifa Base ($ CLP)
                </label>
                <input
                  id={baseFeeId}
                  type="number"
                  min={0}
                  step={100}
                  value={baseFeeStr}
                  onChange={(e) => setBaseFeeStr(e.target.value)}
                  disabled={isSaving}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor={extraPerKmId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  Recargo por km extra ($ CLP)
                </label>
                <input
                  id={extraPerKmId}
                  type="number"
                  min={0}
                  step={50}
                  value={extraPerKmStr}
                  onChange={(e) => setExtraPerKmStr(e.target.value)}
                  disabled={isSaving}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor={baseRadiusRangeId}
                  className="text-xs font-semibold text-[var(--text-main)]"
                >
                  Radio Tarifa Base (km)
                </label>
                <span className="rounded-[var(--radius-full)] bg-[var(--color-primary)]/12 px-2.5 py-0.5 text-xs font-bold text-[var(--color-primary-text)]">
                  {parsedBaseRadius.toFixed(1)} km
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  id={baseRadiusRangeId}
                  type="range"
                  min={0.5}
                  max={15}
                  step={0.5}
                  value={Math.min(15, Math.max(0.5, parsedBaseRadius))}
                  onChange={(e) => handleBaseRadiusChange(e.target.value)}
                  disabled={isSaving}
                  className="h-2 w-full cursor-pointer accent-[var(--color-primary)]"
                />
                <input
                  id={baseRadiusInputId}
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  aria-label="Radio tarifa base en kilómetros"
                  value={baseRadiusStr}
                  onChange={(e) => handleBaseRadiusChange(e.target.value)}
                  disabled={isSaving}
                  className="min-h-[44px] w-24 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor={maxRadiusRangeId}
                  className="text-xs font-semibold text-[var(--text-main)]"
                >
                  Radio Máximo de Reparto (km)
                </label>
                <span className="rounded-[var(--radius-full)] bg-[var(--color-secondary)]/12 px-2.5 py-0.5 text-xs font-bold text-[var(--color-secondary-text)]">
                  {parsedMaxRadius.toFixed(1)} km
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  id={maxRadiusRangeId}
                  type="range"
                  min={1}
                  max={30}
                  step={0.5}
                  value={Math.min(30, Math.max(1, parsedMaxRadius))}
                  onChange={(e) => handleMaxRadiusChange(e.target.value)}
                  disabled={isSaving}
                  className="h-2 w-full cursor-pointer accent-[var(--color-secondary)]"
                />
                <input
                  id={maxRadiusInputId}
                  type="number"
                  min={0.5}
                  max={50}
                  step={0.5}
                  aria-label="Radio máximo de reparto en kilómetros"
                  value={maxRadiusStr}
                  onChange={(e) => handleMaxRadiusChange(e.target.value)}
                  disabled={isSaving}
                  className="min-h-[44px] w-24 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label
                  htmlFor={weatherToggleId}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-[var(--text-main)]"
                >
                  <input
                    id={weatherToggleId}
                    type="checkbox"
                    checked={weatherActive}
                    onChange={(e) => setWeatherActive(e.target.checked)}
                    disabled={isSaving}
                    className="h-5 w-5 rounded accent-[var(--color-primary)]"
                  />
                  <CloudRain className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <span>Tarifa Clima / Contingencia</span>
                </label>

                <div className="flex items-center gap-2">
                  <label htmlFor={weatherAmountId} className="text-xs text-[var(--text-muted)]">
                    Recargo (+$ CLP)
                  </label>
                  <input
                    id={weatherAmountId}
                    type="number"
                    min={0}
                    step={50}
                    value={weatherAmountStr}
                    onChange={(e) => setWeatherAmountStr(e.target.value)}
                    disabled={isSaving}
                    className="min-h-[44px] w-28 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                  />
                </div>
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Este recargo climático aplica globalmente cuando está activo.
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5 text-xs">
              <p className="mb-2 font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Vista Previa de Cobro
              </p>
              <ul className="space-y-1.5 text-[var(--text-main)]">
                <li>
                  <span className="font-semibold">
                    Dentro de {parsedBaseRadius.toFixed(1)} km:
                  </span>{' '}
                  {formatCLP(pricingPreview.tier1Total)}
                  {weatherActive
                    ? ` (incluye clima +${formatCLP(pricingPreview.weatherNum)})`
                    : ''}
                </li>
                <li>
                  <span className="font-semibold">
                    A {pricingPreview.sampleExtraDist.toFixed(1)} km:
                  </span>{' '}
                  {formatCLP(pricingPreview.sampleTotal)} (+{pricingPreview.sampleExtraKm} km x{' '}
                  {formatCLP(pricingPreview.extraNum)})
                </li>
                <li className="text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--text-main)]">
                    Sobre {parsedMaxRadius.toFixed(1)} km:
                  </span>{' '}
                  Fuera de cobertura (sugiere Retiro en Local $0)
                </li>
              </ul>
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Guardar Zona de Delivery</span>
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
