'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { storeApi } from '@/lib/api/store';
import type {
  BranchDto,
  EnabledModules,
  EnabledPaymentMethodDto,
  ResolvedTenant,
  StoreBootstrapPayload,
  StoreStatusDto,
  TenantBranding
} from '@/types/api';

interface BootstrapContextValue {
  bootstrap: StoreBootstrapPayload;
  tenant: ResolvedTenant;
  branding: TenantBranding;
  storeStatus: StoreStatusDto;
  branches: BranchDto[];
  paymentMethods: EnabledPaymentMethodDto[];
  enabledModules: EnabledModules;
  integrations: StoreBootstrapPayload['integrations'];
  googleMapsPublicKey: string | null;
  isRefreshing: boolean;
  error: string | null;
  refreshBootstrap: () => Promise<void>;
}

const BootstrapContext = createContext<BootstrapContextValue | null>(null);

export function BootstrapProvider({
  initialBootstrap,
  children
}: {
  initialBootstrap: StoreBootstrapPayload;
  children: ReactNode;
}) {
  const [bootstrap, setBootstrap] = useState<StoreBootstrapPayload>(initialBootstrap);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshBootstrap = useCallback(async () => {
    setIsRefreshing(true);
    setError(null);
    try {
      const fresh = await storeApi.getBootstrap();
      setBootstrap(fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar configuración de tienda');
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const value = useMemo<BootstrapContextValue>(
    () => ({
      bootstrap,
      tenant: bootstrap.tenant,
      branding: bootstrap.branding,
      storeStatus: bootstrap.storeStatus,
      branches: bootstrap.branches,
      paymentMethods: bootstrap.paymentMethods,
      enabledModules: bootstrap.enabledModules,
      integrations: bootstrap.integrations,
      googleMapsPublicKey:
        bootstrap.googleMapsPublicKey || bootstrap.integrations?.googleMapsPublicKey || null,
      isRefreshing,
      error,
      refreshBootstrap
    }),
    [bootstrap, isRefreshing, error, refreshBootstrap]
  );

  return <BootstrapContext.Provider value={value}>{children}</BootstrapContext.Provider>;
}

export function useBootstrap(): BootstrapContextValue {
  const ctx = useContext(BootstrapContext);
  if (!ctx) {
    throw new Error('useBootstrap must be used within BootstrapProvider');
  }
  return ctx;
}
