import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CheckoutView } from '@/components/storefront/CheckoutView';

export const metadata: Metadata = {
  title: 'Finalizar Pedido'
};

function CheckoutSkeleton() {
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-8 sm:px-6"
    >
      <div className="mb-6 space-y-2">
        <div className="h-4 w-32 animate-pulse rounded bg-[var(--bg-elevated)]" />
        <div className="h-8 w-56 animate-pulse rounded bg-[var(--bg-elevated)]" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="h-52 animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)]" />
          <div className="h-64 animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)]" />
        </div>
        <div className="lg:col-span-5">
          <div className="h-80 animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)]" />
        </div>
      </div>
    </main>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutSkeleton />}>
      <CheckoutView />
    </Suspense>
  );
}
