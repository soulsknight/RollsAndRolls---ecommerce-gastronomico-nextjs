const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const {
  INITIAL_CATEGORIES,
  INITIAL_PRODUCTS,
  INITIAL_BRANCHES,
  INITIAL_COUPONS,
  INITIAL_TENANT,
  INITIAL_TENANT_DOMAINS,
  INITIAL_TENANT_SETTINGS
} = require('../src/config/seedData');

const prisma = new PrismaClient();

async function main() {
  console.log('[SEED] Iniciando seed oficial multi-tenant de Tenant #1 (1010 Sushi Express)...');

  // 1. Tenant #1 ("1010 Sushi Express", slug: "1010-sushi")
  const tenant = await prisma.tenant.upsert({
    where: { slug: INITIAL_TENANT.slug },
    update: {
      name: INITIAL_TENANT.name,
      legalName: INITIAL_TENANT.legalName,
      status: INITIAL_TENANT.status,
      planCode: INITIAL_TENANT.planCode,
      timezone: INITIAL_TENANT.timezone,
      currency: INITIAL_TENANT.currency
    },
    create: INITIAL_TENANT
  });
  const tenantId = tenant.id;

  // 2. Dominios del Tenant #1
  for (const dom of INITIAL_TENANT_DOMAINS) {
    await prisma.tenantDomain.upsert({
      where: { domain: dom.domain },
      update: {
        tenantId,
        isPrimary: dom.isPrimary,
        sslStatus: dom.sslStatus,
        verifiedAt: dom.verifiedAt
      },
      create: {
        ...dom,
        tenantId
      }
    });
  }

  // 3. TenantSettings (reemplaza StoreSettings singleton)
  await prisma.tenantSettings.upsert({
    where: { tenantId },
    update: {
      logoUrl: INITIAL_TENANT_SETTINGS.logoUrl,
      faviconUrl: INITIAL_TENANT_SETTINGS.faviconUrl,
      colorsJson: INITIAL_TENANT_SETTINGS.colorsJson,
      fontFamily: INITIAL_TENANT_SETTINGS.fontFamily,
      junaebAcceptedText: INITIAL_TENANT_SETTINGS.junaebAcceptedText,
      enabledModulesJson: INITIAL_TENANT_SETTINGS.enabledModulesJson
    },
    create: {
      ...INITIAL_TENANT_SETTINGS,
      tenantId
    }
  });

  // 4. Limpiar sucursales antiguas de demo solo dentro de Tenant #1 y sembrar las 3 oficiales
  const validBranchIds = INITIAL_BRANCHES.map((b) => b.id);
  await prisma.branch
    .deleteMany({
      where: { tenantId, id: { notIn: validBranchIds } }
    })
    .catch(() => {});

  for (const branch of INITIAL_BRANCHES) {
    await prisma.branch.upsert({
      where: { id: branch.id },
      update: {
        tenantId,
        name: branch.name,
        address: branch.address,
        commune: branch.commune,
        phone: branch.phone,
        whatsapp: branch.whatsapp,
        scheduleText: branch.scheduleText,
        weeklyAvailability: branch.weeklyAvailability,
        mapsUrl: branch.mapsUrl,
        lat: branch.lat,
        lng: branch.lng,
        deliveryBaseFee: branch.deliveryBaseFee,
        deliveryBaseRadiusKm: branch.deliveryBaseRadiusKm,
        deliveryExtraPerKm: branch.deliveryExtraPerKm,
        deliveryMaxRadiusKm: branch.deliveryMaxRadiusKm,
        isOpen: branch.isOpen
      },
      create: {
        ...branch,
        tenantId
      }
    });
  }

  // 5. Categorías oficiales del Catálogo 1010 Sushi Express (scoped a tenantId)
  const validCatSlugs = INITIAL_CATEGORIES.map((c) => c.slug);
  await prisma.category
    .deleteMany({
      where: { tenantId, slug: { notIn: validCatSlugs } }
    })
    .catch(() => {});

  const categoryMap = {};
  for (const cat of INITIAL_CATEGORIES) {
    const created = await prisma.category.upsert({
      where: {
        tenantId_slug: {
          tenantId,
          slug: cat.slug
        }
      },
      update: { name: cat.name, sortOrder: cat.sortOrder },
      create: {
        id: cat.id,
        tenantId,
        name: cat.name,
        slug: cat.slug,
        sortOrder: cat.sortOrder
      }
    });
    categoryMap[cat.slug] = created.id;
  }

  // 6. Productos del Catálogo Maestro Global (48 productos de Catalago.pdf, scoped a tenantId)
  const validProdIds = INITIAL_PRODUCTS.map((p) => p.id);
  await prisma.product
    .deleteMany({
      where: { tenantId, id: { notIn: validProdIds } }
    })
    .catch(() => {});

  for (const prod of INITIAL_PRODUCTS) {
    const categoryId = categoryMap[prod.categorySlug];
    if (!categoryId) continue;

    await prisma.product.upsert({
      where: { id: prod.id },
      update: {
        tenantId,
        categoryId,
        name: prod.name,
        description: prod.description,
        price: prod.price,
        imageUrl: prod.imageUrl,
        isFeaturedSlide: prod.isFeaturedSlide,
        isAvailable: prod.isAvailable,
        allowIngredientSwap: prod.allowIngredientSwap,
        optionsJson: prod.optionsJson
      },
      create: {
        id: prod.id,
        tenantId,
        categoryId,
        name: prod.name,
        description: prod.description,
        price: prod.price,
        imageUrl: prod.imageUrl,
        isFeaturedSlide: prod.isFeaturedSlide,
        isAvailable: prod.isAvailable,
        allowIngredientSwap: prod.allowIngredientSwap,
        optionsJson: prod.optionsJson
      }
    });
  }

  // 7. Poblar tabla intermedia BranchProduct para cada sucursal x producto
  for (const branch of INITIAL_BRANCHES) {
    for (const prod of INITIAL_PRODUCTS) {
      // Según Catalago.pdf:
      // - En Rancagua no aparecen Pollo Furai (prod-ot-4) ni Camarón Furai (prod-ot-5)
      // - En San Fernando no aparece Atún Roll (prod-rt-2)
      // - En Pichilemu no aparecen Jengibre (prod-sa-7) ni Wasabi (prod-sa-8) por separado
      let defaultAvailable = true;
      if (branch.id === 'branch-rancagua' && ['prod-ot-4', 'prod-ot-5'].includes(prod.id)) {
        defaultAvailable = false;
      }
      if (branch.id === 'branch-san-fernando' && prod.id === 'prod-rt-2') {
        defaultAvailable = false;
      }
      if (branch.id === 'branch-pichilemu' && ['prod-sa-7', 'prod-sa-8'].includes(prod.id)) {
        defaultAvailable = false;
      }

      await prisma.branchProduct.upsert({
        where: {
          tenantId_branchId_productId: {
            tenantId,
            branchId: branch.id,
            productId: prod.id
          }
        },
        update: {},
        create: {
          tenantId,
          branchId: branch.id,
          productId: prod.id,
          isAvailable: defaultAvailable,
          customPrice: null,
          isPaused: false
        }
      });
    }
  }

  // 8. Cupones (scoped a tenantId)
  for (const coupon of INITIAL_COUPONS) {
    await prisma.coupon.upsert({
      where: {
        tenantId_code: {
          tenantId,
          code: coupon.code
        }
      },
      update: {
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        isActive: coupon.isActive
      },
      create: {
        ...coupon,
        tenantId
      }
    });
  }

  // 9. Cuentas Internas de Administración con bcrypt (12 rounds, scoped a tenantId)
  const internalAccounts = [
    {
      email: 'super.admin@1010sushiexpress.cl',
      plainPass: '1010SushiSuper!',
      firstName: 'SuperAdmin',
      lastName: '1010 Sushi Express',
      role: 'TENANT_ADMIN',
      branchId: null
    },
    {
      email: 'rancagua@1010sushiexpress.cl',
      plainPass: '1010Rancagua!',
      firstName: 'Admin Sucursal',
      lastName: 'Rancagua',
      role: 'BRANCH_ADMIN',
      branchId: 'branch-rancagua'
    },
    {
      email: 'sanfernando@1010sushiexpress.cl',
      plainPass: '1010SanFernando!',
      firstName: 'Admin Sucursal',
      lastName: 'San Fernando',
      role: 'BRANCH_ADMIN',
      branchId: 'branch-san-fernando'
    },
    {
      email: 'pichilemu@1010sushiexpress.cl',
      plainPass: '1010Pichilemu!',
      firstName: 'Admin Sucursal',
      lastName: 'Pichilemu',
      role: 'BRANCH_ADMIN',
      branchId: 'branch-pichilemu'
    }
  ];

  for (const acc of internalAccounts) {
    const passwordHash = await bcrypt.hash(acc.plainPass, 12);
    await prisma.user.upsert({
      where: {
        tenantId_email: {
          tenantId,
          email: acc.email
        }
      },
      update: {
        passwordHash,
        firstName: acc.firstName,
        lastName: acc.lastName,
        role: acc.role,
        branchId: acc.branchId,
        isActive: true
      },
      create: {
        tenantId,
        email: acc.email,
        passwordHash,
        firstName: acc.firstName,
        lastName: acc.lastName,
        role: acc.role,
        branchId: acc.branchId,
        isActive: true
      }
    });
    console.log(`[SEED] Cuenta corporativa lista: ${acc.email} (${acc.role})`);
  }

  console.log('[SEED] Seed de 1010 Sushi Express (Tenant #1) completado exitosamente.');
}

main()
  .catch((e) => {
    console.error('[SEED ERROR] Error en seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
