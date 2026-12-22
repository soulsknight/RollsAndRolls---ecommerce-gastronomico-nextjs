'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { obtainNetworkIpCoordinates, resolveBestBranchForLocation } from '@/lib/google-maps';
import type { BranchDto, DeliveryType } from '@/types/api';
import { useBootstrap } from './BootstrapProvider';
import { useToast } from './ToastProvider';

export const SELECTED_BRANCH_STORAGE_KEY = 'selectedBranchId';
export const DELIVERY_MODE_STORAGE_KEY = 'sushi1010_delivery_mode';
export const DELIVERY_LOCATION_STORAGE_KEY = 'sushi1010_delivery_location';

export interface SavedDeliveryLocation {
  streetAndNumber: string;
  apartmentOrFloor?: string;
  label?: string;
  deliveryNotes?: string;
  commune?: string;
  lat?: number | null;
  lng?: number | null;
}

interface BranchLocationContextValue {
  selectedBranchId: string | null;
  selectedBranch: BranchDto | null;
  branches: BranchDto[];
  deliveryMode: DeliveryType;
  setDeliveryMode: (mode: DeliveryType) => void;
  selectBranch: (branchId: string | null) => void;
  deliveryLocation: SavedDeliveryLocation | null;
  saveDeliveryLocation: (location: SavedDeliveryLocation) => void;
  clearDeliveryLocation: () => void;
  isBranchModalOpen: boolean;
  openBranchModal: () => void;
  closeBranchModal: () => void;
  showBranchPopover: boolean;
  dismissBranchPopover: () => void;
  isHydrated: boolean;
}

const BranchLocationContext = createContext<BranchLocationContextValue | null>(null);

function parseSavedLocation(raw: string | null): SavedDeliveryLocation | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const streetAndNumber = typeof obj.streetAndNumber === 'string' ? obj.streetAndNumber.trim() : '';
    if (!streetAndNumber) {
      return null;
    }
    return {
      streetAndNumber,
      apartmentOrFloor: typeof obj.apartmentOrFloor === 'string' ? obj.apartmentOrFloor : undefined,
      label: typeof obj.label === 'string' ? obj.label : undefined,
      deliveryNotes: typeof obj.deliveryNotes === 'string' ? obj.deliveryNotes : undefined,
      commune: typeof obj.commune === 'string' ? obj.commune : undefined,
      lat: typeof obj.lat === 'number' ? obj.lat : null,
      lng: typeof obj.lng === 'number' ? obj.lng : null
    };
  } catch {
    return null;
  }
}

export function BranchLocationProvider({ children }: { children: ReactNode }) {
  const { branches, enabledModules, googleMapsPublicKey } = useBootstrap();
  const { showToast } = useToast();

  const defaultMode: DeliveryType = enabledModules.delivery ? 'DELIVERY' : 'PICKUP';
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [deliveryMode, setDeliveryModeState] = useState<DeliveryType>(defaultMode);
  const [deliveryLocation, setDeliveryLocation] = useState<SavedDeliveryLocation | null>(null);
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [showBranchPopover, setShowBranchPopover] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);

  const silentDetectRanRef = useRef(false);

  const selectBranch = useCallback((branchId: string | null) => {
    setSelectedBranchId(branchId);
    setShowBranchPopover(false);
    try {
      if (branchId) {
        window.localStorage.setItem(SELECTED_BRANCH_STORAGE_KEY, branchId);
      } else {
        window.localStorage.removeItem(SELECTED_BRANCH_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setDeliveryMode = useCallback((mode: DeliveryType) => {
    setDeliveryModeState(mode);
    try {
      window.localStorage.setItem(DELIVERY_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const saveDeliveryLocation = useCallback((location: SavedDeliveryLocation) => {
    setDeliveryLocation(location);
    try {
      window.localStorage.setItem(DELIVERY_LOCATION_STORAGE_KEY, JSON.stringify(location));
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('sushi1010:location-changed', { detail: location }));
  }, []);

  const clearDeliveryLocation = useCallback(() => {
    setDeliveryLocation(null);
    try {
      window.localStorage.removeItem(DELIVERY_LOCATION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('sushi1010:location-changed', { detail: null }));
  }, []);

  const openBranchModal = useCallback(() => {
    setIsBranchModalOpen(true);
    setShowBranchPopover(false);
  }, []);

  const closeBranchModal = useCallback(() => {
    setIsBranchModalOpen(false);
  }, []);

  const dismissBranchPopover = useCallback(() => {
    setShowBranchPopover(false);
  }, []);

  useEffect(() => {
    let storedBranchId: string | null = null;
    let storedLocation: SavedDeliveryLocation | null = null;

    try {
      const rawBranch = window.localStorage.getItem(SELECTED_BRANCH_STORAGE_KEY);
      if (rawBranch && branches.some((b) => b.id === rawBranch)) {
        storedBranchId = rawBranch;
      }

      const rawMode = window.localStorage.getItem(DELIVERY_MODE_STORAGE_KEY);
      if (rawMode === 'DELIVERY' || rawMode === 'PICKUP') {
        setDeliveryModeState(rawMode);
      }

      storedLocation = parseSavedLocation(window.localStorage.getItem(DELIVERY_LOCATION_STORAGE_KEY));
      setDeliveryLocation(storedLocation);
    } catch {
      // Ignore storage read errors
    }

    if (storedBranchId) {
      setSelectedBranchId(storedBranchId);
    }

    setIsHydrated(true);

    if (!storedBranchId && branches.length > 0 && !silentDetectRanRef.current) {
      silentDetectRanRef.current = true;
      void (async () => {
        if (storedLocation && (storedLocation.lat != null || storedLocation.commune)) {
          const matched = resolveBestBranchForLocation(branches, {
            lat: storedLocation.lat,
            lng: storedLocation.lng,
            commune: storedLocation.commune
          });
          if (matched) {
            selectBranch(matched.id);
            showToast(`Sucursal asignada: ${matched.commune || matched.name}`, 'info', {
              actionLabel: 'Cambiar',
              onAction: openBranchModal
            });
            return;
          }
        }

        if (googleMapsPublicKey) {
          const ipCoords = await obtainNetworkIpCoordinates(googleMapsPublicKey);
          if (ipCoords) {
            const matched = resolveBestBranchForLocation(branches, ipCoords);
            if (matched) {
              selectBranch(matched.id);
              showToast(`Sucursal sugerida: ${matched.commune || matched.name}`, 'info', {
                actionLabel: 'Cambiar',
                onAction: openBranchModal
              });
              return;
            }
          }
        }

        if (branches.length === 1 && branches[0]) {
          selectBranch(branches[0].id);
        } else {
          setShowBranchPopover(true);
        }
      })();
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key === SELECTED_BRANCH_STORAGE_KEY) {
        const nextId = event.newValue;
        setSelectedBranchId(nextId && branches.some((b) => b.id === nextId) ? nextId : null);
      } else if (event.key === DELIVERY_LOCATION_STORAGE_KEY) {
        setDeliveryLocation(parseSavedLocation(event.newValue));
      } else if (
        event.key === DELIVERY_MODE_STORAGE_KEY &&
        (event.newValue === 'DELIVERY' || event.newValue === 'PICKUP')
      ) {
        setDeliveryModeState(event.newValue);
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [branches, googleMapsPublicKey, openBranchModal, selectBranch, showToast]);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) ?? null,
    [branches, selectedBranchId]
  );

  const value = useMemo<BranchLocationContextValue>(
    () => ({
      selectedBranchId,
      selectedBranch,
      branches,
      deliveryMode,
      setDeliveryMode,
      selectBranch,
      deliveryLocation,
      saveDeliveryLocation,
      clearDeliveryLocation,
      isBranchModalOpen,
      openBranchModal,
      closeBranchModal,
      showBranchPopover,
      dismissBranchPopover,
      isHydrated
    }),
    [
      selectedBranchId,
      selectedBranch,
      branches,
      deliveryMode,
      setDeliveryMode,
      selectBranch,
      deliveryLocation,
      saveDeliveryLocation,
      clearDeliveryLocation,
      isBranchModalOpen,
      openBranchModal,
      closeBranchModal,
      showBranchPopover,
      dismissBranchPopover,
      isHydrated
    ]
  );

  return <BranchLocationContext.Provider value={value}>{children}</BranchLocationContext.Provider>;
}

export function useBranchLocation(): BranchLocationContextValue {
  const ctx = useContext(BranchLocationContext);
  if (!ctx) {
    throw new Error('useBranchLocation must be used within BranchLocationProvider');
  }
  return ctx;
}
