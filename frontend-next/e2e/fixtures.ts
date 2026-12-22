import type {
  AddressDto,
  AuditLogDto,
  AuthUserDto,
  BranchDto,
  BranchProductDto,
  CatalogOptionsDto,
  CategoryDto,
  CouponDto,
  EnabledModules,
  FaqDto,
  LoyaltyGrantDto,
  ModifierGroupDto,
  OrderDto,
  PolicyDto,
  ProductDto,
  ResolvedTenant,
  StoreStatusDto,
  SupportTicketDto,
  TenantBranding,
  TenantIntegrationDto,
  WebhookEventDto
} from './types.ts';

export interface StoredUserRecord {
  user: AuthUserDto;
  password: string;
  tokenVersion: number;
  failedAttempts: number;
  lockedUntil: number | null;
  addresses: AddressDto[];
}

export interface TenantSeedData {
  tenant: ResolvedTenant;
  domains: string[];
  branding: TenantBranding;
  enabledModules: EnabledModules;
  storeStatus: StoreStatusDto;
  branches: BranchDto[];
  categories: CategoryDto[];
  modifierGroups: ModifierGroupDto[];
  catalogOptions: CatalogOptionsDto;
  products: ProductDto[];
  branchProducts: BranchProductDto[];
  coupons: CouponDto[];
  users: StoredUserRecord[];
  orders: OrderDto[];
  faqs: FaqDto[];
  policies: PolicyDto[];
  tickets: SupportTicketDto[];
  loyaltyGrants: LoyaltyGrantDto[];
  auditLogs: AuditLogDto[];
  integrations: TenantIntegrationDto[];
  webhookEvents: WebhookEventDto[];
  integrationSecrets: Record<string, Record<string, string>>;
  redeemedCouponsByUser: Record<string, string[]>;
  usedCouponsByUser: Record<string, string[]>;
}

export interface StubDatabaseState {
  tenants: Record<string, TenantSeedData>;
  nextOrderNumber: number;
}

const DEFAULT_MODULES: EnabledModules = {
  delivery: true,
  pickup: true,
  mercadopago: true,
  transbank: true,
  cash: true,
  transfer: true,
  dteSii: true,
  loyalty: true,
  customBuilder: true,
  manualPos: true,
  kds: true,
  multiLang: true
};

const BASE_CATALOG_OPTIONS: CatalogOptionsDto = {
  proteins: [
    { id: 'prot-salmon', name: 'Salmón Fresco', price: 0, modalCategory: 'fillings' },
    { id: 'prot-pollo', name: 'Pollo Teriyaki', price: 0, modalCategory: 'fillings' },
    { id: 'prot-camaron', name: 'Camarón Furai', price: 0, modalCategory: 'fillings' },
    { id: 'prot-kanikama', name: 'Kanikama', price: 0, modalCategory: 'fillings' }
  ],
  wrappings: [
    { id: 'wrap-panko', name: 'Panko', price: 0 },
    { id: 'wrap-palta', name: 'Palta', price: 0 },
    { id: 'wrap-sesamo', name: 'Sésamo', price: 0 },
    { id: 'wrap-nori', name: 'Nori', price: 0 }
  ],
  addons: [
    { id: 'addon-soya', name: 'Salsa Soya Extra', price: 500, modalCategory: 'addons' },
    { id: 'addon-teriyaki', name: 'Salsa Teriyaki Extra', price: 600, modalCategory: 'addons' },
    { id: 'addon-bebida', name: 'Bebida Lata 350ml', price: 1500, modalCategory: 'addons' }
  ],
  modalCategories: [
    { id: 'fillings', name: 'Rellenos e Ingredientes', kind: 'filling', sortOrder: 1 },
    { id: 'addons', name: 'Extras Sugeridos', kind: 'addon', sortOrder: 2 }
  ]
};

function isoDaysAgo(daysAgo: number): string {
  const date = new Date(Date.now() - daysAgo * 86400_000);
  return date.toISOString();
}

function isoTodayWithBirthMonthDay(): string {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `1992-${month}-${day}`;
}

export function createSeedState(): StubDatabaseState {
  const nowIso = new Date().toISOString();
  const todayBirthIso = isoTodayWithBirthMonthDay();

  const sushiBranches: BranchDto[] = [
    {
      id: 'branch-rancagua',
      name: '1010 Sushi Rancagua Centro',
      address: 'Av. Bernardo O’Higgins 450',
      commune: 'Rancagua',
      phone: '+56911112222',
      whatsapp: '+56911112222',
      scheduleText: 'Lun a Dom 12:00 - 23:00',
      weeklyAvailability: 'Lunes a Domingo 12:00 a 23:00 hrs',
      mapsUrl: 'https://maps.google.com/?q=-34.1704,-70.7407',
      lat: -34.1704,
      lng: -70.7407,
      deliveryBaseFee: 1500,
      deliveryBaseRadiusKm: 3.0,
      deliveryExtraPerKm: 400,
      deliveryMaxRadiusKm: 12.0,
      isOpen: true,
      createdAt: isoDaysAgo(90)
    },
    {
      id: 'branch-san-fernando',
      name: '1010 Sushi San Fernando',
      address: 'Av. Manuel Rodríguez 780',
      commune: 'San Fernando',
      phone: '+56933334444',
      whatsapp: '+56933334444',
      scheduleText: 'Lun a Dom 12:00 - 23:00',
      weeklyAvailability: 'Lunes a Domingo 12:00 a 23:00 hrs',
      mapsUrl: 'https://maps.google.com/?q=-34.5839,-70.9891',
      lat: -34.5839,
      lng: -70.9891,
      deliveryBaseFee: 1800,
      deliveryBaseRadiusKm: 3.0,
      deliveryExtraPerKm: 450,
      deliveryMaxRadiusKm: 10.0,
      isOpen: true,
      createdAt: isoDaysAgo(60)
    },
    {
      id: 'branch-pichilemu',
      name: '1010 Sushi Pichilemu',
      address: 'Av. Ortúzar 210',
      commune: 'Pichilemu',
      phone: '+56955556666',
      whatsapp: '+56955556666',
      scheduleText: 'Vie a Dom 13:00 - 22:00',
      weeklyAvailability: 'Viernes a Domingo 13:00 a 22:00 hrs',
      mapsUrl: 'https://maps.google.com/?q=-34.3917,-72.0039',
      lat: -34.3917,
      lng: -72.0039,
      deliveryBaseFee: 2000,
      deliveryBaseRadiusKm: 2.5,
      deliveryExtraPerKm: 500,
      deliveryMaxRadiusKm: 8.0,
      isOpen: false,
      createdAt: isoDaysAgo(30)
    }
  ];

  const sushiCategories: CategoryDto[] = [
    { id: 'cat-handrolls', tenantId: 'tenant-1010-sushi', name: 'Handrolls', slug: 'handrolls', sortOrder: 1 },
    { id: 'cat-promos', tenantId: 'tenant-1010-sushi', name: 'Promos', slug: 'promos', sortOrder: 2 },
    { id: 'cat-premium', tenantId: 'tenant-1010-sushi', name: 'Rolls Premium', slug: 'premium', sortOrder: 3 },
    { id: 'cat-especiales', tenantId: 'tenant-1010-sushi', name: 'Especiales', slug: 'especiales', sortOrder: 4 },
    { id: 'cat-barcos', tenantId: 'tenant-1010-sushi', name: 'Barcos', slug: 'barcos', sortOrder: 5 },
    { id: 'cat-tradicional', tenantId: 'tenant-1010-sushi', name: 'Tradicionales', slug: 'tradicional', sortOrder: 6 },
    { id: 'cat-otros', tenantId: 'tenant-1010-sushi', name: 'Otros', slug: 'otros', sortOrder: 7 },
    { id: 'cat-salsas', tenantId: 'tenant-1010-sushi', name: 'Salsas', slug: 'salsas', sortOrder: 8 }
  ];

  const sauceGroup: ModifierGroupDto = {
    id: 'modgrp-sauce',
    tenantId: 'tenant-1010-sushi',
    name: 'Elige tu salsa',
    selectionType: 'SINGLE',
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 1,
    options: [
      {
        id: 'modopt-soya',
        tenantId: 'tenant-1010-sushi',
        groupId: 'modgrp-sauce',
        name: 'Salsa Soya',
        priceDelta: 0,
        isAvailable: true,
        sortOrder: 1
      },
      {
        id: 'modopt-teriyaki',
        tenantId: 'tenant-1010-sushi',
        groupId: 'modgrp-sauce',
        name: 'Salsa Teriyaki',
        priceDelta: 300,
        isAvailable: true,
        sortOrder: 2
      },
      {
        id: 'modopt-acevichada',
        tenantId: 'tenant-1010-sushi',
        groupId: 'modgrp-sauce',
        name: 'Salsa Acevichada',
        priceDelta: 500,
        isAvailable: true,
        sortOrder: 3
      }
    ]
  };

  const extrasGroup: ModifierGroupDto = {
    id: 'modgrp-extras',
    tenantId: 'tenant-1010-sushi',
    name: 'Agregados opcionales',
    selectionType: 'MULTIPLE',
    minSelect: 0,
    maxSelect: 2,
    sortOrder: 2,
    options: [
      {
        id: 'modopt-palta',
        tenantId: 'tenant-1010-sushi',
        groupId: 'modgrp-extras',
        name: 'Palta Extra',
        priceDelta: 800,
        isAvailable: true,
        sortOrder: 1
      },
      {
        id: 'modopt-queso',
        tenantId: 'tenant-1010-sushi',
        groupId: 'modgrp-extras',
        name: 'Queso Crema',
        priceDelta: 600,
        isAvailable: true,
        sortOrder: 2
      },
      {
        id: 'modopt-sesamo',
        tenantId: 'tenant-1010-sushi',
        groupId: 'modgrp-extras',
        name: 'Sésamo Tostado',
        priceDelta: 0,
        isAvailable: true,
        sortOrder: 3
      }
    ]
  };

  const sushiProducts: ProductDto[] = [
    {
      id: 'prod-hr-1',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-handrolls',
      category: sushiCategories[0],
      name: 'Handroll Pollo Teriyaki',
      description: 'Crujiente handroll en panko con pollo teriyaki, queso crema y cebollín.',
      price: 3990,
      basePrice: 3990,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: true,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: true,
      optionsJson: {
        addons: BASE_CATALOG_OPTIONS.addons
      },
      modifierGroups: [
        { id: 'pmg-1', groupId: sauceGroup.id, sortOrder: 1, group: sauceGroup },
        { id: 'pmg-2', groupId: extrasGroup.id, sortOrder: 2, group: extrasGroup }
      ],
      createdAt: isoDaysAgo(60)
    },
    {
      id: 'prod-pr-1',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-promos',
      category: sushiCategories[1],
      name: 'Promo 30 Piezas Mixtas',
      description: 'Arma tus 3 rolls favoritos de 10 piezas cada uno.',
      price: 14990,
      basePrice: 14990,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: true,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: true,
      optionsJson: {
        discountBadge: '20% OFF',
        oldPrice: 18990,
        addons: BASE_CATALOG_OPTIONS.addons,
        recipeConfig: {
          mode: 'multi_roll',
          totalPieces: 30,
          rollGroups: [
            {
              id: 'rg-mix-3',
              label: '3 Rolls a elección (10 pzs c/u)',
              shortLabel: 'Roll Mix',
              rollsCount: 3,
              piecesPerRoll: 10,
              wrappingChoices: BASE_CATALOG_OPTIONS.wrappings,
              proteinChoices: BASE_CATALOG_OPTIONS.proteins
            }
          ]
        }
      },
      modifierGroups: [{ id: 'pmg-3', groupId: sauceGroup.id, sortOrder: 1, group: sauceGroup }],
      createdAt: isoDaysAgo(55)
    },
    {
      id: 'prod-pr-2',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-promos',
      category: sushiCategories[1],
      name: 'Promo 20 Piezas Tempura',
      description: '2 rolls tempura de 10 piezas personalizables.',
      price: 11990,
      basePrice: 11990,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: false,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: true,
      optionsJson: {
        recipeConfig: {
          mode: 'single_roll',
          totalPieces: 20,
          rollGroups: [
            {
              id: 'rg-tempura-2',
              label: '2 Rolls Tempura',
              shortLabel: 'Tempura',
              rollsCount: 2,
              piecesPerRoll: 10,
              wrappingChoices: BASE_CATALOG_OPTIONS.wrappings,
              proteinChoices: BASE_CATALOG_OPTIONS.proteins
            }
          ]
        }
      },
      modifierGroups: [],
      createdAt: isoDaysAgo(50)
    },
    {
      id: 'prod-prem-1',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-premium',
      category: sushiCategories[2],
      name: 'Ceviche Roll Premium',
      description: 'Roll envuelto en salmón fresco con topping de ceviche nikkei.',
      price: 7990,
      basePrice: 7990,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: true,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: false,
      optionsJson: { addons: BASE_CATALOG_OPTIONS.addons },
      modifierGroups: [{ id: 'pmg-4', groupId: extrasGroup.id, sortOrder: 1, group: extrasGroup }],
      createdAt: isoDaysAgo(45)
    },
    {
      id: 'prod-esp-1',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-especiales',
      category: sushiCategories[3],
      name: 'Acevichado Especial',
      description: 'Camarón furai, palta y salsa acevichada de la casa.',
      price: 6990,
      basePrice: 6990,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: false,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: false,
      optionsJson: null,
      modifierGroups: [],
      createdAt: isoDaysAgo(40)
    },
    {
      id: 'prod-bar-1',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-barcos',
      category: sushiCategories[4],
      name: 'Barco 60 Piezas',
      description: 'Selección familiar de 60 piezas variadas con salsas incluidas.',
      price: 29990,
      basePrice: 29990,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: false,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: false,
      optionsJson: null,
      modifierGroups: [],
      createdAt: isoDaysAgo(35)
    },
    {
      id: 'prod-trad-1',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-tradicional',
      category: sushiCategories[5],
      name: 'California Kanikama',
      description: 'Roll tradicional en sésamo con kanikama, palta y queso crema.',
      price: 4990,
      basePrice: 4990,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: false,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: false,
      optionsJson: null,
      modifierGroups: [],
      createdAt: isoDaysAgo(30)
    },
    {
      id: 'prod-ot-4',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-otros',
      category: sushiCategories[6],
      name: 'Gyosas de Cerdo (5 un)',
      description: 'Empanaditas japonesas selladas a la plancha (disponible en San Fernando).',
      price: 3500,
      basePrice: 3500,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: false,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: false,
      optionsJson: null,
      modifierGroups: [],
      createdAt: isoDaysAgo(25)
    },
    {
      id: 'prod-ot-soldout',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-otros',
      category: sushiCategories[6],
      name: 'Edamame Trufado',
      description: 'Vainas de soya salteadas con sal de mar (agotado temporalmente).',
      price: 3200,
      basePrice: 3200,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: false,
      isAvailable: false,
      globalAvailable: false,
      allowIngredientSwap: false,
      optionsJson: null,
      modifierGroups: [],
      createdAt: isoDaysAgo(20)
    },
    {
      id: 'prod-sa-1',
      tenantId: 'tenant-1010-sushi',
      categoryId: 'cat-salsas',
      category: sushiCategories[7],
      name: 'Salsa Soya Extra',
      description: 'Porción individual de salsa de soya artesanal.',
      price: 500,
      basePrice: 500,
      imageUrl: '/assets/logo.png',
      isFeaturedSlide: false,
      isAvailable: true,
      globalAvailable: true,
      allowIngredientSwap: false,
      optionsJson: null,
      modifierGroups: [],
      createdAt: isoDaysAgo(15)
    }
  ];

  const branchProducts: BranchProductDto[] = [];
  for (const branch of sushiBranches) {
    for (const product of sushiProducts) {
      const isUnavailableAtRancagua = branch.id === 'branch-rancagua' && product.id === 'prod-ot-4';
      const customPrice =
        branch.id === 'branch-san-fernando' && product.id === 'prod-hr-1' ? 4290 : null;
      branchProducts.push({
        id: `bp-${branch.id}-${product.id}`,
        tenantId: 'tenant-1010-sushi',
        branchId: branch.id,
        productId: product.id,
        isAvailable: product.globalAvailable !== false && !isUnavailableAtRancagua,
        customPrice,
        isPaused: false
      });
    }
  }

  const sushiCoupons: CouponDto[] = [
    {
      id: 'coup-bienvenido',
      tenantId: 'tenant-1010-sushi',
      code: 'BIENVENIDOSUSHI',
      description: '15% de descuento de bienvenida',
      discountType: 'PERCENT',
      discountValue: 15,
      minOrderAmount: 5000,
      assignedUserId: null,
      maxUses: 100,
      isActive: true,
      expiresAt: null,
      createdAt: isoDaysAgo(60),
      usageCount: 3
    },
    {
      id: 'coup-1010',
      tenantId: 'tenant-1010-sushi',
      code: '1010SUSHI',
      description: '$2.000 de descuento directo',
      discountType: 'FIXED',
      discountValue: 2000,
      minOrderAmount: 8000,
      assignedUserId: null,
      maxUses: 50,
      isActive: true,
      expiresAt: null,
      createdAt: isoDaysAgo(45),
      usageCount: 1
    },
    {
      id: 'coup-expired',
      tenantId: 'tenant-1010-sushi',
      code: 'EXPIRADO10',
      description: 'Cupón expirado de prueba',
      discountType: 'PERCENT',
      discountValue: 10,
      minOrderAmount: null,
      assignedUserId: null,
      maxUses: 10,
      isActive: true,
      expiresAt: '2020-01-01T00:00:00.000Z',
      createdAt: isoDaysAgo(300),
      usageCount: 0
    }
  ];

  const clientAddress1: AddressDto = {
    id: 'addr-client-1',
    tenantId: 'tenant-1010-sushi',
    userId: 'usr-client-1',
    label: 'Casa',
    streetAndNumber: 'Av. Bernardo O’Higgins 620',
    apartmentOrFloor: 'Depto 301',
    deliveryNotes: 'Portón negro',
    lat: -34.172,
    lng: -70.742,
    isDefault: true,
    createdAt: isoDaysAgo(30)
  };

  const sushiUsers: StoredUserRecord[] = [
    {
      user: {
        id: 'usr-platform',
        tenantId: 'tenant-1010-sushi',
        email: 'platform@1010sushiexpress.cl',
        emailVerified: true,
        firstName: 'Platform',
        lastName: 'Admin',
        phone: '+56910000001',
        role: 'PLATFORM_ADMIN',
        branchId: null,
        isActive: true,
        createdAt: isoDaysAgo(120)
      },
      password: 'PlatformAdmin1!',
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      addresses: []
    },
    {
      user: {
        id: 'usr-tenant-admin',
        tenantId: 'tenant-1010-sushi',
        email: 'super.admin@1010sushiexpress.cl',
        emailVerified: true,
        firstName: 'Camila',
        lastName: 'Rojas',
        phone: '+56910000002',
        role: 'TENANT_ADMIN',
        branchId: null,
        isActive: true,
        createdAt: isoDaysAgo(120)
      },
      password: '1010SushiSuper!',
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      addresses: []
    },
    {
      user: {
        id: 'usr-branch-admin',
        tenantId: 'tenant-1010-sushi',
        email: 'rancagua@1010sushiexpress.cl',
        emailVerified: true,
        firstName: 'Matías',
        lastName: 'Vega',
        phone: '+56910000003',
        role: 'BRANCH_ADMIN',
        branchId: 'branch-rancagua',
        branchName: '1010 Sushi Rancagua Centro',
        branchCommune: 'Rancagua',
        isActive: true,
        createdAt: isoDaysAgo(90)
      },
      password: '1010Rancagua!',
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      addresses: []
    },
    {
      user: {
        id: 'usr-staff',
        tenantId: 'tenant-1010-sushi',
        email: 'staff.rancagua@1010sushiexpress.cl',
        emailVerified: true,
        firstName: 'Sofía',
        lastName: 'Mora',
        phone: '+56910000004',
        role: 'STAFF',
        branchId: 'branch-rancagua',
        branchName: '1010 Sushi Rancagua Centro',
        branchCommune: 'Rancagua',
        isActive: true,
        createdAt: isoDaysAgo(60)
      },
      password: '1010Staff1!',
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      addresses: []
    },
    {
      user: {
        id: 'usr-kds',
        tenantId: 'tenant-1010-sushi',
        email: 'kds.rancagua@1010sushiexpress.cl',
        emailVerified: true,
        firstName: 'Diego',
        lastName: 'Paz',
        phone: '+56910000005',
        role: 'KDS_OPERATOR',
        branchId: 'branch-rancagua',
        branchName: '1010 Sushi Rancagua Centro',
        branchCommune: 'Rancagua',
        isActive: true,
        createdAt: isoDaysAgo(60)
      },
      password: '1010Kds1!',
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      addresses: []
    },
    {
      user: {
        id: 'usr-client-1',
        tenantId: 'tenant-1010-sushi',
        email: 'cliente@ejemplo.cl',
        emailVerified: true,
        firstName: 'Javiera',
        lastName: 'Fuentes',
        phone: '+56987654321',
        rut: '12.345.678-5',
        gender: 'FEMALE',
        birthDate: todayBirthIso,
        marketingOptIn: true,
        marketingOptInAt: isoDaysAgo(30),
        marketingOptOutAt: null,
        privacyConsentVersion: '2026-01',
        role: 'CLIENT',
        branchId: null,
        isActive: true,
        createdAt: isoDaysAgo(45)
      },
      password: 'Cliente123!',
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      addresses: [clientAddress1]
    },
    {
      user: {
        id: 'usr-client-nooptin',
        tenantId: 'tenant-1010-sushi',
        email: 'sinoptin@ejemplo.cl',
        emailVerified: true,
        firstName: 'Tomás',
        lastName: 'Alarcón',
        phone: '+56976543210',
        rut: '11.111.111-1',
        birthDate: todayBirthIso,
        marketingOptIn: false,
        marketingOptInAt: null,
        marketingOptOutAt: isoDaysAgo(10),
        privacyConsentVersion: '2026-01',
        role: 'CLIENT',
        branchId: null,
        isActive: true,
        createdAt: isoDaysAgo(20)
      },
      password: 'Cliente123!',
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      addresses: []
    }
  ];

  const sushiOrders: OrderDto[] = [
    {
      id: 'ord-cooking-1',
      tenantId: 'tenant-1010-sushi',
      orderNumber: 1001,
      userId: 'usr-client-1',
      branchId: 'branch-rancagua',
      channel: 'WEB',
      deliveryType: 'DELIVERY',
      deliveryFee: 1500,
      addressSnapshotJson: {
        label: 'Casa',
        streetAndNumber: 'Av. Bernardo O’Higgins 620',
        commune: 'Rancagua',
        customerName: 'Javiera Fuentes',
        customerPhone: '+56987654321',
        customerEmail: 'cliente@ejemplo.cl',
        branchCommune: 'Rancagua',
        branchName: '1010 Sushi Rancagua Centro'
      },
      subtotal: 14990,
      discountTotal: 0,
      totalAmount: 16490,
      couponCode: null,
      paymentMethod: 'MERCADOPAGO',
      paymentStatus: 'PAID',
      orderStatus: 'COOKING',
      externalReference: 'ORD1001',
      customerNotes: 'Sin ciboulette',
      dteType: 'BOLETA',
      dteStatus: 'ISSUED',
      dteFolio: 9001,
      dteEnvironment: 'CERTIFICACION',
      dteBillingJson: null,
      dteProvider: 'openfactura',
      dteIssuedAt: isoDaysAgo(0),
      dteError: null,
      createdAt: new Date(Date.now() - 8 * 60_000).toISOString(),
      paidAt: new Date(Date.now() - 7 * 60_000).toISOString(),
      readyAt: null,
      deliveredAt: null,
      version: 1,
      hasDtePdf: true,
      hasDteXml: true,
      branch: sushiBranches[0],
      user: {
        id: 'usr-client-1',
        email: 'cliente@ejemplo.cl',
        firstName: 'Javiera',
        lastName: 'Fuentes'
      },
      items: [
        {
          id: 'oi-1',
          orderId: 'ord-cooking-1',
          productId: 'prod-pr-1',
          productName: 'Promo 30 Piezas Mixtas',
          unitPrice: 14990,
          quantity: 1,
          customizationsJson: {
            rollBreakdown: [
              {
                groupId: 'rg-mix-3',
                groupLabel: '3 Rolls a elección (10 pzs c/u)',
                shortLabel: 'Roll Mix',
                rollIndex: 1,
                wrapping: 'Panko',
                protein: 'Salmón Fresco'
              }
            ],
            notes: 'Sin ciboulette'
          }
        }
      ]
    },
    {
      id: 'ord-ready-1',
      tenantId: 'tenant-1010-sushi',
      orderNumber: 1002,
      userId: null,
      branchId: 'branch-rancagua',
      channel: 'WEB',
      deliveryType: 'PICKUP',
      deliveryFee: 0,
      addressSnapshotJson: {
        customerName: 'Lucas Díaz',
        customerPhone: '+56922223333',
        customerEmail: 'lucas@ejemplo.cl',
        branchCommune: 'Rancagua',
        branchName: '1010 Sushi Rancagua Centro'
      },
      subtotal: 7990,
      discountTotal: 0,
      totalAmount: 7990,
      couponCode: null,
      paymentMethod: 'TRANSBANK',
      paymentStatus: 'PAID',
      orderStatus: 'READY',
      externalReference: 'ORD1002',
      customerNotes: null,
      dteType: 'BOLETA',
      dteStatus: 'FAILED',
      dteFolio: null,
      dteEnvironment: 'CERTIFICACION',
      dteBillingJson: null,
      dteProvider: 'openfactura',
      dteIssuedAt: null,
      dteError: 'Timeout SII sandbox',
      createdAt: new Date(Date.now() - 18 * 60_000).toISOString(),
      paidAt: new Date(Date.now() - 17 * 60_000).toISOString(),
      readyAt: new Date(Date.now() - 2 * 60_000).toISOString(),
      deliveredAt: null,
      version: 2,
      hasDtePdf: false,
      hasDteXml: false,
      branch: sushiBranches[0],
      user: null,
      items: [
        {
          id: 'oi-2',
          orderId: 'ord-ready-1',
          productId: 'prod-prem-1',
          productName: 'Ceviche Roll Premium',
          unitPrice: 7990,
          quantity: 1,
          customizationsJson: null
        }
      ]
    },
    {
      id: 'ord-delivered-1',
      tenantId: 'tenant-1010-sushi',
      orderNumber: 1000,
      userId: 'usr-client-1',
      branchId: 'branch-san-fernando',
      channel: 'WEB',
      deliveryType: 'DELIVERY',
      deliveryFee: 1800,
      addressSnapshotJson: {
        customerName: 'Javiera Fuentes',
        customerPhone: '+56987654321',
        customerEmail: 'cliente@ejemplo.cl',
        streetAndNumber: 'Av. Manuel Rodríguez 500',
        commune: 'San Fernando',
        branchCommune: 'San Fernando',
        branchName: '1010 Sushi San Fernando'
      },
      subtotal: 10490,
      discountTotal: 2000,
      totalAmount: 10290,
      couponCode: '1010SUSHI',
      paymentMethod: 'MERCADOPAGO',
      paymentStatus: 'PAID',
      orderStatus: 'DELIVERED',
      externalReference: 'ORD1000',
      customerNotes: null,
      dteType: 'BOLETA',
      dteStatus: 'ISSUED',
      dteFolio: 8999,
      dteEnvironment: 'CERTIFICACION',
      dteBillingJson: null,
      dteProvider: 'openfactura',
      dteIssuedAt: isoDaysAgo(1),
      dteError: null,
      createdAt: isoDaysAgo(1),
      paidAt: isoDaysAgo(1),
      readyAt: isoDaysAgo(1),
      deliveredAt: isoDaysAgo(1),
      version: 4,
      hasDtePdf: true,
      hasDteXml: true,
      branch: sushiBranches[1],
      user: {
        id: 'usr-client-1',
        email: 'cliente@ejemplo.cl',
        firstName: 'Javiera',
        lastName: 'Fuentes'
      },
      items: [
        {
          id: 'oi-3',
          orderId: 'ord-delivered-1',
          productId: 'prod-esp-1',
          productName: 'Acevichado Especial',
          unitPrice: 6990,
          quantity: 1,
          customizationsJson: null
        },
        {
          id: 'oi-4',
          orderId: 'ord-delivered-1',
          productId: 'prod-ot-4',
          productName: 'Gyosas de Cerdo (5 un)',
          unitPrice: 3500,
          quantity: 1,
          customizationsJson: null
        }
      ]
    },
    {
      id: 'ord-pos-1',
      tenantId: 'tenant-1010-sushi',
      orderNumber: 1003,
      userId: null,
      branchId: 'branch-rancagua',
      channel: 'PRESENCIAL',
      registeredBy: 'usr-staff',
      registeredByName: 'Sofía Mora',
      registeredByRut: '12.345.678-5',
      deliveryType: 'PICKUP',
      deliveryFee: 0,
      addressSnapshotJson: {
        customerName: 'Cliente Mesón',
        customerPhone: '+56944445555',
        branchCommune: 'Rancagua',
        branchName: '1010 Sushi Rancagua Centro'
      },
      subtotal: 4990,
      discountTotal: 0,
      totalAmount: 4990,
      couponCode: null,
      paymentMethod: 'EFECTIVO',
      paymentStatus: 'PAID',
      orderStatus: 'COOKING',
      externalReference: null,
      customerNotes: 'Retiro rápido',
      dteType: 'BOLETA',
      dteStatus: 'SKIPPED',
      dteFolio: null,
      dteEnvironment: null,
      dteBillingJson: null,
      dteProvider: null,
      dteIssuedAt: null,
      dteError: null,
      createdAt: new Date(Date.now() - 4 * 60_000).toISOString(),
      paidAt: new Date(Date.now() - 4 * 60_000).toISOString(),
      readyAt: null,
      deliveredAt: null,
      version: 1,
      hasDtePdf: false,
      hasDteXml: false,
      branch: sushiBranches[0],
      user: null,
      items: [
        {
          id: 'oi-5',
          orderId: 'ord-pos-1',
          productId: 'prod-trad-1',
          productName: 'California Kanikama',
          unitPrice: 4990,
          quantity: 1,
          customizationsJson: null
        }
      ]
    }
  ];

  const sushiFaqs: FaqDto[] = [
    {
      id: 'faq-1',
      category: 'Despacho',
      question: '¿Cuánto demora el delivery?',
      answer: 'El tiempo estimado es de 30 a 45 minutos según distancia y demanda.',
      isActive: true,
      sortOrder: 1
    },
    {
      id: 'faq-2',
      category: 'Pagos',
      question: '¿Qué medios de pago aceptan?',
      answer: 'Aceptamos Mercado Pago, Webpay Transbank, efectivo y transferencia en local.',
      isActive: true,
      sortOrder: 2
    },
    {
      id: 'faq-3',
      category: 'Carta',
      question: '¿Puedo cambiar ingredientes de una promo?',
      answer: 'Sí, en las promociones armables puedes elegir proteína y envoltura por roll.',
      isActive: true,
      sortOrder: 3
    }
  ];

  const sushiPolicies: PolicyDto[] = [
    {
      id: 'pol-terms',
      slug: 'terms',
      title: 'Términos y Condiciones',
      summary: 'Condiciones de compra, despacho y devoluciones.',
      content: 'Todos los pedidos se preparan al momento y cumplen normativa sanitaria vigente.',
      isActive: true,
      sortOrder: 1,
      updatedAt: isoDaysAgo(10)
    },
    {
      id: 'pol-privacy',
      slug: 'privacy',
      title: 'Política de Privacidad (Ley 21.719)',
      summary: 'Derechos ARSOP y tratamiento responsable de datos personales.',
      content: 'Puedes acceder, rectificar, exportar o eliminar tu cuenta en cualquier momento.',
      isActive: true,
      sortOrder: 2,
      updatedAt: isoDaysAgo(10)
    }
  ];

  const sushiTickets: SupportTicketDto[] = [
    {
      id: 'tkt-1',
      tenantId: 'tenant-1010-sushi',
      userId: 'usr-client-1',
      reason: 'Demora en entrega',
      branchId: 'branch-rancagua',
      firstName: 'Javiera',
      lastName: 'Fuentes',
      phone: '+56987654321',
      email: 'cliente@ejemplo.cl',
      orderOrigin: 'DELIVERY',
      message: 'Consulta sobre horario de llegada del repartidor.',
      status: 'OPEN',
      createdAt: isoDaysAgo(1),
      branch: sushiBranches[0]
    }
  ];

  const sushiLoyaltyGrants: LoyaltyGrantDto[] = [
    {
      id: 'loy-1',
      userId: 'usr-client-1',
      recipientName: 'Javiera Fuentes',
      recipientEmail: 'cliente@ejemplo.cl',
      approvedByName: 'Camila Rojas',
      branchId: 'branch-rancagua',
      branchCommune: 'Rancagua',
      grantType: 'FREQUENT_CUSTOMER',
      periodKey: '2026-12',
      couponCode: 'VIPJAVI15',
      discountType: 'PERCENT',
      discountValue: 15,
      expiresAt: null,
      adminNote: 'Cliente frecuente del mes',
      emailSent: true,
      couponUsed: false,
      couponActive: true,
      createdAt: isoDaysAgo(3)
    }
  ];

  const sushiAuditLogs: AuditLogDto[] = [
    {
      id: 'aud-1',
      branchId: 'branch-rancagua',
      action: 'ORDER_STATUS_UPDATED',
      details: 'Pedido #1001 pasó a COOKING',
      userEmail: 'rancagua@1010sushiexpress.cl',
      branchCommune: 'Rancagua',
      createdAt: isoDaysAgo(0)
    },
    {
      id: 'aud-2',
      branchId: null,
      action: 'COUPON_CREATED',
      details: 'Cupón 1010SUSHI creado',
      userEmail: 'super.admin@1010sushiexpress.cl',
      branchCommune: 'Global',
      createdAt: isoDaysAgo(2)
    }
  ];

  const sushiIntegrations: TenantIntegrationDto[] = [
    {
      id: 'int-mp',
      tenantId: 'tenant-1010-sushi',
      branchId: null,
      provider: 'MERCADOPAGO',
      mode: 'SANDBOX',
      configPublicJson: { publicKey: 'TEST-MP-PUBLIC-KEY', statementDescriptor: '1010SUSHI' },
      hasSecrets: true,
      configuredSecretKeys: ['accessToken', 'webhookSecret'],
      isActive: true,
      createdAt: isoDaysAgo(60),
      updatedAt: nowIso
    },
    {
      id: 'int-tbk',
      tenantId: 'tenant-1010-sushi',
      branchId: null,
      provider: 'TRANSBANK',
      mode: 'SANDBOX',
      configPublicJson: { commerceCode: '597055555532' },
      hasSecrets: true,
      configuredSecretKeys: ['apiKey'],
      isActive: true,
      createdAt: isoDaysAgo(60),
      updatedAt: nowIso
    },
    {
      id: 'int-maps',
      tenantId: 'tenant-1010-sushi',
      branchId: null,
      provider: 'GOOGLE_MAPS',
      mode: 'PRODUCTION',
      configPublicJson: { googleMapsPublicKey: 'AIzaSyE2EStubGoogleMapsKey', country: 'cl' },
      hasSecrets: false,
      configuredSecretKeys: [],
      isActive: true,
      createdAt: isoDaysAgo(60),
      updatedAt: nowIso
    },
    {
      id: 'int-dte',
      tenantId: 'tenant-1010-sushi',
      branchId: null,
      provider: 'DTE_SII',
      mode: 'SANDBOX',
      configPublicJson: {
        dteProvider: 'openfactura',
        apiBaseUrl: 'https://dev-api.haulmer.com',
        emisor: {
          rut: '76.123.456-K',
          rznSoc: '1010 Sushi Express SpA',
          giro: 'Restaurantes y delivery',
          dirOrigen: 'Av. O’Higgins 450',
          cmnaOrigen: 'Rancagua'
        }
      },
      hasSecrets: true,
      configuredSecretKeys: ['apiKey'],
      isActive: true,
      createdAt: isoDaysAgo(60),
      updatedAt: nowIso
    }
  ];

  const sushiWebhooks: WebhookEventDto[] = [
    {
      id: 'wh-1',
      tenantId: 'tenant-1010-sushi',
      provider: 'MERCADOPAGO',
      externalEventId: 'mp-evt-9001',
      eventType: 'payment.updated',
      payloadHash: 'abc123def456',
      status: 'PROCESSED',
      processedAt: isoDaysAgo(0),
      errorMessage: null,
      createdAt: isoDaysAgo(0),
      updatedAt: isoDaysAgo(0)
    },
    {
      id: 'wh-2',
      tenantId: 'tenant-1010-sushi',
      provider: 'TRANSBANK',
      externalEventId: 'tbk-evt-9002',
      eventType: 'webpay.commit',
      payloadHash: 'ff00aa11bb22',
      status: 'FAILED',
      processedAt: null,
      errorMessage: 'Simulated timeout',
      createdAt: isoDaysAgo(1),
      updatedAt: isoDaysAgo(1)
    }
  ];

  const sakuraBranch: BranchDto = {
    id: 'branch-sakura-1',
    name: 'Sakura Bar Providencia',
    address: 'Av. Providencia 1200',
    commune: 'Providencia',
    phone: '+56999887766',
    whatsapp: '+56999887766',
    scheduleText: '12:00 - 23:30',
    weeklyAvailability: 'Lunes a Domingo 12:00 a 23:30 hrs',
    mapsUrl: 'https://maps.google.com/?q=-33.426,-70.617',
    lat: -33.426,
    lng: -70.617,
    deliveryBaseFee: 2000,
    deliveryBaseRadiusKm: 3,
    deliveryExtraPerKm: 500,
    deliveryMaxRadiusKm: 10,
    isOpen: true
  };

  const sakuraCat: CategoryDto = {
    id: 'cat-sakura-nikkei',
    tenantId: 'tenant-sakura-bar',
    name: 'Nikkei Signature',
    slug: 'nikkei',
    sortOrder: 1
  };

  const sakuraProduct: ProductDto = {
    id: 'prod-sakura-1',
    tenantId: 'tenant-sakura-bar',
    categoryId: sakuraCat.id,
    category: sakuraCat,
    name: 'Sakura Tiradito Roll',
    description: 'Roll especial de Sakura Bar Providencia.',
    price: 8900,
    basePrice: 8900,
    imageUrl: '/assets/logo.png',
    isFeaturedSlide: true,
    isAvailable: true,
    globalAvailable: true,
    allowIngredientSwap: false,
    optionsJson: null,
    modifierGroups: []
  };

  return {
    nextOrderNumber: 1004,
    tenants: {
      '1010-sushi': {
        tenant: {
          id: 'tenant-1010-sushi',
          slug: '1010-sushi',
          name: '1010 Sushi Express',
          legalName: '1010 Sushi Express SpA',
          rut: '76.123.456-K',
          status: 'ACTIVE',
          planCode: 'PRO',
          timezone: 'America/Santiago',
          currency: 'CLP'
        },
        domains: ['localhost', '127.0.0.1', '1010sushiexpress.cl', 'www.1010sushiexpress.cl', '1010-sushi.local'],
        branding: {
          logoUrl: '/assets/logo.png',
          faviconUrl: '/favicon.ico',
          colors: {
            primary: '#C23610',
            secondary: '#006B54',
            accent: '#F59E0B'
          },
          fontFamily: 'Inter'
        },
        enabledModules: { ...DEFAULT_MODULES },
        storeStatus: {
          isOpen: true,
          isManuallyPaused: false,
          withinSchedule: true,
          openTime: '00:00',
          closeTime: '23:59',
          timezone: 'America/Santiago',
          currentLocalTime: '18:30',
          currentSantiagoTime: '18:30',
          deliveryFixedPrice: 1500,
          weatherSurchargeActive: false,
          weatherSurchargeAmount: 500,
          junaebAcceptedText: 'Aceptamos Junaeb en compras presenciales',
          reason: 'OPEN'
        },
        branches: sushiBranches,
        categories: sushiCategories,
        modifierGroups: [sauceGroup, extrasGroup],
        catalogOptions: BASE_CATALOG_OPTIONS,
        products: sushiProducts,
        branchProducts,
        coupons: sushiCoupons,
        users: sushiUsers,
        orders: sushiOrders,
        faqs: sushiFaqs,
        policies: sushiPolicies,
        tickets: sushiTickets,
        loyaltyGrants: sushiLoyaltyGrants,
        auditLogs: sushiAuditLogs,
        integrations: sushiIntegrations,
        webhookEvents: sushiWebhooks,
        integrationSecrets: {
          MERCADOPAGO: { accessToken: 'TEST-ACCESS-TOKEN', webhookSecret: 'whsec_test_123' },
          TRANSBANK: { apiKey: '579B532A7440BB0C9079DED94D31EA1615BACEB56610332264630D42D0A36B1C' },
          DTE_SII: { apiKey: 'dte_test_key_123' }
        },
        redeemedCouponsByUser: {},
        usedCouponsByUser: {}
      },
      'sakura-bar': {
        tenant: {
          id: 'tenant-sakura-bar',
          slug: 'sakura-bar',
          name: 'Sakura Nikkei Bar',
          legalName: 'Sakura Gastronomía SpA',
          rut: '77.654.321-8',
          status: 'ACTIVE',
          planCode: 'ENTERPRISE',
          timezone: 'America/Santiago',
          currency: 'CLP'
        },
        domains: ['sakura-bar.local', 'sakura.localhost'],
        branding: {
          logoUrl: '/assets/logo.png',
          faviconUrl: '/favicon.ico',
          colors: {
            primary: '#0044CC',
            secondary: '#0F766E',
            accent: '#E11D48'
          },
          fontFamily: 'Poppins'
        },
        enabledModules: { ...DEFAULT_MODULES },
        storeStatus: {
          isOpen: true,
          isManuallyPaused: false,
          withinSchedule: true,
          openTime: '00:00',
          closeTime: '23:59',
          timezone: 'America/Santiago',
          currentLocalTime: '18:30',
          currentSantiagoTime: '18:30',
          deliveryFixedPrice: 2000,
          weatherSurchargeActive: false,
          weatherSurchargeAmount: 0,
          junaebAcceptedText: '',
          reason: 'OPEN'
        },
        branches: [sakuraBranch],
        categories: [sakuraCat],
        modifierGroups: [],
        catalogOptions: BASE_CATALOG_OPTIONS,
        products: [sakuraProduct],
        branchProducts: [
          {
            id: 'bp-sakura-1',
            tenantId: 'tenant-sakura-bar',
            branchId: sakuraBranch.id,
            productId: sakuraProduct.id,
            isAvailable: true,
            customPrice: null,
            isPaused: false
          }
        ],
        coupons: [],
        users: [
          {
            user: {
              id: 'usr-sakura-admin',
              tenantId: 'tenant-sakura-bar',
              email: 'admin@sakurabar.cl',
              emailVerified: true,
              firstName: 'Kenji',
              lastName: 'Sato',
              role: 'TENANT_ADMIN',
              branchId: null,
              isActive: true
            },
            password: 'SakuraAdmin1!',
            tokenVersion: 1,
            failedAttempts: 0,
            lockedUntil: null,
            addresses: []
          }
        ],
        orders: [],
        faqs: [],
        policies: sushiPolicies,
        tickets: [],
        loyaltyGrants: [],
        auditLogs: [],
        integrations: [],
        webhookEvents: [],
        integrationSecrets: {},
        redeemedCouponsByUser: {},
        usedCouponsByUser: {}
      },
      'solar-sushi': {
        tenant: {
          id: 'tenant-solar-sushi',
          slug: 'solar-sushi',
          name: 'Solar Yellow Sushi',
          legalName: 'Solar Sushi Ltda',
          rut: '76.999.888-2',
          status: 'ACTIVE',
          planCode: 'PRO',
          timezone: 'America/Santiago',
          currency: 'CLP'
        },
        domains: ['solar-sushi.local', 'solar.localhost'],
        branding: {
          logoUrl: '/assets/logo.png',
          faviconUrl: '/favicon.ico',
          colors: {
            primary: '#FFFF00',
            secondary: '#f0a',
            accent: '#0000FF'
          },
          fontFamily: 'Inter'
        },
        enabledModules: { ...DEFAULT_MODULES },
        storeStatus: {
          isOpen: true,
          isManuallyPaused: false,
          withinSchedule: true,
          openTime: '00:00',
          closeTime: '23:59',
          timezone: 'America/Santiago',
          currentLocalTime: '18:30',
          currentSantiagoTime: '18:30',
          deliveryFixedPrice: 1500,
          weatherSurchargeActive: false,
          weatherSurchargeAmount: 0,
          junaebAcceptedText: '',
          reason: 'OPEN'
        },
        branches: [
          {
            ...sakuraBranch,
            id: 'branch-solar-1',
            name: 'Solar Sushi Ñuñoa',
            commune: 'Ñuñoa'
          }
        ],
        categories: [sakuraCat],
        modifierGroups: [],
        catalogOptions: BASE_CATALOG_OPTIONS,
        products: [
          {
            ...sakuraProduct,
            id: 'prod-solar-1',
            tenantId: 'tenant-solar-sushi',
            name: 'Solar Maki'
          }
        ],
        branchProducts: [],
        coupons: [],
        users: [],
        orders: [],
        faqs: [],
        policies: sushiPolicies,
        tickets: [],
        loyaltyGrants: [],
        auditLogs: [],
        integrations: [],
        webhookEvents: [],
        integrationSecrets: {},
        redeemedCouponsByUser: {},
        usedCouponsByUser: {}
      },
      'suspended-tenant': {
        tenant: {
          id: 'tenant-suspended',
          slug: 'suspended-tenant',
          name: 'Tienda Suspendida',
          legalName: null,
          rut: null,
          status: 'SUSPENDED',
          planCode: 'BASIC',
          timezone: 'America/Santiago',
          currency: 'CLP'
        },
        domains: ['suspended.local', 'suspended.localhost'],
        branding: {
          logoUrl: null,
          faviconUrl: null,
          colors: { primary: '#991B1B', secondary: '#1F2937', accent: '#F59E0B' },
          fontFamily: 'Inter'
        },
        enabledModules: { ...DEFAULT_MODULES },
        storeStatus: {
          isOpen: false,
          isManuallyPaused: true,
          withinSchedule: false,
          openTime: '00:00',
          closeTime: '23:59',
          timezone: 'America/Santiago',
          currentLocalTime: '18:30',
          currentSantiagoTime: '18:30',
          deliveryFixedPrice: 1500,
          weatherSurchargeActive: false,
          weatherSurchargeAmount: 0,
          junaebAcceptedText: '',
          reason: 'SUSPENDED'
        },
        branches: [],
        categories: [],
        modifierGroups: [],
        catalogOptions: BASE_CATALOG_OPTIONS,
        products: [],
        branchProducts: [],
        coupons: [],
        users: [],
        orders: [],
        faqs: [],
        policies: [],
        tickets: [],
        loyaltyGrants: [],
        auditLogs: [],
        integrations: [],
        webhookEvents: [],
        integrationSecrets: {},
        redeemedCouponsByUser: {},
        usedCouponsByUser: {}
      }
    }
  };
}
