'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { getDefaultAdminRoute, hasOperationalAccess } from '@/lib/rbac';

export default function AdminRootPage() {
  const router = useRouter();
  const { user, authenticated, isLoading, hasOperationalRole } = useAuth();
  const { enabledModules } = useBootstrap();
  const { t } = useI18n();

  useEffect(() => {
    if (isLoading) {
      return;
    }

    if (authenticated && user && hasOperationalRole && hasOperationalAccess(user.role)) {
      router.replace(getDefaultAdminRoute(user.role, enabledModules));
      return;
    }

    router.replace('/admin/login');
  }, [isLoading, authenticated, user, hasOperationalRole, enabledModules, router]);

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
