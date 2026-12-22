// ==================== Enums & Core Unions ====================

export type CanonicalRole =
  'PLATFORM_ADMIN' | 'TENANT_ADMIN' | 'BRANCH_ADMIN' | 'STAFF' | 'KDS_OPERATOR' | 'CLIENT';

export type LegacyRoleAlias = 'SUPER_ADMIN' | 'ADMIN';
export type AdminRole = Exclude<CanonicalRole, 'CLIENT'>;
export type UserRole = CanonicalRole | LegacyRoleAlias;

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
export type DteProviderCode = 'openfactura' | 'simpleapi' | 'libredte';

// ==================== Errors & Pagination ====================

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorPayload {
  error: string;
  code?: string;
  details?: ApiErrorDetail[] | unknown;
  requiresCaptcha?: boolean;
  lockedUntil?: string;
  retryAfterSeconds?: number;
  deliveryQuote?: DeliveryQuoteDto;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore?: boolean;
}

// ==================== Tenant & Store Bootstrap ====================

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

export interface StoreStatusFullResponse extends StoreStatusDto {
  branches: BranchDto[];
  faqs: FaqDto[];
  policies: PolicyDto[];
}

export interface MapsConfigDto {
  enabled: boolean;
  publicKey: string | null;
  country: string;
}

export interface DeliveryQuoteDto {
  deliverable: boolean;
  hasCoordinates: boolean;
  code?: string;
  branchId: string | null;
  branchCommune: string;
  distanceKm: number | null;
  durationMinutes: number | null;
  baseRadiusKm: number;
  maxRadiusKm: number;
  baseFee: number;
  extraPerKm: number;
  extraKm: number;
  extraFee: number;
  weatherSurchargeActive: boolean;
  weatherSurcharge: number;
  fee: number | null;
  source: 'GOOGLE_ROUTES_API' | 'HAVERSINE_FALLBACK' | 'BASE_DEFAULT' | 'COORDINATES_REQUIRED' | string;
  message: string;
}

// ==================== FAQs, Policies & Coupons ====================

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

// ==================== Catalog & Modifiers ====================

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
  createdAt?: string;
  updatedAt?: string;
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

export interface PublicCatalogResponse {
  categories: CategoryDto[];
  products: ProductDto[];
  featuredSlides: ProductDto[];
  branchId: string | null;
  customBuilderEnabled: boolean;
  catalogOptions: CatalogOptionsDto | null;
}

export interface CatalogOptionsResponse {
  customBuilderEnabled: boolean;
  catalogOptions: CatalogOptionsDto | null;
  modifierGroups: ModifierGroupDto[];
}

export interface UploadedMediaPayload {
  url: string;
  objectKey: string;
  provider: 'supabase' | 'r2';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  sha256: string;
}

// ==================== Cart & RollBuilder / Modifiers ====================

export interface SelectedModifierSelection {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  priceDelta: number;
}

/** Formato agrupado persistido por M5.1 (orderCalculation.service.ts). */
export interface VerifiedModifierGroupSelection {
  groupId: string;
  groupName: string;
  options: Array<{ id: string; name: string; priceDelta: number }>;
}

export type StoredModifierEntry = SelectedModifierSelection | VerifiedModifierGroupSelection;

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

// ==================== Auth & Users ====================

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
  mustChangePassword?: boolean;
  createdAt?: string;
}

export interface AuthMeResponse {
  authenticated: boolean;
  googleOAuthConfigured: boolean;
  needsOnboarding?: boolean;
  user: AuthUserDto | null;
}

export interface CaptchaConfigResponse {
  enabled: boolean;
  siteKey: string;
}

export interface UserProfileResponse {
  user: AuthUserDto;
  addresses: AddressDto[];
  coupons: CouponDto[];
  needsOnboarding: boolean;
}

// ==================== Orders & Payments ====================

export interface OrderAddressSnapshot {
  label?: string;
  streetAndNumber?: string;
  apartmentOrFloor?: string;
  deliveryNotes?: string;
  commune?: string;
  lat?: number | null;
  lng?: number | null;
  deliveryDistanceKm?: number | null;
  deliveryDurationMinutes?: number | null;
  deliveryWeatherSurcharge?: number;
  deliveryQuoteSource?: string | null;
  branchCommune?: string;
  branchName?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerDocument?: string;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
  policiesAccepted?: boolean;
  policiesAcceptedAt?: string;
  policiesAcceptedVersion?: string;
  [key: string]: unknown;
}

export interface OrderItemCustomizationsJson {
  rollBreakdown?: RollBreakdownEntry[];
  includedExtras?: IncludedExtraEntry[];
  selectedFillings?: SelectedOptionRef[];
  selectedAddons?: SelectedOptionRef[];
  selectedModifiers?: StoredModifierEntry[];
  notes?: string;
}

export interface OrderItemDto {
  id: string;
  orderId?: string;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  customizationsJson: OrderItemCustomizationsJson | null;
}

export interface DteBillingInfo {
  rut: string;
  razonSocial: string;
  giro: string;
  direccion: string;
  comuna: string;
  contacto?: string;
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
  addressSnapshotJson: OrderAddressSnapshot | null;
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  couponCode: string | null;
  paymentMethod: PaymentMethodCode | ManualPaymentMethodCode | string;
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
  dtePdfStorageKey?: string | null;
  dteXmlStorageKey?: string | null;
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
}

export interface CheckoutResponse {
  message: string;
  orderId: string;
  orderNumber: number;
  guestToken: string;
  mpOrderId: string | null;
  branchId: string;
  subtotal: number;
  discountTotal: number;
  deliveryFee: number;
  totalAmount: number;
  paymentMethod: 'MERCADOPAGO' | 'TRANSBANK';
  isSimulated: boolean;
  redirectUrl: string;
}

export interface MyOrdersResponse {
  activeOrder: OrderDto | null;
  orders?: OrderDto[];
  pagination?: PaginationMeta;
}

export interface RepeatOrderResponse {
  message: string;
  cartItems: CartItem[];
  unavailableItems: string[];
}

export interface ConfirmMpReturnResponse {
  confirmed: boolean;
  alreadyPaid?: boolean;
  mpOrderId?: string | null;
  mpStatus?: string | null;
  statusDetail?: string | null;
  order?: OrderDto | null;
}

// ==================== Support, Loyalty, Admin, Analytics & Integrations ====================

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

export interface SupportTicketsResponse {
  enforcedBranchId: string | null;
  selectedBranchId: string;
  tickets: SupportTicketDto[];
  pagination: PaginationMeta;
}

export interface LoyaltyBirthdayCandidateDto {
  userId: string;
  fullName: string;
  firstName: string;
  email: string;
  phone: string;
  birthDateIso: string;
  birthdayLabel: string;
  isBirthdayToday: boolean;
  daysUntilBirthday: number;
  marketingOptIn: boolean;
  marketingOptInAt: string | null;
  paidOrdersCount: number;
  totalSpentCLP: number;
  lastOrderAt: string | null;
  preferredBranchId: string | null;
  preferredBranchCommune: string;
  alreadyGrantedThisYear: boolean;
  thisYearGrant: {
    id: string;
    couponCode: string;
    discountType: DiscountType;
    discountValue: number;
    createdAt: string;
  } | null;
}

export interface LoyaltyFrequentCustomerDto {
  userId: string;
  fullName: string;
  firstName: string;
  email: string;
  phone: string;
  marketingOptIn: boolean;
  ordersCount: number;
  totalSpentCLP: number;
  avgTicketCLP: number;
  lastOrderAt: string | null;
  preferredBranchId: string | null;
  preferredBranchCommune: string;
  recentGrantsCount: number;
  lastGrantAt: string | null;
  grantedThisMonth: boolean;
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

export interface LoyaltyOverviewDto {
  todaySantiago: string;
  period: '30d' | '90d' | 'all';
  branchScope: string;
  summary: {
    totalActiveClients: number;
    totalClientsWithOptIn: number;
    totalClientsWithoutOptIn: number;
    optInRatePercent: number;
    birthdaysInWindowCount: number;
    birthdaysEligibleWithOptIn: number;
    birthdaysAlreadyGrantedThisYear: number;
    frequentCandidatesCount: number;
    grantsThisMonth: number;
  };
  birthdays: LoyaltyBirthdayCandidateDto[];
  frequentCustomers: LoyaltyFrequentCustomerDto[];
  recentGrants: LoyaltyGrantDto[];
}

export interface AdminKanbanResponse {
  enforcedBranchId: string | null;
  selectedBranchId: string;
  kpis: {
    totalSalesCLP: number;
    activeOrdersCount: number;
    averageTicketCLP: number;
    totalOrdersCount: number;
  };
  branchRanking: Array<{
    branchId: string;
    name: string;
    commune: string;
    isOpen: boolean;
    ordersCount: number;
    revenueCLP: number;
  }>;
  orders: OrderDto[];
  /** Ventana de fechas aplicada a los pedidos entregados (ISO UTC). */
  window?: { from: string; to: string };
  /** Paginación de los pedidos entregados dentro de la ventana (los activos van siempre completos en la página 1). */
  pagination?: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean };
}

export interface OrderHistoryRowDto {
  id: string;
  orderNumber: number;
  branchId: string | null;
  createdAt: string;
  channel: OrderChannel;
  registeredBy: string | null;
  registeredByName: string | null;
  registeredByRut: string | null;
  branchCommune: string;
  branchName: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  streetAndNumber: string;
  apartmentOrFloor: string;
  deliveryNotes: string;
  deliveryType: DeliveryType;
  deliveryFee: number;
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  couponCode: string | null;
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  externalReference: string | null;
  customerNotes: string;
  paidAt: string | null;
  readyAt: string | null;
  deliveredAt: string | null;
  items: OrderItemDto[];
}

export interface OrderHistoryResponse {
  orders: OrderHistoryRowDto[];
  pagination: PaginationMeta;
  enforcedBranchId: string | null;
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

export interface AnalyticsHistoryDto {
  enforcedBranchId: string | null;
  selectedBranchId: string;
  kpis: {
    grossRevenueCLP: number;
    discountTotalCLP: number;
    deliveryRevenueCLP: number;
    averageTicketCLP: number;
    completedOrdersCount: number;
    cancelledOrdersCount: number;
    avgPrepMinutes: number;
  };
  revenueByBranch: Array<{
    branchId: string;
    branchName: string;
    commune: string;
    revenueCLP: number;
    ordersCount: number;
  }>;
  dailySeries: {
    labels: string[];
    totalSeries: number[];
    byBranchSeries: Record<string, number[]>;
  };
  hourlyDistribution: {
    labels: string[];
    counts: number[];
  };
  deliverySplit: {
    deliveryCount: number;
    pickupCount: number;
  };
  paymentSplit: {
    mercadopagoCount: number;
    transbankCount: number;
  };
  revenueByChannel: Array<{ channel: string; revenueCLP: number; ordersCount: number }>;
  revenueByPaymentMethod: Array<{ paymentMethod: string; revenueCLP: number; ordersCount: number }>;
  topProducts: Array<{ productName: string; quantitySold: number; revenueCLP: number }>;
  exportRows: Array<{
    orderNumber: number;
    date: string;
    branch: string;
    customer: string;
    phone: string;
    deliveryType: DeliveryType;
    paymentMethod: string;
    paymentStatus: PaymentStatus;
    orderStatus: OrderStatus;
    subtotal: number;
    discountTotal: number;
    deliveryFee: number;
    totalAmount: number;
  }>;
  exportRowsLimit: number;
  auditLogs: AuditLogDto[];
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

export interface EmailDiagnosticsDto {
  checkedAt: string;
  provider: {
    mode?: string;
    emailFrom?: string;
    emailDomain?: string;
    webhookConfigured?: boolean;
    turnstileConfigured?: boolean;
    [key: string]: unknown;
  };
  domain: string;
  checks: {
    spf: { status: 'ok' | 'missing'; records: string[]; errorCode: string | null };
    dkim: { status: 'ok' | 'missing'; records: string[] };
    dmarc: { status: 'ok' | 'warning' | 'missing'; policy: string | null; records: string[] };
    webhookSecret: { status: 'ok' | 'warning' };
    turnstile: { status: 'ok' | 'warning' };
  };
  recommendedRecords: Array<{ purpose: string; type: string; host: string; value: string; notes: string }>;
  warnings: string[];
}

// ==================== Request Payloads (Mutations) ====================

export interface RegisterRequest {
  firstName: string;
  lastName?: string;
  email: string;
  password: string;
  turnstileToken?: string;
  marketingOptIn?: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
  turnstileToken?: string;
}

export interface AdminLoginRequest {
  email: string;
  password: string;
  turnstileToken: string;
}

export interface ForgotPasswordRequest {
  email: string;
  turnstileToken: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface OnboardingRequest {
  firstName: string;
  lastName?: string | null;
  phone: string;
  rut?: string | null;
  streetAndNumber: string;
  apartmentOrFloor?: string | null;
  label?: string;
  deliveryNotes?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface UpdateProfileRequest {
  firstName: string;
  lastName?: string | null;
  phone: string;
  rut?: string | null;
  gender?: string | null;
  birthDate?: string | null;
  marketingOptIn?: boolean;
}

export interface AddAddressRequest {
  label?: string;
  streetAndNumber: string;
  apartmentOrFloor?: string | null;
  deliveryNotes?: string | null;
  lat?: number | null;
  lng?: number | null;
  isDefault?: boolean;
}

export interface CheckoutRequest {
  items: CartItem[];
  deliveryType: DeliveryType;
  branchId: string | null;
  address: {
    label?: string;
    streetAndNumber?: string;
    apartmentOrFloor?: string;
    deliveryNotes?: string;
    commune?: string;
    lat?: number | null;
    lng?: number | null;
    customerName?: string;
    customerPhone?: string;
    customerEmail?: string;
    customerDocument?: string;
  };
  customerNotes?: string | null;
  couponCode?: string | null;
  paymentMethod: 'MERCADOPAGO' | 'TRANSBANK';
  dteType: DteDocumentType;
  billing?: DteBillingInfo | null;
  acceptedTerms: true;
  acceptedPrivacy: true;
  acceptedPolicies?: boolean;
}

export interface UpdateOrderStatusRequest {
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  version?: number | null;
}

export interface ManualOrderRequest {
  branchId?: string | null;
  items: CartItem[];
  channel?: 'PRESENCIAL' | 'WHATSAPP' | 'INSTAGRAM' | 'TELEFONO' | 'LOCAL';
  paymentMethod?: ManualPaymentMethodCode;
  deliveryType?: DeliveryType;
  deliveryFee?: number | null;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  streetAndNumber?: string;
  apartmentOrFloor?: string;
  deliveryNotes?: string;
  notes?: string;
  soldAt?: string | null;
  registeredByName?: string;
  registeredByRut?: string;
  sendToKitchen?: boolean;
}

export interface UpdateStoreSettingsRequest {
  branchId?: string | null;
  isManuallyPaused?: boolean;
  isOpen?: boolean;
  openTime?: string;
  closeTime?: string;
  deliveryFixedPrice?: number;
  weatherSurchargeActive?: boolean;
  weatherSurchargeAmount?: number;
  junaebAcceptedText?: string;
  logoUrl?: string | null;
  faviconUrl?: string | null;
  colorsJson?: Record<string, string>;
  fontFamily?: string;
  enabledModulesJson?: Partial<EnabledModules> & {
    defaultLocale?: SupportedLocale;
    supportedLocales?: SupportedLocale[];
  };
}

export interface UpsertIntegrationRequest {
  branchId?: string | null;
  mode?: IntegrationMode;
  isActive?: boolean;
  configPublicJson?: Record<string, unknown>;
  secrets?: Record<string, string | null>;
}
