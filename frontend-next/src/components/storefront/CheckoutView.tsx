'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  FileText,
  HelpCircle,
  Loader2,
  LocateFixed,
  Lock,
  MapPin,
  Navigation,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  User,
  X
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { useStorefrontShell } from '@/components/storefront/StorefrontShell';
import { ApiClientError } from '@/lib/api/client';
import { ordersApi } from '@/lib/api/orders';
import { storeApi } from '@/lib/api/store';
import { usersApi } from '@/lib/api/users';
import {
  extractChileanLocalPhone,
  formatChileanFullPhone,
  formatChileanRutDisplay,
  isValidChileanLocalPhone,
  isValidChileanRut
} from '@/lib/chilean-validators';
import {
  calculateHaversineKm,
  fetchAddressSuggestions,
  hasGoogleMapsAuthFailed,
  loadGoogleMapsApi,
  mergePinAddressPreservingManualNumber,
  parseStreetAndHouseNumber,
  requestBrowserGeolocation,
  resolveBestBranchForLocation,
  resolveGooglePlaceDetails,
  reverseGeocodeCoords,
  type AddressSuggestion
} from '@/lib/google-maps';
import { saveGuestOrderToken } from '@/lib/guest-orders';
import type {
  AddressDto,
  BranchDto,
  CheckoutRequest,
  CouponDto,
  DeliveryQuoteDto,
  DeliveryType,
  DteDocumentType
} from '@/types/api';

type OnlinePaymentMethodCode = 'MERCADOPAGO' | 'TRANSBANK';

interface PaymentBannerState {
  tone: 'error' | 'info';
  message: string;
}

interface GoogleLatLngLike {
  lat: () => number;
  lng: () => number;
}

interface GoogleMapInstanceLike {
  getCenter: () => GoogleLatLngLike | undefined;
  panTo: (latLng: { lat: number; lng: number } | GoogleLatLngLike) => void;
  setZoom: (zoom: number) => void;
  addListener: (eventName: string, handler: (event?: { latLng?: GoogleLatLngLike }) => void) => void;
}

interface GoogleMapsLibLike {
  Map?: new (el: HTMLElement, opts: Record<string, unknown>) => GoogleMapInstanceLike;
}

const DEFAULT_SANTIAGO_CENTER = { lat: -33.4489, lng: -70.6693 };
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeStreetKey(rawStreet: string): string {
  return rawStreet.trim().toLowerCase().replace(/\s+/g, ' ');
}

function extractCommuneHint(streetAndNumber: string): string {
  const parts = streetAndNumber.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1) {
    return parts[parts.length - 1] || '';
  }
  return '';
}

function findClosestBranchByHaversine(
  branches: BranchDto[],
  lat: number,
  lng: number
): { branch: BranchDto; distanceKm: number } | null {
  const openBranches = branches.filter((b) => b.isOpen);
  const pool = openBranches.length > 0 ? openBranches : branches;
  const withCoords = pool.filter((b) => b.lat != null && b.lng != null);
  let closest: BranchDto | null = null;
  let minDistance = Number.POSITIVE_INFINITY;

  for (const branch of withCoords) {
    const dist = calculateHaversineKm(lat, lng, branch.lat as number, branch.lng as number);
    if (dist < minDistance) {
      minDistance = dist;
      closest = branch;
    }
  }

  if (!closest) {
    return pool[0] ? { branch: pool[0], distanceKm: 0 } : null;
  }
  return { branch: closest, distanceKm: minDistance };
}

interface MapPinPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCoords: { lat: number; lng: number };
  initialStreet: string;
  initialCommune: string;
  googleMapsPublicKey: string | null;
  onConfirm: (result: { streetAndNumber: string; commune: string; lat: number; lng: number }) => void;
}

function MapPinPickerModal({
  isOpen,
  onClose,
  initialCoords,
  initialStreet,
  initialCommune,
  googleMapsPublicKey,
  onConfirm
}: MapPinPickerModalProps) {
  const { t } = useI18n();
  const titleId = useId();
  const searchInputId = useId();

  const [modalStreet, setModalStreet] = useState(initialStreet);
  const [modalCommune, setModalCommune] = useState(initialCommune);
  const [pinCoords, setPinCoords] = useState(initialCoords);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [isMapDragging, setIsMapDragging] = useState(false);
  const [mapAuthFailed, setMapAuthFailed] = useState(false);
  const [mapLoadError, setMapLoadError] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warning' | 'error'; message: string } | null>(
    null
  );

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const mapCanvasRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstanceLike | null>(null);
  const suppressNextIdleRef = useRef(false);
  const reverseDebounceRef = useRef<number | null>(null);
  const reverseSeqRef = useRef(0);
  const suggestDebounceRef = useRef<number | null>(null);
  const suggestSeqRef = useRef(0);
  const sessionTokenRef = useRef<unknown>(undefined);

  const modalStreetRef = useRef(modalStreet);
  modalStreetRef.current = modalStreet;
  const pinCoordsRef = useRef(pinCoords);
  pinCoordsRef.current = pinCoords;
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const handleAuthFailure = () => {
      setMapAuthFailed(true);
      mapInstanceRef.current = null;
    };
    window.addEventListener('sushi1010:google-maps-auth-failure', handleAuthFailure);
    return () => window.removeEventListener('sushi1010:google-maps-auth-failure', handleAuthFailure);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      mapInstanceRef.current = null;
      if (reverseDebounceRef.current) {
        window.clearTimeout(reverseDebounceRef.current);
      }
      if (suggestDebounceRef.current) {
        window.clearTimeout(suggestDebounceRef.current);
      }
      return;
    }

    if (wasOpenRef.current) {
      return;
    }
    wasOpenRef.current = true;

    setModalStreet(initialStreet);
    setModalCommune(initialCommune);
    setPinCoords(initialCoords);
    pinCoordsRef.current = initialCoords;
    setSuggestions([]);
    setFeedback(null);
    setMapAuthFailed(hasGoogleMapsAuthFailed());
    setMapLoadError(false);
  }, [initialCommune, initialCoords, initialStreet, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 20);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) {
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (lastFocusedRef.current && document.body.contains(lastFocusedRef.current)) {
        lastFocusedRef.current.focus();
      }
    };
  }, [isOpen, onClose]);

  const scheduleReverseGeocode = useCallback(
    (lat: number, lng: number) => {
      if (reverseDebounceRef.current) {
        window.clearTimeout(reverseDebounceRef.current);
      }

      reverseDebounceRef.current = window.setTimeout(() => {
        const seq = ++reverseSeqRef.current;
        void reverseGeocodeCoords(lat, lng, googleMapsPublicKey).then((geo) => {
          if (seq !== reverseSeqRef.current) {
            return;
          }
          const currentText = modalStreetRef.current;
          const currentParsed = parseStreetAndHouseNumber(currentText);
          const geoParsed = parseStreetAndHouseNumber(geo.streetAndNumber);
          const merged = mergePinAddressPreservingManualNumber(geo.streetAndNumber, currentText);

          setModalStreet(merged);
          if (geo.commune) {
            setModalCommune(geo.commune);
          }

          const mergedParsed = parseStreetAndHouseNumber(merged);
          if (!mergedParsed.houseNumber) {
            setFeedback({ tone: 'warning', message: t('branchModal.missingStreetNumberWarning') });
          } else if (!geoParsed.houseNumber && currentParsed.houseNumber) {
            setFeedback({ tone: 'ok', message: t('branchModal.manualHouseNumberPreserved') });
          } else {
            setFeedback({ tone: 'ok', message: t('branchModal.pinUpdatedSuccess') });
          }
        });
      }, 350);
    },
    [googleMapsPublicKey, t]
  );

  const scheduleReverseGeocodeRef = useRef(scheduleReverseGeocode);
  scheduleReverseGeocodeRef.current = scheduleReverseGeocode;

  const showMapFallback = !googleMapsPublicKey || mapAuthFailed || mapLoadError;

  useEffect(() => {
    if (!isOpen || !googleMapsPublicKey || hasGoogleMapsAuthFailed()) {
      mapInstanceRef.current = null;
      setIsMapDragging(false);
      return;
    }

    let cancelled = false;

    void (async () => {
      const maps = await loadGoogleMapsApi(googleMapsPublicKey);
      if (cancelled || !maps || hasGoogleMapsAuthFailed()) {
        if (!cancelled && (!maps || hasGoogleMapsAuthFailed())) {
          setMapLoadError(true);
        }
        return;
      }

      try {
        let MapCtor: GoogleMapsLibLike['Map'] | undefined;
        if (maps.importLibrary) {
          const mapsLib = (await maps.importLibrary('maps')) as GoogleMapsLibLike;
          MapCtor = mapsLib?.Map;
        }

        if (!MapCtor || !mapCanvasRef.current || cancelled) {
          if (!cancelled && !MapCtor) {
            setMapLoadError(true);
          }
          return;
        }

        if (!sessionTokenRef.current && maps.places?.AutocompleteSessionToken) {
          sessionTokenRef.current = new maps.places.AutocompleteSessionToken();
        }

        if (mapInstanceRef.current) {
          return;
        }

        suppressNextIdleRef.current = true;
        const map = new MapCtor(mapCanvasRef.current, {
          center: pinCoordsRef.current,
          zoom: 16,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          clickableIcons: false,
          gestureHandling: 'greedy'
        });

        map.addListener('dragstart', () => setIsMapDragging(true));

        map.addListener('dragend', () => {
          setIsMapDragging(false);
          const center = map.getCenter();
          if (center) {
            const nextLat = center.lat();
            const nextLng = center.lng();
            pinCoordsRef.current = { lat: nextLat, lng: nextLng };
            setPinCoords({ lat: nextLat, lng: nextLng });
            scheduleReverseGeocodeRef.current(nextLat, nextLng);
          }
        });

        map.addListener('click', (event?: { latLng?: GoogleLatLngLike }) => {
          if (event?.latLng) {
            const nextLat = event.latLng.lat();
            const nextLng = event.latLng.lng();
            suppressNextIdleRef.current = true;
            map.panTo(event.latLng);
            pinCoordsRef.current = { lat: nextLat, lng: nextLng };
            setPinCoords({ lat: nextLat, lng: nextLng });
            scheduleReverseGeocodeRef.current(nextLat, nextLng);
          }
        });

        map.addListener('idle', () => {
          if (suppressNextIdleRef.current) {
            suppressNextIdleRef.current = false;
            return;
          }
          const center = map.getCenter();
          if (center) {
            const nextLat = center.lat();
            const nextLng = center.lng();
            pinCoordsRef.current = { lat: nextLat, lng: nextLng };
            setPinCoords({ lat: nextLat, lng: nextLng });
            scheduleReverseGeocodeRef.current(nextLat, nextLng);
          }
        });

        mapInstanceRef.current = map;
      } catch {
        if (!cancelled) {
          setMapLoadError(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      mapInstanceRef.current = null;
    };
  }, [googleMapsPublicKey, isOpen]);

  const moveMapToCoords = (lat: number, lng: number, zoom = 17) => {
    pinCoordsRef.current = { lat, lng };
    setPinCoords({ lat, lng });
    if (mapInstanceRef.current) {
      suppressNextIdleRef.current = true;
      mapInstanceRef.current.panTo({ lat, lng });
      mapInstanceRef.current.setZoom(zoom);
    }
  };

  const handleSearchChange = (value: string) => {
    setModalStreet(value);
    if (suggestDebounceRef.current) {
      window.clearTimeout(suggestDebounceRef.current);
    }
    const trimmed = value.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    suggestDebounceRef.current = window.setTimeout(() => {
      const seq = ++suggestSeqRef.current;
      void fetchAddressSuggestions(trimmed, sessionTokenRef.current).then((itemsFound) => {
        if (seq !== suggestSeqRef.current) {
          return;
        }
        setSuggestions(itemsFound);
        setIsSearching(false);
      });
    }, 260);
  };

  const handleSelectSuggestion = async (suggestion: AddressSuggestion) => {
    setSuggestions([]);
    setIsSearching(false);

    let nextStreet = suggestion.label;
    let nextCommune = suggestion.commune || '';
    let nextLat = suggestion.lat ?? null;
    let nextLng = suggestion.lng ?? null;

    if (suggestion.source === 'google' && suggestion.placePrediction) {
      const resolved = await resolveGooglePlaceDetails(suggestion.placePrediction);
      if (resolved) {
        nextStreet = resolved.streetAndNumber || suggestion.label;
        nextCommune = resolved.commune || nextCommune;
        nextLat = resolved.lat;
        nextLng = resolved.lng;
      }
      if (window.google?.maps?.places?.AutocompleteSessionToken) {
        sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
      }
    }

    setModalStreet(nextStreet);
    if (nextCommune) {
      setModalCommune(nextCommune);
    }
    if (nextLat != null && nextLng != null) {
      moveMapToCoords(nextLat, nextLng, 17);
    }

    const parsed = parseStreetAndHouseNumber(nextStreet);
    if (!parsed.houseNumber) {
      setFeedback({ tone: 'warning', message: t('branchModal.missingStreetNumberWarning') });
      searchInputRef.current?.focus();
    } else {
      setFeedback({ tone: 'ok', message: t('branchModal.addressSelectedSuccess') });
    }
  };

  const handleModalGps = async () => {
    setIsDetectingGps(true);
    setFeedback(null);
    try {
      const coords = await requestBrowserGeolocation();
      moveMapToCoords(coords.lat, coords.lng, 17);
      const geo = await reverseGeocodeCoords(coords.lat, coords.lng, googleMapsPublicKey);
      const merged = mergePinAddressPreservingManualNumber(geo.streetAndNumber, modalStreetRef.current);
      setModalStreet(merged);
      if (geo.commune) {
        setModalCommune(geo.commune);
      }
      const parsed = parseStreetAndHouseNumber(merged);
      setFeedback(
        parsed.houseNumber
          ? { tone: 'ok', message: t('branchModal.pinUpdatedSuccess') }
          : { tone: 'warning', message: t('branchModal.missingStreetNumberWarning') }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'GEOLOCATION_UNSUPPORTED') {
        setFeedback({ tone: 'error', message: t('branchModal.gpsUnsupported') });
      } else if (msg.toLowerCase().includes('timeout')) {
        setFeedback({ tone: 'warning', message: t('branchModal.gpsTimeout') });
      } else {
        setFeedback({ tone: 'warning', message: t('branchModal.gpsDenied') });
      }
    } finally {
      setIsDetectingGps(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)] sm:rounded-[var(--radius-xl)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <MapPin className="h-5 w-5 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
            <h2 id={titleId} className="text-base font-extrabold sm:text-lg">
              {t('checkout.mapPickerTitle')}
            </h2>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          <div className="relative">
            <label htmlFor={searchInputId} className="sr-only">
              {t('branchModal.searchAddressLabel')}
            </label>
            <input
              id={searchInputId}
              ref={searchInputRef}
              type="text"
              autoComplete="off"
              value={modalStreet}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder={t('branchModal.searchAddressPlaceholder')}
              className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
            />
            {isSearching && (
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)]">
                {t('common.loading')}
              </span>
            )}

            {suggestions.length > 0 && (
              <ul
                role="listbox"
                className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-48 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] py-1 shadow-[var(--shadow-lg)]"
              >
                {suggestions.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void handleSelectSuggestion(item)}
                      className="flex min-h-[44px] w-full items-start gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-[var(--bg-elevated)]"
                    >
                      <Navigation
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--text-main)]">{item.label}</p>
                        {item.secondaryText && (
                          <p className="truncate text-xs text-[var(--text-muted)]">
                            {item.secondaryText}
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleModalGps()}
            disabled={isDetectingGps}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-main)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60"
          >
            <LocateFixed className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
            <span>{isDetectingGps ? t('branchModal.detectingGps') : t('checkout.useMyGps')}</span>
          </button>

          <div>
            <div className="relative h-[240px] w-full overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] sm:h-[280px]">
              <div ref={mapCanvasRef} className="h-full w-full touch-none" />

              {!showMapFallback && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 flex-col items-center transition-transform duration-150 ${
                    isMapDragging ? '-translate-y-[calc(100%+10px)]' : '-translate-y-full'
                  }`}
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-md">
                    <MapPin className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="mt-0.5 h-1.5 w-3.5 rounded-full bg-black/35" />
                </div>
              )}

              {showMapFallback && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[var(--bg-elevated)] p-4 text-center">
                  <MapPin className="h-7 w-7 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <p className="max-w-xs text-xs font-medium text-[var(--text-muted)]">
                    {t('branchModal.mapFallback')}
                  </p>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {pinCoords.lat.toFixed(5)}, {pinCoords.lng.toFixed(5)}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span>{t('branchModal.mapDragHint')}</span>
              <span className="font-mono text-[11px]">
                {pinCoords.lat.toFixed(5)}, {pinCoords.lng.toFixed(5)}
              </span>
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-[var(--radius-md)] px-3.5 py-2.5 text-xs font-semibold ${
                feedback.tone === 'ok'
                  ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                  : feedback.tone === 'warning'
                    ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                    : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
              }`}
            >
              {feedback.message}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-color)] bg-[var(--bg-surface)] p-4 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-main)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm({
                streetAndNumber: modalStreet.trim(),
                commune: modalCommune.trim(),
                lat: pinCoords.lat,
                lng: pinCoords.lng
              });
              onClose();
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] hover:bg-[var(--color-primary-hover)]"
          >
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('common.confirm')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function CheckoutView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { openLegalPolicies } = useStorefrontShell();

  const { tenant, storeStatus, branches, paymentMethods, enabledModules, googleMapsPublicKey } =
    useBootstrap();
  const {
    selectedBranchId,
    selectedBranch,
    deliveryMode,
    setDeliveryMode,
    selectBranch,
    deliveryLocation,
    saveDeliveryLocation,
    openBranchModal,
    isHydrated: isBranchHydrated
  } = useBranchLocation();
  const {
    items,
    estimatedSubtotal,
    isCatalogLoaded,
    resolveItemSummary,
    ensureCatalogLoaded,
    clearCart,
    isHydrated: isCartHydrated
  } = useCart();
  const { user, authenticated, isLoading: isAuthLoading } = useAuth();
  const { t, formatCurrency } = useI18n();
  const { showToast } = useToast();

  // Accessible IDs
  const savedAddrSelectId = useId();
  const streetInputId = useId();
  const aptInputId = useId();
  const labelInputId = useId();
  const deliveryNotesInputId = useId();
  const pickupBranchSelectId = useId();
  const fullNameId = useId();
  const phoneId = useId();
  const emailId = useId();
  const rutId = useId();
  const orderNotesId = useId();
  const facturaRutId = useId();
  const facturaRazonId = useId();
  const facturaGiroId = useId();
  const facturaDirId = useId();
  const facturaComunaId = useId();
  const couponInputId = useId();
  const acceptTermsId = useId();
  const acceptPrivacyId = useId();
  const summaryDrawerId = useId();

  // Module flags
  const deliveryEnabled = enabledModules.delivery !== false;
  const pickupEnabled = enabledModules.pickup !== false;
  const bothModulesDisabled = !deliveryEnabled && !pickupEnabled;
  const dteSiiEnabled = Boolean(enabledModules.dteSii);

  // Payment methods strictly supported by POST /orders/checkout
  const selectablePaymentMethods = useMemo<OnlinePaymentMethodCode[]>(() => {
    const allowed: OnlinePaymentMethodCode[] = [];
    if (paymentMethods.length > 0) {
      for (const method of paymentMethods) {
        if (method.code === 'MERCADOPAGO' && enabledModules.mercadopago !== false) {
          if (!allowed.includes('MERCADOPAGO')) allowed.push('MERCADOPAGO');
        } else if (method.code === 'TRANSBANK' && enabledModules.transbank !== false) {
          if (!allowed.includes('TRANSBANK')) allowed.push('TRANSBANK');
        }
      }
    } else {
      if (enabledModules.mercadopago !== false) allowed.push('MERCADOPAGO');
      if (enabledModules.transbank !== false) allowed.push('TRANSBANK');
    }
    return allowed;
  }, [enabledModules.mercadopago, enabledModules.transbank, paymentMethods]);

  // Delivery / Pickup state
  const [deliveryType, setDeliveryType] = useState<DeliveryType>(() => {
    if (!deliveryEnabled && pickupEnabled) return 'PICKUP';
    if (!pickupEnabled && deliveryEnabled) return 'DELIVERY';
    return deliveryMode;
  });
  const [savedAddresses, setSavedAddresses] = useState<AddressDto[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('__MANUAL__');
  const [streetInput, setStreetInput] = useState('');
  const [commune, setCommune] = useState('');
  const [apartmentOrFloor, setApartmentOrFloor] = useState('');
  const [addressLabel, setAddressLabel] = useState('Casa');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: null,
    lng: null
  });
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [isMapPickerOpen, setIsMapPickerOpen] = useState(false);
  const [addressFeedback, setAddressFeedback] = useState<{
    tone: 'ok' | 'warning' | 'error';
    message: string;
  } | null>(null);

  // Delivery quote state
  const [deliveryQuote, setDeliveryQuote] = useState<DeliveryQuoteDto | null>(null);
  const [isLoadingQuote, setIsLoadingQuote] = useState(false);

  // Customer & DTE state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerDocument, setCustomerDocument] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');

  const [dteType, setDteType] = useState<DteDocumentType>('BOLETA');
  const [facturaRut, setFacturaRut] = useState('');
  const [facturaRazonSocial, setFacturaRazonSocial] = useState('');
  const [facturaGiro, setFacturaGiro] = useState('');
  const [facturaDireccion, setFacturaDireccion] = useState('');
  const [facturaComuna, setFacturaComuna] = useState('');

  // Payment, Coupon, Legal & UI state
  const [paymentMethod, setPaymentMethod] = useState<OnlinePaymentMethodCode>('MERCADOPAGO');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponDto | null>(null);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [consentError, setConsentError] = useState(false);

  const [paymentBanner, setPaymentBanner] = useState<PaymentBannerState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [summaryDrawerOpen, setSummaryDrawerOpen] = useState(false);

  // Refs for race guards & one-time hydration
  const paymentToastShownRef = useRef(false);
  const locationHydratedRef = useRef(false);
  const profileLoadedRef = useRef(false);
  const lastConfirmedStreetKeyRef = useRef('');
  const isAutoAssigningBranchRef = useRef(false);
  const quoteSeqRef = useRef(0);
  const suggestSeqRef = useRef(0);
  const suggestDebounceRef = useRef<number | null>(null);
  const sessionTokenRef = useRef<unknown>(undefined);

  const streetInputRef = useRef<HTMLInputElement | null>(null);
  const autocompleteWrapRef = useRef<HTMLDivElement | null>(null);
  const acceptTermsRef = useRef<HTMLInputElement | null>(null);
  const acceptPrivacyRef = useRef<HTMLInputElement | null>(null);
  const consentBoxRef = useRef<HTMLDivElement | null>(null);

  // Sync paymentMethod default when selectablePaymentMethods changes
  useEffect(() => {
    const firstMethod = selectablePaymentMethods[0];
    if (firstMethod && !selectablePaymentMethods.includes(paymentMethod)) {
      setPaymentMethod(firstMethod);
    }
  }, [paymentMethod, selectablePaymentMethods]);

  // Sync deliveryType with module gating & provider deliveryMode
  useEffect(() => {
    if (!deliveryEnabled && pickupEnabled) {
      setDeliveryType('PICKUP');
    } else if (!pickupEnabled && deliveryEnabled) {
      setDeliveryType('DELIVERY');
    } else {
      setDeliveryType(deliveryMode);
    }
  }, [deliveryEnabled, deliveryMode, pickupEnabled]);

  // Ensure catalog is loaded for price/availability resolution
  useEffect(() => {
    if (isBranchHydrated && !isCatalogLoaded) {
      void ensureCatalogLoaded(selectedBranchId);
    }
  }, [ensureCatalogLoaded, isBranchHydrated, isCatalogLoaded, selectedBranchId]);

  // ?payment=failed|rejected|error|aborted|timeout handling (once-only)
  useEffect(() => {
    if (paymentToastShownRef.current) {
      return;
    }
    const paymentParam = searchParams.get('payment')?.toLowerCase();
    if (!paymentParam) {
      return;
    }
    if (paymentParam === 'failed' || paymentParam === 'rejected' || paymentParam === 'error') {
      paymentToastShownRef.current = true;
      const msg = t('checkout.paymentFailedBanner');
      setPaymentBanner({ tone: 'error', message: msg });
      showToast(msg, 'error');
    } else if (paymentParam === 'aborted') {
      paymentToastShownRef.current = true;
      const msg = t('checkout.paymentAbortedBanner');
      setPaymentBanner({ tone: 'info', message: msg });
      showToast(msg, 'info');
    } else if (paymentParam === 'timeout') {
      paymentToastShownRef.current = true;
      const msg = t('checkout.paymentTimeoutBanner');
      setPaymentBanner({ tone: 'info', message: msg });
      showToast(msg, 'info');
    }
  }, [searchParams, showToast, t]);

  // Prefill contact fields from AuthContext if available
  useEffect(() => {
    if (!user) {
      return;
    }
    const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
    if (fullName) {
      setCustomerName((prev) => prev || fullName);
    }
    if (user.phone) {
      const localPhone = extractChileanLocalPhone(user.phone);
      if (localPhone) {
        setCustomerPhone((prev) => prev || localPhone);
      }
    }
    if (user.email) {
      setCustomerEmail((prev) => prev || user.email);
    }
    if (user.rut) {
      setCustomerDocument((prev) => prev || formatChileanRutDisplay(user.rut || ''));
    }
  }, [user]);

  // Quote fetcher with sequence guard and auto nearest branch assignment
  const fetchLiveQuoteForCoords = useCallback(
    async (
      lat: number,
      lng: number,
      communeHint: string,
      overrideBranchId?: string | null
    ) => {
      const seq = ++quoteSeqRef.current;
      setIsLoadingQuote(true);

      let targetBranchId = overrideBranchId ?? selectedBranchId;

      if (!overrideBranchId) {
        const matched = resolveBestBranchForLocation(branches, {
          lat,
          lng,
          commune: communeHint
        });
        if (matched) {
          targetBranchId = matched.id;
          const withinRadius =
            matched.lat == null ||
            matched.lng == null ||
            calculateHaversineKm(lat, lng, matched.lat, matched.lng) <=
              (matched.deliveryMaxRadiusKm > 0 ? matched.deliveryMaxRadiusKm : 12);

          if (withinRadius && matched.id !== selectedBranchId) {
            isAutoAssigningBranchRef.current = true;
            selectBranch(matched.id);
            window.setTimeout(() => {
              isAutoAssigningBranchRef.current = false;
            }, 0);
          }
        } else {
          const fallbackClosest = findClosestBranchByHaversine(branches, lat, lng);
          if (fallbackClosest) {
            targetBranchId = fallbackClosest.branch.id;
          }
        }
      }

      try {
        const quote = await storeApi.getDeliveryQuote({
          branchId: targetBranchId,
          lat,
          lng
        });
        if (seq !== quoteSeqRef.current) {
          return;
        }
        setDeliveryQuote(quote);
      } catch {
        if (seq !== quoteSeqRef.current) {
          return;
        }
        setDeliveryQuote(null);
      } finally {
        if (seq === quoteSeqRef.current) {
          setIsLoadingQuote(false);
        }
      }
    },
    [branches, selectBranch, selectedBranchId]
  );

  const applySavedAddress = useCallback(
    (addr: AddressDto) => {
      const streetText = addr.streetAndNumber || '';
      const communeHint = extractCommuneHint(streetText);
      const parsed = parseStreetAndHouseNumber(streetText);

      setSelectedAddressId(addr.id);
      setStreetInput(streetText);
      setCommune(communeHint);
      setApartmentOrFloor(addr.apartmentOrFloor || '');
      setAddressLabel(addr.label || 'Casa');
      setDeliveryNotes(addr.deliveryNotes || '');

      if (typeof addr.lat === 'number' && typeof addr.lng === 'number') {
        setCoords({ lat: addr.lat, lng: addr.lng });
        lastConfirmedStreetKeyRef.current = normalizeStreetKey(parsed.street);
        void fetchLiveQuoteForCoords(addr.lat, addr.lng, communeHint);
      } else {
        setCoords({ lat: null, lng: null });
        lastConfirmedStreetKeyRef.current = '';
        setDeliveryQuote(null);
      }
      setAddressFeedback(null);
    },
    [fetchLiveQuoteForCoords]
  );

  // Hydrate authenticated profile & addresses, or fallback to BranchLocationProvider deliveryLocation
  useEffect(() => {
    if (!isBranchHydrated || isAuthLoading) {
      return;
    }

    if (authenticated && !profileLoadedRef.current) {
      profileLoadedRef.current = true;
      void usersApi
        .getProfile()
        .then((res) => {
          const profileUser = res.user;
          const fullName = [profileUser.firstName, profileUser.lastName]
            .filter(Boolean)
            .join(' ')
            .trim();
          if (fullName) {
            setCustomerName((prev) => prev || fullName);
          }
          if (profileUser.phone) {
            const localPhone = extractChileanLocalPhone(profileUser.phone);
            if (localPhone) {
              setCustomerPhone((prev) => prev || localPhone);
            }
          }
          if (profileUser.email) {
            setCustomerEmail((prev) => prev || profileUser.email);
          }
          if (profileUser.rut) {
            setCustomerDocument((prev) => prev || formatChileanRutDisplay(profileUser.rut || ''));
          }

          const addrs = Array.isArray(res.addresses) ? res.addresses : [];
          setSavedAddresses(addrs);

          if (!locationHydratedRef.current) {
            locationHydratedRef.current = true;
            const defaultAddr = addrs.find((a) => a.isDefault) ?? addrs[0];
            if (defaultAddr) {
              applySavedAddress(defaultAddr);
              return;
            }
            if (deliveryLocation) {
              const parsed = parseStreetAndHouseNumber(deliveryLocation.streetAndNumber || '');
              setStreetInput(deliveryLocation.streetAndNumber || '');
              setCommune(deliveryLocation.commune || '');
              setApartmentOrFloor(deliveryLocation.apartmentOrFloor || '');
              setAddressLabel(deliveryLocation.label || 'Casa');
              setDeliveryNotes(deliveryLocation.deliveryNotes || '');
              if (
                typeof deliveryLocation.lat === 'number' &&
                typeof deliveryLocation.lng === 'number'
              ) {
                setCoords({ lat: deliveryLocation.lat, lng: deliveryLocation.lng });
                lastConfirmedStreetKeyRef.current = normalizeStreetKey(parsed.street);
                void fetchLiveQuoteForCoords(
                  deliveryLocation.lat,
                  deliveryLocation.lng,
                  deliveryLocation.commune || ''
                );
              }
            }
          }
        })
        .catch(() => {
          // Ignore profile load failure; fall back to deliveryLocation below
          if (!locationHydratedRef.current && deliveryLocation) {
            locationHydratedRef.current = true;
            const parsed = parseStreetAndHouseNumber(deliveryLocation.streetAndNumber || '');
            setStreetInput(deliveryLocation.streetAndNumber || '');
            setCommune(deliveryLocation.commune || '');
            setApartmentOrFloor(deliveryLocation.apartmentOrFloor || '');
            setAddressLabel(deliveryLocation.label || 'Casa');
            setDeliveryNotes(deliveryLocation.deliveryNotes || '');
            if (
              typeof deliveryLocation.lat === 'number' &&
              typeof deliveryLocation.lng === 'number'
            ) {
              setCoords({ lat: deliveryLocation.lat, lng: deliveryLocation.lng });
              lastConfirmedStreetKeyRef.current = normalizeStreetKey(parsed.street);
              void fetchLiveQuoteForCoords(
                deliveryLocation.lat,
                deliveryLocation.lng,
                deliveryLocation.commune || ''
              );
            }
          }
        });
      return;
    }

    if (!authenticated && !locationHydratedRef.current) {
      locationHydratedRef.current = true;
      if (deliveryLocation) {
        const parsed = parseStreetAndHouseNumber(deliveryLocation.streetAndNumber || '');
        setStreetInput(deliveryLocation.streetAndNumber || '');
        setCommune(deliveryLocation.commune || '');
        setApartmentOrFloor(deliveryLocation.apartmentOrFloor || '');
        setAddressLabel(deliveryLocation.label || 'Casa');
        setDeliveryNotes(deliveryLocation.deliveryNotes || '');
        if (
          typeof deliveryLocation.lat === 'number' &&
          typeof deliveryLocation.lng === 'number'
        ) {
          setCoords({ lat: deliveryLocation.lat, lng: deliveryLocation.lng });
          lastConfirmedStreetKeyRef.current = normalizeStreetKey(parsed.street);
          void fetchLiveQuoteForCoords(
            deliveryLocation.lat,
            deliveryLocation.lng,
            deliveryLocation.commune || ''
          );
        }
      }
    }
  }, [
    applySavedAddress,
    authenticated,
    deliveryLocation,
    fetchLiveQuoteForCoords,
    isAuthLoading,
    isBranchHydrated
  ]);

  // Re-quote if branch changes externally while coords exist
  useEffect(() => {
    if (
      deliveryType === 'DELIVERY' &&
      !isAutoAssigningBranchRef.current &&
      coords.lat != null &&
      coords.lng != null &&
      selectedBranchId
    ) {
      void fetchLiveQuoteForCoords(coords.lat, coords.lng, commune, selectedBranchId);
    }
  }, [commune, coords.lat, coords.lng, deliveryType, fetchLiveQuoteForCoords, selectedBranchId]);

  // Close street suggestions on outside click
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        autocompleteWrapRef.current &&
        !autocompleteWrapRef.current.contains(event.target as Node)
      ) {
        setSuggestions([]);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Close mobile summary drawer on Escape or crossing lg breakpoint
  useEffect(() => {
    if (!summaryDrawerOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSummaryDrawerOpen(false);
      }
    };
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setSummaryDrawerOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [summaryDrawerOpen]);

  // Handle switching Delivery / Pickup
  const handleModeSwitch = (nextMode: DeliveryType) => {
    if (nextMode === 'DELIVERY' && !deliveryEnabled) return;
    if (nextMode === 'PICKUP' && !pickupEnabled) return;
    setDeliveryType(nextMode);
    setDeliveryMode(nextMode);
    setFormError(null);
    if (nextMode === 'DELIVERY' && coords.lat != null && coords.lng != null) {
      void fetchLiveQuoteForCoords(coords.lat, coords.lng, commune);
    }
  };

  // Manual street input change preserving coords/quote when only house number changes
  const handleStreetChange = (nextValue: string) => {
    setStreetInput(nextValue);
    setSelectedAddressId('__MANUAL__');
    setAddressFeedback(null);

    const parsed = parseStreetAndHouseNumber(nextValue);
    const nextStreetKey = normalizeStreetKey(parsed.street);
    const stillSameStreet =
      Boolean(lastConfirmedStreetKeyRef.current) &&
      nextStreetKey === lastConfirmedStreetKeyRef.current &&
      coords.lat != null &&
      coords.lng != null;

    if (!stillSameStreet) {
      lastConfirmedStreetKeyRef.current = '';
      setCoords({ lat: null, lng: null });
      setDeliveryQuote(null);
    }

    if (suggestDebounceRef.current) {
      window.clearTimeout(suggestDebounceRef.current);
    }
    const trimmed = nextValue.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setIsSearchingAddress(false);
      return;
    }

    setIsSearchingAddress(true);
    suggestDebounceRef.current = window.setTimeout(() => {
      const seq = ++suggestSeqRef.current;
      void fetchAddressSuggestions(trimmed, sessionTokenRef.current).then((itemsFound) => {
        if (seq !== suggestSeqRef.current) {
          return;
        }
        setSuggestions(itemsFound);
        setIsSearchingAddress(false);
      });
    }, 260);
  };

  const applyConfirmedLocation = useCallback(
    (loc: { streetAndNumber: string; commune: string; lat: number; lng: number }) => {
      const parsed = parseStreetAndHouseNumber(loc.streetAndNumber);
      setSelectedAddressId('__MANUAL__');
      setStreetInput(loc.streetAndNumber);
      setCommune(loc.commune);
      setCoords({ lat: loc.lat, lng: loc.lng });
      lastConfirmedStreetKeyRef.current = normalizeStreetKey(parsed.street);

      saveDeliveryLocation({
        streetAndNumber: loc.streetAndNumber,
        apartmentOrFloor: apartmentOrFloor.trim() || undefined,
        label: addressLabel.trim() || 'Casa',
        deliveryNotes: deliveryNotes.trim() || undefined,
        commune: loc.commune || undefined,
        lat: loc.lat,
        lng: loc.lng
      });

      void fetchLiveQuoteForCoords(loc.lat, loc.lng, loc.commune);

      if (!parsed.houseNumber) {
        setAddressFeedback({
          tone: 'warning',
          message: t('branchModal.missingStreetNumberWarning')
        });
        streetInputRef.current?.focus();
      } else {
        setAddressFeedback({
          tone: 'ok',
          message: t('branchModal.addressSelectedSuccess')
        });
      }
    },
    [addressLabel, apartmentOrFloor, deliveryNotes, fetchLiveQuoteForCoords, saveDeliveryLocation, t]
  );

  const handleSelectSuggestion = async (suggestion: AddressSuggestion) => {
    setSuggestions([]);
    setIsSearchingAddress(false);

    let nextStreet = suggestion.label;
    let nextCommune = suggestion.commune || '';
    let nextLat = suggestion.lat ?? null;
    let nextLng = suggestion.lng ?? null;

    if (suggestion.source === 'google' && suggestion.placePrediction) {
      const resolved = await resolveGooglePlaceDetails(suggestion.placePrediction);
      if (resolved) {
        nextStreet = resolved.streetAndNumber || suggestion.label;
        nextCommune = resolved.commune || nextCommune;
        nextLat = resolved.lat;
        nextLng = resolved.lng;
      }
      if (window.google?.maps?.places?.AutocompleteSessionToken) {
        sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
      }
    }

    if (nextLat != null && nextLng != null) {
      applyConfirmedLocation({
        streetAndNumber: nextStreet,
        commune: nextCommune,
        lat: nextLat,
        lng: nextLng
      });
    } else {
      setStreetInput(nextStreet);
      if (nextCommune) setCommune(nextCommune);
      lastConfirmedStreetKeyRef.current = '';
      setCoords({ lat: null, lng: null });
      setDeliveryQuote(null);
      setAddressFeedback({
        tone: 'warning',
        message: t('checkout.addressLookupPrompt')
      });
    }
  };

  const handleUseGps = async () => {
    setIsDetectingGps(true);
    setAddressFeedback(null);
    try {
      const gpsCoords = await requestBrowserGeolocation();
      const geo = await reverseGeocodeCoords(gpsCoords.lat, gpsCoords.lng, googleMapsPublicKey);
      const merged = mergePinAddressPreservingManualNumber(geo.streetAndNumber, streetInput);
      applyConfirmedLocation({
        streetAndNumber: merged,
        commune: geo.commune,
        lat: gpsCoords.lat,
        lng: gpsCoords.lng
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'GEOLOCATION_UNSUPPORTED') {
        setAddressFeedback({ tone: 'error', message: t('branchModal.gpsUnsupported') });
      } else if (msg.toLowerCase().includes('timeout')) {
        setAddressFeedback({ tone: 'warning', message: t('branchModal.gpsTimeout') });
      } else {
        setAddressFeedback({ tone: 'warning', message: t('branchModal.gpsDenied') });
      }
    } finally {
      setIsDetectingGps(false);
    }
  };

  // Coupons
  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      return;
    }
    setIsApplyingCoupon(true);
    setCouponError(null);
    try {
      const res = await storeApi.validateCoupon({ code, subtotal: estimatedSubtotal });
      if (res.valid && res.coupon) {
        setAppliedCoupon(res.coupon);
        setCouponInput(res.coupon.code);
        showToast(t('checkout.couponApplied', { code: res.coupon.code }), 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('common.errorGeneric');
      setCouponError(msg);
      showToast(msg, 'error');
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
    showToast(t('checkout.couponRemovedToast'), 'info');
  };

  // Resolved item summaries & totals
  const resolvedItems = useMemo(
    () =>
      items.map((item, idx) => {
        const summary = resolveItemSummary(item);
        const isUnavailable = !summary.product || !summary.product.isAvailable;
        return { item, idx, summary, isUnavailable };
      }),
    [items, resolveItemSummary]
  );

  const hasUnavailableItems = useMemo(
    () => isCatalogLoaded && resolvedItems.some((entry) => entry.isUnavailable),
    [isCatalogLoaded, resolvedItems]
  );

  const discountAmount = useMemo(() => {
    if (!appliedCoupon) {
      return 0;
    }
    const raw =
      appliedCoupon.discountType === 'PERCENT'
        ? Math.round((estimatedSubtotal * appliedCoupon.discountValue) / 100)
        : Math.round(appliedCoupon.discountValue);
    return Math.min(Math.max(0, raw), estimatedSubtotal);
  }, [appliedCoupon, estimatedSubtotal]);

  const effectiveShippingFee = useMemo(() => {
    if (deliveryType === 'PICKUP') {
      return 0;
    }
    if (deliveryQuote && deliveryQuote.deliverable && deliveryQuote.fee !== null) {
      return deliveryQuote.fee;
    }
    return selectedBranch?.deliveryBaseFee ?? 2500;
  }, [deliveryQuote, deliveryType, selectedBranch?.deliveryBaseFee]);

  const totalAmount = useMemo(
    () => Math.max(50, estimatedSubtotal - discountAmount + effectiveShippingFee),
    [discountAmount, effectiveShippingFee, estimatedSubtotal]
  );

  const isStoreClosed = storeStatus.isOpen === false;
  const isOutOfCoverage =
    deliveryType === 'DELIVERY' && Boolean(deliveryQuote && !deliveryQuote.deliverable);
  const openBranches = useMemo(() => branches.filter((b) => b.isOpen), [branches]);
  const noPaymentMethods = selectablePaymentMethods.length === 0;

  const isSubmitDisabled =
    isSubmitting ||
    items.length === 0 ||
    bothModulesDisabled ||
    isStoreClosed ||
    hasUnavailableItems ||
    isOutOfCoverage ||
    noPaymentMethods;

  // Submit checkout
  const handleCheckoutSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setConsentError(false);

    if (items.length === 0 || bothModulesDisabled || isStoreClosed || hasUnavailableItems || noPaymentMethods) {
      return;
    }

    // Pickup validation
    let targetBranchId = selectedBranchId;
    if (deliveryType === 'PICKUP') {
      const matchedPickupBranch = branches.find((b) => b.id === targetBranchId) ?? null;
      if (!targetBranchId || !matchedPickupBranch) {
        const msg = t('checkout.selectPickupPrompt');
        setFormError(msg);
        showToast(msg, 'warning');
        openBranchModal();
        return;
      }
      if (!matchedPickupBranch.isOpen) {
        const msg = t('checkout.pickupBranchClosedError', {
          commune: matchedPickupBranch.commune || matchedPickupBranch.name
        });
        setFormError(msg);
        showToast(msg, 'warning');
        openBranchModal();
        return;
      }
    } else {
      // Delivery validation
      const trimmedStreet = streetInput.trim();
      if (!trimmedStreet) {
        const msg = t('checkout.streetRequiredError');
        setFormError(msg);
        showToast(msg, 'error');
        streetInputRef.current?.focus();
        return;
      }
      if (coords.lat == null || coords.lng == null) {
        const msg = t('checkout.addressLookupPrompt');
        setFormError(msg);
        showToast(msg, 'warning');
        streetInputRef.current?.focus();
        return;
      }
      if (deliveryQuote && !deliveryQuote.deliverable) {
        const msg = deliveryQuote.message || t('checkout.outOfRadiusError');
        setFormError(msg);
        showToast(msg, 'error');
        return;
      }
      const bestBranch =
        (targetBranchId ? branches.find((b) => b.id === targetBranchId && b.isOpen) : null) ||
        resolveBestBranchForLocation(branches, {
          lat: coords.lat,
          lng: coords.lng,
          commune
        });
      targetBranchId = bestBranch?.id ?? targetBranchId ?? null;
      if (!targetBranchId) {
        const msg = t('branchModal.selectBranchPrompt');
        setFormError(msg);
        showToast(msg, 'warning');
        openBranchModal();
        return;
      }
    }

    // Contact validation
    const cleanName = customerName.trim();
    const cleanEmail = customerEmail.trim();
    const cleanLocalPhone = extractChileanLocalPhone(customerPhone);
    if (!cleanName || !cleanLocalPhone || !cleanEmail) {
      const msg = t('checkout.contactRequiredError');
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!isValidChileanLocalPhone(cleanLocalPhone)) {
      const msg = t('common.phoneInvalid');
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      const msg = t('checkout.contactRequiredError');
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    const cleanPersonalRut = customerDocument.trim();
    if (cleanPersonalRut && !isValidChileanRut(cleanPersonalRut)) {
      const msg = t('common.rutInvalid');
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    // SII DTE Factura validation
    const effectiveDteType: DteDocumentType = dteSiiEnabled ? dteType : 'BOLETA';
    let billingPayload: CheckoutRequest['billing'] = null;

    if (effectiveDteType === 'FACTURA') {
      const cleanRut = facturaRut.trim();
      const cleanRazon = facturaRazonSocial.trim();
      const cleanGiro = facturaGiro.trim();
      const cleanDir = facturaDireccion.trim();
      const cleanComuna = facturaComuna.trim();

      if (!cleanRut || !isValidChileanRut(cleanRut)) {
        const msg = t('checkout.facturaRutInvalidError');
        setFormError(msg);
        showToast(msg, 'error');
        return;
      }
      if (cleanRazon.length < 2 || cleanGiro.length < 3 || cleanDir.length < 4 || cleanComuna.length < 2) {
        const msg = t('checkout.facturaFieldsRequiredError');
        setFormError(msg);
        showToast(msg, 'error');
        return;
      }
      billingPayload = {
        rut: formatChileanRutDisplay(cleanRut),
        razonSocial: cleanRazon,
        giro: cleanGiro,
        direccion: cleanDir,
        comuna: cleanComuna,
        contacto: formatChileanFullPhone(cleanLocalPhone) || cleanEmail
      };
    }

    // Legal checkboxes validation
    if (!acceptedTerms || !acceptedPrivacy) {
      setConsentError(true);
      const msg = t('checkout.consentRequiredError');
      setFormError(msg);
      showToast(msg, 'error');
      consentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!acceptedTerms) {
        acceptTermsRef.current?.focus();
      } else {
        acceptPrivacyRef.current?.focus();
      }
      return;
    }

    if (deliveryType === 'DELIVERY' && coords.lat != null && coords.lng != null) {
      saveDeliveryLocation({
        streetAndNumber: streetInput.trim(),
        apartmentOrFloor: apartmentOrFloor.trim() || undefined,
        label: addressLabel.trim() || 'Casa',
        deliveryNotes: deliveryNotes.trim() || undefined,
        commune: commune.trim() || undefined,
        lat: coords.lat,
        lng: coords.lng
      });
    }

    const payload: CheckoutRequest = {
      items: items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        ...(item.selectedModifiers?.length ? { selectedModifiers: item.selectedModifiers } : {}),
        ...(item.rollBreakdown?.length ? { rollBreakdown: item.rollBreakdown } : {}),
        ...(item.includedExtras?.length ? { includedExtras: item.includedExtras } : {}),
        ...(item.selectedFillings?.length ? { selectedFillings: item.selectedFillings } : {}),
        ...(item.selectedAddons?.length ? { selectedAddons: item.selectedAddons } : {}),
        ...(item.notes?.trim() ? { notes: item.notes.trim() } : {})
      })),
      deliveryType,
      branchId: targetBranchId,
      address: {
        label: addressLabel.trim() || 'Casa',
        streetAndNumber: deliveryType === 'DELIVERY' ? streetInput.trim() : undefined,
        apartmentOrFloor:
          deliveryType === 'DELIVERY' ? apartmentOrFloor.trim() || undefined : undefined,
        deliveryNotes: deliveryType === 'DELIVERY' ? deliveryNotes.trim() || undefined : undefined,
        commune:
          deliveryType === 'DELIVERY'
            ? commune.trim() || selectedBranch?.commune || undefined
            : selectedBranch?.commune || undefined,
        lat: deliveryType === 'DELIVERY' ? coords.lat : undefined,
        lng: deliveryType === 'DELIVERY' ? coords.lng : undefined,
        customerName: cleanName,
        customerPhone: formatChileanFullPhone(cleanLocalPhone),
        customerEmail: cleanEmail,
        customerDocument: cleanPersonalRut ? formatChileanRutDisplay(cleanPersonalRut) : undefined
      },
      customerNotes: customerNotes.trim() || null,
      couponCode: appliedCoupon?.code ?? null,
      paymentMethod,
      dteType: effectiveDteType,
      billing: billingPayload,
      acceptedTerms: true,
      acceptedPrivacy: true,
      acceptedPolicies: true
    };

    setIsSubmitting(true);
    try {
      const response = await ordersApi.checkout(payload);
      if (response.orderId) {
        saveGuestOrderToken(response.orderId, response.guestToken);
      }

      if (response.redirectUrl) {
        // Preserve cart until payment gateway confirms completion on /pedidos
        window.location.href = response.redirectUrl;
        return;
      }

      clearCart();
      router.push(`/pedidos?orderId=${encodeURIComponent(response.orderId)}&payment=success`);
    } catch (err) {
      if (err instanceof ApiClientError && err.deliveryQuote) {
        setDeliveryQuote(err.deliveryQuote);
      }
      const msg = err instanceof Error ? err.message : t('common.errorGeneric');
      setFormError(msg);
      showToast(msg, 'error');
      setIsSubmitting(false);
    }
  };

  if (!isCartHydrated || !isBranchHydrated) {
    return (
      <main
        id="main-content"
        className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-8 sm:px-6"
      >
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
            <span>{t('common.loading')}</span>
          </div>
        </div>
      </main>
    );
  }

  if (items.length === 0) {
    return (
      <main
        id="main-content"
        className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-10 sm:px-6"
      >
        {paymentBanner && (
          <div
            role="alert"
            className={`mb-6 flex items-start justify-between gap-3 rounded-[var(--radius-md)] border px-4 py-3 text-sm font-semibold ${
              paymentBanner.tone === 'error'
                ? 'border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                : 'border-[var(--color-secondary)]/40 bg-[var(--color-secondary)]/10 text-[var(--color-secondary-text)]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{paymentBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setPaymentBanner(null)}
              aria-label={t('common.close')}
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[var(--radius-sm)] hover:bg-black/5"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="mx-auto flex max-w-lg flex-col items-center rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
            <ShoppingBag className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-extrabold text-[var(--text-main)]">{t('checkout.title')}</h1>
          <p className="mt-2 text-sm text-[var(--text-muted)]">{t('checkout.emptyCartNotice')}</p>
          <Link
            href="/"
            className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-6 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] hover:bg-[var(--color-primary-hover)]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('nav.backToMenu')}</span>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 pb-28 pt-6 sm:px-6 lg:pb-14"
    >
      {/* Top Bar */}
      <div className="mb-6 space-y-2">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--color-primary-text)]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('nav.backToMenu')}</span>
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-main)] sm:text-3xl">
          {t('checkout.title')}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">{t('checkout.subtitle')}</p>
      </div>

      {/* Payment Return Banner */}
      {paymentBanner && (
        <div
          role="alert"
          className={`mb-6 flex items-start justify-between gap-3 rounded-[var(--radius-md)] border px-4 py-3 text-sm font-semibold ${
            paymentBanner.tone === 'error'
              ? 'border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
              : 'border-[var(--color-secondary)]/40 bg-[var(--color-secondary)]/10 text-[var(--color-secondary-text)]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{paymentBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setPaymentBanner(null)}
            aria-label={t('common.close')}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Both Modules Disabled Notice */}
      {bothModulesDisabled && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm font-semibold text-[var(--color-danger)]"
        >
          <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{t('checkout.noModulesEnabledNotice')}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleCheckoutSubmit(e)} noValidate>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Steps 1-3 */}
          <div className="space-y-6 lg:col-span-7">
            {/* Step 1: Delivery / Pickup */}
            <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]">
                  <Truck className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-lg font-bold text-[var(--text-main)]">
                  {t('checkout.stepDelivery')}
                </h2>
              </div>

              {!bothModulesDisabled && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={!deliveryEnabled}
                      aria-pressed={deliveryType === 'DELIVERY'}
                      onClick={() => handleModeSwitch('DELIVERY')}
                      className={`flex min-h-[56px] flex-col items-start justify-center gap-0.5 rounded-[var(--radius-md)] border-2 px-3.5 py-2.5 text-left transition-colors ${
                        deliveryType === 'DELIVERY'
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)] hover:border-[var(--color-primary)]/50'
                      } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                        <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('checkout.deliveryTab')}</span>
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">
                        {deliveryEnabled
                          ? t('checkout.deliveryFromPrice', {
                              price: formatCurrency(selectedBranch?.deliveryBaseFee ?? 2500)
                            })
                          : t('branchModal.moduleDisabledTag')}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!pickupEnabled}
                      aria-pressed={deliveryType === 'PICKUP'}
                      onClick={() => handleModeSwitch('PICKUP')}
                      className={`flex min-h-[56px] flex-col items-start justify-center gap-0.5 rounded-[var(--radius-md)] border-2 px-3.5 py-2.5 text-left transition-colors ${
                        deliveryType === 'PICKUP'
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)] hover:border-[var(--color-primary)]/50'
                      } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                        <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('checkout.pickupTab')}</span>
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">
                        {pickupEnabled
                          ? t('checkout.pickupFreeBadge')
                          : t('branchModal.moduleDisabledTag')}
                      </span>
                    </button>
                  </div>

                  {deliveryType === 'DELIVERY' ? (
                    <div className="mt-5 space-y-4">
                      {/* Saved Addresses for Authenticated Users */}
                      {authenticated && savedAddresses.length > 0 && (
                        <div>
                          <label
                            htmlFor={savedAddrSelectId}
                            className="mb-1.5 block text-xs font-bold text-[var(--text-main)]"
                          >
                            {t('checkout.savedAddresses')}
                          </label>
                          <select
                            id={savedAddrSelectId}
                            value={selectedAddressId}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__MANUAL__') {
                                setSelectedAddressId('__MANUAL__');
                                setStreetInput('');
                                setCommune('');
                                setApartmentOrFloor('');
                                setAddressLabel('Casa');
                                setDeliveryNotes('');
                                setCoords({ lat: null, lng: null });
                                lastConfirmedStreetKeyRef.current = '';
                                setDeliveryQuote(null);
                                setAddressFeedback(null);
                                window.setTimeout(() => streetInputRef.current?.focus(), 20);
                              } else {
                                const found = savedAddresses.find((a) => a.id === val);
                                if (found) {
                                  applySavedAddress(found);
                                }
                              }
                            }}
                            className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm font-medium text-[var(--text-main)]"
                          >
                            {savedAddresses.map((addr) => (
                              <option key={addr.id} value={addr.id}>
                                {addr.label ? `${addr.label}: ` : ''}
                                {addr.streetAndNumber}
                                {addr.apartmentOrFloor ? ` (${addr.apartmentOrFloor})` : ''}
                              </option>
                            ))}
                            <option value="__MANUAL__">
                              {t('checkout.savedAddressManualOption')}
                            </option>
                          </select>
                        </div>
                      )}

                      {/* Street + Autocomplete + GPS/Pin buttons */}
                      <div ref={autocompleteWrapRef} className="space-y-2">
                        <label
                          htmlFor={streetInputId}
                          className="block text-xs font-bold text-[var(--text-main)]"
                        >
                          {t('branchModal.searchAddressLabel')} *
                        </label>
                        <div className="relative">
                          <input
                            id={streetInputId}
                            ref={streetInputRef}
                            type="text"
                            autoComplete="off"
                            required
                            value={streetInput}
                            onChange={(e) => handleStreetChange(e.target.value)}
                            placeholder={t('branchModal.searchAddressPlaceholder')}
                            className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                          />
                          {isSearchingAddress && (
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)]">
                              {t('common.loading')}
                            </span>
                          )}

                          {suggestions.length > 0 && (
                            <ul
                              role="listbox"
                              className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-52 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] py-1 shadow-[var(--shadow-lg)]"
                            >
                              {suggestions.map((item) => (
                                <li key={item.id}>
                                  <button
                                    type="button"
                                    onClick={() => void handleSelectSuggestion(item)}
                                    className="flex min-h-[44px] w-full items-start gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-[var(--bg-elevated)]"
                                  >
                                    <Navigation
                                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                                      aria-hidden="true"
                                    />
                                    <div className="min-w-0">
                                      <p className="truncate font-semibold text-[var(--text-main)]">
                                        {item.label}
                                      </p>
                                      {item.secondaryText && (
                                        <p className="truncate text-xs text-[var(--text-muted)]">
                                          {item.secondaryText}
                                        </p>
                                      )}
                                    </div>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleUseGps()}
                            disabled={isDetectingGps}
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60 sm:text-sm"
                          >
                            <LocateFixed
                              className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                              aria-hidden="true"
                            />
                            <span>
                              {isDetectingGps
                                ? t('branchModal.detectingGps')
                                : t('checkout.useMyGps')}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setIsMapPickerOpen(true)}
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] sm:text-sm"
                          >
                            <MapPin
                              className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                              aria-hidden="true"
                            />
                            <span>{t('checkout.adjustMapPin')}</span>
                          </button>
                        </div>

                        {addressFeedback && (
                          <div
                            role="status"
                            className={`rounded-[var(--radius-sm)] px-3 py-2 text-xs font-semibold ${
                              addressFeedback.tone === 'ok'
                                ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                                : addressFeedback.tone === 'warning'
                                  ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                                  : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                            }`}
                          >
                            {addressFeedback.message}
                          </div>
                        )}
                      </div>

                      {/* Apt / Label / Delivery Notes */}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor={aptInputId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
                          >
                            {t('branchModal.apartmentLabel')}
                          </label>
                          <input
                            id={aptInputId}
                            type="text"
                            value={apartmentOrFloor}
                            onChange={(e) => setApartmentOrFloor(e.target.value)}
                            placeholder={t('branchModal.apartmentPlaceholder')}
                            className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={labelInputId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
                          >
                            {t('branchModal.addressAliasLabel')}
                          </label>
                          <input
                            id={labelInputId}
                            type="text"
                            value={addressLabel}
                            onChange={(e) => setAddressLabel(e.target.value)}
                            placeholder={t('branchModal.addressAliasPlaceholder')}
                            className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={deliveryNotesInputId}
                          className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
                        >
                          {t('branchModal.deliveryNotesLabel')}
                        </label>
                        <input
                          id={deliveryNotesInputId}
                          type="text"
                          value={deliveryNotes}
                          onChange={(e) => setDeliveryNotes(e.target.value)}
                          placeholder={t('branchModal.deliveryNotesPlaceholder')}
                          className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                        />
                      </div>

                      {/* Live Delivery Quote Box */}
                      <div
                        role="status"
                        aria-live="polite"
                        className={`rounded-[var(--radius-md)] border p-3.5 text-xs ${
                          isOutOfCoverage
                            ? 'border-[var(--color-danger)]/50 bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                            : deliveryQuote && deliveryQuote.deliverable && deliveryQuote.hasCoordinates
                              ? 'border-[var(--color-success)]/40 bg-[var(--color-success-bg)] text-[var(--text-main)]'
                              : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                        }`}
                      >
                        {isLoadingQuote ? (
                          <div className="flex items-center gap-2 font-semibold text-[var(--text-main)]">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            <span>{t('checkout.deliveryQuoteLoading')}</span>
                          </div>
                        ) : deliveryQuote ? (
                          !deliveryQuote.deliverable ? (
                            <div className="space-y-1">
                              <p className="flex items-center gap-1.5 font-bold">
                                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span>{t('checkout.outOfRadiusError')}</span>
                              </p>
                              {deliveryQuote.message && <p>{deliveryQuote.message}</p>}
                            </div>
                          ) : !deliveryQuote.hasCoordinates ? (
                            <div className="space-y-1">
                              <p className="font-semibold text-[var(--text-main)]">
                                {t('checkout.deliveryQuoteEstimated', {
                                  fee: formatCurrency(deliveryQuote.fee ?? deliveryQuote.baseFee)
                                })}
                              </p>
                              <p>{t('checkout.deliveryQuotePrompt')}</p>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-[var(--color-success)]">
                                  {deliveryQuote.fee === 0
                                    ? t('checkout.deliveryQuoteFree')
                                    : t('checkout.deliveryQuoteCalculated', {
                                        commune:
                                          deliveryQuote.branchCommune ||
                                          selectedBranch?.commune ||
                                          '',
                                        fee: formatCurrency(deliveryQuote.fee ?? 0)
                                      })}
                                </span>
                                <span className="flex items-center gap-2 font-semibold text-[var(--text-main)]">
                                  {deliveryQuote.distanceKm !== null && (
                                    <span>
                                      {t('checkout.deliveryQuoteDistance', {
                                        km: deliveryQuote.distanceKm.toFixed(1)
                                      })}
                                    </span>
                                  )}
                                  {deliveryQuote.durationMinutes !== null && (
                                    <span>
                                      {t('checkout.deliveryQuoteDuration', {
                                        minutes: Math.round(deliveryQuote.durationMinutes)
                                      })}
                                    </span>
                                  )}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                                <span>
                                  {t('checkout.deliveryQuoteBase', {
                                    fee: formatCurrency(deliveryQuote.baseFee),
                                    km: deliveryQuote.baseRadiusKm
                                  })}
                                </span>
                                {deliveryQuote.extraKm > 0 && (
                                  <span>
                                    {t('checkout.deliveryQuoteExtraKm', {
                                      km: deliveryQuote.extraKm.toFixed(1),
                                      fee: formatCurrency(deliveryQuote.extraFee)
                                    })}
                                  </span>
                                )}
                                {deliveryQuote.weatherSurchargeActive &&
                                  deliveryQuote.weatherSurcharge > 0 && (
                                    <span className="font-semibold text-[var(--color-warning)]">
                                      {t('checkout.weatherSurcharge')}: +
                                      {formatCurrency(deliveryQuote.weatherSurcharge)}
                                    </span>
                                  )}
                              </div>
                            </div>
                          )
                        ) : selectedBranch ? (
                          <p>
                            {t('checkout.deliveryQuotePromptBranch', {
                              commune: selectedBranch.commune || selectedBranch.name,
                              fee: formatCurrency(selectedBranch.deliveryBaseFee),
                              km: selectedBranch.deliveryBaseRadiusKm,
                              extra: formatCurrency(selectedBranch.deliveryExtraPerKm)
                            })}
                          </p>
                        ) : (
                          <p>{t('checkout.deliveryQuotePrompt')}</p>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Pickup Fields */
                    <div className="mt-5 space-y-3">
                      <label
                        htmlFor={pickupBranchSelectId}
                        className="block text-xs font-bold text-[var(--text-main)]"
                      >
                        {t('checkout.pickupBranchLabel')}
                      </label>

                      {openBranches.length === 0 ? (
                        <p className="rounded-[var(--radius-md)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--color-warning)]">
                          {t('checkout.noPickupBranches')}
                        </p>
                      ) : (
                        <select
                          id={pickupBranchSelectId}
                          value={selectedBranchId || ''}
                          onChange={(e) => {
                            if (e.target.value) {
                              selectBranch(e.target.value);
                            }
                          }}
                          className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm font-medium text-[var(--text-main)]"
                        >
                          <option value="">{t('checkout.selectPickupPrompt')}</option>
                          {openBranches.map((branch) => (
                            <option key={branch.id} value={branch.id}>
                              {branch.commune || branch.name} — {branch.address}
                            </option>
                          ))}
                        </select>
                      )}

                      {selectedBranch && (
                        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
                          <p className="font-bold text-[var(--text-main)]">
                            {selectedBranch.name} ({selectedBranch.commune})
                          </p>
                          <p className="mt-0.5">{selectedBranch.address}</p>
                          <p className="mt-0.5">{selectedBranch.scheduleText}</p>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Step 2: Contact Info & SII DTE */}
            <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]">
                  <User className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-lg font-bold text-[var(--text-main)]">
                  {t('checkout.stepCustomer')}
                </h2>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor={fullNameId}
                    className="mb-1 block text-xs font-bold text-[var(--text-main)]"
                  >
                    {t('checkout.fullNameLabel')} *
                  </label>
                  <input
                    id={fullNameId}
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={t('checkout.fullNamePlaceholder')}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label htmlFor={phoneId} className="text-xs font-bold text-[var(--text-main)]">
                        {t('checkout.phoneLabel')} *
                      </label>
                      <span
                        title={t('checkout.phoneHelp')}
                        aria-label={t('common.helpAriaLabel')}
                        className="inline-flex items-center text-[var(--text-muted)]"
                      >
                        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="flex min-h-[44px] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]">
                      <span className="flex items-center border-r border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-bold text-[var(--text-muted)]">
                        +56
                      </span>
                      <input
                        id={phoneId}
                        type="tel"
                        inputMode="numeric"
                        required
                        maxLength={12}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(extractChileanLocalPhone(e.target.value))}
                        placeholder={t('checkout.phonePlaceholder')}
                        className="w-full bg-transparent px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      {t('checkout.phoneHelp')}
                    </p>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label htmlFor={emailId} className="text-xs font-bold text-[var(--text-main)]">
                        {t('checkout.emailLabel')} *
                      </label>
                      <span
                        title={t('checkout.emailHelp')}
                        aria-label={t('common.helpAriaLabel')}
                        className="inline-flex items-center text-[var(--text-muted)]"
                      >
                        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                    <input
                      id={emailId}
                      type="email"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder={t('checkout.emailPlaceholder')}
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                    />
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      {t('checkout.emailHelp')}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor={rutId} className="text-xs font-bold text-[var(--text-main)]">
                      {t('checkout.rutOptionalLabel')}
                    </label>
                    <span
                      title={t('checkout.rutHelp')}
                      aria-label={t('common.helpAriaLabel')}
                      className="inline-flex items-center text-[var(--text-muted)]"
                    >
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <input
                    id={rutId}
                    type="text"
                    maxLength={15}
                    value={customerDocument}
                    onChange={(e) => setCustomerDocument(e.target.value)}
                    onBlur={() => {
                      if (customerDocument.trim() && isValidChileanRut(customerDocument)) {
                        setCustomerDocument(formatChileanRutDisplay(customerDocument));
                      }
                    }}
                    placeholder={t('checkout.rutPlaceholder')}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                  />
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {t('checkout.rutHelp')}
                  </p>
                </div>

                {/* SII DTE Selector (Gated by enabledModules.dteSii) */}
                {dteSiiEnabled && (
                  <div className="space-y-3 border-t border-[var(--border-color)] pt-4">
                    <div className="flex items-center gap-2">
                      <FileText
                        className="h-4 w-4 text-[var(--color-primary-text)]"
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-bold text-[var(--text-main)]">
                        {t('checkout.dteSectionTitle')}
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        aria-pressed={dteType === 'BOLETA'}
                        onClick={() => setDteType('BOLETA')}
                        className={`flex min-h-[54px] flex-col items-start justify-center rounded-[var(--radius-md)] border-2 px-3.5 py-2 text-left transition-colors ${
                          dteType === 'BOLETA'
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)]'
                        }`}
                      >
                        <span className="text-sm font-bold">{t('checkout.dteBoleta')}</span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {t('checkout.dteBoletaSub')}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={dteType === 'FACTURA'}
                        onClick={() => setDteType('FACTURA')}
                        className={`flex min-h-[54px] flex-col items-start justify-center rounded-[var(--radius-md)] border-2 px-3.5 py-2 text-left transition-colors ${
                          dteType === 'FACTURA'
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)]'
                        }`}
                      >
                        <span className="text-sm font-bold">{t('checkout.dteFactura')}</span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {t('checkout.dteFacturaSub')}
                        </span>
                      </button>
                    </div>

                    {dteType === 'FACTURA' && (
                      <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-3.5 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor={facturaRutId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            {t('checkout.companyRutLabel')} *
                          </label>
                          <input
                            id={facturaRutId}
                            type="text"
                            maxLength={15}
                            required
                            value={facturaRut}
                            onChange={(e) => setFacturaRut(e.target.value)}
                            onBlur={() => {
                              if (facturaRut.trim() && isValidChileanRut(facturaRut)) {
                                setFacturaRut(formatChileanRutDisplay(facturaRut));
                              }
                            }}
                            placeholder="76.123.456-7"
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={facturaRazonId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            {t('checkout.companyNameLabel')} *
                          </label>
                          <input
                            id={facturaRazonId}
                            type="text"
                            maxLength={100}
                            required
                            value={facturaRazonSocial}
                            onChange={(e) => setFacturaRazonSocial(e.target.value)}
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor={facturaGiroId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            {t('checkout.companyGiroLabel')} *
                          </label>
                          <input
                            id={facturaGiroId}
                            type="text"
                            maxLength={40}
                            required
                            value={facturaGiro}
                            onChange={(e) => setFacturaGiro(e.target.value)}
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={facturaDirId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            {t('checkout.companyAddressLabel')} *
                          </label>
                          <input
                            id={facturaDirId}
                            type="text"
                            maxLength={70}
                            required
                            value={facturaDireccion}
                            onChange={(e) => setFacturaDireccion(e.target.value)}
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={facturaComunaId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            {t('checkout.companyCommuneLabel')} *
                          </label>
                          <input
                            id={facturaComunaId}
                            type="text"
                            maxLength={20}
                            required
                            value={facturaComuna}
                            onChange={(e) => setFacturaComuna(e.target.value)}
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor={orderNotesId}
                    className="mb-1 block text-xs font-bold text-[var(--text-main)]"
                  >
                    {t('checkout.orderNotesLabel')}
                  </label>
                  <textarea
                    id={orderNotesId}
                    rows={2}
                    maxLength={500}
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    placeholder={t('checkout.orderNotesPlaceholder')}
                    className="w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                  />
                </div>
              </div>
            </section>

            {/* Step 3: Payment Methods */}
            <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]">
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-lg font-bold text-[var(--text-main)]">
                  {t('checkout.stepPayment')}
                </h2>
              </div>

              {noPaymentMethods ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-3.5 py-3 text-xs font-semibold text-[var(--color-danger)]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('checkout.noPaymentMethodsError')}</span>
                </div>
              ) : (
                <div className="space-y-3" role="radiogroup" aria-label={t('checkout.stepPayment')}>
                  {selectablePaymentMethods.map((code) => {
                    const selected = paymentMethod === code;
                    const isMp = code === 'MERCADOPAGO';
                    return (
                      <button
                        key={code}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setPaymentMethod(code)}
                        className={`flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[var(--radius-md)] border-2 px-4 py-3 text-left transition-colors ${
                          selected
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/8'
                            : 'border-[var(--border-color)] bg-[var(--bg-elevated)] hover:border-[var(--color-primary)]/50'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                              selected
                                ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                                : 'border-[var(--border-color)]'
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" aria-hidden="true" />}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[var(--text-main)]">
                              {isMp ? t('checkout.paymentMpTitle') : t('checkout.paymentTbkTitle')}
                            </p>
                            <p className="text-xs text-[var(--text-muted)]">
                              {isMp ? t('checkout.paymentMpDesc') : t('checkout.paymentTbkDesc')}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-white px-2 py-1">
                          <img
                            src={
                              isMp
                                ? '/assets/payments/mercadopago.svg'
                                : '/assets/payments/webpay.png'
                            }
                            alt={isMp ? 'Mercado Pago' : 'Webpay Transbank'}
                            className="h-4 w-auto max-w-[72px] object-contain"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Summary, Coupon, Legal Checkboxes & Submit */}
          <aside className="lg:sticky lg:top-24 lg:col-span-5">
            <div className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-md)] sm:p-6">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
                <div className="flex items-center gap-2">
                  <Receipt
                    className="h-5 w-5 text-[var(--color-primary-text)]"
                    aria-hidden="true"
                  />
                  <h2 className="text-lg font-extrabold text-[var(--text-main)]">
                    {t('checkout.summaryTitle')}
                  </h2>
                </div>
                <span className="rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-bold text-[var(--text-main)]">
                  {items.reduce((acc, i) => acc + i.quantity, 0)}
                </span>
              </div>

              {/* Itemized list */}
              <div className="max-h-[320px] space-y-3 overflow-y-auto pr-1">
                {resolvedItems.map(({ item, idx, summary, isUnavailable }) => (
                  <div
                    key={`${item.productId}-${idx}`}
                    className="flex items-start justify-between gap-3 border-b border-dashed border-[var(--border-color)] pb-2.5 last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[var(--text-main)]">
                        {item.quantity}x {summary.productName}
                      </p>
                      {summary.detailLines.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-xs text-[var(--text-muted)]">
                          {summary.detailLines.map((line, lineIdx) => (
                            <li key={lineIdx} className="break-words">
                              {line}
                            </li>
                          ))}
                        </ul>
                      )}
                      {isUnavailable && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--color-danger-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-danger)]">
                          {t('checkout.unavailableItemTag')}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-bold text-[var(--text-main)]">
                      {formatCurrency(summary.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Coupon Box */}
              <div className="border-t border-[var(--border-color)] pt-3">
                <label
                  htmlFor={couponInputId}
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[var(--text-main)]"
                >
                  <Tag className="h-3.5 w-3.5 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <span>{t('checkout.couponLabel')}</span>
                </label>

                {appliedCoupon ? (
                  <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-success)]/40 bg-[var(--color-success-bg)] px-3 py-2 text-xs font-bold text-[var(--color-success)]">
                    <span>{t('checkout.couponApplied', { code: appliedCoupon.code })}</span>
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="inline-flex min-h-[36px] items-center rounded-[var(--radius-sm)] px-2 text-xs font-bold underline-offset-2 hover:underline"
                    >
                      {t('checkout.removeCoupon')}
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      id={couponInputId}
                      type="text"
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value.toUpperCase());
                        setCouponError(null);
                      }}
                      placeholder={t('checkout.couponPlaceholder')}
                      className="min-h-[44px] min-w-0 flex-1 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm font-semibold uppercase text-[var(--text-main)] placeholder:normal-case placeholder:text-[var(--text-muted)]"
                    />
                    <button
                      type="button"
                      disabled={isApplyingCoupon || !couponInput.trim()}
                      onClick={() => void handleApplyCoupon()}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-xs font-bold text-[var(--text-main)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-50"
                    >
                      {isApplyingCoupon ? t('common.loading') : t('checkout.applyCoupon')}
                    </button>
                  </div>
                )}

                {couponError && (
                  <p className="mt-1.5 text-xs font-semibold text-[var(--color-danger)]">
                    {couponError}
                  </p>
                )}
              </div>

              {/* Totals */}
              <div className="space-y-2 border-t border-[var(--border-color)] pt-3 text-sm">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>{t('checkout.subtotalLabel')}</span>
                  <span className="font-semibold text-[var(--text-main)]">
                    {formatCurrency(estimatedSubtotal)}
                  </span>
                </div>

                {discountAmount > 0 && (
                  <div className="flex items-center justify-between text-[var(--color-success)]">
                    <span>{t('checkout.discountLabel')}</span>
                    <span className="font-bold">-{formatCurrency(discountAmount)}</span>
                  </div>
                )}

                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>{t('checkout.shippingLabel')}</span>
                  <span className="font-semibold text-[var(--text-main)]">
                    {deliveryType === 'PICKUP'
                      ? t('checkout.pickupFreeBadge')
                      : isOutOfCoverage
                        ? t('checkout.outOfCoverageShort')
                        : effectiveShippingFee === 0
                          ? t('checkout.deliveryQuoteFree')
                          : formatCurrency(effectiveShippingFee)}
                  </span>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border-color)] pt-2.5 text-base font-extrabold text-[var(--text-main)]">
                  <span>{t('checkout.totalLabel')}</span>
                  <span className="text-lg text-[var(--color-primary-text)]">
                    {formatCurrency(totalAmount)}
                  </span>
                </div>
              </div>

              {/* Legal Checkboxes (Unchecked by default) */}
              <div
                ref={consentBoxRef}
                className={`space-y-2.5 rounded-[var(--radius-md)] border p-3 ${
                  consentError
                    ? 'border-[var(--color-danger)] bg-[var(--color-danger-bg)]'
                    : 'border-[var(--border-color)] bg-[var(--bg-elevated)]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    id={acceptTermsId}
                    ref={acceptTermsRef}
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => {
                      setAcceptedTerms(e.target.checked);
                      if (e.target.checked && acceptedPrivacy) {
                        setConsentError(false);
                      }
                    }}
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                  />
                  <label htmlFor={acceptTermsId} className="text-xs leading-relaxed text-[var(--text-main)]">
                    {t('checkout.acceptTermsPrefix')}
                    <button
                      type="button"
                      onClick={() => openLegalPolicies('terms')}
                      className="font-bold text-[var(--color-primary-text)] underline underline-offset-2"
                    >
                      {t('checkout.acceptTermsLink')}
                    </button>
                    {t('checkout.acceptTermsSuffix', { brand: tenant.name })}
                  </label>
                  <span
                    title={t('checkout.legalConsentTooltip')}
                    aria-label={t('common.helpAriaLabel')}
                    className="mt-0.5 shrink-0 text-[var(--text-muted)]"
                  >
                    <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>

                <div className="flex items-start gap-2.5">
                  <input
                    id={acceptPrivacyId}
                    ref={acceptPrivacyRef}
                    type="checkbox"
                    checked={acceptedPrivacy}
                    onChange={(e) => {
                      setAcceptedPrivacy(e.target.checked);
                      if (acceptedTerms && e.target.checked) {
                        setConsentError(false);
                      }
                    }}
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                  />
                  <label htmlFor={acceptPrivacyId} className="text-xs leading-relaxed text-[var(--text-main)]">
                    {t('checkout.acceptPrivacyPrefix')}
                    <button
                      type="button"
                      onClick={() => openLegalPolicies('privacy')}
                      className="font-bold text-[var(--color-primary-text)] underline underline-offset-2"
                    >
                      {t('checkout.acceptPrivacyLink')}
                    </button>
                    {t('checkout.acceptPrivacySuffix')}
                  </label>
                </div>

                {consentError && (
                  <p role="alert" className="text-xs font-semibold text-[var(--color-danger)]">
                    {t('checkout.consentRequiredError')}
                  </p>
                )}
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[var(--radius-md)] bg-[var(--color-danger-bg)] px-3 py-2.5 text-xs font-semibold text-[var(--color-danger)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitDisabled}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{t('checkout.processingOrder')}</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {isStoreClosed
                        ? t('checkout.storeClosedBtn')
                        : hasUnavailableItems
                          ? t('checkout.unavailableItemsBtn')
                          : isOutOfCoverage
                            ? t('checkout.outOfCoverageBtn')
                            : t('checkout.submitOrderWithPrice', {
                                price: formatCurrency(totalAmount)
                              })}
                    </span>
                  </>
                )}
              </button>

              <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-[var(--text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--color-success)]" aria-hidden="true" />
                <span>{t('checkout.securityNote')}</span>
              </p>
            </div>
          </aside>
        </div>
      </form>

      {/* Mobile (<1024px) Collapsible Bottom Summary Drawer */}
      {summaryDrawerOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSummaryDrawerOpen(false)}
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs lg:hidden"
        />
      )}

      <div className="fixed inset-x-0 bottom-0 z-[65] border-t border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)] lg:hidden">
        {summaryDrawerOpen && (
          <div
            id={summaryDrawerId}
            className="max-h-[54dvh] space-y-2.5 overflow-y-auto border-b border-[var(--border-color)] px-4 py-3.5"
          >
            <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--text-muted)]">
              {t('checkout.summaryTitle')}
            </p>
            {resolvedItems.map(({ item, idx, summary }) => (
              <div
                key={`mobile-${item.productId}-${idx}`}
                className="flex items-start justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[var(--text-main)]">
                    {item.quantity}x {summary.productName}
                  </p>
                  {summary.detailLines.length > 0 && (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {summary.detailLines.join(' · ')}
                    </p>
                  )}
                </div>
                <span className="shrink-0 font-bold text-[var(--text-main)]">
                  {formatCurrency(summary.lineTotal)}
                </span>
              </div>
            ))}
            <div className="space-y-1 border-t border-[var(--border-color)] pt-2 text-xs text-[var(--text-muted)]">
              <div className="flex justify-between">
                <span>{t('checkout.subtotalLabel')}</span>
                <span className="font-semibold text-[var(--text-main)]">
                  {formatCurrency(estimatedSubtotal)}
                </span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[var(--color-success)]">
                  <span>{t('checkout.discountLabel')}</span>
                  <span className="font-bold">-{formatCurrency(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>{t('checkout.shippingLabel')}</span>
                <span className="font-semibold text-[var(--text-main)]">
                  {deliveryType === 'PICKUP'
                    ? t('checkout.pickupFreeBadge')
                    : isOutOfCoverage
                      ? t('checkout.outOfCoverageShort')
                      : effectiveShippingFee === 0
                        ? t('checkout.deliveryQuoteFree')
                        : formatCurrency(effectiveShippingFee)}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <div>
            <p className="text-[11px] font-medium text-[var(--text-muted)]">
              {t('checkout.totalLabel')}
            </p>
            <p className="text-base font-extrabold text-[var(--color-primary-text)]">
              {formatCurrency(totalAmount)}
            </p>
          </div>

          <button
            type="button"
            aria-expanded={summaryDrawerOpen}
            aria-controls={summaryDrawerId}
            onClick={() => setSummaryDrawerOpen((prev) => !prev)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-xs font-bold text-[var(--text-main)]"
          >
            <span>
              {summaryDrawerOpen ? t('common.hideDetails') : t('common.showDetails')}
            </span>
            {summaryDrawerOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Interactive Map Pin Picker Modal */}
      <MapPinPickerModal
        isOpen={isMapPickerOpen}
        onClose={() => setIsMapPickerOpen(false)}
        initialCoords={{
          lat:
            coords.lat ??
            selectedBranch?.lat ??
            branches.find((b) => b.lat != null)?.lat ??
            DEFAULT_SANTIAGO_CENTER.lat,
          lng:
            coords.lng ??
            selectedBranch?.lng ??
            branches.find((b) => b.lng != null)?.lng ??
            DEFAULT_SANTIAGO_CENTER.lng
        }}
        initialStreet={streetInput}
        initialCommune={commune}
        googleMapsPublicKey={googleMapsPublicKey}
        onConfirm={(result) => applyConfirmedLocation(result)}
      />
    </main>
  );
}
