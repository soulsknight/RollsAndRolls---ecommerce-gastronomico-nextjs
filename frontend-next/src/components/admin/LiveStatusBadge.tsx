'use client';

import { Radio, WifiOff } from 'lucide-react';
import type { OrderStreamStatus } from '@/lib/realtime/useOrderStream';

interface LiveStatusBadgeProps {
  status: OrderStreamStatus;
  /** Variante para el KDS oscuro a pantalla completa. */
  dark?: boolean;
}

const LABELS: Record<OrderStreamStatus, string> = {
  live: 'EN VIVO',
  connecting: 'CONECTANDO',
  offline: 'RESPALDO 15 s'
};

const DESCRIPTIONS: Record<OrderStreamStatus, string> = {
  live: 'Los pedidos se actualizan en tiempo real.',
  connecting: 'Conectando con el servidor en tiempo real.',
  offline: 'Sin conexión en tiempo real: el tablero se actualiza cada 15 segundos.'
};

/** Indicador textual (nunca solo color) del estado de la conexión en tiempo real. */
export function LiveStatusBadge({ status, dark = false }: LiveStatusBadgeProps) {
  const tone =
    status === 'live'
      ? dark
        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
        : 'border-[var(--color-success)]/40 bg-[var(--color-success-bg)] text-[var(--color-success)]'
      : dark
        ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
        : 'border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] text-[var(--color-warning)]';

  const Icon = status === 'offline' ? WifiOff : Radio;

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={DESCRIPTIONS[status]}
      title={DESCRIPTIONS[status]}
      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 text-xs font-bold ${tone}`}
    >
      <Icon
        className={`h-4 w-4 shrink-0 ${status === 'connecting' ? 'animate-pulse' : ''}`}
        aria-hidden="true"
      />
      <span>{LABELS[status]}</span>
    </span>
  );
}
