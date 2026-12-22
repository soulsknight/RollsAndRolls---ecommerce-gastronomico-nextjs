import { apiFetch, buildQueryString } from './client';
import type {
  IntegrationProvider,
  TenantIntegrationDto,
  UpsertIntegrationRequest,
  WebhookEventDto,
  WebhookEventStatus,
  WebhookProvider
} from '@/types/api';

export const integrationsApi = {
  listIntegrations(params: { provider?: IntegrationProvider; branchId?: string } = {}) {
    return apiFetch<{ integrations: TenantIntegrationDto[] }>(
      `/admin/integrations${buildQueryString(params)}`,
      { cache: 'no-store' }
    );
  },

  getIntegrationByProvider(provider: IntegrationProvider, branchId?: string | null) {
    return apiFetch<{ integration: TenantIntegrationDto }>(
      `/admin/integrations/${encodeURIComponent(provider)}${buildQueryString({ branchId })}`,
      { cache: 'no-store' }
    );
  },

  upsertIntegration(provider: IntegrationProvider, body: UpsertIntegrationRequest) {
    return apiFetch<{ message: string; integration: TenantIntegrationDto }>(
      `/admin/integrations/${encodeURIComponent(provider)}`,
      {
        method: 'PUT',
        body
      }
    );
  },

  deleteIntegration(id: string) {
    return apiFetch<{ message: string }>(`/admin/integrations/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  listWebhookEvents(
    params: { provider?: WebhookProvider; status?: WebhookEventStatus; limit?: number } = {}
  ) {
    return apiFetch<{ events: WebhookEventDto[] }>(`/admin/webhooks${buildQueryString(params)}`, {
      cache: 'no-store'
    });
  }
};
