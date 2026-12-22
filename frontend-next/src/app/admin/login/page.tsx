import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Loader2 } from 'lucide-react';
import { AdminLoginView } from '@/components/admin/AdminLoginView';

export const metadata: Metadata = {
  title: 'Acceso Administrativo',
  robots: {
    index: false,
    follow: false
  }
};

function LoginPageFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-[var(--bg-main)] p-6 text-[var(--text-main)]"
    >
      <div className="flex flex-col items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-6 shadow-[var(--shadow-sm)]">
        <Loader2 className="h-7 w-7 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--text-muted)]">Cargando...</p>
      </div>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<LoginPageFallback />}>
      <AdminLoginView />
    </Suspense>
  );
}
