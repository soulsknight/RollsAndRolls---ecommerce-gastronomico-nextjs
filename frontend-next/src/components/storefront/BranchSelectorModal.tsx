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
import {
  AlertTriangle,
  Check,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  Store,
  Truck,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import {
  useBranchLocation,
  type SavedDeliveryLocation
} from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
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
import type { BranchDto, DeliveryType } from '@/types/api';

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

interface FeedbackState {
  tone: 'ok' | 'warning' | 'error';
  message: string;
}

const DEFAULT_SANTIAGO_CENTER = { lat: -33.4489, lng: -70.6693 };

function getDefaultCoords(
  deliveryLocation: SavedDeliveryLocation | null,
  selectedBranch: BranchDto | null,
  branches: BranchDto[]
): { lat: number; lng: number } {
  if (
    deliveryLocation &&
    typeof deliveryLocation.lat === 'number' &&
    typeof deliveryLocation.lng === 'number'
  ) {
    return { lat: deliveryLocation.lat, lng: deliveryLocation.lng };
  }
  if (selectedBranch && selectedBranch.lat != null && selectedBranch.lng != null) {
    return { lat: selectedBranch.lat, lng: selectedBranch.lng };
  }
  const firstWithCoords = branches.find((b) => b.lat != null && b.lng != null);
  if (firstWithCoords && firstWithCoords.lat != null && firstWithCoords.lng != null) {
    return { lat: firstWithCoords.lat, lng: firstWithCoords.lng };
  }
  return DEFAULT_SANTIAGO_CENTER;
}

export function BranchSelectorModal() {
  const titleId = useId();
  const streetInputId = useId();
  const apartmentInputId = useId();
  const addressAliasInputId = useId();
  const deliveryNotesInputId = useId();
  const branchSearchId = useId();

  const { storeStatus, enabledModules, googleMapsPublicKey } = useBootstrap();
  const {
    selectedBranchId,
    selectedBranch,
    branches,
    deliveryMode,
    setDeliveryMode,
    selectBranch,
    deliveryLocation,
    saveDeliveryLocation,
    isBranchModalOpen,
    closeBranchModal
  } = useBranchLocation();
  const { items } = useCart();
  const { t } = useI18n();
  const { showToast } = useToast();

  const deliveryEnabled = enabledModules.delivery !== false;
  const pickupEnabled = enabledModules.pickup !== false;
  const isDeliveryActive = deliveryMode === 'DELIVERY' && deliveryEnabled;

  const [streetInput, setStreetInput] = useState('');
  const [commune, setCommune] = useState('');
  const [apartmentOrFloor, setApartmentOrFloor] = useState('');
  const [label, setLabel] = useState('Casa');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [pinCoords, setPinCoords] = useState<{ lat: number; lng: number }>(DEFAULT_SANTIAGO_CENTER);

  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [isMapDragging, setIsMapDragging] = useState(false);
  const [mapAuthFailed, setMapAuthFailed] = useState(false);
  const [mapLoadError, setMapLoadError] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const [branchSearch, setBranchSearch] = useState('');
  const [draftBranchId, setDraftBranchId] = useState<string | null>(selectedBranchId);
  const [pendingBranchSwitchId, setPendingBranchSwitchId] = useState<string | null>(null);
  const [pendingConfirmAfterSwitch, setPendingConfirmAfterSwitch] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const streetInputRef = useRef<HTMLInputElement | null>(null);
  const streetValueRef = useRef(streetInput);
  streetValueRef.current = streetInput;
  const communeRef = useRef(commune);
  communeRef.current = commune;
  const pinCoordsRef = useRef(pinCoords);
  pinCoordsRef.current = pinCoords;
  const wasOpenRef = useRef(false);
  const pendingDeliveryLocationRef = useRef<SavedDeliveryLocation | null>(null);

  const mapCanvasRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstanceLike | null>(null);
  const suppressNextIdleRef = useRef(false);
  const reverseDebounceRef = useRef<number | null>(null);
  const reverseSeqRef = useRef(0);
  const suggestDebounceRef = useRef<number | null>(null);
  const suggestSeqRef = useRef(0);
  const sessionTokenRef = useRef<unknown>(undefined);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (deliveryMode === 'DELIVERY' && !deliveryEnabled && pickupEnabled) {
      setDeliveryMode('PICKUP');
    } else if (deliveryMode === 'PICKUP' && !pickupEnabled && deliveryEnabled) {
      setDeliveryMode('DELIVERY');
    }
  }, [deliveryEnabled, deliveryMode, pickupEnabled, setDeliveryMode]);

  useEffect(() => {
    const handleAuthFailure = () => {
      setMapAuthFailed(true);
      mapInstanceRef.current = null;
    };
    window.addEventListener('sushi1010:google-maps-auth-failure', handleAuthFailure);
    return () => window.removeEventListener('sushi1010:google-maps-auth-failure', handleAuthFailure);
  }, []);

  useEffect(() => {
    if (!isBranchModalOpen) {
      wasOpenRef.current = false;
      pendingDeliveryLocationRef.current = null;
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

    const initialCoords = getDefaultCoords(deliveryLocation, selectedBranch, branches);
    pinCoordsRef.current = initialCoords;
    pendingDeliveryLocationRef.current = null;
    setStreetInput(deliveryLocation?.streetAndNumber || '');
    setCommune(deliveryLocation?.commune || '');
    setApartmentOrFloor(deliveryLocation?.apartmentOrFloor || '');
    setLabel(deliveryLocation?.label || 'Casa');
    setDeliveryNotes(deliveryLocation?.deliveryNotes || '');
    setPinCoords(initialCoords);
    setDraftBranchId(selectedBranchId);
    setPendingBranchSwitchId(null);
    setPendingConfirmAfterSwitch(false);
    setSuggestions([]);
    setFeedback(null);
    setMapAuthFailed(hasGoogleMapsAuthFailed());
    setMapLoadError(false);
  }, [
    branches,
    deliveryLocation,
    isBranchModalOpen,
    selectedBranch,
    selectedBranchId
  ]);

  useEffect(() => {
    if (!isBranchModalOpen) {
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
        closeBranchModal();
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
  }, [closeBranchModal, isBranchModalOpen]);

  const scheduleReverseGeocodeFromPin = useCallback(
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

          const currentText = streetValueRef.current;
          const currentParsed = parseStreetAndHouseNumber(currentText);
          const geoParsed = parseStreetAndHouseNumber(geo.streetAndNumber);
          const merged = mergePinAddressPreservingManualNumber(geo.streetAndNumber, currentText);

          setStreetInput(merged);
          if (geo.commune) {
            setCommune(geo.commune);
          }

          const mergedParsed = parseStreetAndHouseNumber(merged);
          if (!mergedParsed.houseNumber) {
            setFeedback({
              tone: 'warning',
              message: t('branchModal.missingStreetNumberWarning')
            });
            streetInputRef.current?.focus();
          } else if (!geoParsed.houseNumber && currentParsed.houseNumber) {
            setFeedback({
              tone: 'ok',
              message: t('branchModal.manualHouseNumberPreserved')
            });
          } else {
            setFeedback({
              tone: 'ok',
              message: t('branchModal.pinUpdatedSuccess')
            });
          }

          const nearest = resolveBestBranchForLocation(branches, {
            lat,
            lng,
            commune: geo.commune || communeRef.current
          });
          if (nearest) {
            setDraftBranchId(nearest.id);
          }
        });
      }, 350);
    },
    [branches, googleMapsPublicKey, t]
  );

  const scheduleReverseGeocodeRef = useRef(scheduleReverseGeocodeFromPin);
  scheduleReverseGeocodeRef.current = scheduleReverseGeocodeFromPin;

  const showMapFallback = !googleMapsPublicKey || mapAuthFailed || mapLoadError;

  useEffect(() => {
    if (
      !isBranchModalOpen ||
      !isDeliveryActive ||
      !googleMapsPublicKey ||
      hasGoogleMapsAuthFailed()
    ) {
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

        map.addListener('dragstart', () => {
          setIsMapDragging(true);
        });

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
  }, [googleMapsPublicKey, isBranchModalOpen, isDeliveryActive]);

  const moveMapToCoords = useCallback((lat: number, lng: number, zoom = 16) => {
    pinCoordsRef.current = { lat, lng };
    setPinCoords({ lat, lng });
    if (mapInstanceRef.current) {
      suppressNextIdleRef.current = true;
      mapInstanceRef.current.panTo({ lat, lng });
      mapInstanceRef.current.setZoom(zoom);
    }
  }, []);

  const handleStreetChange = (value: string) => {
    setStreetInput(value);
    if (suggestDebounceRef.current) {
      window.clearTimeout(suggestDebounceRef.current);
    }

    const trimmed = value.trim();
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

    setStreetInput(nextStreet);
    if (nextCommune) {
      setCommune(nextCommune);
    }

    if (nextLat != null && nextLng != null) {
      moveMapToCoords(nextLat, nextLng, 17);
      const nearest = resolveBestBranchForLocation(branches, {
        lat: nextLat,
        lng: nextLng,
        commune: nextCommune
      });
      if (nearest) {
        setDraftBranchId(nearest.id);
      }
    }

    const parsed = parseStreetAndHouseNumber(nextStreet);
    if (!parsed.houseNumber) {
      setFeedback({
        tone: 'warning',
        message: t('branchModal.missingStreetNumberWarning')
      });
      streetInputRef.current?.focus();
    } else {
      setFeedback({
        tone: 'ok',
        message: t('branchModal.addressSelectedSuccess')
      });
    }
  };

  const handleDetectGps = async () => {
    setIsDetectingGps(true);
    setFeedback(null);

    try {
      const coords = await requestBrowserGeolocation();
      moveMapToCoords(coords.lat, coords.lng, 17);

      const nearest = resolveBestBranchForLocation(branches, coords);
      if (nearest) {
        setDraftBranchId(nearest.id);
      }

      if (deliveryMode === 'DELIVERY' && deliveryEnabled) {
        const geo = await reverseGeocodeCoords(coords.lat, coords.lng, googleMapsPublicKey);
        const merged = mergePinAddressPreservingManualNumber(geo.streetAndNumber, streetValueRef.current);
        setStreetInput(merged);
        if (geo.commune) {
          setCommune(geo.commune);
        }
        const parsed = parseStreetAndHouseNumber(merged);
        if (!parsed.houseNumber) {
          setFeedback({
            tone: 'warning',
            message: t('branchModal.missingStreetNumberWarning')
          });
        } else {
          setFeedback({
            tone: 'ok',
            message: t('branchModal.pinUpdatedSuccess')
          });
        }
      } else if (nearest && nearest.lat != null && nearest.lng != null) {
        const km = calculateHaversineKm(coords.lat, coords.lng, nearest.lat, nearest.lng).toFixed(1);
        setFeedback({
          tone: 'ok',
          message: t('branchModal.nearestBranchSelectedToast', {
            commune: nearest.commune || nearest.name,
            km
          })
        });
      }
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

  const requestBranchSelection = (
    targetId: string,
    confirmAfter = false,
    pendingLocation: SavedDeliveryLocation | null = null
  ) => {
    setDraftBranchId(targetId);
    if (items.length > 0 && selectedBranchId && selectedBranchId !== targetId) {
      pendingDeliveryLocationRef.current = pendingLocation;
      setPendingBranchSwitchId(targetId);
      setPendingConfirmAfterSwitch(confirmAfter);
      return;
    }
    pendingDeliveryLocationRef.current = null;
    setPendingBranchSwitchId(null);
    if (pendingLocation) {
      saveDeliveryLocation(pendingLocation);
    }
    selectBranch(targetId);
    if (confirmAfter) {
      const target = branches.find((b) => b.id === targetId);
      if (deliveryMode === 'PICKUP' || !deliveryEnabled) {
        showToast(
          t('branchModal.pickupBranchConfirmedToast', {
            branch: target?.commune || target?.name || ''
          }),
          'success'
        );
      } else {
        showToast(
          t('branchModal.locationConfirmedToast', {
            branch: target?.commune || target?.name || ''
          }),
          'success'
        );
      }
      closeBranchModal();
    }
  };

  const handleConfirmBranchSwitch = () => {
    if (!pendingBranchSwitchId) {
      return;
    }
    const targetId = pendingBranchSwitchId;
    const target = branches.find((b) => b.id === targetId);
    const pendingLocation = pendingDeliveryLocationRef.current;
    pendingDeliveryLocationRef.current = null;
    if (pendingLocation) {
      saveDeliveryLocation(pendingLocation);
    }
    selectBranch(targetId);
    setPendingBranchSwitchId(null);
    if (pendingConfirmAfterSwitch) {
      setPendingConfirmAfterSwitch(false);
      showToast(
        deliveryMode === 'PICKUP' || !deliveryEnabled
          ? t('branchModal.pickupBranchConfirmedToast', {
              branch: target?.commune || target?.name || ''
            })
          : t('branchModal.locationConfirmedToast', {
              branch: target?.commune || target?.name || ''
            }),
        'success'
      );
      closeBranchModal();
    } else {
      showToast(
        t('cart.branchSyncSuccess', { commune: target?.commune || target?.name || '' }),
        'info'
      );
    }
  };

  const handleConfirm = (event: FormEvent) => {
    event.preventDefault();

    const effectiveMode: DeliveryType =
      deliveryMode === 'DELIVERY' && deliveryEnabled ? 'DELIVERY' : 'PICKUP';

    if (effectiveMode === 'DELIVERY') {
      const trimmedStreet = streetInput.trim();
      if (!trimmedStreet) {
        setFeedback({ tone: 'error', message: t('branchModal.enterStreetError') });
        streetInputRef.current?.focus();
        return;
      }

      const explicitBranch = draftBranchId
        ? branches.find((b) => b.id === draftBranchId) || null
        : null;
      const matched =
        explicitBranch ||
        resolveBestBranchForLocation(branches, {
          lat: pinCoords.lat,
          lng: pinCoords.lng,
          commune
        });

      if (!matched) {
        setFeedback({ tone: 'error', message: t('branchModal.selectBranchPrompt') });
        return;
      }

      if (matched.lat != null && matched.lng != null) {
        const distKm = calculateHaversineKm(pinCoords.lat, pinCoords.lng, matched.lat, matched.lng);
        const maxKm = matched.deliveryMaxRadiusKm > 0 ? matched.deliveryMaxRadiusKm : 12;
        if (distKm > maxKm) {
          setFeedback({ tone: 'warning', message: t('branchModal.outOfCoverage') });
          showToast(t('branchModal.outOfCoverage'), 'warning');
          return;
        }
      }

      const nextDeliveryLocation: SavedDeliveryLocation = {
        streetAndNumber: trimmedStreet,
        apartmentOrFloor: apartmentOrFloor.trim() || undefined,
        label: label.trim() || 'Casa',
        deliveryNotes: deliveryNotes.trim() || undefined,
        commune: commune.trim() || matched.commune,
        lat: pinCoords.lat,
        lng: pinCoords.lng
      };

      requestBranchSelection(matched.id, true, nextDeliveryLocation);
      return;
    }

    const chosenId = draftBranchId || selectedBranchId;
    if (!chosenId) {
      setFeedback({ tone: 'error', message: t('branchModal.selectBranchPrompt') });
      return;
    }

    requestBranchSelection(chosenId, true);
  };

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    const list = q
      ? branches.filter(
          (b) =>
            b.commune.toLowerCase().includes(q) ||
            b.name.toLowerCase().includes(q) ||
            b.address.toLowerCase().includes(q)
        )
      : branches;

    return [...list].sort((a, b) => {
      if (a.lat != null && a.lng != null && b.lat != null && b.lng != null) {
        const distA = calculateHaversineKm(pinCoords.lat, pinCoords.lng, a.lat, a.lng);
        const distB = calculateHaversineKm(pinCoords.lat, pinCoords.lng, b.lat, b.lng);
        return distA - distB;
      }
      return a.commune.localeCompare(b.commune);
    });
  }, [branchSearch, branches, pinCoords.lat, pinCoords.lng]);

  if (!isBranchModalOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeBranchModal();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-card location-modal-card flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)] sm:rounded-[var(--radius-xl)]"
      >
        {/* Header */}
        <div className="drawer-header flex items-start justify-between gap-3 border-b border-[var(--border-color)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]">
              <MapPin className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id={titleId} className="text-base font-extrabold leading-snug sm:text-lg">
                {t('branchModal.title')}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t('branchModal.subtitle')}
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={closeBranchModal}
            aria-label={t('common.close')}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleConfirm} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {/* Block 1: Delivery vs Pickup Mode Toggle (>= 44x44px touch targets on 375px) */}
            <div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="mode-delivery-btn"
                  aria-pressed={isDeliveryActive}
                  disabled={!deliveryEnabled}
                  onClick={() => setDeliveryMode('DELIVERY')}
                  className={`flex min-h-[48px] min-w-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] border-2 px-3 py-2 text-center text-xs font-semibold leading-tight transition-colors sm:flex-row sm:gap-1.5 sm:text-sm ${
                    isDeliveryActive
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)] hover:border-[var(--color-primary)]/60'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('branchModal.deliveryMode')}</span>
                  </span>
                  {!deliveryEnabled && (
                    <span className="text-[10px] font-medium text-[var(--text-muted)]">
                      ({t('branchModal.moduleDisabledTag')})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="mode-pickup-btn"
                  aria-pressed={!isDeliveryActive && pickupEnabled}
                  disabled={!pickupEnabled}
                  onClick={() => setDeliveryMode('PICKUP')}
                  className={`flex min-h-[48px] min-w-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] border-2 px-3 py-2 text-center text-xs font-semibold leading-tight transition-colors sm:flex-row sm:gap-1.5 sm:text-sm ${
                    !isDeliveryActive && pickupEnabled
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)] hover:border-[var(--color-primary)]/60'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('branchModal.pickupMode')}</span>
                  </span>
                  {!pickupEnabled && (
                    <span className="text-[10px] font-medium text-[var(--text-muted)]">
                      ({t('branchModal.moduleDisabledTag')})
                    </span>
                  )}
                </button>
              </div>

              {!deliveryEnabled && (
                <p className="mt-2 rounded-[var(--radius-sm)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs font-medium text-[var(--color-warning)]">
                  {t('branchModal.deliveryDisabledNotice')}
                </p>
              )}
              {!pickupEnabled && (
                <p className="mt-2 rounded-[var(--radius-sm)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs font-medium text-[var(--color-warning)]">
                  {t('branchModal.pickupDisabledNotice')}
                </p>
              )}
            </div>

            {isDeliveryActive ? (
              <>
                {/* Block 2: Address Autocomplete Search */}
                <div>
                  <label
                    htmlFor={streetInputId}
                    className="mb-1.5 block text-xs font-bold text-[var(--text-main)]"
                  >
                    {t('branchModal.searchAddressLabel')}
                  </label>
                  <div className="relative">
                    <input
                      id={streetInputId}
                      ref={streetInputRef}
                      type="text"
                      autoComplete="off"
                      value={streetInput}
                      onChange={(e) => handleStreetChange(e.target.value)}
                      placeholder={t('branchModal.searchAddressPlaceholder')}
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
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
                </div>

                {/* Block 3 & 4: GPS Button IMMEDIATELY followed by Google Maps Container */}
                <div>
                  <button
                    type="button"
                    data-testid="btn-use-current-location"
                    onClick={() => void handleDetectGps()}
                    disabled={isDetectingGps}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-semibold text-[var(--text-main)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60"
                  >
                    <LocateFixed
                      className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                      aria-hidden="true"
                    />
                    <span>
                      {isDetectingGps
                        ? t('branchModal.detectingGps')
                        : t('branchModal.useCurrentLocation')}
                    </span>
                  </button>

                  {/* Google Maps Container directly underneath GPS button in DOM order */}
                  <div data-testid="branch-map-container" className="loc-map-wrap mt-2.5">
                    <div
                      className={`relative h-[220px] w-full overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] sm:h-[260px] ${
                        isMapDragging ? 'is-dragging' : ''
                      }`}
                    >
                      {/* Empty leaf container for Google Maps SDK — declarative React overlays only */}
                      <div ref={mapCanvasRef} className="h-full w-full touch-none" />

                      {/* Declarative fixed center pin overlay */}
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

                      {/* Declarative React fallback when key is absent or gm_authFailure fired */}
                      {showMapFallback && (
                        <div
                          data-testid="branch-map-fallback"
                          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[var(--bg-elevated)] p-4 text-center"
                        >
                          <MapPin
                            className="h-7 w-7 text-[var(--color-primary-text)]"
                            aria-hidden="true"
                          />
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
                </div>
              </>
            ) : (
              <div className="space-y-2.5">
                <p className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-muted)]">
                  {t('branchModal.pickupSelectedHint')}
                </p>
                <button
                  type="button"
                  data-testid="btn-use-current-location"
                  onClick={() => void handleDetectGps()}
                  disabled={isDetectingGps}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-semibold text-[var(--text-main)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60"
                >
                  <LocateFixed
                    className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                    aria-hidden="true"
                  />
                  <span>
                    {isDetectingGps
                      ? t('branchModal.calculatingNearest')
                      : t('branchModal.nearestBranchButton')}
                  </span>
                </button>
              </div>
            )}

            {/* Block 5: Feedback Banner (ALWAYS BELOW the map container) */}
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

            {/* Block 6: Address Details Fields (Delivery mode) */}
            {isDeliveryActive && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={apartmentInputId}
                      className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
                    >
                      {t('branchModal.apartmentLabel')}
                    </label>
                    <input
                      id={apartmentInputId}
                      type="text"
                      value={apartmentOrFloor}
                      onChange={(e) => setApartmentOrFloor(e.target.value)}
                      placeholder={t('branchModal.apartmentPlaceholder')}
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={addressAliasInputId}
                      className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
                    >
                      {t('branchModal.addressAliasLabel')}
                    </label>
                    <input
                      id={addressAliasInputId}
                      type="text"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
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
              </div>
            )}

            {/* Block 7: Inline Cart-Switch Confirmation */}
            {pendingBranchSwitchId && (
              <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--branch-popover-border)] bg-[var(--color-warning-bg)] p-3.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warning)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-bold text-[var(--text-main)]">
                      {t('branchModal.cartSwitchTitle')}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {t('branchModal.cartSwitchConfirm')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingBranchSwitchId(null);
                      setPendingConfirmAfterSwitch(false);
                      pendingDeliveryLocationRef.current = null;
                      setDraftBranchId(selectedBranchId);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)]"
                  >
                    {t('branchModal.cartSwitchCancel')}
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmBranchSwitch}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3.5 text-xs font-bold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
                  >
                    {t('branchModal.cartSwitchConfirmBtn')}
                  </button>
                </div>
              </div>
            )}

            {/* Block 8: Branch Search & List */}
            <div className="space-y-2.5">
              <label
                htmlFor={branchSearchId}
                className="block text-xs font-bold text-[var(--text-main)]"
              >
                {t('branchModal.searchBranchLabel')}
              </label>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  id={branchSearchId}
                  type="search"
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  placeholder={t('branchModal.searchBranchPlaceholder')}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] pl-9 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                />
              </div>

              <div className="max-h-[220px] space-y-2 overflow-y-auto pr-0.5">
                {filteredBranches.length === 0 ? (
                  <p className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-3.5 text-center text-xs text-[var(--text-muted)]">
                    {t('branchModal.noBranchesFound')}
                  </p>
                ) : (
                  filteredBranches.map((branch) => {
                    const isSelected = (draftBranchId || selectedBranchId) === branch.id;
                    const isOpenNow = storeStatus.isOpen && branch.isOpen;
                    const distKm =
                      branch.lat != null && branch.lng != null
                        ? calculateHaversineKm(pinCoords.lat, pinCoords.lng, branch.lat, branch.lng)
                        : null;

                    return (
                      <button
                        key={branch.id}
                        type="button"
                        onClick={() => requestBranchSelection(branch.id, false)}
                        className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[var(--radius-md)] border-2 p-3 text-left transition-colors ${
                          isSelected
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/8'
                            : 'border-[var(--border-color)] bg-[var(--bg-elevated)] hover:border-[var(--color-primary)]/50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[var(--text-main)]">
                              {branch.commune || branch.name}
                            </span>
                            <span
                              className={`rounded-[var(--radius-full)] px-2 py-0.5 text-[11px] font-semibold ${
                                isOpenNow
                                  ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                                  : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                              }`}
                            >
                              {isOpenNow ? t('common.open') : t('common.closed')}
                            </span>
                            {distKm !== null && (
                              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                                {t('branchModal.distanceKmLabel', { km: distKm.toFixed(1) })}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                            {branch.address}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {branch.scheduleText}
                          </p>
                        </div>

                        {isSelected && (
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-[var(--color-primary-foreground)]">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Modal Footer */}
          <div className="border-t border-[var(--border-color)] bg-[var(--bg-surface)] p-4 sm:px-5">
            <button
              type="submit"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('branchModal.confirmLocation')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
