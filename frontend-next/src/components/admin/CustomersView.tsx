'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Gift, Headphones, Users } from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useAdminShell } from './AdminContext';
import { InternalUsersTab } from './InternalUsersTab';
import { LoyaltyTab } from './LoyaltyTab';
import { SupportTab } from './SupportTab';

type CustomersTabKey = 'loyalty' | 'support' | 'users';

export function CustomersView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { enabledModules } = useBootstrap();
  const { isTenantAdminUser, sidebarCounts } = useAdminShell();

  const isLoyaltyEnabled = enabledModules.loyalty !== false;
  const defaultTab: CustomersTabKey = isLoyaltyEnabled ? 'loyalty' : 'support';

  const resolveTabFromParam = useCallback(
    (param: string | null): CustomersTabKey => {
      if (param === 'users' && isTenantAdminUser) {
        return 'users';
      }
      if (param === 'loyalty' && isLoyaltyEnabled) {
        return 'loyalty';
      }
      if (param === 'support') {
        return 'support';
      }
      return defaultTab;
    },
    [defaultTab, isLoyaltyEnabled, isTenantAdminUser]
  );

  const paramTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<CustomersTabKey>(() => resolveTabFromParam(paramTab));

  useEffect(() => {
    const resolved = resolveTabFromParam(paramTab);
    setActiveTab(resolved);
  }, [paramTab, resolveTabFromParam]);

  const handleSelectTab = (nextTab: CustomersTabKey) => {
    const safeTab = resolveTabFromParam(nextTab);
    setActiveTab(safeTab);
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', safeTab);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const tabs = useMemo(() => {
    const list: Array<{
      key: CustomersTabKey;
      label: string;
      badge?: number;
      icon: 'loyalty' | 'support' | 'users';
    }> = [];

    if (isLoyaltyEnabled) {
      list.push({
        key: 'loyalty',
        label: 'Fidelización Ley 21.719',
        badge: sidebarCounts.loyaltyCandidates > 0 ? sidebarCounts.loyaltyCandidates : undefined,
        icon: 'loyalty'
      });
    }

    list.push({
      key: 'support',
      label: 'Soporte y Reclamos',
      badge: sidebarCounts.supportTickets > 0 ? sidebarCounts.supportTickets : undefined,
      icon: 'support'
    });

    if (isTenantAdminUser) {
      list.push({
        key: 'users',
        label: 'Usuarios Corporativos',
        icon: 'users'
      });
    }

    return list;
  }, [
    isLoyaltyEnabled,
    isTenantAdminUser,
    sidebarCounts.loyaltyCandidates,
    sidebarCounts.supportTickets
  ]);

  const renderTabIcon = (icon: 'loyalty' | 'support' | 'users') => {
    switch (icon) {
      case 'loyalty':
        return <Gift className="h-4 w-4 shrink-0" aria-hidden="true" />;
      case 'support':
        return <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />;
      case 'users':
        return <Users className="h-4 w-4 shrink-0" aria-hidden="true" />;
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-sm)]">
        <div
          role="tablist"
          aria-label="Módulos de clientes y CRM"
          className="flex flex-wrap items-center gap-2"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                id={`customers-tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`customers-panel-${tab.key}`}
                onClick={() => handleSelectTab(tab.key)}
                className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--radius-sm)] px-4 py-2 text-sm font-semibold transition-colors sm:flex-none ${
                  selected
                    ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)]'
                    : 'bg-transparent text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {renderTabIcon(tab.icon)}
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold ${
                      selected
                        ? 'bg-white/20 text-[var(--color-primary-foreground)]'
                        : 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'loyalty' && isLoyaltyEnabled && (
        <div
          id="customers-panel-loyalty"
          role="tabpanel"
          aria-labelledby="customers-tab-loyalty"
        >
          <LoyaltyTab />
        </div>
      )}

      {activeTab === 'support' && (
        <div
          id="customers-panel-support"
          role="tabpanel"
          aria-labelledby="customers-tab-support"
        >
          <SupportTab />
        </div>
      )}

      {activeTab === 'users' && isTenantAdminUser && (
        <div
          id="customers-panel-users"
          role="tabpanel"
          aria-labelledby="customers-tab-users"
        >
          <InternalUsersTab />
        </div>
      )}
    </div>
  );
}
