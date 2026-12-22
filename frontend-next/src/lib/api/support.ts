import { apiFetch, buildQueryString } from './client';
import type { SupportTicketDto, SupportTicketsResponse } from '@/types/api';

export const supportApi = {
  createSupportTicket(body: {
    reason: string;
    branchId?: string | null;
    firstName: string;
    lastName?: string;
    phone: string;
    email: string;
    orderOrigin?: string;
    message: string;
    turnstileToken?: string;
  }) {
    return apiFetch<{ message: string; ticket: SupportTicketDto }>('/support', {
      method: 'POST',
      body
    });
  },

  getSupportTickets(
    params: {
      branchId?: string;
      page?: number;
      limit?: number;
      reason?: string;
      origin?: string;
      q?: string;
    } = {}
  ) {
    return apiFetch<SupportTicketsResponse>(`/support${buildQueryString(params)}`, {
      cache: 'no-store'
    });
  }
};
