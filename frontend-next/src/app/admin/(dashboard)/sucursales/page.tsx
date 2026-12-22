import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Loader2 } from 'lucide-react';
import { BranchesView } from '@/components/admin/BranchesView';

export const metadata: Metadata = {
  title: 'Sucursales y Zonas de Reparto',
  robots: {
    index: false,
    follow: false
  }
};

function BranchesLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[320px] items-center justify-center rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-[var(--text-main)] shadow-[var(--shadow-sm)]"
    >
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--text-muted)]">
          Cargando sucursales y mapa de zonas...
        </p>
      </div>
    </div>
  );
}

export default function AdminBranchesPage() {
  return (
    <Suspense fallback={<BranchesLoadingFallback />}>
      <BranchesView />
    </Suspense>
  );
}
