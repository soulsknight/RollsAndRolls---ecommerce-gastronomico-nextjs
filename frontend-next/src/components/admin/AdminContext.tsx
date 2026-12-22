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
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { adminApi } from '@/lib/api/admin';
import { ordersApi } from '@/lib/api/orders';
import { storeApi } from '@/lib/api/store';
import { supportApi } from '@/lib/api/support';
import { hasAdminPanelAccess, hasOperationalAccess, isTenantAdmin, normalizeRole } from '@/lib/rbac';
import type { AuthUserDto, BranchDto, CanonicalRole, StoreStatusDto } from '@/types/api';
import { ChangePasswordModal } from './ChangePasswordModal';

const ADMIN_SOUND_STORAGE_KEY = 'sushi1010_admin_sound';

export interface AdminSidebarCounts {
  activeOrders: number;
  supportTickets: number;
  loyaltyCandidates: number;
}

export interface AdminShellContextValue {
  user: AuthUserDto;
  canonicalRole: CanonicalRole;
  isTenantAdminUser: boolean;
  hasAdminRole: boolean;
  branches: BranchDto[];
  branchesLoading: boolean;
  refreshBranches: () => Promise<BranchDto[]>;
  selectedBranchId: string;
  setSelectedBranchId: (branchId: string) => void;
  effectiveBranchId: string;
  storeStatus: StoreStatusDto;
  refreshStoreStatus: () => Promise<StoreStatusDto | null>;
  soundEnabled: boolean;
  toggleSound: () => void;
  playBellAlert: () => void;
  sidebarCounts: AdminSidebarCounts;
  updateSidebarCounts: (partial: Partial<AdminSidebarCounts>) => void;
  refreshSidebarCounts: () => Promise<void>;
  openChangePasswordModal: () => void;
}

const AdminShellContext = createContext<AdminShellContextValue | null>(null);

function playKitchenChimeSound() {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.65);
    osc.onended = () => {
      void ctx.close().catch(() => undefined);
    };
  } catch {
    // Ignore browser autoplay or Web Audio restrictions
  }
}

export function AdminProvider({ children }: { children: ReactNode }) {
  const { user, authenticated } = useAuth();
  const { storeStatus: bootstrapStoreStatus, enabledModules } = useBootstrap();

  const operationalUser =
    authenticated && user && hasOperationalAccess(user.role) ? user : null;
  const canonicalRole: CanonicalRole = operationalUser
    ? normalizeRole(operationalUser.role)
    : 'CLIENT';
  const isTenantAdminUser = operationalUser ? isTenantAdmin(operationalUser.role) : false;
  const hasAdminRole = operationalUser ? hasAdminPanelAccess(operationalUser.role) : false;

  const [branches, setBranches] = useState<BranchDto[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [selectedBranchState, setSelectedBranchState] = useState<string>('');
  const [storeStatus, setStoreStatus] = useState<StoreStatusDto>(bootstrapStoreStatus);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;

  const [sidebarCounts, setSidebarCounts] = useState<AdminSidebarCounts>({
    activeOrders: 0,
    supportTickets: 0,
    loyaltyCandidates: 0
  });
  const countsRequestIdRef = useRef(0);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);

  useEffect(() => {
    setStoreStatus(bootstrapStoreStatus);
  }, [bootstrapStoreStatus]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ADMIN_SOUND_STORAGE_KEY);
      if (saved === 'false') {
        setSoundEnabled(false);
        soundEnabledRef.current = false;
      } else if (saved === 'true') {
        setSoundEnabled(true);
        soundEnabledRef.current = true;
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const effectiveBranchId = useMemo(() => {
    if (!operationalUser) {
      return '';
    }
    if (isTenantAdminUser) {
      return selectedBranchState === 'ALL' ? '' : selectedBranchState;
    }
    return operationalUser.branchId || '';
  }, [operationalUser, isTenantAdminUser, selectedBranchState]);

  const selectedBranchId = effectiveBranchId;

  const setSelectedBranchId = useCallback(
    (branchId: string) => {
      if (!isTenantAdminUser) {
        return;
      }
      const normalized = branchId === 'ALL' ? '' : branchId;
      setSelectedBranchState(normalized);
    },
    [isTenantAdminUser]
  );

  const refreshBranches = useCallback(async (): Promise<BranchDto[]> => {
    setBranchesLoading(true);
    try {
      const res = await storeApi.getBranches();
      const list = Array.isArray(res.branches) ? res.branches : [];
      setBranches(list);
      return list;
    } catch {
      return [];
    } finally {
      setBranchesLoading(false);
    }
  }, []);

  const refreshStoreStatus = useCallback(async (): Promise<StoreStatusDto | null> => {
    try {
      const res = await storeApi.getStoreStatus();
      const nextStatus: StoreStatusDto = {
        isOpen: res.isOpen,
        isManuallyPaused: res.isManuallyPaused,
        withinSchedule: res.withinSchedule,
        openTime: res.openTime,
        closeTime: res.closeTime,
        timezone: res.timezone,
        currentLocalTime: res.currentLocalTime,
        currentSantiagoTime: res.currentSantiagoTime,
        deliveryFixedPrice: res.deliveryFixedPrice,
        weatherSurchargeActive: res.weatherSurchargeActive,
        weatherSurchargeAmount: res.weatherSurchargeAmount,
        junaebAcceptedText: res.junaebAcceptedText,
        reason: res.reason
      };
      setStoreStatus(nextStatus);
      if (Array.isArray(res.branches) && res.branches.length > 0) {
        setBranches(res.branches);
      }
      return nextStatus;
    } catch {
      return null;
    }
  }, []);

  const playBellAlert = useCallback(() => {
    if (!soundEnabledRef.current) {
      return;
    }
    playKitchenChimeSound();
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      try {
        window.localStorage.setItem(ADMIN_SOUND_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage restrictions
      }
      if (next) {
        playKitchenChimeSound();
      }
      return next;
    });
  }, []);

  const updateSidebarCounts = useCallback((partial: Partial<AdminSidebarCounts>) => {
    setSidebarCounts((prev) => ({
      activeOrders: partial.activeOrders ?? prev.activeOrders,
      supportTickets: partial.supportTickets ?? prev.supportTickets,
      loyaltyCandidates: partial.loyaltyCandidates ?? prev.loyaltyCandidates
    }));
  }, []);

  const refreshSidebarCounts = useCallback(async () => {
    if (!operationalUser) {
      return;
    }

    const reqId = ++countsRequestIdRef.current;
    const branchParam = effectiveBranchId || undefined;
    const canFetchAdminData = hasAdminPanelAccess(operationalUser.role);
    const shouldFetchLoyalty = canFetchAdminData && enabledModules.loyalty !== false;

    const [ordersResult, supportResult, loyaltyResult] = await Promise.allSettled([
      ordersApi.getAdminOrders(branchParam),
      canFetchAdminData
        ? supportApi.getSupportTickets({ branchId: branchParam, page: 1, limit: 1 })
        : Promise.resolve(null),
      shouldFetchLoyalty
        ? adminApi.getLoyaltyOverview({ branchId: branchParam })
        : Promise.resolve(null)
    ]);

    if (reqId !== countsRequestIdRef.current) {
      return;
    }

    setSidebarCounts((prev) => {
      let activeOrders = prev.activeOrders;
      let supportTickets = canFetchAdminData ? prev.supportTickets : 0;
      let loyaltyCandidates = shouldFetchLoyalty ? prev.loyaltyCandidates : 0;

      if (ordersResult.status === 'fulfilled' && ordersResult.value) {
        activeOrders = ordersResult.value.kpis?.activeOrdersCount ?? 0;
      }
      if (supportResult.status === 'fulfilled' && supportResult.value) {
        supportTickets =
          supportResult.value.pagination?.total ?? supportResult.value.tickets?.length ?? 0;
      }
      if (loyaltyResult.status === 'fulfilled' && loyaltyResult.value) {
        loyaltyCandidates = loyaltyResult.value.summary?.birthdaysEligibleWithOptIn ?? 0;
      }

      return {
        activeOrders,
        supportTickets,
        loyaltyCandidates
      };
    });
  }, [operationalUser, effectiveBranchId, enabledModules.loyalty]);

  const openChangePasswordModal = useCallback(() => {
    setIsChangePasswordOpen(true);
  }, []);

  useEffect(() => {
    if (!operationalUser) {
      return;
    }
    if (operationalUser.mustChangePassword) {
      return;
    }
    void Promise.all([refreshBranches(), refreshStoreStatus()]);
  }, [operationalUser, refreshBranches, refreshStoreStatus]);

  useEffect(() => {
    if (!operationalUser) {
      return;
    }
    if (operationalUser.mustChangePassword) {
      return;
    }
    void refreshSidebarCounts();
  }, [operationalUser, refreshSidebarCounts]);

  const value = useMemo<AdminShellContextValue | null>(() => {
    if (!operationalUser) {
      return null;
    }
    return {
      user: operationalUser,
      canonicalRole,
      isTenantAdminUser,
      hasAdminRole,
      branches,
      branchesLoading,
      refreshBranches,
      selectedBranchId,
      setSelectedBranchId,
      effectiveBranchId,
      storeStatus,
      refreshStoreStatus,
      soundEnabled,
      toggleSound,
      playBellAlert,
      sidebarCounts,
      updateSidebarCounts,
      refreshSidebarCounts,
      openChangePasswordModal
    };
  }, [
    operationalUser,
    canonicalRole,
    isTenantAdminUser,
    hasAdminRole,
    branches,
    branchesLoading,
    refreshBranches,
    selectedBranchId,
    setSelectedBranchId,
    effectiveBranchId,
    storeStatus,
    refreshStoreStatus,
    soundEnabled,
    toggleSound,
    playBellAlert,
    sidebarCounts,
    updateSidebarCounts,
    refreshSidebarCounts,
    openChangePasswordModal
  ]);

  if (!value) {
    return null;
  }

  return (
    <AdminShellContext.Provider value={value}>
      {children}
      <ChangePasswordModal
        isOpen={isChangePasswordOpen || value.user.mustChangePassword === true}
        forced={value.user.mustChangePassword === true}
        onClose={() => setIsChangePasswordOpen(false)}
      />
    </AdminShellContext.Provider>
  );
}

export function useAdminShell(): AdminShellContextValue {
  const ctx = useContext(AdminShellContext);
  if (!ctx) {
    throw new Error('useAdminShell must be used within AdminProvider');
  }
  return ctx;
}
