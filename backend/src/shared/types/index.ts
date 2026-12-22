export type CanonicalRole =
  'PLATFORM_ADMIN' | 'TENANT_ADMIN' | 'BRANCH_ADMIN' | 'STAFF' | 'KDS_OPERATOR' | 'CLIENT';

export type LegacyRoleAlias = 'SUPER_ADMIN' | 'ADMIN';
export type UserRole = CanonicalRole | LegacyRoleAlias;

export type TenantStatus = 'ACTIVE' | 'TRIAL' | 'SUSPENDED';

export type OrderStatus = 'RECEIVED' | 'COOKING' | 'READY' | 'ON_WAY' | 'DELIVERED' | 'CANCELLED';

export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED';

export type DeliveryType = 'PICKUP' | 'DELIVERY';

export interface ResolvedTenant {
  id: string;
  slug: string;
  name: string;
  legalName: string | null;
  rut: string | null;
  status: TenantStatus;
  planCode: string;
  timezone: string;
  currency: string;
  resolvedDomain?: string;
}

export interface AuthUser {
  id: string;
  tenantId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: CanonicalRole;
  branchId: string | null;
  tokenVersion: number;
  mustChangePassword?: boolean;
  createdAt?: string | Date;
}

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorPayload {
  error: string;
  code: string;
  details?: ApiErrorDetail[] | unknown;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore?: boolean;
}

export type ModifierSelectionType = 'SINGLE' | 'MULTIPLE';

export type SupportedLocale = 'es' | 'en' | 'pt' | 'ht';

export interface ModifierOptionDto {
  id: string;
  tenantId: string;
  groupId: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface ModifierGroupDto {
  id: string;
  tenantId: string;
  name: string;
  selectionType: ModifierSelectionType;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  options: ModifierOptionDto[];
  assignedProductsCount?: number;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface ProductModifierGroupDto {
  id: string;
  groupId: string;
  sortOrder: number;
  group: ModifierGroupDto;
}

export interface EnabledModulesConfig {
  delivery: boolean;
  pickup: boolean;
  mercadopago: boolean;
  transbank: boolean;
  cash: boolean;
  transfer: boolean;
  dteSii: boolean;
  loyalty: boolean;
  customBuilder: boolean;
  manualPos: boolean;
  kds: boolean;
  multiLang: boolean;
}

export interface EnabledPaymentMethodDto {
  code: 'MERCADOPAGO' | 'TRANSBANK' | 'EFECTIVO' | 'TRANSFERENCIA';
  label: string;
  type: 'ONLINE' | 'OFFLINE';
  mode?: IntegrationMode;
  configured?: boolean;
  publicKey?: string | null;
}

export type IntegrationProvider = 'MERCADOPAGO' | 'TRANSBANK' | 'GOOGLE_MAPS' | 'RESEND_SMTP' | 'DTE_SII';

export type IntegrationMode = 'SANDBOX' | 'PRODUCTION';

export type WebhookProvider = 'MERCADOPAGO' | 'TRANSBANK';

export type WebhookEventStatus = 'RECEIVED' | 'PROCESSED' | 'FAILED' | 'IGNORED';

export type DteProviderCode = 'openfactura' | 'simpleapi' | 'libredte';

export interface TenantIntegrationPublicDto {
  id: string;
  tenantId: string;
  branchId: string | null;
  provider: IntegrationProvider;
  mode: IntegrationMode;
  configPublicJson: Record<string, unknown>;
  hasSecrets: boolean;
  configuredSecretKeys: string[];
  isActive: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface WebhookEventPublicDto {
  id: string;
  tenantId: string;
  provider: WebhookProvider;
  externalEventId: string;
  eventType: string;
  payloadHash: string;
  status: WebhookEventStatus;
  processedAt: string | Date | null;
  errorMessage: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface StoreBootstrapPayload {
  tenant: ResolvedTenant;
  branding: {
    logoUrl: string | null;
    faviconUrl: string | null;
    colors: Record<string, string>;
    fontFamily: string;
  };
  storeStatus: Record<string, unknown>;
  branches: Array<Record<string, unknown>>;
  totalBranchesCount: number;
  pausedBranchesCount: number;
  paymentMethods: EnabledPaymentMethodDto[];
  googleMapsPublicKey: string | null;
  integrations: {
    googleMapsPublicKey: string | null;
    googleMapsEnabled: boolean;
    dteSiiEnabled: boolean;
    dteSiiConfigured: boolean;
    activeProviders: IntegrationProvider[];
  };
  i18n: {
    defaultLocale: SupportedLocale;
    supportedLocales: SupportedLocale[];
  };
  enabledModules: EnabledModulesConfig;
  generatedAt: string;
}

export interface UploadedMediaPayload {
  url: string;
  objectKey: string;
  provider: 'supabase' | 'r2';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  sha256: string;
}
