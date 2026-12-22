export type LegacyRoleAlias = 'SUPER_ADMIN' | 'ADMIN';

export type CanonicalRole =
  | 'PLATFORM_ADMIN'
  | 'TENANT_ADMIN'
  | 'BRANCH_ADMIN'
  | 'STAFF'
  | 'KDS_OPERATOR'
  | 'CLIENT';

export type AdminRole = Exclude<CanonicalRole, 'CLIENT'>;
export type TenantStatus = 'ACTIVE' | 'TRIAL' | 'SUSPENDED';
export type OrderStatus = 'RECEIVED' | 'COOKING' | 'READY' | 'ON_WAY' | 'DELIVERED' | 'CANCELLED';
export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED';
export type DeliveryType = 'PICKUP' | 'DELIVERY';
export type PaymentMethodCode = 'MERCADOPAGO' | 'TRANSBANK' | 'EFECTIVO' | 'TRANSFERENCIA';
export type ManualPaymentMethodCode = 'EFECTIVO' | 'DEBITO' | 'CREDITO' | 'TRANSFERENCIA' | 'MERCADOPAGO';
export type OrderChannel = 'WEB' | 'PRESENCIAL' | 'WHATSAPP' | 'INSTAGRAM' | 'TELEFONO' | 'IN_STORE';
export type DiscountType = 'PERCENT' | 'FIXED';
export type DteDocumentType = 'BOLETA' | 'FACTURA';
export type DteStatus = 'PENDING' | 'ISSUED' | 'FAILED' | 'SKIPPED';
export type LoyaltyGrantType = 'BIRTHDAY' | 'FREQUENT_CUSTOMER';
export type ModifierSelectionType = 'SINGLE' | 'MULTIPLE';
export type SupportedLocale = 'es' | 'en' | 'pt' | 'ht';
export type IntegrationProvider = 'MERCADOPAGO' | 'TRANSBANK' | 'GOOGLE_MAPS' | 'RESEND_SMTP' | 'DTE_SII';
export type IntegrationMode = 'SANDBOX' | 'PRODUCTION';
export type WebhookProvider = 'MERCADOPAGO' | 'TRANSBANK';
export type WebhookEventStatus = 'RECEIVED' | 'PROCESSED' | 'FAILED' | 'IGNORED';

export type FeatureId =
  | 'F1'
  | 'F2'
  | 'F3'
  | 'F4'
  | 'F5'
  | 'F6'
  | 'F7'
  | 'F8'
  | 'F9'
  | 'F10'
  | 'F11'
  | 'F12'
  | 'F13'
  | 'F14'
  | 'F15'
  | 'F16'
  | 'F17'
  | 'F18'
  | 'F19'
  | 'F20'
  | 'F21';

export type TierId = 'tier1' | 'tier2' | 'tier3' | 'tier4';
export type ViewportName = 'desktop' | 'mobile';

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

export interface TenantBranding {
  logoUrl: string | null;
  faviconUrl: string | null;
  colors: Record<string, string>;
  fontFamily: string;
}

export interface EnabledModules {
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
  code: PaymentMethodCode;
  label: string;
  type: 'ONLINE' | 'OFFLINE';
  mode?: IntegrationMode;
  configured?: boolean;
  publicKey?: string | null;
}

export interface BranchDto {
  id: string;
  name: string;
  address: string;
  commune: string;
  phone: string;
  whatsapp: string;
  scheduleText: string;
  weeklyAvailability: string;
  mapsUrl: string;
  lat: number | null;
  lng: number | null;
  deliveryBaseFee: number;
  deliveryBaseRadiusKm: number;
  deliveryExtraPerKm: number;
  deliveryMaxRadiusKm: number;
  isOpen: boolean;
  createdAt?: string;
}

export interface StoreStatusDto {
  isOpen: boolean;
  isManuallyPaused: boolean;
  withinSchedule: boolean;
  openTime: string;
  closeTime: string;
  timezone?: string;
  currentLocalTime?: string;
  currentSantiagoTime?: string;
  deliveryFixedPrice: number;
  weatherSurchargeActive: boolean;
  weatherSurchargeAmount: number;
  junaebAcceptedText: string;
  reason: string;
}

export interface FaqDto {
  id: string;
  category: string;
  question: string;
  answer: string;
  isActive: boolean;
  sortOrder: number;
}

export interface PolicyDto {
  id: string;
  slug: string;
  title: string;
  summary: string;
  content: string;
  isActive: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface StoreBootstrapPayload {
  tenant: ResolvedTenant;
  branding: TenantBranding;
  storeStatus: StoreStatusDto;
  branches: BranchDto[];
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
  enabledModules: EnabledModules;
  generatedAt: string;
}

export interface CouponDto {
  id: string;
  tenantId?: string;
  code: string;
  description: string | null;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: number | null;
  assignedUserId: string | null;
  maxUses: number | null;
  isActive: boolean;
  expiresAt: string | null;
  createdAt?: string;
  isUsed?: boolean;
  redeemedAt?: string;
  usageCount?: number;
}

export interface CategoryDto {
  id: string;
  tenantId?: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface ModifierOptionDto {
  id: string;
  tenantId: string;
  groupId: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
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
}

export interface ProductModifierGroupDto {
  id: string;
  groupId: string;
  sortOrder: number;
  group: ModifierGroupDto;
}

export interface CatalogOptionItemDto {
  id: string;
  name: string;
  price: number;
  modalCategory?: string;
  group?: string;
  shortName?: string;
}

export interface CatalogModalCategoryDto {
  id: string;
  name: string;
  kind: 'filling' | 'addon';
  sortOrder: number;
}

export interface CatalogOptionsDto {
  proteins: CatalogOptionItemDto[];
  wrappings: CatalogOptionItemDto[];
  addons: CatalogOptionItemDto[];
  modalCategories: CatalogModalCategoryDto[];
}

export interface RecipeRollGroupDto {
  id: string;
  label: string;
  shortLabel?: string;
  rollsCount: number;
  piecesPerRoll?: number;
  wrappingChoices?: CatalogOptionItemDto[];
  proteinChoices?: CatalogOptionItemDto[];
}

export interface RecipeExtraGroupDto {
  id: string;
  label: string;
  shortLabel?: string;
  required?: boolean;
  minSelections?: number;
  maxSelections?: number;
  choices: CatalogOptionItemDto[];
}

export interface RecipeConfigDto {
  mode: 'multi_roll' | 'single_roll' | 'combo_upgrade' | 'direct';
  totalPieces?: number;
  rollGroups?: RecipeRollGroupDto[];
  extraGroups?: RecipeExtraGroupDto[];
}

export interface ProductOptionsJson {
  discountBadge?: string | null;
  oldPrice?: number | null;
  fillings?: CatalogOptionItemDto[];
  addons?: CatalogOptionItemDto[];
  recipeConfig?: RecipeConfigDto;
  [key: string]: unknown;
}

export interface BranchProductDto {
  id: string;
  tenantId: string;
  branchId: string;
  productId: string;
  isAvailable: boolean;
  customPrice: number | null;
  isPaused: boolean;
}

export interface ProductDto {
  id: string;
  tenantId?: string;
  categoryId: string;
  category?: CategoryDto;
  name: string;
  description: string;
  price: number;
  basePrice?: number;
  imageUrl: string;
  isFeaturedSlide: boolean;
  isAvailable: boolean;
  globalAvailable?: boolean;
  allowIngredientSwap: boolean;
  optionsJson: ProductOptionsJson | null;
  branchProduct?: BranchProductDto | null;
  modifierGroups: ProductModifierGroupDto[];
  createdAt?: string;
}

export interface SelectedModifierSelection {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  priceDelta: number;
}

export interface RollBreakdownEntry {
  groupId: string;
  groupLabel: string;
  shortLabel: string;
  rollIndex: number;
  wrapping: string;
  protein: string;
}

export interface IncludedExtraEntry {
  groupId: string;
  groupLabel: string;
  id: string;
  name: string;
}

export interface SelectedOptionRef {
  id: string;
  name?: string;
  price?: number;
}

export interface CartItem {
  productId: string;
  quantity: number;
  selectedModifiers?: SelectedModifierSelection[];
  rollBreakdown?: RollBreakdownEntry[];
  includedExtras?: IncludedExtraEntry[];
  selectedFillings?: Array<SelectedOptionRef | string>;
  selectedAddons?: Array<SelectedOptionRef | string>;
  notes?: string;
}

export interface AddressDto {
  id: string;
  tenantId?: string;
  userId?: string;
  label: string;
  streetAndNumber: string;
  apartmentOrFloor: string | null;
  deliveryNotes: string | null;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
  createdAt?: string;
}

export interface AuthUserDto {
  id: string;
  tenantId?: string;
  email: string;
  emailVerified?: boolean;
  firstName: string;
  lastName: string;
  phone?: string;
  rut?: string;
  gender?: string;
  birthDate?: string | null;
  marketingOptIn?: boolean;
  marketingOptInAt?: string | null;
  marketingOptOutAt?: string | null;
  privacyConsentVersion?: string | null;
  role: CanonicalRole;
  branchId?: string | null;
  branchName?: string | null;
  branchCommune?: string | null;
  branch?: BranchDto | null;
  addresses?: AddressDto[];
  isActive?: boolean;
  createdAt?: string;
}

export interface DteBillingInfo {
  rut: string;
  razonSocial: string;
  giro: string;
  direccion: string;
  comuna: string;
  contacto?: string;
}

export interface OrderItemDto {
  id: string;
  orderId?: string;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  customizationsJson: {
    rollBreakdown?: RollBreakdownEntry[];
    includedExtras?: IncludedExtraEntry[];
    selectedFillings?: SelectedOptionRef[];
    selectedAddons?: SelectedOptionRef[];
    selectedModifiers?: SelectedModifierSelection[];
    notes?: string;
  } | null;
}

export interface OrderDto {
  id: string;
  tenantId?: string;
  orderNumber: number;
  userId: string | null;
  branchId: string | null;
  channel: OrderChannel;
  registeredBy?: string | null;
  registeredByName?: string | null;
  registeredByRut?: string | null;
  deliveryType: DeliveryType;
  deliveryFee: number;
  addressSnapshotJson: Record<string, unknown> | null;
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  couponCode: string | null;
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  externalReference: string | null;
  customerNotes: string | null;
  dteType: DteDocumentType;
  dteStatus: DteStatus;
  dteFolio: number | null;
  dteToken?: string | null;
  dteEnvironment: string | null;
  dteBillingJson: DteBillingInfo | null;
  dteProvider: string | null;
  dteIssuedAt: string | null;
  dteError: string | null;
  createdAt: string;
  paidAt: string | null;
  readyAt: string | null;
  deliveredAt: string | null;
  version: number;
  items: OrderItemDto[];
  branch?: BranchDto | null;
  user?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string | null;
  } | null;
  hasDtePdf?: boolean;
  hasDteXml?: boolean;
}

export interface SupportTicketDto {
  id: string;
  tenantId?: string;
  userId: string | null;
  reason: string;
  branchId: string | null;
  firstName: string;
  lastName: string | null;
  phone: string;
  email: string;
  orderOrigin: string;
  message: string;
  status: string;
  createdAt: string;
  branch?: BranchDto | null;
}

export interface LoyaltyGrantDto {
  id: string;
  userId: string;
  recipientName: string;
  recipientEmail: string;
  approvedByName: string;
  branchId: string | null;
  branchCommune: string;
  grantType: LoyaltyGrantType;
  periodKey: string;
  couponCode: string;
  discountType: DiscountType;
  discountValue: number;
  expiresAt: string | null;
  adminNote: string;
  emailSent: boolean;
  couponUsed: boolean;
  couponActive: boolean;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  branchId: string | null;
  action: string;
  details: string;
  userEmail: string;
  branchCommune: string;
  createdAt: string;
}

export interface TenantIntegrationDto {
  id: string;
  tenantId: string;
  branchId: string | null;
  provider: IntegrationProvider;
  mode: IntegrationMode;
  configPublicJson: Record<string, unknown>;
  hasSecrets: boolean;
  configuredSecretKeys: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEventDto {
  id: string;
  tenantId: string;
  provider: WebhookProvider;
  externalEventId: string;
  eventType: string;
  payloadHash: string;
  status: WebhookEventStatus;
  processedAt: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StubTestModes {
  captchaEnabled: boolean;
  turnstileSiteKey: string;
  mediaUploadUnavailable: boolean;
  forceNextKanbanConflict: boolean;
  dteRetryFail: boolean;
  simulateGoogleOAuthConfigured: boolean;
  failBootstrapWith500: boolean;
}

export interface RecordedRequest {
  method: string;
  path: string;
  host: string;
  tenantSlug: string | null;
  status: number;
  timestamp: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface StubController {
  baseUrl: string;
  reset: () => void;
  setModes: (modes: Partial<StubTestModes>) => void;
  getModes: () => StubTestModes;
  updateTenantModules: (tenantSlug: string, patch: Partial<EnabledModules>) => void;
  updateTenantBranding: (tenantSlug: string, patch: Partial<TenantBranding>) => void;
  updateStoreStatus: (tenantSlug: string, patch: Partial<StoreStatusDto>) => void;
  setGoogleMapsPublicKey: (tenantSlug: string, key: string | null) => void;
  getLastResetToken: (email: string) => string | null;
  getRequests: () => RecordedRequest[];
  clearRequests: () => void;
}

export interface BrowserSession {
  setViewport: (width: number, height: number, isMobile?: boolean) => Promise<void>;
  setExtraHeaders: (headers: Record<string, string>) => Promise<void>;
  setCookie: (cookie: {
    name: string;
    value: string;
    domain?: string;
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: 'Strict' | 'Lax' | 'None';
  }) => Promise<void>;
  clearCookies: () => Promise<void>;
  clearStorage: (origin?: string) => Promise<void>;
  resetEmulatedMedia: () => Promise<void>;
  navigate: (url: string, timeoutMs?: number) => Promise<void>;
  evaluate: <T>(expression: string) => Promise<T>;
  waitFor: (predicateExpression: string, timeoutMs?: number) => Promise<void>;
  click: (x: number, y: number) => Promise<void>;
  clickSelector: (selector: string) => Promise<void>;
  typeText: (text: string) => Promise<void>;
  pressKey: (key: string) => Promise<void>;
  getBoundingBox: (selector: string) => Promise<BoundingBox | null>;
  assertNoHorizontalOverflow: () => Promise<void>;
  allowHttpStatus: (urlSubstring: string, status: number) => void;
  clearTelemetry: () => void;
  getConsoleErrors: () => string[];
  getPageExceptions: () => string[];
  getLogErrors: () => string[];
  getHttpErrors: () => Array<{ url: string; status: number }>;
  assertZeroUnexpectedErrors: () => void;
}

export interface TestContext {
  baseUrl: string;
  apiUrl: string;
  cdp: BrowserSession;
  stub: StubController | null;
}

export interface RegisteredTest {
  id: string;
  tier: TierId;
  feature: FeatureId | 'CROSS' | 'JOURNEY';
  featuresCovered: FeatureId[];
  title: string;
  viewports: ViewportName[];
  run: (ctx: TestContext) => Promise<void>;
}

export interface TestRunResult {
  id: string;
  tier: TierId;
  feature: string;
  title: string;
  passed: boolean;
  durationMs: number;
  error?: string;
}
