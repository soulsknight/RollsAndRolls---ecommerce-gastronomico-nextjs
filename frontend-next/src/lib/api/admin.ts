import { apiFetch, buildQueryString } from './client';
import type {
  AdminRole,
  AnalyticsHistoryDto,
  AuthUserDto,
  ChangePasswordRequest,
  CouponDto,
  DiscountType,
  EmailDiagnosticsDto,
  LoyaltyGrantDto,
  LoyaltyGrantType,
  LoyaltyOverviewDto,
  ManualOrderRequest,
  OrderDto,
  OrderHistoryResponse
} from '@/types/api';

export const adminApi = {
  getAnalyticsHistory(params: { from?: string; to?: string; branchId?: string } = {}) {
    return apiFetch<AnalyticsHistoryDto>(`/admin/analytics/history${buildQueryString(params)}`, {
      cache: 'no-store'
    });
  },

  getOrderHistory(
    params: {
      branchId?: string;
      status?: string;
      deliveryType?: string;
      dateFrom?: string;
      dateTo?: string;
      q?: string;
      page?: number;
      limit?: number;
    } = {}
  ) {
    return apiFetch<OrderHistoryResponse>(`/admin/orders/history${buildQueryString(params)}`, {
      cache: 'no-store'
    });
  },

  registerOrderIncident(orderId: string, note: string) {
    return apiFetch<{ message: string; orderNumber: number }>(
      `/admin/orders/${encodeURIComponent(orderId)}/incident`,
      {
        method: 'POST',
        body: { note }
      }
    );
  },

  createManualOrder(body: ManualOrderRequest) {
    return apiFetch<{
      message: string;
      emailSent?: boolean;
      emailSimulated?: boolean;
      emailMode?: string;
      emailError?: string | null;
      order: OrderDto;
    }>('/admin/orders/manual', {
      method: 'POST',
      body
    });
  },

  updateManualOrder(id: string, body: Partial<ManualOrderRequest>) {
    return apiFetch<{ message: string; order: OrderDto }>(`/admin/orders/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body
    });
  },

  changeAdminPassword(body: ChangePasswordRequest) {
    return apiFetch<{ message: string; sessionRevoked: boolean }>('/admin/change-password', {
      method: 'POST',
      body
    });
  },

  getLoyaltyOverview(
    params: { branchId?: string; period?: '30d' | '90d' | 'all'; birthdayWindowDays?: number } = {}
  ) {
    return apiFetch<LoyaltyOverviewDto>(`/admin/loyalty/overview${buildQueryString(params)}`, {
      cache: 'no-store'
    });
  },

  approveLoyaltyGrant(body: {
    userId: string;
    grantType: LoyaltyGrantType;
    discountType?: DiscountType;
    discountValue?: number;
    expiresInDays?: number;
    adminNote?: string;
    sendEmail?: boolean;
    branchId?: string | null;
  }) {
    return apiFetch<{
      message: string;
      grant: LoyaltyGrantDto;
      coupon: CouponDto;
      emailSent: boolean;
      emailSimulated: boolean;
      emailMode: string;
      emailError: string | null;
      whatsappUrl: string | null;
    }>('/admin/loyalty/grant', {
      method: 'POST',
      body
    });
  },

  listInternalUsers() {
    return apiFetch<{ users: AuthUserDto[] }>('/admin/users', { cache: 'no-store' });
  },

  createInternalUser(body: {
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
    role?: AdminRole;
    branchId?: string | null;
  }) {
    return apiFetch<{ message: string; user: AuthUserDto }>('/admin/users', {
      method: 'POST',
      body
    });
  },

  resetInternalUserPassword(id: string, newPassword: string) {
    return apiFetch<{ message: string }>(`/admin/users/${encodeURIComponent(id)}/reset-password`, {
      method: 'PATCH',
      body: { newPassword }
    });
  },

  toggleInternalUserActive(id: string, isActive?: boolean) {
    return apiFetch<{ message: string; user: AuthUserDto }>(
      `/admin/users/${encodeURIComponent(id)}/toggle-active`,
      {
        method: 'PATCH',
        body: isActive !== undefined ? { isActive } : {}
      }
    );
  },

  getEmailDiagnostics() {
    return apiFetch<EmailDiagnosticsDto>('/admin/email/diagnostics', { cache: 'no-store' });
  },

  sendTestEmail() {
    return apiFetch<{
      message: string;
      emailSent: boolean;
      emailSimulated: boolean;
      emailMode: string;
      emailError: string | null;
    }>('/admin/email/test', {
      method: 'POST',
      body: {}
    });
  }
};
