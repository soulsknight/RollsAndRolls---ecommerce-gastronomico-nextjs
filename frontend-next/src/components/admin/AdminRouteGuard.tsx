'use client';

import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Lock, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import {
  canAccessAdminRoute,
  getDefaultAdminRoute,
  hasOperationalAccess,
  normalizeRole,
  type AdminRouteKey
} from '@/lib/rbac';
import {
  ADMIN_ROUTE_TITLES,
  getAdminRouteKeyFromPathname,
  ROLE_LABELS
} from './admin-labels';

export interface AdminRouteGuardProps {
  routeKey?: AdminRouteKey;
  children: ReactNode;
}

export function AdminRouteGuard({ routeKey, children }: AdminRouteGuardProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, authenticated, isLoading, hasOperationalRole } = useAuth();
  const { enabledModules } = useBootstrap();
  const { t } = useI18n();

  const isAuthorizedOperational = Boolean(
    authenticated && user && hasOperationalRole && hasOperationalAccess(user.role)
  );

  useEffect(() => {
    if (!isLoading && !isAuthorizedOperational) {
      router.replace('/admin/login');
    }
  }, [isLoading, isAuthorizedOperational, router]);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-[var(--bg-main)] p-6 text-[var(--text-main)]"
      >
        <div className="flex flex-col items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-6 shadow-[var(--shadow-sm)]">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--text-muted)]">{t('common.loading')}</p>
        </div>
      </div>
    );
  }

  if (!isAuthorizedOperational || !user) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-[var(--bg-main)] p-6 text-[var(--text-main)]"
      >
        <div className="flex max-w-sm flex-col items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 text-center shadow-[var(--shadow-sm)]">
          <Lock className="h-6 w-6 text-[var(--color-primary-text)]" aria-hidden="true" />
          <p className="text-sm font-semibold">Redirigiendo al acceso administrativo...</p>
          <Link
            href="/admin/login"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
          >
            {t('adminAuth.submitButton')}
          </Link>
        </div>
      </div>
    );
  }

  const resolvedRouteKey = routeKey ?? getAdminRouteKeyFromPathname(pathname);

  if (resolvedRouteKey && !canAccessAdminRoute(user.role, enabledModules, resolvedRouteKey)) {
    const isModuleDisabled =
      (resolvedRouteKey === 'kds' && enabledModules.kds === false) ||
      (resolvedRouteKey === 'ventas-manuales' && enabledModules.manualPos === false);

    const canonicalRole = normalizeRole(user.role);
    const fallbackHref = getDefaultAdminRoute(user.role, enabledModules);
    const sectionTitle = ADMIN_ROUTE_TITLES[resolvedRouteKey];

    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-main)] p-6 text-[var(--text-main)]">
        <div
          role="alert"
          className="w-full max-w-md rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-7 text-center shadow-[var(--shadow-md)]"
        >
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>

          <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            {sectionTitle}
          </p>
          <h1 className="mt-1 text-xl font-bold text-[var(--text-main)]">
            {isModuleDisabled ? 'Módulo deshabilitado' : 'Acceso restringido'}
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[var(--text-muted)]">
            {isModuleDisabled ? t('adminNav.moduleDisabled') : t('adminNav.unauthorizedRole')}
          </p>

          <div className="mt-4 inline-flex items-center rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[var(--text-main)]">
            Rol activo: {ROLE_LABELS[canonicalRole]}
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              href={fallbackHref}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Ir a mi vista principal</span>
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              {t('adminNav.backToStore')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
