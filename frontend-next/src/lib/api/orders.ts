import { apiFetch, buildQueryString } from './client';
import type {
  AdminKanbanResponse,
  CheckoutRequest,
  CheckoutResponse,
  MyOrdersResponse,
  OrderDto,
  RepeatOrderResponse,
  UpdateOrderStatusRequest
} from '@/types/api';

export const ordersApi = {
  checkout(body: CheckoutRequest) {
    return apiFetch<CheckoutResponse>('/orders/checkout', {
      method: 'POST',
      body
    });
  },

  getMyOrders(params: { ids?: string; activeOnly?: boolean; page?: number; limit?: number } = {}) {
    return apiFetch<MyOrdersResponse>(`/orders/my-orders${buildQueryString(params)}`, {
      cache: 'no-store'
    });
  },

  getOrderById(id: string, guestToken?: string | null) {
    const query = buildQueryString({ guestToken });
    return apiFetch<{ order: OrderDto }>(`/orders/${encodeURIComponent(id)}${query}`, {
      guestToken,
      cache: 'no-store'
    });
  },

  repeatOrder(id: string, params?: { branchId?: string | null; guestToken?: string | null }) {
    return apiFetch<RepeatOrderResponse>(`/orders/${encodeURIComponent(id)}/repeat`, {
      method: 'POST',
      body: { branchId: params?.branchId ?? undefined },
      guestToken: params?.guestToken
    });
  },

  getOrderDtePdfUrl(id: string, guestToken?: string | null) {
    const base = (process.env.NEXT_PUBLIC_API_BASE_URL || '/api').replace(/\/$/, '');
    return `${base}/orders/${encodeURIComponent(id)}/dte/pdf${buildQueryString({ guestToken })}`;
  },

  /**
   * Tablero Kanban/KDS paginado (M5.2). Por defecto: pedidos activos + entregados de HOY (zona del negocio).
   * `page > 1` devuelve solo entregados adicionales; `dateFrom`/`dateTo` (YYYY-MM-DD) amplían la ventana.
   */
  getAdminOrders(
    branchId?: string | null,
    extra: { dateFrom?: string; dateTo?: string; page?: number; limit?: number } = {}
  ) {
    return apiFetch<AdminKanbanResponse>(`/orders/admin/all${buildQueryString({ branchId, ...extra })}`, {
      cache: 'no-store'
    });
  },

  /**
   * URL del stream SSE de pedidos. En producción conviene `NEXT_PUBLIC_ORDER_STREAM_BASE_URL` apuntando
   * directo al backend (Vercel recorta conexiones largas si pasan por su proxy/rewrite).
   */
  getOrderStreamUrl(branchId?: string | null) {
    const base = (
      process.env.NEXT_PUBLIC_ORDER_STREAM_BASE_URL ||
      process.env.NEXT_PUBLIC_API_BASE_URL ||
      '/api'
    ).replace(/\/$/, '');
    return `${base}/orders/admin/stream${buildQueryString({ branchId })}`;
  },

  updateOrderStatus(id: string, body: UpdateOrderStatusRequest) {
    return apiFetch<{
      message: string;
      order: OrderDto;
      emailSent: boolean;
      emailSimulated: boolean;
      emailMode: string;
      emailError: string | null;
      hasCustomerPhone: boolean;
      whatsappUrl: string | null;
      whatsappMessage: string;
    }>(`/orders/admin/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body
    });
  },

  resendOrderEmail(id: string, type: 'STATUS' | 'CONFIRMATION' = 'STATUS') {
    return apiFetch<{
      message: string;
      emailSent: boolean;
      emailSimulated: boolean;
      emailMode: string;
      emailError: string | null;
    }>(`/orders/admin/${encodeURIComponent(id)}/resend-email`, {
      method: 'POST',
      body: { type }
    });
  },

  retryOrderDte(id: string) {
    return apiFetch<{
      message: string;
      folio: number;
      environment: string;
      order: OrderDto;
    }>(`/orders/admin/${encodeURIComponent(id)}/dte/retry`, {
      method: 'POST',
      body: {}
    });
  }
};
