import { apiFetch } from './client';
import type {
  AddAddressRequest,
  AddressDto,
  AuthUserDto,
  CouponDto,
  OnboardingRequest,
  UpdateProfileRequest,
  UserProfileResponse
} from '@/types/api';

export const usersApi = {
  getProfile() {
    return apiFetch<UserProfileResponse>('/users/profile', { cache: 'no-store' });
  },

  completeOnboarding(body: OnboardingRequest) {
    return apiFetch<{ message: string; user: AuthUserDto; address: AddressDto }>('/users/onboarding', {
      method: 'POST',
      body
    });
  },

  updateProfile(body: UpdateProfileRequest) {
    return apiFetch<{ message: string; user: AuthUserDto }>('/users/profile', {
      method: 'PUT',
      body
    });
  },

  addAddress(body: AddAddressRequest) {
    return apiFetch<{ message: string; address: AddressDto }>('/users/addresses', {
      method: 'POST',
      body
    });
  },

  setDefaultAddress(id: string) {
    return apiFetch<{ message: string; address: AddressDto }>(
      `/users/addresses/${encodeURIComponent(id)}/default`,
      {
        method: 'PATCH',
        body: {}
      }
    );
  },

  deleteAddress(id: string) {
    return apiFetch<{ message: string }>(`/users/addresses/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  redeemCoupon(code: string) {
    return apiFetch<{ message: string; coupon: CouponDto }>('/users/coupons/redeem', {
      method: 'POST',
      body: { code }
    });
  },

  updateMarketingConsent(marketingOptIn: boolean) {
    return apiFetch<{
      message: string;
      marketingOptIn: boolean;
      marketingOptInAt: string | null;
      marketingOptOutAt: string | null;
      privacyConsentVersion: string;
    }>('/users/privacy/marketing', {
      method: 'PATCH',
      body: { marketingOptIn }
    });
  },

  getPrivacyExportUrl() {
    const base = (process.env.NEXT_PUBLIC_API_BASE_URL || '/api').replace(/\/$/, '');
    return `${base}/users/privacy/export`;
  },

  deleteAccount(confirmPhrase: string) {
    return apiFetch<{ message: string }>('/users/privacy/delete-account', {
      method: 'POST',
      body: { confirmPhrase }
    });
  }
};
