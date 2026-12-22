import { apiFetch, apiUpload, buildQueryString } from './client';
import type {
  BranchDto,
  CouponDto,
  DeliveryQuoteDto,
  DiscountType,
  FaqDto,
  MapsConfigDto,
  PolicyDto,
  StoreBootstrapPayload,
  StoreStatusDto,
  StoreStatusFullResponse,
  UpdateStoreSettingsRequest,
  UploadedMediaPayload
} from '@/types/api';

export const storeApi = {
  getBootstrap(headers?: Record<string, string>) {
    return apiFetch<StoreBootstrapPayload>('/store/bootstrap', { headers, cache: 'no-store' });
  },

  getStoreStatus() {
    return apiFetch<StoreStatusFullResponse>('/store/status', { cache: 'no-store' });
  },

  getMapsConfig() {
    return apiFetch<MapsConfigDto>('/store/maps-config');
  },

  getDeliveryQuote(body: {
    branchId?: string | null;
    lat?: number | null;
    lng?: number | null;
    destinationLat?: number | null;
    destinationLng?: number | null;
  }) {
    return apiFetch<DeliveryQuoteDto>('/store/delivery-quote', {
      method: 'POST',
      body
    });
  },

  getBranches() {
    return apiFetch<{ branches: BranchDto[] }>('/store/branches');
  },

  getFaqs(includeInactive = false) {
    return apiFetch<{ faqs: FaqDto[] }>(`/store/faqs${buildQueryString({ includeInactive })}`);
  },

  getPolicies(includeInactive = false) {
    return apiFetch<{ policies: PolicyDto[] }>(`/store/policies${buildQueryString({ includeInactive })}`);
  },

  validateCoupon(body: { code: string; subtotal?: number }) {
    return apiFetch<{ valid: boolean; coupon: CouponDto }>('/store/coupons/validate', {
      method: 'POST',
      body
    });
  },

  updateStoreSettings(body: UpdateStoreSettingsRequest) {
    return apiFetch<{
      message: string;
      settings?: unknown;
      branch?: BranchDto;
      status: StoreStatusDto;
    }>('/store/settings', {
      method: 'PUT',
      body
    });
  },

  uploadBrandingMedia(file: File, assetType: 'logo' | 'favicon') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('assetType', assetType);
    return apiUpload<{
      message: string;
      media: UploadedMediaPayload;
      assetType?: 'logo' | 'favicon';
    }>('/store/branding/upload', formData);
  },

  createBranch(body: Partial<BranchDto>) {
    return apiFetch<{ message: string; branch: BranchDto }>('/store/branches', {
      method: 'POST',
      body
    });
  },

  updateBranch(id: string, body: Partial<BranchDto>) {
    return apiFetch<{ message: string; branch: BranchDto }>(`/store/branches/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body
    });
  },

  updateBranchDeliveryConfig(
    id: string,
    body: {
      deliveryBaseFee?: number;
      deliveryBaseRadiusKm?: number;
      deliveryExtraPerKm?: number;
      deliveryMaxRadiusKm?: number;
      weatherSurchargeActive?: boolean;
      weatherSurchargeAmount?: number;
    }
  ) {
    return apiFetch<{ message: string; branch: BranchDto }>(
      `/store/branches/${encodeURIComponent(id)}/delivery-config`,
      {
        method: 'PATCH',
        body
      }
    );
  },

  deleteBranch(id: string) {
    return apiFetch<{ message: string }>(`/store/branches/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  getCoupons() {
    return apiFetch<{ coupons: CouponDto[] }>('/store/coupons');
  },

  createCoupon(body: {
    code: string;
    description?: string;
    discountType?: DiscountType;
    discountValue: number;
    minOrderAmount?: number | null;
    maxUses?: number | null;
    expiresAt?: string | null;
  }) {
    return apiFetch<{ message: string; coupon: CouponDto }>('/store/coupons', {
      method: 'POST',
      body
    });
  },

  deleteCoupon(id: string) {
    return apiFetch<{ message: string }>(`/store/coupons/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  saveFaqs(faqs: FaqDto[]) {
    return apiFetch<{ message: string; faqs: FaqDto[] }>('/store/faqs', {
      method: 'PUT',
      body: { faqs }
    });
  },

  savePolicies(policies: PolicyDto[]) {
    return apiFetch<{ message: string; policies: PolicyDto[] }>('/store/policies', {
      method: 'PUT',
      body: { policies }
    });
  }
};
