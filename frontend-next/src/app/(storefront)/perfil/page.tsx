import { Suspense } from 'react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { ProfileView } from '@/components/storefront/ProfileView';
import { getDictionary, LOCALE_COOKIE_NAME, normalizeLocale } from '@/i18n';
import { getServerBootstrap } from '@/lib/tenant/bootstrap-server';

export async function generateMetadata(): Promise<Metadata> {
  const [{ bootstrap }, cookieStore] = await Promise.all([getServerBootstrap(), cookies()]);
  const locale = normalizeLocale(
    cookieStore.get(LOCALE_COOKIE_NAME)?.value,
    bootstrap.i18n.defaultLocale || 'es'
  );
  const dict = getDictionary(locale);

  return {
    title: dict.nav.profileTitle,
    description: dict.profile.profileSubtitle
  };
}

function ProfilePageFallback() {
  return (
    <main
      aria-busy="true"
      className="mx-auto min-h-[60vh] w-full max-w-[var(--container-max)] flex-1 px-4 py-8 sm:px-6"
    >
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="h-24 animate-pulse rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6">
          <div className="mb-3 h-6 w-48 rounded bg-[var(--bg-elevated)]" />
          <div className="h-4 w-72 rounded bg-[var(--bg-elevated)]" />
        </div>
        <div className="h-80 animate-pulse rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6">
          <div className="mb-4 h-5 w-40 rounded bg-[var(--bg-elevated)]" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="h-11 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
            <div className="h-11 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
            <div className="h-11 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
            <div className="h-11 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
          </div>
        </div>
      </div>
    </main>
  );
}

export default function PerfilPage() {
  return (
    <Suspense fallback={<ProfilePageFallback />}>
      <ProfileView />
    </Suspense>
  );
}
