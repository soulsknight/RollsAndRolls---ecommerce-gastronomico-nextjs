import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OrderTrackerView } from '@/components/storefront/OrderTrackerView';

export const metadata: Metadata = {
  title: 'Mis Pedidos'
};

function OrderTrackerSkeleton() {
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-8 sm:px-6"
    >
      <div className="mb-6 space-y-2">
        <div className="h-8 w-56 animate-pulse rounded bg-[var(--bg-elevated)]" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-[var(--bg-elevated)]" />
      </div>
      <div className="mb-6 h-12 w-72 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
      <div className="h-72 animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)]" />
    </main>
  );
}

export default function PedidosPage() {
  return (
    <Suspense fallback={<OrderTrackerSkeleton />}>
      <OrderTrackerView />
    </Suspense>
  );
}
