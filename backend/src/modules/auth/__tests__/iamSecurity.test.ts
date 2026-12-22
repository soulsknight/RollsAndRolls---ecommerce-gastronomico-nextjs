import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { after, before, describe } from 'node:test';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { CanonicalRole } from '../../../shared/types';
import { clearTenantCache } from '../../tenants/resolveTenant';
import {
  createRateLimiter,
  getJwtSecret,
  resetAllRateLimitStores,
  setGoogleOAuthIdentityResolverForTests,
  setPasswordResetObserverForTests,
  type PasswordResetDispatchNotice,
  type RateLimitEntry,
  type RateLimitStore
} from '../index';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: import('@prisma/client').PrismaClient;
};
const { buildAdminPasswordResetEmailHtml } = require('../../../config/mailer') as {
  buildAdminPasswordResetEmailHtml: (
    user: { firstName: string; email: string },
    options: { tenantName: string; resetUrl: string; ttlMinutes: number; baseUrl: string }
  ) => string;
};
const app = require('../../../app') as import('express').Express;

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
  cookies: Map<string, string>;
}

function parseSetCookies(setCookieHeader: string[] | string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  for (const raw of list) {
    const firstPart = raw.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = decodeURIComponent(firstPart.slice(eqIdx + 1).trim());
      map.set(name, val);
    }
  }
  return map;
}

function sendHttpRequest(
  port: number,
  options: {
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
    cookie?: string;
  }
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const method = options.method || 'GET';
    const payload = options.body ? JSON.stringify(options.body) : undefined;
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());

    const headers: Record<string, string> = {
      ...(options.headers || {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(isMutation && options.cookie && !options.headers?.['X-Requested-With']
        ? { 'X-Requested-With': 'XMLHttpRequest' }
        : {}),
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
        method,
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
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: parsed,
            cookies: parseSetCookies(res.headers['set-cookie'])
          });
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

  await basePrisma.passwordResetToken.deleteMany({ where: { tenantId: { in: tenantIds } } });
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

interface SeededUser {
  id: string;
  tenantId: string;
  email: string;
  role: CanonicalRole;
  branchId: string | null;
  tokenVersion: number;
  password: string;
}

interface IamTenantFixture {
  tenantId: string;
  slug: string;
  domain: string;
  branch1Id: string;
  branch2Id: string;
  productId: string;
  orderBranch1Id: string;
  orderBranch2Id: string;
  platformAdmin: SeededUser;
  tenantAdmin: SeededUser;
  branchAdmin: SeededUser;
  staff: SeededUser;
  kdsOperator: SeededUser;
  client: SeededUser;
  clientTurnstile: SeededUser;
  resetAdmin: SeededUser;
}

function buildCookieHeader(
  user: SeededUser,
  overrides: Partial<{ tenantId: string; tokenVersion: number }> = {}
): string {
  const token = jwt.sign(
    {
      id: user.id,
      tenantId: overrides.tenantId ?? user.tenantId,
      email: user.email,
      firstName: user.role,
      lastName: 'Test',
      role: user.role,
      branchId: user.branchId,
      tokenVersion: overrides.tokenVersion ?? user.tokenVersion
    },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: '1h' }
  );
  return `sushi_session=${encodeURIComponent(token)}`;
}

async function seedIamTenantFixture(params: {
  slug: string;
  name: string;
  domain: string;
}): Promise<IamTenantFixture> {
  const passwordPlain = 'TestPass2026!';
  const passwordHash = await bcrypt.hash(passwordPlain, 10);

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

  await basePrisma.tenantSettings.create({
    data: {
      tenantId: tenant.id,
      openTime: '00:00',
      closeTime: '23:59'
    }
  });

  const branch1 = await basePrisma.branch.create({
    data: {
      tenantId: tenant.id,
      name: `${params.name} Centro`,
      address: 'Av. Principal 101',
      commune: 'Rancagua',
      phone: '+56911111111',
      whatsapp: '56911111111',
      scheduleText: 'Lun a Dom 11:00 - 23:00',
      mapsUrl: 'https://maps.google.com',
      isOpen: true
    }
  });

  const branch2 = await basePrisma.branch.create({
    data: {
      tenantId: tenant.id,
      name: `${params.name} Norte`,
      address: 'Calle Norte 202',
      commune: 'San Fernando',
      phone: '+56922222222',
      whatsapp: '56922222222',
      scheduleText: 'Lun a Dom 11:00 - 23:00',
      mapsUrl: 'https://maps.google.com',
      isOpen: true
    }
  });

  const category = await basePrisma.category.create({
    data: {
      tenantId: tenant.id,
      name: 'Rolls',
      slug: 'rolls',
      sortOrder: 1
    }
  });

  const product = await basePrisma.product.create({
    data: {
      tenantId: tenant.id,
      categoryId: category.id,
      name: `Roll ${params.name}`,
      description: 'Producto de prueba IAM',
      price: 8900,
      imageUrl: '/assets/products/test.jpg',
      isAvailable: true
    }
  });

  await basePrisma.branchProduct.createMany({
    data: [
      { tenantId: tenant.id, branchId: branch1.id, productId: product.id, isAvailable: true },
      { tenantId: tenant.id, branchId: branch2.id, productId: product.id, isAvailable: true }
    ]
  });

  const createUser = async (
    emailLocal: string,
    role: CanonicalRole,
    branchId: string | null
  ): Promise<SeededUser> => {
    const email = `${emailLocal}@${params.slug}.cl`;
    const created = await basePrisma.user.create({
      data: {
        tenantId: tenant.id,
        email,
        passwordHash,
        firstName: emailLocal,
        lastName: params.name,
        emailVerified: true,
        role,
        branchId,
        isActive: true,
        tokenVersion: 0
      }
    });
    return {
      id: created.id,
      tenantId: created.tenantId,
      email: created.email,
      role,
      branchId: created.branchId,
      tokenVersion: created.tokenVersion,
      password: passwordPlain
    };
  };

  const platformAdmin = await createUser('platform.admin', 'PLATFORM_ADMIN', null);
  const tenantAdmin = await createUser('tenant.admin', 'TENANT_ADMIN', null);
  const branchAdmin = await createUser('branch.admin', 'BRANCH_ADMIN', branch1.id);
  const staff = await createUser('staff.local1', 'STAFF', branch1.id);
  const kdsOperator = await createUser('kds.local1', 'KDS_OPERATOR', branch1.id);
  const client = await createUser('client.user', 'CLIENT', null);
  const clientTurnstile = await createUser('client.turnstile', 'CLIENT', null);
  const resetAdmin = await createUser('reset.admin', 'TENANT_ADMIN', null);

  const orderBranch1 = await basePrisma.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: 800001,
      userId: client.id,
      branchId: branch1.id,
      deliveryType: 'PICKUP',
      deliveryFee: 0,
      subtotal: 8900,
      totalAmount: 8900,
      paymentMethod: 'EFECTIVO',
      paymentStatus: 'PAID',
      orderStatus: 'RECEIVED',
      items: {
        create: [
          {
            productId: product.id,
            productName: product.name,
            unitPrice: 8900,
            quantity: 1
          }
        ]
      }
    }
  });

  const orderBranch2 = await basePrisma.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: 800002,
      userId: client.id,
      branchId: branch2.id,
      deliveryType: 'PICKUP',
      deliveryFee: 0,
      subtotal: 8900,
      totalAmount: 8900,
      paymentMethod: 'EFECTIVO',
      paymentStatus: 'PAID',
      orderStatus: 'RECEIVED',
      items: {
        create: [
          {
            productId: product.id,
            productName: product.name,
            unitPrice: 8900,
            quantity: 1
          }
        ]
      }
    }
  });

  return {
    tenantId: tenant.id,
    slug: tenant.slug,
    domain: params.domain,
    branch1Id: branch1.id,
    branch2Id: branch2.id,
    productId: product.id,
    orderBranch1Id: orderBranch1.id,
    orderBranch2Id: orderBranch2.id,
    platformAdmin,
    tenantAdmin,
    branchAdmin,
    staff,
    kdsOperator,
    client,
    clientTurnstile,
    resetAdmin
  };
}

describe('Módulo 2 — IAM, RBAC 2.0, Lockout Persistente, Turnstile, Passwords y OAuth Multi-Tenant', () => {
  const testSlugs = ['iam-tenant-a', 'iam-tenant-b'];
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET
  };

  let server: http.Server;
  let port = 0;
  let tenantA!: IamTenantFixture;
  let tenantB!: IamTenantFixture;

  before(async () => {
    clearTenantCache();
    await resetAllRateLimitStores();
    await cleanupTestTenantsBySlugs(testSlugs);

    tenantA = await seedIamTenantFixture({
      slug: 'iam-tenant-a',
      name: 'Marca IAM A',
      domain: 'iam-tenant-a.local'
    });
    tenantB = await seedIamTenantFixture({
      slug: 'iam-tenant-b',
      name: 'Marca IAM B',
      domain: 'iam-tenant-b.local'
    });

    process.env.TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    process.env.TURNSTILE_SECRET_KEY = '1x0000000000000000000000000000000AA';
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        const token = bodyParams.get('response');
        const success = token === 'valid-turnstile-token';
        return new Response(
          JSON.stringify({
            success,
            'error-codes': success ? [] : ['invalid-input-response']
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        port = addr.port;
        resolve();
      });
    });
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    setGoogleOAuthIdentityResolverForTests(null);
    setPasswordResetObserverForTests(null);

    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }

    clearTenantCache();
    await resetAllRateLimitStores();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await cleanupTestTenantsBySlugs(testSlugs);
    await basePrisma.$disconnect();
  });

  test('1. Rechazo 403 cross-tenant de JWT, algoritmos HS256 estrictos y rutas /api/platform/*', async () => {
    const tenantAClientCookie = buildCookieHeader(tenantA.client);
    const tenantAAdminCookie = buildCookieHeader(tenantA.tenantAdmin);
    const tenantAPlatformCookie = buildCookieHeader(tenantA.platformAdmin);
    const tenantBAdminCookie = buildCookieHeader(tenantB.tenantAdmin);

    // JWT válido de Tenant A rechazado con 403 en Tenant B
    const [crossProfile, crossOrders, crossAnalytics] = await Promise.all([
      sendHttpRequest(port, {
        path: '/api/users/profile',
        headers: { Host: tenantB.domain },
        cookie: tenantAClientCookie
      }),
      sendHttpRequest(port, {
        path: '/api/orders/admin/all',
        headers: { Host: tenantB.domain },
        cookie: tenantAAdminCookie
      }),
      sendHttpRequest(port, {
        path: '/api/admin/analytics/history',
        headers: { Host: tenantB.domain },
        cookie: tenantAAdminCookie
      })
    ]);

    assert.equal(crossProfile.status, 403);
    assert.equal(crossProfile.body.code, 'TENANT_TOKEN_MISMATCH');
    assert.equal(crossOrders.status, 403);
    assert.equal(crossOrders.body.code, 'TENANT_TOKEN_MISMATCH');
    assert.equal(crossAnalytics.status, 403);
    assert.equal(crossAnalytics.body.code, 'TENANT_TOKEN_MISMATCH');

    // Incluso PLATFORM_ADMIN con JWT de Tenant A no puede acceder a rutas de Tenant B
    const platformCrossTenant = await sendHttpRequest(port, {
      path: '/api/orders/admin/all',
      headers: { Host: tenantB.domain },
      cookie: tenantAPlatformCookie
    });
    assert.equal(platformCrossTenant.status, 403);
    assert.equal(platformCrossTenant.body.code, 'TENANT_TOKEN_MISMATCH');

    // En /api/platform/*, PLATFORM_ADMIN opera sin TenantDomain; el resto recibe 403
    const [platformOk, tenantDenied, branchDenied, staffDenied, clientDenied] = await Promise.all([
      sendHttpRequest(port, {
        path: '/api/platform/me',
        headers: { Host: 'platform.mountaincorp.local' },
        cookie: tenantAPlatformCookie
      }),
      sendHttpRequest(port, {
        path: '/api/platform/me',
        headers: { Host: 'platform.mountaincorp.local' },
        cookie: tenantBAdminCookie
      }),
      sendHttpRequest(port, {
        path: '/api/platform/me',
        headers: { Host: 'platform.mountaincorp.local' },
        cookie: buildCookieHeader(tenantA.branchAdmin)
      }),
      sendHttpRequest(port, {
        path: '/api/platform/me',
        headers: { Host: 'platform.mountaincorp.local' },
        cookie: buildCookieHeader(tenantA.staff)
      }),
      sendHttpRequest(port, {
        path: '/api/platform/me',
        headers: { Host: 'platform.mountaincorp.local' },
        cookie: tenantAClientCookie
      })
    ]);

    assert.equal(platformOk.status, 200);
    assert.equal(platformOk.body.scope, 'PLATFORM');
    assert.equal((platformOk.body.user as { role: string }).role, 'PLATFORM_ADMIN');
    assert.equal(tenantDenied.status, 403);
    assert.equal(branchDenied.status, 403);
    assert.equal(staffDenied.status, 403);
    assert.equal(clientDenied.status, 403);

    // Rechazar algoritmos distintos a HS256 (HS512 y alg=none)
    const hs512Token = jwt.sign(
      {
        id: tenantA.client.id,
        tenantId: tenantA.tenantId,
        email: tenantA.client.email,
        firstName: 'Alg',
        lastName: 'Test',
        role: 'CLIENT',
        branchId: null,
        tokenVersion: tenantA.client.tokenVersion
      },
      getJwtSecret(),
      { algorithm: 'HS512', expiresIn: '1h' }
    );
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const nonePayload = Buffer.from(
      JSON.stringify({
        id: tenantA.client.id,
        tenantId: tenantA.tenantId,
        role: 'CLIENT',
        tokenVersion: tenantA.client.tokenVersion
      })
    ).toString('base64url');
    const noneToken = `${noneHeader}.${nonePayload}.`;

    const [resHs512, resAlgNone] = await Promise.all([
      sendHttpRequest(port, {
        path: '/api/users/profile',
        headers: { Host: tenantA.domain },
        cookie: `sushi_session=${encodeURIComponent(hs512Token)}`
      }),
      sendHttpRequest(port, {
        path: '/api/users/profile',
        headers: { Host: tenantA.domain },
        cookie: `sushi_session=${encodeURIComponent(noneToken)}`
      })
    ]);
    assert.equal(resHs512.status, 401);
    assert.equal(resAlgNone.status, 401);
  });

  test('2. RBAC jerárquico y aislamiento por sucursal (TENANT_ADMIN, BRANCH_ADMIN, STAFF, KDS_OPERATOR, CLIENT)', async () => {
    const tenantAdminCookie = buildCookieHeader(tenantA.tenantAdmin);
    const branchAdminCookie = buildCookieHeader(tenantA.branchAdmin);
    const staffCookie = buildCookieHeader(tenantA.staff);
    const kdsCookie = buildCookieHeader(tenantA.kdsOperator);
    const clientCookie = buildCookieHeader(tenantA.client);

    // TENANT_ADMIN: gestión global del tenant y acceso a sucursal 2
    const [usersListRes, adminAnalyticsRes, adminOrderB2Res] = await Promise.all([
      sendHttpRequest(port, {
        path: '/api/admin/users',
        headers: { Host: tenantA.domain },
        cookie: tenantAdminCookie
      }),
      sendHttpRequest(port, {
        path: '/api/admin/analytics/history',
        headers: { Host: tenantA.domain },
        cookie: tenantAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'PATCH',
        path: `/api/orders/admin/${tenantA.orderBranch2Id}/status`,
        headers: { Host: tenantA.domain },
        cookie: tenantAdminCookie,
        body: { orderStatus: 'COOKING' }
      })
    ]);

    assert.equal(usersListRes.status, 200);
    const listedUsers = usersListRes.body.users as Array<Record<string, unknown>>;
    assert.ok(listedUsers.some((u) => u.role === 'STAFF'));
    assert.ok(listedUsers.some((u) => u.role === 'KDS_OPERATOR'));
    assert.ok(listedUsers.every((u) => !('passwordHash' in u) && !('tokenVersion' in u)));
    assert.equal(adminAnalyticsRes.status, 200);
    assert.equal(adminAnalyticsRes.body.enforcedBranchId, null);
    assert.equal(adminOrderB2Res.status, 200);

    // BRANCH_ADMIN (branch1): ve analíticas forzadas a su local, opera branch1, bloqueado en branch2 y /admin/users
    const [branchAnalyticsRes, branchOrder1Res, branchUsersDenied, branchOrder2Denied, branchEdit2Denied] =
      await Promise.all([
        sendHttpRequest(port, {
          path: `/api/admin/analytics/history?branchId=${tenantA.branch2Id}`,
          headers: { Host: tenantA.domain },
          cookie: branchAdminCookie
        }),
        sendHttpRequest(port, {
          method: 'PATCH',
          path: `/api/orders/admin/${tenantA.orderBranch1Id}/status`,
          headers: { Host: tenantA.domain },
          cookie: branchAdminCookie,
          body: { orderStatus: 'COOKING' }
        }),
        sendHttpRequest(port, {
          path: '/api/admin/users',
          headers: { Host: tenantA.domain },
          cookie: branchAdminCookie
        }),
        sendHttpRequest(port, {
          method: 'PATCH',
          path: `/api/orders/admin/${tenantA.orderBranch2Id}/status`,
          headers: { Host: tenantA.domain },
          cookie: branchAdminCookie,
          body: { orderStatus: 'READY' }
        }),
        sendHttpRequest(port, {
          method: 'PUT',
          path: `/api/store/branches/${tenantA.branch2Id}`,
          headers: { Host: tenantA.domain },
          cookie: branchAdminCookie,
          body: { isOpen: false }
        })
      ]);

    assert.equal(branchAnalyticsRes.status, 200);
    assert.equal(branchAnalyticsRes.body.enforcedBranchId, tenantA.branch1Id);
    assert.equal(branchAnalyticsRes.body.selectedBranchId, tenantA.branch1Id);
    assert.equal(branchOrder1Res.status, 200);
    assert.equal(branchUsersDenied.status, 403);
    assert.equal(branchOrder2Denied.status, 403);
    assert.equal(branchEdit2Denied.status, 403);

    // STAFF (branch1): opera KDS + venta manual en su sucursal, bloqueado en finanzas, settings y sucursal 2
    const [
      staffOrdersRes,
      staffManualOrderRes,
      staffOrder2Denied,
      staffAnalyticsDenied,
      staffSettingsDenied,
      staffUsersDenied
    ] = await Promise.all([
      sendHttpRequest(port, {
        path: `/api/orders/admin/all?branchId=${tenantA.branch2Id}`,
        headers: { Host: tenantA.domain },
        cookie: staffCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/admin/orders/manual',
        headers: { Host: tenantA.domain },
        cookie: staffCookie,
        body: {
          channel: 'PRESENCIAL',
          paymentMethod: 'EFECTIVO',
          deliveryType: 'PICKUP',
          customerName: 'Cliente Caja Staff',
          items: [{ productId: tenantA.productId, quantity: 1 }]
        }
      }),
      sendHttpRequest(port, {
        method: 'PATCH',
        path: `/api/orders/admin/${tenantA.orderBranch2Id}/status`,
        headers: { Host: tenantA.domain },
        cookie: staffCookie,
        body: { orderStatus: 'READY' }
      }),
      sendHttpRequest(port, {
        path: '/api/admin/analytics/history',
        headers: { Host: tenantA.domain },
        cookie: staffCookie
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/store/settings',
        headers: { Host: tenantA.domain },
        cookie: staffCookie,
        body: { isManuallyPaused: true }
      }),
      sendHttpRequest(port, {
        path: '/api/admin/users',
        headers: { Host: tenantA.domain },
        cookie: staffCookie
      })
    ]);

    assert.equal(staffOrdersRes.status, 200);
    assert.equal(staffOrdersRes.body.enforcedBranchId, tenantA.branch1Id);
    assert.equal(staffManualOrderRes.status, 201);
    const createdManualOrder = staffManualOrderRes.body.order as { id: string; branchId: string };
    assert.equal(createdManualOrder.branchId, tenantA.branch1Id);
    assert.equal(staffOrder2Denied.status, 403);
    assert.equal(staffAnalyticsDenied.status, 403);
    assert.equal(staffSettingsDenied.status, 403);
    assert.equal(staffUsersDenied.status, 403);

    // KDS_OPERATOR (branch1): avanza comanda en su sucursal, bloqueado en finanzas, users y sucursal 2
    const [kdsOrdersRes, kdsAdvanceRes, kdsOrder2Denied, kdsAnalyticsDenied, kdsUsersDenied] =
      await Promise.all([
        sendHttpRequest(port, {
          path: '/api/orders/admin/all',
          headers: { Host: tenantA.domain },
          cookie: kdsCookie
        }),
        sendHttpRequest(port, {
          method: 'PATCH',
          path: `/api/orders/admin/${createdManualOrder.id}/status`,
          headers: { Host: tenantA.domain },
          cookie: kdsCookie,
          body: { orderStatus: 'READY' }
        }),
        sendHttpRequest(port, {
          method: 'PATCH',
          path: `/api/orders/admin/${tenantA.orderBranch2Id}/status`,
          headers: { Host: tenantA.domain },
          cookie: kdsCookie,
          body: { orderStatus: 'READY' }
        }),
        sendHttpRequest(port, {
          path: '/api/admin/analytics/history',
          headers: { Host: tenantA.domain },
          cookie: kdsCookie
        }),
        sendHttpRequest(port, {
          path: '/api/admin/users',
          headers: { Host: tenantA.domain },
          cookie: kdsCookie
        })
      ]);

    assert.equal(kdsOrdersRes.status, 200);
    assert.equal(kdsOrdersRes.body.enforcedBranchId, tenantA.branch1Id);
    assert.equal(kdsAdvanceRes.status, 200);
    assert.equal(kdsOrder2Denied.status, 403);
    assert.equal(kdsAnalyticsDenied.status, 403);
    assert.equal(kdsUsersDenied.status, 403);

    // CLIENT bloqueado en cualquier ruta administrativa/operativa
    const [clientOrdersDenied, clientAnalyticsDenied, clientUsersDenied, clientChangePassDenied] =
      await Promise.all([
        sendHttpRequest(port, {
          path: '/api/orders/admin/all',
          headers: { Host: tenantA.domain },
          cookie: clientCookie
        }),
        sendHttpRequest(port, {
          path: '/api/admin/analytics/history',
          headers: { Host: tenantA.domain },
          cookie: clientCookie
        }),
        sendHttpRequest(port, {
          path: '/api/admin/users',
          headers: { Host: tenantA.domain },
          cookie: clientCookie
        }),
        sendHttpRequest(port, {
          method: 'POST',
          path: '/api/admin/change-password',
          headers: { Host: tenantA.domain },
          cookie: clientCookie,
          body: { currentPassword: tenantA.client.password, newPassword: 'NewClientPass2026!' }
        })
      ]);

    assert.equal(clientOrdersDenied.status, 403);
    assert.equal(clientAnalyticsDenied.status, 403);
    assert.equal(clientUsersDenied.status, 403);
    assert.equal(clientChangePassDenied.status, 403);
  });

  test('3. Bloqueo persistente en PostgreSQL + AuditLog + contrato pluggable RateLimitStore', async () => {
    await resetAllRateLimitStores();

    // 4 intentos fallidos incrementan failedLoginAttempts sin bloquear todavía
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await sendHttpRequest(port, {
        method: 'POST',
        path: '/api/auth/admin/login',
        headers: { Host: tenantA.domain },
        body: {
          email: tenantA.branchAdmin.email,
          password: 'WrongPassword123!',
          turnstileToken: 'valid-turnstile-token'
        }
      });
      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'INVALID_CREDENTIALS');
    }

    // 5to intento fallido bloquea la cuenta en PostgreSQL y registra AuditLog
    const fifthRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.branchAdmin.email,
        password: 'WrongPassword123!',
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(fifthRes.status, 423);
    assert.equal(fifthRes.body.code, 'ACCOUNT_LOCKED');
    assert.ok(Number(fifthRes.headers['retry-after']) > 0);

    const dbUserAfterLock = await basePrisma.user.findUnique({
      where: { id: tenantA.branchAdmin.id },
      select: { failedLoginAttempts: true, lockedUntil: true }
    });
    assert.equal(dbUserAfterLock?.failedLoginAttempts, 5);
    assert.ok(dbUserAfterLock?.lockedUntil && dbUserAfterLock.lockedUntil > new Date());

    // Simular reinicio del servidor limpiando rate limiters en memoria
    await resetAllRateLimitStores();

    // Incluso con la contraseña CORRECTA, el bloqueo persistente en PostgreSQL rechaza con 423
    const lockedCorrectRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.branchAdmin.email,
        password: tenantA.branchAdmin.password,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(lockedCorrectRes.status, 423);
    assert.equal(lockedCorrectRes.body.code, 'ACCOUNT_LOCKED');

    const auditActions = await basePrisma.auditLog.findMany({
      where: { tenantId: tenantA.tenantId, userId: tenantA.branchAdmin.id },
      select: { action: true }
    });
    const actionNames = auditActions.map((a) => a.action);
    assert.equal(actionNames.filter((a) => a === 'LOGIN_FAILED').length, 5);
    assert.ok(actionNames.includes('ACCOUNT_LOCKED'));
    assert.ok(actionNames.includes('LOGIN_LOCKED_ATTEMPT'));

    // Contrato pluggable RateLimitStore (listo para Redis/Upstash)
    const fakeRedisBuckets = new Map<string, RateLimitEntry>();
    let incrementCalls = 0;
    const customRedisLikeStore: RateLimitStore = {
      driver: 'redis-mock',
      async increment(key: string, windowMs: number): Promise<RateLimitEntry> {
        incrementCalls += 1;
        const current = fakeRedisBuckets.get(key);
        const now = Date.now();
        const next: RateLimitEntry =
          !current || now >= current.resetAt
            ? { count: 1, resetAt: now + windowMs }
            : { count: current.count + 1, resetAt: current.resetAt };
        fakeRedisBuckets.set(key, next);
        return next;
      },
      async get(key: string): Promise<RateLimitEntry | null> {
        return fakeRedisBuckets.get(key) ?? null;
      },
      async reset(key: string): Promise<void> {
        fakeRedisBuckets.delete(key);
      },
      async clear(): Promise<void> {
        fakeRedisBuckets.clear();
      }
    };

    const customLimiter = createRateLimiter({
      store: customRedisLikeStore,
      max: 2,
      windowMs: 60_000,
      keyGenerator: () => ['custom-redis-key']
    });

    const invokeLimiter = (): Promise<{ nextCalled: boolean; statusCode: number; body: unknown }> =>
      new Promise((resolve, reject) => {
        const fakeReq = { ip: '10.0.0.1', body: {} } as unknown as import('express').Request;
        let statusCode = 200;
        const fakeRes = {
          setHeader() {
            return fakeRes;
          },
          status(code: number) {
            statusCode = code;
            return fakeRes;
          },
          json(payload: unknown) {
            resolve({ nextCalled: false, statusCode, body: payload });
            return fakeRes;
          }
        } as unknown as import('express').Response;

        customLimiter(fakeReq, fakeRes, (err?: unknown) => {
          if (err) reject(err);
          else resolve({ nextCalled: true, statusCode: 200, body: null });
        });
      });

    const call1 = await invokeLimiter();
    const call2 = await invokeLimiter();
    const call3 = await invokeLimiter();
    assert.equal(call1.nextCalled, true);
    assert.equal(call2.nextCalled, true);
    assert.equal(call3.nextCalled, false);
    assert.equal(call3.statusCode, 429);
    assert.equal(incrementCalls, 3);
  });

  test('4. Cloudflare Turnstile obligatorio en admin-login y activado tras 2 fallos en login de clientes', async () => {
    await resetAllRateLimitStores();

    // admin-login sin token o con token inválido -> 400 CAPTCHA_FAILED
    const adminNoToken = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin-login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.tenantAdmin.email,
        password: tenantA.tenantAdmin.password
      }
    });
    assert.equal(adminNoToken.status, 400);
    assert.equal(adminNoToken.body.code, 'CAPTCHA_FAILED');

    const adminBadToken = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin-login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.tenantAdmin.email,
        password: tenantA.tenantAdmin.password,
        turnstileToken: 'invalid-bot-token'
      }
    });
    assert.equal(adminBadToken.status, 400);
    assert.equal(adminBadToken.body.code, 'CAPTCHA_FAILED');

    const adminValidLogin = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin-login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.tenantAdmin.email,
        password: tenantA.tenantAdmin.password,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(adminValidLogin.status, 200);
    assert.ok(adminValidLogin.cookies.has('sushi_session'));

    // Login de cliente: 1er y 2do fallo sin Turnstile
    const clientFail1 = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.clientTurnstile.email,
        password: 'WrongPassword1!'
      }
    });
    assert.equal(clientFail1.status, 401);
    assert.equal(clientFail1.body.requiresCaptcha, false);

    const clientFail2 = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.clientTurnstile.email,
        password: 'WrongPassword2!'
      }
    });
    assert.equal(clientFail2.status, 401);
    assert.equal(clientFail2.body.requiresCaptcha, true);

    // 3er intento con contraseña CORRECTA pero SIN Turnstile -> bloqueado con 400 CAPTCHA_REQUIRED
    const clientNoCaptcha = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.clientTurnstile.email,
        password: tenantA.clientTurnstile.password
      }
    });
    assert.equal(clientNoCaptcha.status, 400);
    assert.equal(clientNoCaptcha.body.code, 'CAPTCHA_REQUIRED');
    assert.equal(clientNoCaptcha.body.requiresCaptcha, true);

    // 4to intento con token inválido -> 400 CAPTCHA_REQUIRED
    const clientBadCaptcha = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.clientTurnstile.email,
        password: tenantA.clientTurnstile.password,
        turnstileToken: 'bad-token'
      }
    });
    assert.equal(clientBadCaptcha.status, 400);
    assert.equal(clientBadCaptcha.body.code, 'CAPTCHA_REQUIRED');

    // Con Turnstile válido + contraseña correcta -> 200 y reseteo de failedLoginAttempts
    const clientSuccess = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.clientTurnstile.email,
        password: tenantA.clientTurnstile.password,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(clientSuccess.status, 200);
    assert.ok(clientSuccess.cookies.has('sushi_session'));

    const resetUser = await basePrisma.user.findUnique({
      where: { id: tenantA.clientTurnstile.id },
      select: { failedLoginAttempts: true, lockedUntil: true }
    });
    assert.equal(resetUser?.failedLoginAttempts, 0);
    assert.equal(resetUser?.lockedUntil, null);
  });

  test('5. Olvidé mi contraseña (15 min, escape HTML, rate limit, Turnstile) y Cambiar contraseña invalidan sesiones previas', async () => {
    await resetAllRateLimitStores();

    // Verificar escape HTML en plantilla de recuperación
    const xssHtml = buildAdminPasswordResetEmailHtml(
      { firstName: '<script>alert("xss")</script>', email: tenantA.resetAdmin.email },
      {
        tenantName: '<img src=x onerror=alert(1)>',
        resetUrl: `https://${tenantA.domain}/admin-login.html?resetToken=abcdef`,
        ttlMinutes: 15,
        baseUrl: `https://${tenantA.domain}`
      }
    );
    assert.ok(!xssHtml.includes('<script>alert("xss")</script>'));
    assert.ok(!xssHtml.includes('<img src=x onerror=alert(1)>'));
    assert.ok(xssHtml.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.ok(xssHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));

    // Iniciar sesión previa para verificar revocación tras reset
    const preResetLogin = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.resetAdmin.email,
        password: tenantA.resetAdmin.password,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(preResetLogin.status, 200);
    const preResetCookie = `sushi_session=${encodeURIComponent(preResetLogin.cookies.get('sushi_session') || '')}`;

    // forgot-password sin Turnstile -> 400
    const forgotNoCaptcha = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/forgot-password',
      headers: { Host: tenantA.domain },
      body: { email: tenantA.resetAdmin.email }
    });
    assert.equal(forgotNoCaptcha.status, 400);
    assert.equal(forgotNoCaptcha.body.code, 'CAPTCHA_FAILED');

    // Resetear rate limit después del intento sin captcha y capturar token emitido
    await resetAllRateLimitStores();
    let capturedNotice: PasswordResetDispatchNotice | null = null;
    setPasswordResetObserverForTests((notice) => {
      capturedNotice = notice;
    });

    const forgotOk = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/forgot-password',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.resetAdmin.email,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(forgotOk.status, 200);
    assert.ok(capturedNotice);
    const issuedToken = (capturedNotice as PasswordResetDispatchNotice).rawToken;
    const ttlDiffMs = (capturedNotice as PasswordResetDispatchNotice).expiresAt.getTime() - Date.now();
    assert.ok(ttlDiffMs > 13 * 60_000 && ttlDiffMs <= 15 * 60_000 + 5_000);

    // Rate limit estricto en forgot-password: 2do y 3er llamado 200, 4to llamado 429
    const forgot2 = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/forgot-password',
      headers: { Host: tenantA.domain },
      body: { email: tenantA.resetAdmin.email, turnstileToken: 'valid-turnstile-token' }
    });
    const forgot3 = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/forgot-password',
      headers: { Host: tenantA.domain },
      body: { email: tenantA.resetAdmin.email, turnstileToken: 'valid-turnstile-token' }
    });
    const forgot4 = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/forgot-password',
      headers: { Host: tenantA.domain },
      body: { email: tenantA.resetAdmin.email, turnstileToken: 'valid-turnstile-token' }
    });
    assert.equal(forgot2.status, 200);
    assert.equal(forgot3.status, 200);
    assert.equal(forgot4.status, 429);

    const latestToken = (capturedNotice as PasswordResetDispatchNotice).rawToken;
    setPasswordResetObserverForTests(null);
    assert.notEqual(latestToken, issuedToken);

    // Token de Tenant A rechazado en Tenant B
    const resetWrongTenant = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/reset-password',
      headers: { Host: tenantB.domain },
      body: { token: latestToken, newPassword: 'ResetStrong2026!' }
    });
    assert.equal(resetWrongTenant.status, 400);
    assert.equal(resetWrongTenant.body.code, 'INVALID_RESET_TOKEN');

    // Token expirado -> 400 RESET_TOKEN_EXPIRED
    const expiredRawToken = crypto.randomBytes(32).toString('hex');
    const expiredHash = crypto.createHash('sha256').update(expiredRawToken).digest('hex');
    await basePrisma.passwordResetToken.create({
      data: {
        userId: tenantA.resetAdmin.id,
        tenantId: tenantA.tenantId,
        tokenHash: expiredHash,
        expiresAt: new Date(Date.now() - 60_000)
      }
    });
    const resetExpiredRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/reset-password',
      headers: { Host: tenantA.domain },
      body: { token: expiredRawToken, newPassword: 'ResetStrong2026!' }
    });
    assert.equal(resetExpiredRes.status, 400);
    assert.equal(resetExpiredRes.body.code, 'RESET_TOKEN_EXPIRED');

    // Consumir token válido -> actualiza contraseña, incrementa tokenVersion e invalida sesión previa
    const newPasswordAfterReset = 'ResetStrong2026!';
    const resetSuccess = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/reset-password',
      headers: { Host: tenantA.domain },
      body: { token: latestToken, newPassword: newPasswordAfterReset }
    });
    assert.equal(resetSuccess.status, 200);
    assert.equal(resetSuccess.body.sessionRevoked, true);

    // Reutilizar el mismo token -> 400 RESET_TOKEN_USED (un solo uso)
    const resetReuse = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/reset-password',
      headers: { Host: tenantA.domain },
      body: { token: latestToken, newPassword: 'AnotherStrong2026!' }
    });
    assert.equal(resetReuse.status, 400);
    assert.equal(resetReuse.body.code, 'RESET_TOKEN_USED');

    // Sesión anterior al reset quedó revocada por tokenVersion
    const preResetCheck = await sendHttpRequest(port, {
      path: '/api/orders/admin/all',
      headers: { Host: tenantA.domain },
      cookie: preResetCookie
    });
    assert.equal(preResetCheck.status, 401);
    assert.equal(preResetCheck.body.code, 'TOKEN_REVOKED');

    // Abrir 2 sesiones nuevas con la contraseña recién restablecida
    await resetAllRateLimitStores();
    const loginSession1 = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.resetAdmin.email,
        password: newPasswordAfterReset,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    const loginSession2 = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.resetAdmin.email,
        password: newPasswordAfterReset,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(loginSession1.status, 200);
    assert.equal(loginSession2.status, 200);
    const cookie1 = `sushi_session=${encodeURIComponent(loginSession1.cookies.get('sushi_session') || '')}`;
    const cookie2 = `sushi_session=${encodeURIComponent(loginSession2.cookies.get('sushi_session') || '')}`;

    // Cambio de contraseña desde panel admin: exige contraseña actual y distinta a la actual
    const wrongCurrentRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/admin/change-password',
      headers: { Host: tenantA.domain },
      cookie: cookie1,
      body: {
        currentPassword: 'WrongCurrentPassword!',
        newPassword: 'ChangedStrong2026!'
      }
    });
    assert.equal(wrongCurrentRes.status, 401);
    assert.equal(wrongCurrentRes.body.code, 'INVALID_CURRENT_PASSWORD');

    const samePasswordRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/admin/change-password',
      headers: { Host: tenantA.domain },
      cookie: cookie1,
      body: {
        currentPassword: newPasswordAfterReset,
        newPassword: newPasswordAfterReset
      }
    });
    assert.equal(samePasswordRes.status, 400);
    assert.equal(samePasswordRes.body.code, 'SAME_PASSWORD');

    // Cambio válido invalida TODAS las sesiones activas (cookie1 y cookie2)
    const finalPassword = 'ChangedStrong2026!';
    const changeOkRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/admin/change-password',
      headers: { Host: tenantA.domain },
      cookie: cookie1,
      body: {
        currentPassword: newPasswordAfterReset,
        newPassword: finalPassword
      }
    });
    assert.equal(changeOkRes.status, 200);
    assert.equal(changeOkRes.body.sessionRevoked, true);

    const [checkCookie1, checkCookie2] = await Promise.all([
      sendHttpRequest(port, {
        path: '/api/orders/admin/all',
        headers: { Host: tenantA.domain },
        cookie: cookie1
      }),
      sendHttpRequest(port, {
        path: '/api/orders/admin/all',
        headers: { Host: tenantA.domain },
        cookie: cookie2
      })
    ]);
    assert.equal(checkCookie1.status, 401);
    assert.equal(checkCookie1.body.code, 'TOKEN_REVOKED');
    assert.equal(checkCookie2.status, 401);
    assert.equal(checkCookie2.body.code, 'TOKEN_REVOKED');

    // Login con la nueva contraseña funciona correctamente
    const postChangeLogin = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/auth/admin/login',
      headers: { Host: tenantA.domain },
      body: {
        email: tenantA.resetAdmin.email,
        password: finalPassword,
        turnstileToken: 'valid-turnstile-token'
      }
    });
    assert.equal(postChangeLogin.status, 200);
    const freshCookie = `sushi_session=${encodeURIComponent(postChangeLogin.cookies.get('sushi_session') || '')}`;
    const postChangeAccess = await sendHttpRequest(port, {
      path: '/api/orders/admin/all',
      headers: { Host: tenantA.domain },
      cookie: freshCookie
    });
    assert.equal(postChangeAccess.status, 200);
  });

  test('6. Google OAuth2 multi-tenant con estado firmado y returnOrigin validado contra TenantDomain', async () => {
    // 1. Iniciar OAuth en Tenant A emite 302 con state firmado preservando tenantId y returnOrigin
    const redirectRes = await sendHttpRequest(port, {
      path: `/api/auth/google?returnOrigin=${encodeURIComponent(`http://${tenantA.domain}`)}`,
      headers: { Host: tenantA.domain }
    });
    assert.equal(redirectRes.status, 302);
    const location = String(redirectRes.headers.location || '');
    assert.ok(location.startsWith('https://accounts.google.com/'));

    const stateParam = new URL(location).searchParams.get('state') || '';
    const nonceCookie = redirectRes.cookies.get('sushi_oauth_state') || '';
    assert.ok(stateParam);
    assert.ok(nonceCookie);

    const decodedState = jwt.verify(stateParam, getJwtSecret(), { algorithms: ['HS256'] }) as {
      tenantId: string;
      tenantSlug: string;
      returnOrigin: string;
      nonce: string;
    };
    assert.equal(decodedState.tenantId, tenantA.tenantId);
    assert.equal(decodedState.tenantSlug, tenantA.slug);
    assert.equal(decodedState.returnOrigin, `http://${tenantA.domain}`);
    assert.equal(decodedState.nonce, nonceCookie);

    // 2. returnOrigin malicioso o de otro tenant es rechazado
    const [evilOriginRes, crossTenantOriginRes] = await Promise.all([
      sendHttpRequest(port, {
        path: `/api/auth/google?returnOrigin=${encodeURIComponent('https://evil.attacker.com')}`,
        headers: { Host: tenantA.domain }
      }),
      sendHttpRequest(port, {
        path: `/api/auth/google?returnOrigin=${encodeURIComponent(`http://${tenantB.domain}`)}`,
        headers: { Host: tenantA.domain }
      })
    ]);
    assert.equal(evilOriginRes.status, 400);
    assert.equal(evilOriginRes.body.code, 'INVALID_RETURN_ORIGIN');
    assert.equal(crossTenantOriginRes.status, 400);
    assert.equal(crossTenantOriginRes.body.code, 'INVALID_RETURN_ORIGIN');

    // 3. Callback con state válido en host compartido crea usuario CLIENT solo en Tenant A y emite JWT del Tenant A
    setGoogleOAuthIdentityResolverForTests(async () => ({
      googleId: 'google-sub-multi-tenant-1',
      email: 'oauth.cliente@example.com',
      firstName: 'Camila',
      lastName: 'OAuth',
      emailVerified: true
    }));

    const callbackRes = await sendHttpRequest(port, {
      path: `/api/auth/google/callback?code=oauth-code-123&state=${encodeURIComponent(stateParam)}`,
      headers: { Host: 'api.mountaincorp.local' },
      cookie: `sushi_oauth_state=${encodeURIComponent(nonceCookie)}`
    });
    assert.equal(callbackRes.status, 302);
    assert.equal(callbackRes.headers.location, `http://${tenantA.domain}/perfil.html?login=success`);
    const oauthSessionToken = callbackRes.cookies.get('sushi_session') || '';
    assert.ok(oauthSessionToken);

    const decodedJwt = jwt.verify(oauthSessionToken, getJwtSecret(), { algorithms: ['HS256'] }) as {
      tenantId: string;
      role: string;
      email: string;
    };
    assert.equal(decodedJwt.tenantId, tenantA.tenantId);
    assert.equal(decodedJwt.role, 'CLIENT');
    assert.equal(decodedJwt.email, 'oauth.cliente@example.com');

    // Usuario existe en Tenant A y NO en Tenant B
    const [userInA, userInB] = await Promise.all([
      basePrisma.user.findUnique({
        where: { tenantId_email: { tenantId: tenantA.tenantId, email: 'oauth.cliente@example.com' } }
      }),
      basePrisma.user.findUnique({
        where: { tenantId_email: { tenantId: tenantB.tenantId, email: 'oauth.cliente@example.com' } }
      })
    ]);
    assert.ok(userInA);
    assert.equal(userInB, null);

    // Cookie emitida por OAuth funciona en Tenant A y da 403 en Tenant B
    const oauthCookie = `sushi_session=${encodeURIComponent(oauthSessionToken)}`;
    const [profileA, profileB] = await Promise.all([
      sendHttpRequest(port, {
        path: '/api/users/profile',
        headers: { Host: tenantA.domain },
        cookie: oauthCookie
      }),
      sendHttpRequest(port, {
        path: '/api/users/profile',
        headers: { Host: tenantB.domain },
        cookie: oauthCookie
      })
    ]);
    assert.equal(profileA.status, 200);
    assert.equal(profileB.status, 403);
    assert.equal(profileB.body.code, 'TENANT_TOKEN_MISMATCH');

    // 4. Callback con state de Tenant A enviado bajo el Host de Tenant B -> 403 OAUTH_TENANT_MISMATCH
    const mismatchCallback = await sendHttpRequest(port, {
      path: `/api/auth/google/callback?code=oauth-code-123&state=${encodeURIComponent(stateParam)}`,
      headers: { Host: tenantB.domain },
      cookie: `sushi_oauth_state=${encodeURIComponent(nonceCookie)}`
    });
    assert.equal(mismatchCallback.status, 403);
    assert.equal(mismatchCallback.body.code, 'OAUTH_TENANT_MISMATCH');

    // 5. Callback con returnOrigin falsificado que no está en TenantDomain -> 403 INVALID_RETURN_ORIGIN
    const tamperedNonce = 'tampered-nonce-value';
    const tamperedState = jwt.sign(
      {
        purpose: 'google_oauth_state',
        nonce: tamperedNonce,
        tenantId: tenantA.tenantId,
        tenantSlug: tenantA.slug,
        returnOrigin: 'https://evil.attacker.com'
      },
      getJwtSecret(),
      { algorithm: 'HS256', expiresIn: '10m' }
    );
    const tamperedCallback = await sendHttpRequest(port, {
      path: `/api/auth/google/callback?code=oauth-code-123&state=${encodeURIComponent(tamperedState)}`,
      headers: { Host: 'api.mountaincorp.local' },
      cookie: `sushi_oauth_state=${encodeURIComponent(tamperedNonce)}`
    });
    assert.equal(tamperedCallback.status, 403);
    assert.equal(tamperedCallback.body.code, 'INVALID_RETURN_ORIGIN');
  });
});
