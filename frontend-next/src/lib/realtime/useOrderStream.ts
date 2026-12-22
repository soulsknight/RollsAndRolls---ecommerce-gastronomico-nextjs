'use client';

import { useEffect, useRef, useState } from 'react';
import { ordersApi } from '@/lib/api/orders';

export type OrderStreamStatus = 'connecting' | 'live' | 'offline';

/** Evento SSE de pedidos: solo identificadores y estados (el backend nunca envía datos personales). */
export interface OrderStreamEvent {
  type: 'ORDER_CREATED' | 'ORDER_PAID' | 'ORDER_UPDATED';
  tenantId: string;
  branchId: string | null;
  orderId: string;
  orderNumber: number;
  orderStatus: string;
  paymentStatus: string;
  version: number;
  at: string;
}

export interface UseOrderStreamOptions {
  /** Sucursal a escuchar; vacío = todas las permitidas por el rol (el servidor impone el alcance real). */
  branchId?: string | null;
  enabled?: boolean;
  /**
   * Se invoca cuando hay que volver a consultar el tablero:
   * - con un evento, cuando cambió un pedido (agrupado para evitar ráfagas de consultas);
   * - con `null`, al conectar/reconectar o al volver a la pestaña (resincroniza lo que se pudo perder).
   */
  onChange: (event: OrderStreamEvent | null) => void;
}

const COALESCE_MS = 300;
const MAX_BACKOFF_MS = 30_000;

/**
 * Suscripción SSE a los pedidos del negocio (reemplaza el polling agresivo del Kanban/KDS).
 * `EventSource` reintenta solo ante cortes de red; si el servidor cierra la conexión (401, 429, deploy)
 * se reconecta manualmente con backoff exponencial. Mientras no esté `live`, la vista debe seguir
 * consultando por intervalo como respaldo.
 */
export function useOrderStream({ branchId, enabled = true, onChange }: UseOrderStreamOptions): {
  status: OrderStreamStatus;
} {
  const [status, setStatus] = useState<OrderStreamStatus>('connecting');
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      setStatus('offline');
      return undefined;
    }

    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let coalesceTimer: number | null = null;
    let pendingEvent: OrderStreamEvent | null = null;
    let attempts = 0;
    let disposed = false;

    const flush = (): void => {
      coalesceTimer = null;
      const event = pendingEvent;
      pendingEvent = null;
      if (event) onChangeRef.current(event);
    };

    const scheduleReconnect = (): void => {
      if (disposed || reconnectTimer !== null) return;
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempts, 5));
      attempts += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const connect = (): void => {
      if (disposed) return;
      setStatus('connecting');
      source = new EventSource(ordersApi.getOrderStreamUrl(branchId), { withCredentials: true });

      source.addEventListener('ready', () => {
        attempts = 0;
        setStatus('live');
        onChangeRef.current(null);
      });

      source.addEventListener('order', (message) => {
        try {
          pendingEvent = JSON.parse((message as MessageEvent<string>).data) as OrderStreamEvent;
        } catch {
          pendingEvent = null;
          onChangeRef.current(null);
          return;
        }
        if (coalesceTimer === null) {
          coalesceTimer = window.setTimeout(flush, COALESCE_MS);
        }
      });

      source.onerror = () => {
        setStatus('offline');
        // CLOSED: el navegador no reintentará (sesión vencida, límite de conexiones, reinicio del servidor).
        if (source && source.readyState === EventSource.CLOSED) {
          source.close();
          source = null;
          scheduleReconnect();
        }
      };
    };

    const handleVisibility = (): void => {
      if (document.visibilityState === 'visible') onChangeRef.current(null);
    };

    connect();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (coalesceTimer !== null) window.clearTimeout(coalesceTimer);
      source?.close();
    };
  }, [branchId, enabled]);

  return { status };
}
