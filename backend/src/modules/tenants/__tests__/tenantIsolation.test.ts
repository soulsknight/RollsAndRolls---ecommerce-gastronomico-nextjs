import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before, describe } from 'node:test';
import type { AddressInfo } from 'node:net';
import { Prisma } from '@prisma/client';
import { createTenantPrisma } from '../../../config/tenantPrisma';
import { clearTenantCache } from '../resolveTenant';
import { AppError } from '../../../shared/errors/AppError';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: import('@prisma/client').PrismaClient;
};
const app = require('../../../app') as import('express').Express;

interface HttpResponse {
  status: number;
  body: Record<string, unknown>;
}

function sendHttpRequest(
  port: number,
  options: {
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
  }
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const payload = options.body ? JSON.stringify(options.body) : undefined;
    const headers: Record<string, string> = {
      ...(options.headers || {}),
      ...(payload
        ? {
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(payload))
          }
        : {})
    };

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method: options.method || 'GET',
        path: options.path,
        headers
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: Record<string, unknown> = {};
          if (text) {
            try {
              parsed = JSON.parse(text) as Record<string, unknown>;
            } catch {
              parsed = { raw: text };
            }
          }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      }
    );

    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

async function cleanupTestTenantsBySlugs(slugs: string[]): Promise<void> {
  const existing = await basePrisma.tenant.findMany({
    where: { slug: { in: slugs } },
    select: { id: true }
  });
  const tenantIds = existing.map((t) => t.id);
  if (tenantIds.length === 0) return;

  await basePrisma.loyaltyGrant.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.auditLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.supportTicket.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.branchProduct.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.address.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.coupon.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.product.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.category.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.branch.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.tenantSettings.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.tenantDomain.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
}

interface TenantFixture {
  tenantId: string;
  slug: string;
  domain: string;
  settingsId: string;
  branchId: string;
  categoryId: string;
  productId: string;
  branchProductId: string;
  couponId: string;
  couponCode: string;
  uniqueOnlyCouponCode: string;
  userId: string;
  addressId: string;
  orderId: string;
  supportTicketId: string;
  auditLogId: string;
  loyaltyGrantId: string;
}

async function seedTenantFixture(params: {
  slug: string;
  name: string;
  domain: string;
  productName: string;
  uniqueOnlyCouponCode: string;
  orderNumber: number;
}): Promise<TenantFixture> {
  const tenant = await basePrisma.tenant.create({
    data: {
      slug: params.slug,
      name: params.name,
      status: 'ACTIVE',
      planCode: 'PRO'
    }
  });

  await basePrisma.tenantDomain.create({
    data: {
      tenantId: tenant.id,
      domain: params.domain,
      isPrimary: true,
      sslStatus: 'ACTIVE',
      verifiedAt: new Date()
    }
  });

  const settings = await basePrisma.tenantSettings.create({
    data: {
      tenantId: tenant.id,
      openTime: '00:00',
      closeTime: '23:59'
    }
  });

  const branch = await basePrisma.branch.create({
    data: {
      tenantId: tenant.id,
      name: `${params.name} Centro`,
      address: 'Calle Demo 100',
      commune: 'Santiago',
      phone: '+56911111111',
      whatsapp: '56911111111',
      scheduleText: 'Lun a Dom 11:00 - 23:00',
      mapsUrl: 'https://maps.google.com'
    }
  });

  const category = await basePrisma.category.create({
    data: {
      tenantId: tenant.id,
      name: 'Promociones',
      slug: 'promociones',
      sortOrder: 1
    }
  });

  const product = await basePrisma.product.create({
    data: {
      tenantId: tenant.id,
      categoryId: category.id,
      name: params.productName,
      description: `Producto exclusivo de ${params.name}`,
      price: 9990,
      imageUrl: '/assets/products/test.jpg'
    }
  });

  const branchProduct = await basePrisma.branchProduct.create({
    data: {
      tenantId: tenant.id,
      branchId: branch.id,
      productId: product.id,
      isAvailable: true
    }
  });

  const sharedCouponCode = 'PROMO-COMPARTIDA';
  const coupon = await basePrisma.coupon.create({
    data: {
      tenantId: tenant.id,
      code: sharedCouponCode,
      description: `Cupón de ${params.name}`,
      discountType: 'PERCENT',
      discountValue: 10,
      isActive: true
    }
  });

  await basePrisma.coupon.create({
    data: {
      tenantId: tenant.id,
      code: params.uniqueOnlyCouponCode,
      description: `Cupón exclusivo de ${params.name}`,
      discountType: 'FIXED',
      discountValue: 1000,
      isActive: true
    }
  });

  const user = await basePrisma.user.create({
    data: {
      tenantId: tenant.id,
      email: 'cliente.compartido@example.com',
      googleId: 'google-oauth-shared-sub',
      firstName: 'Cliente',
      lastName: params.name,
      role: 'CLIENT',
      branchId: branch.id
    }
  });

  const address = await basePrisma.address.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      label: 'Casa',
      streetAndNumber: 'Av. Principal 123',
      isDefault: true
    }
  });

  const order = await basePrisma.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: params.orderNumber,
      userId: user.id,
      branchId: branch.id,
      subtotal: 9990,
      totalAmount: 11490,
      paymentMethod: 'EFECTIVO'
    }
  });

  const supportTicket = await basePrisma.supportTicket.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      branchId: branch.id,
      reason: 'CONSULTA',
      firstName: 'Cliente',
      phone: '+56911111111',
      email: 'cliente.compartido@example.com',
      orderOrigin: 'WEB',
      message: `Ticket de ${params.name}`
    }
  });

  const auditLog = await basePrisma.auditLog.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      branchId: branch.id,
      action: 'TEST_ACTION',
      details: `Audit de ${params.name}`
    }
  });

  const loyaltyGrant = await basePrisma.loyaltyGrant.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      branchId: branch.id,
      grantType: 'FREQUENT_CUSTOMER',
      periodKey: '2026-12',
      couponId: coupon.id,
      couponCode: coupon.code,
      discountType: 'PERCENT',
      discountValue: 10
    }
  });

  return {
    tenantId: tenant.id,
    slug: tenant.slug,
    domain: params.domain,
    settingsId: settings.id,
    branchId: branch.id,
    categoryId: category.id,
    productId: product.id,
    branchProductId: branchProduct.id,
    couponId: coupon.id,
    couponCode: sharedCouponCode,
    uniqueOnlyCouponCode: params.uniqueOnlyCouponCode,
    userId: user.id,
    addressId: address.id,
    orderId: order.id,
    supportTicketId: supportTicket.id,
    auditLogId: auditLog.id,
    loyaltyGrantId: loyaltyGrant.id
  };
}

describe('Módulo 1 — Aislamiento Multi-Tenant (tenantPrisma + resolveTenant + seed)', () => {
  const testSlugs = ['iso-tenant-a', 'iso-tenant-b', 'iso-tenant-suspended'];
  let server: http.Server;
  let port = 0;
  let tenantA!: TenantFixture;
  let tenantB!: TenantFixture;

  before(async () => {
    clearTenantCache();
    await cleanupTestTenantsBySlugs(testSlugs);

    tenantA = await seedTenantFixture({
      slug: 'iso-tenant-a',
      name: 'Marca A',
      domain: 'tenant-a.local',
      productName: 'Roll Exclusivo Marca A',
      uniqueOnlyCouponCode: 'SOLO-TENANT-A',
      orderNumber: 900001
    });

    tenantB = await seedTenantFixture({
      slug: 'iso-tenant-b',
      name: 'Marca B',
      domain: 'tenant-b.local',
      productName: 'Burger Exclusiva Marca B',
      uniqueOnlyCouponCode: 'SOLO-TENANT-B',
      orderNumber: 900001
    });

    const suspendedTenant = await basePrisma.tenant.create({
      data: {
        slug: 'iso-tenant-suspended',
        name: 'Marca Suspendida',
        status: 'SUSPENDED',
        planCode: 'BASE'
      }
    });
    await basePrisma.tenantDomain.create({
      data: {
        tenantId: suspendedTenant.id,
        domain: 'suspended.local',
        isPrimary: true,
        sslStatus: 'ACTIVE',
        verifiedAt: new Date()
      }
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        port = addr.port;
        resolve();
      });
    });
  });

  after(async () => {
    clearTenantCache();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await cleanupTestTenantsBySlugs(testSlugs);
    await basePrisma.$disconnect();
  });

  test('tenantPrisma aisla lecturas en los 12 modelos scoped y permite claves compuestas idénticas entre tenants', async () => {
    const prismaA = createTenantPrisma(basePrisma, tenantA.tenantId);

    const [
      settingsA,
      branchesA,
      categoriesA,
      productsA,
      branchProductsA,
      couponsA,
      ordersA,
      ticketsA,
      auditsA,
      grantsA,
      addressesA,
      usersA
    ] = await Promise.all([
      prismaA.tenantSettings.findMany(),
      prismaA.branch.findMany(),
      prismaA.category.findMany(),
      prismaA.product.findMany(),
      prismaA.branchProduct.findMany(),
      prismaA.coupon.findMany(),
      prismaA.order.findMany(),
      prismaA.supportTicket.findMany(),
      prismaA.auditLog.findMany(),
      prismaA.loyaltyGrant.findMany(),
      prismaA.address.findMany(),
      prismaA.user.findMany()
    ]);

    assert.equal(settingsA.length, 1);
    assert.equal(settingsA[0]?.tenantId, tenantA.tenantId);

    assert.equal(branchesA.length, 1);
    assert.equal(branchesA[0]?.id, tenantA.branchId);

    assert.equal(categoriesA.length, 1);
    assert.equal(categoriesA[0]?.id, tenantA.categoryId);

    assert.equal(productsA.length, 1);
    assert.equal(productsA[0]?.id, tenantA.productId);

    assert.equal(branchProductsA.length, 1);
    assert.equal(branchProductsA[0]?.id, tenantA.branchProductId);

    assert.equal(couponsA.length, 2);
    assert.ok(couponsA.every((c) => c.tenantId === tenantA.tenantId));

    assert.equal(ordersA.length, 1);
    assert.equal(ordersA[0]?.id, tenantA.orderId);
    assert.equal(ordersA[0]?.orderNumber, 900001);

    assert.equal(ticketsA.length, 1);
    assert.equal(ticketsA[0]?.id, tenantA.supportTicketId);

    assert.equal(auditsA.length, 1);
    assert.equal(auditsA[0]?.id, tenantA.auditLogId);

    assert.equal(grantsA.length, 1);
    assert.equal(grantsA[0]?.id, tenantA.loyaltyGrantId);

    assert.equal(addressesA.length, 1);
    assert.equal(addressesA[0]?.id, tenantA.addressId);

    assert.equal(usersA.length, 1);
    assert.equal(usersA[0]?.id, tenantA.userId);

    // Lectura puntual por ID de Tenant B desde prismaA debe retornar null
    const [crossProduct, crossOrder, crossUser, crossSettings] = await Promise.all([
      prismaA.product.findUnique({ where: { id: tenantB.productId } }),
      prismaA.order.findFirst({ where: { id: tenantB.orderId } }),
      prismaA.user.findUnique({ where: { id: tenantB.userId } }),
      prismaA.tenantSettings.findUnique({ where: { tenantId: tenantB.tenantId } })
    ]);
    assert.equal(crossProduct, null);
    assert.equal(crossOrder, null);
    assert.equal(crossUser, null);
    assert.equal(crossSettings, null);

    // Intentos de bypass explícito en where (tenantId directo o vía OR) deben devolver vacío/0
    const [forcedWhere, orBypass, countBypass] = await Promise.all([
      prismaA.product.findMany({ where: { tenantId: tenantB.tenantId } }),
      prismaA.product.findMany({
        where: { OR: [{ tenantId: tenantB.tenantId }, { id: tenantB.productId }] }
      }),
      prismaA.order.count({ where: { tenantId: tenantB.tenantId } })
    ]);
    assert.deepEqual(forcedWhere, []);
    assert.deepEqual(orBypass, []);
    assert.equal(countBypass, 0);
  });

  test('tenantPrisma bloquea mutaciones, eliminaciones, inyecciones cross-tenant y mantiene aislamiento en $transaction', async () => {
    const prismaA = createTenantPrisma(basePrisma, tenantA.tenantId);

    // update y delete sobre IDs de Tenant B deben fallar con P2025
    await assert.rejects(
      () =>
        prismaA.product.update({
          where: { id: tenantB.productId },
          data: { price: 1 }
        }),
      (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025'
    );

    await assert.rejects(
      () => prismaA.coupon.delete({ where: { id: tenantB.couponId } }),
      (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025'
    );

    // updateMany y deleteMany sobre IDs de Tenant B afectan 0 filas
    const [updMany, delMany] = await Promise.all([
      prismaA.order.updateMany({
        where: { id: tenantB.orderId },
        data: { customerNotes: 'hacked' }
      }),
      prismaA.branch.deleteMany({
        where: { id: tenantB.branchId }
      })
    ]);
    assert.equal(updMany.count, 0);
    assert.equal(delMany.count, 0);

    // Inyección explícita de tenantId en create y reasignación en update lanzan TENANT_ISOLATION_VIOLATION (403)
    await assert.rejects(
      () =>
        prismaA.category.create({
          data: {
            tenantId: tenantB.tenantId,
            name: 'Inyectada',
            slug: 'inyectada'
          }
        }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'TENANT_ISOLATION_VIOLATION'
    );

    await assert.rejects(
      () =>
        prismaA.product.update({
          where: { id: tenantA.productId },
          data: { tenantId: tenantB.tenantId }
        }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'TENANT_ISOLATION_VIOLATION'
    );

    // Transacción interactiva mantiene el aislamiento en lecturas y escrituras
    await prismaA.$transaction(async (tx) => {
      const txCrossProduct = await tx.product.findUnique({ where: { id: tenantB.productId } });
      assert.equal(txCrossProduct, null);

      const txCrossUpdate = await tx.product.updateMany({
        where: { id: tenantB.productId },
        data: { price: 1 }
      });
      assert.equal(txCrossUpdate.count, 0);
    });

    // Verificar en basePrisma que los registros de Tenant B siguen intactos
    const [intactProductB, intactOrderB, intactBranchB] = await Promise.all([
      basePrisma.product.findUnique({ where: { id: tenantB.productId } }),
      basePrisma.order.findUnique({ where: { id: tenantB.orderId } }),
      basePrisma.branch.findUnique({ where: { id: tenantB.branchId } })
    ]);
    assert.equal(intactProductB?.price, 9990);
    assert.equal(intactOrderB?.customerNotes, null);
    assert.ok(intactBranchB);
  });

  test('resolveTenant en Express resuelve por Host/Origin, ignora body/query y respeta X-Tenant-Slug solo en development', async () => {
    // 1. Host Tenant A vs Host Tenant B
    const resA = await sendHttpRequest(port, {
      path: '/api/products',
      headers: { Host: tenantA.domain }
    });
    assert.equal(resA.status, 200);
    const productsA = resA.body.products as Array<{ id: string; name: string }>;
    assert.equal(productsA.length, 1);
    assert.equal(productsA[0]?.id, tenantA.productId);
    assert.equal(productsA[0]?.name, 'Roll Exclusivo Marca A');

    const resB = await sendHttpRequest(port, {
      path: '/api/products',
      headers: { Host: tenantB.domain }
    });
    assert.equal(resB.status, 200);
    const productsB = resB.body.products as Array<{ id: string; name: string }>;
    assert.equal(productsB.length, 1);
    assert.equal(productsB[0]?.id, tenantB.productId);
    assert.equal(productsB[0]?.name, 'Burger Exclusiva Marca B');

    // 2. Host compartido de API + Origin del Tenant A
    const resOrigin = await sendHttpRequest(port, {
      path: '/api/products',
      headers: {
        Host: 'api.mountaincorp.local',
        Origin: `http://${tenantA.domain}`
      }
    });
    assert.equal(resOrigin.status, 200);
    const originProducts = resOrigin.body.products as Array<{ id: string }>;
    assert.equal(originProducts.length, 1);
    assert.equal(originProducts[0]?.id, tenantA.productId);

    // 3. Anti-IDOR: query ?tenantId=... no sobreescribe el tenant del Host
    const resQuerySpoof = await sendHttpRequest(port, {
      path: `/api/products?tenantId=${tenantB.tenantId}`,
      headers: { Host: tenantA.domain }
    });
    assert.equal(resQuerySpoof.status, 200);
    const spoofProducts = resQuerySpoof.body.products as Array<{ id: string }>;
    assert.equal(spoofProducts.length, 1);
    assert.equal(spoofProducts[0]?.id, tenantA.productId);

    // Anti-IDOR: body con tenantId de Tenant B bajo Host de Tenant A no accede al cupón de B
    const resBodySpoof = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/store/coupons/validate',
      headers: { Host: tenantA.domain },
      body: {
        tenantId: tenantB.tenantId,
        code: tenantB.uniqueOnlyCouponCode
      }
    });
    assert.equal(resBodySpoof.status, 404);

    // Host desconocido + ?tenantId=... o body { tenantId } devuelve 404 TENANT_NOT_FOUND
    const resUnknownHost = await sendHttpRequest(port, {
      method: 'POST',
      path: `/api/store/coupons/validate?tenantId=${tenantB.tenantId}`,
      headers: { Host: 'unknown.local' },
      body: {
        tenantId: tenantB.tenantId,
        code: tenantB.uniqueOnlyCouponCode
      }
    });
    assert.equal(resUnknownHost.status, 404);
    assert.equal(resUnknownHost.body.code, 'TENANT_NOT_FOUND');

    // 4. Fallback X-Tenant-Slug solo en NODE_ENV=development
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'development';
      clearTenantCache();
      const resDevSlug = await sendHttpRequest(port, {
        path: '/api/products',
        headers: {
          Host: 'localhost:3000',
          'X-Tenant-Slug': tenantB.slug
        }
      });
      assert.equal(resDevSlug.status, 200);
      const devProducts = resDevSlug.body.products as Array<{ id: string }>;
      assert.equal(devProducts.length, 1);
      assert.equal(devProducts[0]?.id, tenantB.productId);

      process.env.NODE_ENV = 'production';
      clearTenantCache();
      const resProdSlug = await sendHttpRequest(port, {
        path: '/api/products',
        headers: {
          Host: 'api.mountaincorp.local',
          'X-Tenant-Slug': tenantB.slug
        }
      });
      assert.equal(resProdSlug.status, 404);
      assert.equal(resProdSlug.body.code, 'TENANT_NOT_FOUND');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      clearTenantCache();
    }

    // 5. Tenant SUSPENDED devuelve 403 TENANT_SUSPENDED
    const resSuspended = await sendHttpRequest(port, {
      path: '/api/products',
      headers: { Host: 'suspended.local' }
    });
    assert.equal(resSuspended.status, 403);
    assert.equal(resSuspended.body.code, 'TENANT_SUSPENDED');
  });

  test('Seed oficial mantiene a 1010 Sushi Express como Tenant #1 (slug: 1010-sushi)', async () => {
    const tenant1 = await basePrisma.tenant.findUnique({
      where: { slug: '1010-sushi' },
      include: {
        domains: true,
        settings: true
      }
    });

    assert.ok(tenant1);
    assert.equal(tenant1.name, '1010 Sushi Express');
    assert.equal(tenant1.status, 'ACTIVE');
    assert.ok(tenant1.settings);
    assert.ok(tenant1.domains.some((d) => d.domain === '1010sushiexpress.cl' && d.isPrimary));

    const prismaT1 = createTenantPrisma(basePrisma, tenant1.id);
    const [branches, categories, products, coupons, users] = await Promise.all([
      prismaT1.branch.count(),
      prismaT1.category.count(),
      prismaT1.product.count(),
      prismaT1.coupon.count(),
      prismaT1.user.count()
    ]);

    assert.equal(branches, 3);
    assert.ok(categories > 0);
    assert.ok(products >= 40);
    assert.ok(coupons >= 2);
    assert.ok(users >= 4);
  });
});
