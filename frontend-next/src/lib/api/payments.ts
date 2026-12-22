import { apiFetch } from './client';
import type { ConfirmMpReturnResponse } from '@/types/api';

export const paymentsApi = {
  confirmMercadoPagoReturn(
    body: { orderId: string; paymentId?: string | number; mpOrderId?: string },
    guestToken?: string | null
  ) {
    return apiFetch<ConfirmMpReturnResponse>('/payments/mp/confirm-return', {
      method: 'POST',
      body,
      guestToken
    });
  }
};
