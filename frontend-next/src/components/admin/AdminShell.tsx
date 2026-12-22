'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  BellRing,
  ExternalLink,
  History,
  Kanban,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Monitor,
  Package,
  Power,
  Settings,
  ShoppingBag,
  Store,
  Ticket,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { storeApi } from '@/lib/api/store';
import { canAccessAdminRoute } from '@/lib/rbac';
import { useAdminShell } from './AdminContext';
import {
  ADMIN_NAV_GROUP_LABELS,
  ADMIN_NAV_ITEMS,
  ADMIN_ROUTE_TITLES,
  getAdminRouteKeyFromPathname,
  ROLE_LABELS,
  type AdminNavGroup,
  type AdminNavIconKey
} from './admin-labels';

function renderNavIcon(iconKey: AdminNavIconKey) {
  switch (iconKey) {
    case 'kanban':
      return <Kanban className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'kds':
      return <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'ventas-manuales':
      return <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'productos':
      return <Package className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'sucursales':
      return <Store className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'cupones':
      return <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'clientes':
      return <Users className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'historial':
      return <History className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'analiticas':
      return <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'configuracion':
      return <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useAuth();
  const { tenant, branding, enabledModules, refreshBootstrap } = useBootstrap();
  const { t } = useI18n();
  const { showToast } = useToast();
  const {
    user,
    canonicalRole,
    isTenantAdminUser,
    hasAdminRole,
    branches,
    branchesLoading,
    refreshBranches,
    effectiveBranchId,
    setSelectedBranchId,
    storeStatus,
    refreshStoreStatus,
    soundEnabled,
    toggleSound,
    playBellAlert,
    sidebarCounts,
    openChangePasswordModal
  } = useAdminShell();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isTogglingStore, setIsTogglingStore] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoSrc, setLogoSrc] = useState<string>(branding.logoUrl || '/assets/logo.png');

  const drawerRef = useRef<HTMLElement | null>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const hamburgerBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasDrawerOpenRef = useRef(false);

  useEffect(() => {
    setLogoSrc(branding.logoUrl || '/assets/logo.png');
  }, [branding.logoUrl]);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (mobileDrawerOpen) {
      wasDrawerOpenRef.current = true;
      const focusTimer = window.setTimeout(() => {
        drawerCloseBtnRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(focusTimer);
    }
    if (wasDrawerOpenRef.current) {
      wasDrawerOpenRef.current = false;
      hamburgerBtnRef.current?.focus();
    }
    return undefined;
  }, [mobileDrawerOpen]);

  useEffect(() => {
    if (!mobileDrawerOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileDrawerOpen(false);
        return;
      }

      if (event.key === 'Tab' && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileDrawerOpen]);

  const isKdsRoute = pathname === '/admin/kds' || Boolean(pathname?.startsWith('/admin/kds/'));

  const accessibleNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => canAccessAdminRoute(user.role, enabledModules, item.key)),
    [user.role, enabledModules]
  );

  const groupedNav = useMemo(() => {
    const groups: AdminNavGroup[] = ['ops', 'manage', 'reports'];
    return groups
      .map((group) => ({
        group,
        label: ADMIN_NAV_GROUP_LABELS[group],
        items: accessibleNavItems.filter((item) => item.group === group)
      }))
      .filter((entry) => entry.items.length > 0);
  }, [accessibleNavItems]);

  const currentRouteKey = getAdminRouteKeyFromPathname(pathname);
  const currentTitle = currentRouteKey ? ADMIN_ROUTE_TITLES[currentRouteKey] : t('adminNav.brandLabel');

  const selectedBranchObj = useMemo(
    () => branches.find((b) => b.id === effectiveBranchId) ?? null,
    [branches, effectiveBranchId]
  );

  const isBranchStateUnknown = Boolean(effectiveBranchId && !selectedBranchObj);

  const lockedBranchLabel =
    selectedBranchObj?.commune ||
    selectedBranchObj?.name ||
    user.branchCommune ||
    user.branchName ||
    'Local asignado';

  const isStoreSwitchOpen = effectiveBranchId
    ? selectedBranchObj
      ? selectedBranchObj.isOpen
      : false
    : !storeStatus.isManuallyPaused;

  const switchStatusLabel = effectiveBranchId
    ? isBranchStateUnknown
      ? branchesLoading
        ? 'Cargando estado...'
        : 'Estado no disponible'
      : isStoreSwitchOpen
        ? `${selectedBranchObj?.commune || 'Local'}: Abierto`
        : `${selectedBranchObj?.commune || 'Local'}: Pausado`
    : isStoreSwitchOpen
      ? 'Cadena Abierta'
      : 'Cadena Pausada';

  const handleMasterSwitchToggle = async () => {
    if (!hasAdminRole || isTogglingStore || isBranchStateUnknown) {
      return;
    }

    setIsTogglingStore(true);
    try {
      if (effectiveBranchId) {
        const nextOpen = !isStoreSwitchOpen;
        const res = await storeApi.updateStoreSettings({
          branchId: effectiveBranchId,
          isOpen: nextOpen
        });
        await Promise.all([refreshStoreStatus(), refreshBranches(), refreshBootstrap()]);
        showToast(
          res.message || (nextOpen ? 'Sucursal abierta para pedidos.' : 'Sucursal pausada temporalmente.'),
          nextOpen ? 'success' : 'warning'
        );
      } else {
        const nextManuallyPaused = isStoreSwitchOpen;
        const res = await storeApi.updateStoreSettings({
          isManuallyPaused: nextManuallyPaused
        });
        await Promise.all([refreshStoreStatus(), refreshBranches(), refreshBootstrap()]);
        showToast(
          res.message ||
            (nextManuallyPaused
              ? 'Tienda pausada manualmente a nivel global.'
              : 'Tienda reactivada a nivel global.'),
          nextManuallyPaused ? 'warning' : 'success'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsTogglingStore(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await logout();
      showToast(t('nav.logoutSuccess'), 'info');
      router.replace('/admin/login');
    } finally {
      setIsLoggingOut(false);
    }
  };

  if (isKdsRoute) {
    return <div className="min-h-screen bg-[#0B0D11] text-white">{children}</div>;
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--border-color)] px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/admin/kanban"
            onClick={() => setMobileDrawerOpen(false)}
            className="flex min-w-0 items-center gap-3 rounded-[var(--radius-sm)] focus-visible:outline-none"
          >
            <img
              src={logoSrc}
              alt={tenant.name}
              onError={() => setLogoSrc('/assets/logo.png')}
              className="h-10 w-10 shrink-0 rounded-full object-contain"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight text-[var(--text-main)]">
                {tenant.name}
              </p>
              <p className="truncate text-xs font-semibold uppercase tracking-wider text-[var(--color-primary-text)]">
                {t('adminNav.brandLabel')}
              </p>
            </div>
          </Link>

          <button
            ref={drawerCloseBtnRef}
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label={t('nav.closeMenu')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/70 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-bold text-[var(--text-main)]">
              {user.firstName} {user.lastName}
            </span>
            <span className="shrink-0 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-bold text-[var(--color-primary-text)] border border-[var(--border-color)]">
              {ROLE_LABELS[canonicalRole]}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
            {isTenantAdminUser
              ? effectiveBranchId
                ? `Local: ${selectedBranchObj?.commune || selectedBranchObj?.name || effectiveBranchId}`
                : 'Vista Global (Todas las sucursales)'
              : `Local: ${lockedBranchLabel}`}
          </p>
        </div>
      </div>

      <nav aria-label="Navegación administrativa" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {groupedNav.map(({ group, label, items }) => (
          <div key={group}>
            <p className="mb-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {label}
            </p>
            <ul className="space-y-1">
              {items.map((item) => {
                const isActive = pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`));
                const badgeCount =
                  item.key === 'kanban'
                    ? sidebarCounts.activeOrders
                    : item.key === 'clientes'
                      ? sidebarCounts.supportTickets + sidebarCounts.loyaltyCandidates
                      : 0;

                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileDrawerOpen(false)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex min-h-[44px] items-center justify-between gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm font-semibold transition-colors ${
                        isActive
                          ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)]'
                          : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        {renderNavIcon(item.iconKey)}
                        <span className="truncate">{t(item.labelKey)}</span>
                      </span>

                      {(item.key === 'kanban' || badgeCount > 0) && (
                        <span
                          className={`inline-flex min-w-[24px] items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold ${
                            isActive
                              ? 'bg-white/20 text-[var(--color-primary-foreground)]'
                              : badgeCount > 0
                                ? 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                          }`}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-1.5 border-t border-[var(--border-color)] p-3">
        <button
          type="button"
          onClick={() => {
            setMobileDrawerOpen(false);
            openChangePasswordModal();
          }}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
        >
          <KeyRound className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>{t('adminNav.changePassword')}</span>
        </button>

        <Link
          href="/"
          onClick={() => setMobileDrawerOpen(false)}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
        >
          <ExternalLink className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>{t('adminNav.backToStore')}</span>
        </Link>

        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm font-semibold text-[var(--color-danger)] transition-colors hover:bg-[var(--color-danger-bg)] disabled:opacity-60"
        >
          {isLoggingOut ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{t('adminNav.logout')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)]">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Barra lateral de administración"
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-[260px] lg:flex-col lg:border-r lg:border-[var(--border-color)] lg:bg-[var(--bg-surface)]"
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Backdrop & Panel */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-[60] flex lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileDrawerOpen(false);
            }
          }}
        >
          <div
            className="pointer-events-none fixed inset-0 bg-black/55 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside
            id="admin-sidebar-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menú de administración"
            className="relative z-10 flex h-full w-[280px] max-w-[85vw] flex-col border-r border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)]"
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-h-screen flex-col lg:pl-[260px]">
        <header className="sticky top-0 z-30 border-b border-[var(--border-color)] bg-[var(--bg-surface)]/95 px-4 py-2.5 backdrop-blur-xs sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                ref={hamburgerBtnRef}
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-expanded={mobileDrawerOpen}
                aria-controls="admin-sidebar-drawer"
                aria-label={t('nav.openMenu')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>

              <div className="min-w-0">
                <h1 className="truncate text-base font-bold text-[var(--text-main)] sm:text-lg">
                  {currentTitle}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isTenantAdminUser ? (
                <div className="flex items-center">
                  <label htmlFor="admin-top-branch-filter" className="sr-only">
                    Filtrar por sucursal
                  </label>
                  <select
                    id="admin-top-branch-filter"
                    value={effectiveBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
                    disabled={branchesLoading && branches.length === 0}
                    className="min-h-[44px] max-w-[230px] rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)] sm:text-sm"
                  >
                    <option value="">Todas las sucursales</option>
                    {branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.commune || branch.name}
                        {branch.isOpen ? '' : ' (Pausada)'}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)]">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <span className="max-w-[160px] truncate">{lockedBranchLabel}</span>
                </div>
              )}

              {hasAdminRole && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={isBranchStateUnknown ? false : isStoreSwitchOpen}
                  onClick={handleMasterSwitchToggle}
                  disabled={isTogglingStore || isBranchStateUnknown}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-full)] border px-3.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    isBranchStateUnknown
                      ? 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                      : isStoreSwitchOpen
                        ? 'border-[var(--color-success)]/40 bg-[var(--color-success-bg)] text-[var(--color-success)] hover:opacity-90'
                        : 'border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)] hover:opacity-90'
                  }`}
                >
                  {isTogglingStore || (isBranchStateUnknown && branchesLoading) ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Power className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">{switchStatusLabel}</span>
                  <span className="sm:hidden">
                    {isBranchStateUnknown
                      ? branchesLoading
                        ? 'Cargando...'
                        : 'No disponible'
                      : isStoreSwitchOpen
                        ? 'Abierto'
                        : 'Pausado'}
                  </span>
                </button>
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleSound}
                  aria-pressed={soundEnabled}
                  aria-label={soundEnabled ? 'Silenciar alertas sonoras' : 'Activar alertas sonoras'}
                  title={soundEnabled ? 'Alertas sonoras activas' : 'Alertas sonoras silenciadas'}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 text-xs font-semibold transition-colors ${
                    soundEnabled
                      ? 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span className="hidden md:inline">{soundEnabled ? 'Sonido' : 'Silenciado'}</span>
                </button>

                <button
                  type="button"
                  onClick={playBellAlert}
                  disabled={!soundEnabled}
                  aria-label="Probar sonido de alerta"
                  title="Probar sonido de alerta"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <BellRing className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={openChangePasswordModal}
                aria-label={t('adminNav.changePassword')}
                title={t('adminNav.changePassword')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              </button>

              <ThemeToggle />
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
