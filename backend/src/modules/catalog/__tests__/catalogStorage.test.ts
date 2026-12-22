import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { after, before, describe } from 'node:test';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { createTenantPrisma } from '../../../config/tenantPrisma';
import { clearStorefrontCache } from '../../../shared/cache/storefrontCache';
import { AppError } from '../../../shared/errors/AppError';
import type { CanonicalRole } from '../../../shared/types';
import { getJwtSecret, resetAllRateLimitStores } from '../../auth';
import { clearTenantCache } from '../../tenants/resolveTenant';
import { setMediaStorageAdapterForTests } from '../mediaStorage.service';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: import('@prisma/client').PrismaClient;
};
const app = require('../../../app') as import('express').Express;

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

interface SeededAdminUser {
  id: string;
  tenantId: string;
  email: string;
  role: CanonicalRole;
  branchId: string | null;
  tokenVersion: number;
}

interface CatalogTenantFixture {
  tenantId: string;
  slug: string;
  domain: string;
  branchActiveId: string;
  branchPausedId: string;
  categoryId: string;
  productId: string;
  modifierGroupId: string;
  modifierOptionId: string;
  tenantAdmin: SeededAdminUser;
  branchAdmin: SeededAdminUser;
  client: SeededAdminUser;
}

function sendHttpRequest(
  port: number,
  options: {
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
    rawBody?: Buffer;
    cookie?: string;
  }
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const method = options.method || 'GET';
    const payload = options.rawBody
      ? options.rawBody
      : options.body
        ? Buffer.from(JSON.stringify(options.body), 'utf8')
        : undefined;
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());

    const headers: Record<string, string> = {
      ...(options.headers || {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(isMutation && options.cookie && !options.headers?.['X-Requested-With']
        ? { 'X-Requested-With': 'XMLHttpRequest' }
        : {})
    };

    if (payload) {
      if (!headers['Content-Type'] && !headers['content-type'] && !options.rawBody) {
        headers['Content-Type'] = 'application/json';
      }
      headers['Content-Length'] = String(payload.length);
    }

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
            body: parsed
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

async function buildMultipartPayload(fields: {
  file?: { fieldName?: string; filename: string; contentType: string; data: Buffer };
  textFields?: Record<string, string>;
}): Promise<{ contentType: string; body: Buffer }> {
  const form = new FormData();
  if (fields.textFields) {
    for (const [key, value] of Object.entries(fields.textFields)) {
      form.append(key, value);
    }
  }
  if (fields.file) {
    const blob = new Blob([new Uint8Array(fields.file.data)], { type: fields.file.contentType });
    form.append(fields.file.fieldName || 'file', blob, fields.file.filename);
  }
  const encoded = new Request('http://upload.local/multipart', {
    method: 'POST',
    body: form
  });
  const contentType = encoded.headers.get('content-type') || 'multipart/form-data';
  const body = Buffer.from(await encoded.arrayBuffer());
  return { contentType, body };
}

function buildCookieHeader(user: SeededAdminUser): string {
  const token = jwt.sign(
    {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      firstName: user.role,
      lastName: 'M4',
      role: user.role,
      branchId: user.branchId,
      tokenVersion: user.tokenVersion
    },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: '1h' }
  );
  return `sushi_session=${encodeURIComponent(token)}`;
}

function createValidPngBuffer(extraPaddingBytes = 0): Buffer {
  const header = Buffer.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // PNG signature
    0x00,
    0x00,
    0x00,
    0x0d, // IHDR length
    0x49,
    0x48,
    0x44,
    0x52, // IHDR
    0x00,
    0x00,
    0x00,
    0x01, // width = 1
    0x00,
    0x00,
    0x00,
    0x01, // height = 1
    0x08,
    0x06,
    0x00,
    0x00,
    0x00
  ]);
  return extraPaddingBytes > 0 ? Buffer.concat([header, Buffer.alloc(extraPaddingBytes, 0xaa)]) : header;
}

function createValidJpegBuffer(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00,
    0x48, 0x00, 0x00, 0xff, 0xd9
  ]);
}

function createValidWebpBuffer(): Buffer {
  return Buffer.from([
    0x52,
    0x49,
    0x46,
    0x46, // RIFF
    0x1a,
    0x00,
    0x00,
    0x00, // size
    0x57,
    0x45,
    0x42,
    0x50, // WEBP
    0x56,
    0x50,
    0x38,
    0x20, // VP8
    0x0e,
    0x00,
    0x00,
    0x00,
    0x30,
    0x01,
    0x00,
    0x9d,
    0x01,
    0x2a,
    0x01,
    0x00,
    0x01,
    0x00
  ]);
}

async function cleanupTestTenantsBySlugs(slugs: string[]): Promise<void> {
  const existing = await basePrisma.tenant.findMany({
    where: { slug: { in: slugs } },
    select: { id: true }
  });
  const tenantIds = existing.map((t) => t.id);
  if (tenantIds.length === 0) return;

  await basePrisma.productModifierGroup.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.modifierOption.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.modifierGroup.deleteMany({ where: { tenantId: { in: tenantIds } } });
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

async function seedCatalogTenant(params: {
  slug: string;
  name: string;
  domain: string;
  customBuilder: boolean;
  transbank: boolean;
  multiLang: boolean;
  categoryName: string;
  productName: string;
}): Promise<CatalogTenantFixture> {
  const passwordHash = await bcrypt.hash('TestPass2026!', 10);

  const tenant = await basePrisma.tenant.create({
    data: {
      slug: params.slug,
      name: params.name,
      status: 'ACTIVE',
      planCode: 'PRO',
      timezone: 'America/Santiago',
      currency: 'CLP'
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
      logoUrl: `/assets/${params.slug}-logo.png`,
      faviconUrl: `/assets/${params.slug}-fav.ico`,
      colorsJson: { primary: '#d97706', secondary: '#1f2937', accent: '#10b981' },
      fontFamily: 'Plus Jakarta Sans',
      openTime: '00:00',
      closeTime: '23:59',
      enabledModulesJson: {
        delivery: true,
        pickup: true,
        mercadopago: true,
        transbank: params.transbank,
        cash: true,
        transfer: true,
        dteSii: false,
        loyalty: true,
        customBuilder: params.customBuilder,
        manualPos: true,
        kds: true,
        multiLang: params.multiLang,
        defaultLocale: 'es',
        supportedLocales: ['es', 'en', 'pt']
      }
    }
  });

  const branchActive = await basePrisma.branch.create({
    data: {
      tenantId: tenant.id,
      name: `${params.name} Providencia`,
      address: 'Av. Providencia 1200',
      commune: 'Providencia',
      phone: '+56933333333',
      whatsapp: '56933333333',
      scheduleText: 'Lun a Dom 11:00 - 23:30',
      mapsUrl: 'https://maps.google.com',
      isOpen: true,
      mpAccessToken: 'SECRET_BRANCH_TOKEN_DO_NOT_EXPOSE'
    }
  });

  const branchPaused = await basePrisma.branch.create({
    data: {
      tenantId: tenant.id,
      name: `${params.name} Ñuñoa`,
      address: 'Av. Irarrázaval 2500',
      commune: 'Ñuñoa',
      phone: '+56944444444',
      whatsapp: '56944444444',
      scheduleText: 'Lun a Dom 12:00 - 22:00',
      mapsUrl: 'https://maps.google.com',
      isOpen: false,
      mpAccessToken: 'SECRET_PAUSED_TOKEN'
    }
  });

  const category = await basePrisma.category.create({
    data: {
      tenantId: tenant.id,
      name: params.categoryName,
      slug: 'principal',
      sortOrder: 1
    }
  });

  const product = await basePrisma.product.create({
    data: {
      tenantId: tenant.id,
      categoryId: category.id,
      name: params.productName,
      description: `Producto base de ${params.name}`,
      price: 7990,
      imageUrl: '/assets/products/base.jpg',
      isAvailable: true
    }
  });

  await basePrisma.branchProduct.createMany({
    data: [
      { tenantId: tenant.id, branchId: branchActive.id, productId: product.id, isAvailable: true },
      { tenantId: tenant.id, branchId: branchPaused.id, productId: product.id, isAvailable: true }
    ]
  });

  const modifierGroup = await basePrisma.modifierGroup.create({
    data: {
      tenantId: tenant.id,
      name: `Base Group ${params.name}`,
      selectionType: 'SINGLE',
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1
    }
  });

  const modifierOption = await basePrisma.modifierOption.create({
    data: {
      tenantId: tenant.id,
      groupId: modifierGroup.id,
      name: `Opción Base ${params.name}`,
      priceDelta: 500,
      isAvailable: true,
      sortOrder: 1
    }
  });

  const createUser = async (
    local: string,
    role: CanonicalRole,
    branchId: string | null
  ): Promise<SeededAdminUser> => {
    const user = await basePrisma.user.create({
      data: {
        tenantId: tenant.id,
        email: `${local}@${params.slug}.cl`,
        passwordHash,
        firstName: local,
        lastName: params.name,
        emailVerified: true,
        role,
        branchId,
        isActive: true
      }
    });
    return {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      role,
      branchId: user.branchId,
      tokenVersion: user.tokenVersion
    };
  };

  const [tenantAdmin, branchAdmin, client] = await Promise.all([
    createUser('admin', 'TENANT_ADMIN', null),
    createUser('branch', 'BRANCH_ADMIN', branchActive.id),
    createUser('client', 'CLIENT', null)
  ]);

  return {
    tenantId: tenant.id,
    slug: tenant.slug,
    domain: params.domain,
    branchActiveId: branchActive.id,
    branchPausedId: branchPaused.id,
    categoryId: category.id,
    productId: product.id,
    modifierGroupId: modifierGroup.id,
    modifierOptionId: modifierOption.id,
    tenantAdmin,
    branchAdmin,
    client
  };
}

describe('Módulo 4 — Catálogo Genérico, Modificadores Reutilizables, Bootstrap Cacheado y Storage Anti-SSRF', () => {
  const testSlugs = ['m4-burger-house', 'm4-sushi-pro'];
  const originalFetch = globalThis.fetch;
  const storageEnvKeys = [
    'MEDIA_STORAGE_PROVIDER',
    'MEDIA_UPLOAD_MAX_BYTES',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_STORAGE_BUCKET',
    'SUPABASE_PUBLIC_CDN_URL',
    'R2_ACCOUNT_ID',
    'R2_ENDPOINT',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET',
    'R2_PUBLIC_CDN_URL'
  ] as const;
  const originalEnv: Record<string, string | undefined> = {};

  let server: http.Server;
  let port = 0;
  let tenantBurger!: CatalogTenantFixture;
  let tenantSushi!: CatalogTenantFixture;

  before(async () => {
    for (const key of storageEnvKeys) {
      originalEnv[key] = process.env[key];
    }

    clearTenantCache();
    clearStorefrontCache();
    setMediaStorageAdapterForTests(null);
    await resetAllRateLimitStores();
    await cleanupTestTenantsBySlugs(testSlugs);

    tenantBurger = await seedCatalogTenant({
      slug: 'm4-burger-house',
      name: 'Burger House M4',
      domain: 'burger-m4.local',
      customBuilder: false,
      transbank: false,
      multiLang: true,
      categoryName: 'Hamburguesas Smash',
      productName: 'Classic Smash Burger'
    });

    tenantSushi = await seedCatalogTenant({
      slug: 'm4-sushi-pro',
      name: 'Sushi Pro M4',
      domain: 'sushi-m4.local',
      customBuilder: true,
      transbank: true,
      multiLang: false,
      categoryName: 'Rolls Especiales',
      productName: 'Acevichado Roll'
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
    globalThis.fetch = originalFetch;
    setMediaStorageAdapterForTests(null);

    for (const key of storageEnvKeys) {
      const prev = originalEnv[key];
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }

    clearTenantCache();
    clearStorefrontCache();
    await resetAllRateLimitStores();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await cleanupTestTenantsBySlugs(testSlugs);
    await basePrisma.$disconnect();
  });

  test('1. Modificadores reutilizables de hamburguesería (CRUD completo N:M) y preset customBuilder opcional', async () => {
    const burgerAdminCookie = buildCookieHeader(tenantBurger.tenantAdmin);
    const sushiAdminCookie = buildCookieHeader(tenantSushi.tenantAdmin);

    // 1.1 Validación estricta de reglas SINGLE vs MULTIPLE y priceDelta negativo
    const [invalidSingleMax, invalidMinGtMax, invalidNegativeDelta] = await Promise.all([
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/modifier-groups',
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: {
          name: 'Grupo Inválido',
          selectionType: 'SINGLE',
          minSelect: 0,
          maxSelect: 2
        }
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/modifier-groups',
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: {
          name: 'Grupo Inválido 2',
          selectionType: 'MULTIPLE',
          minSelect: 3,
          maxSelect: 2
        }
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: `/api/products/modifier-groups/${tenantBurger.modifierGroupId}/options`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: {
          name: 'Opción Negativa',
          priceDelta: -500
        }
      })
    ]);
    assert.equal(invalidSingleMax.status, 400);
    assert.equal(invalidMinGtMax.status, 400);
    assert.equal(invalidNegativeDelta.status, 400);

    // 1.2 Crear grupos reutilizables para hamburguesería
    const createDonenessGroup = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/products/modifier-groups',
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: {
        name: 'Punto de cocción',
        selectionType: 'SINGLE',
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          { name: 'Término medio', priceDelta: 0, sortOrder: 1 },
          { name: 'Bien cocida', priceDelta: 0, sortOrder: 2 }
        ]
      }
    });
    assert.equal(createDonenessGroup.status, 201);
    const donenessGroup = createDonenessGroup.body.modifierGroup as {
      id: string;
      name: string;
      selectionType: string;
      options: Array<{ id: string; name: string; priceDelta: number }>;
    };
    assert.equal(donenessGroup.selectionType, 'SINGLE');
    assert.equal(donenessGroup.options.length, 2);

    const createExtrasGroup = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/products/modifier-groups',
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: {
        name: 'Extras y Toppings',
        selectionType: 'MULTIPLE',
        minSelect: 0,
        maxSelect: 3,
        sortOrder: 2,
        options: [
          { name: 'Queso Cheddar Extra', priceDelta: 1200, sortOrder: 1 },
          { name: 'Tocino Ahumado', priceDelta: 1500, sortOrder: 2 }
        ]
      }
    });
    assert.equal(createExtrasGroup.status, 201);
    const extrasGroup = createExtrasGroup.body.modifierGroup as {
      id: string;
      options: Array<{ id: string; name: string; priceDelta: number }>;
    };

    // 1.3 CRUD de opciones dentro de Extras y Toppings + update de grupo
    const addOptionRes = await sendHttpRequest(port, {
      method: 'POST',
      path: `/api/products/modifier-groups/${extrasGroup.id}/options`,
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: { name: 'Huevo Frito', priceDelta: 1000, isAvailable: true, sortOrder: 3 }
    });
    assert.equal(addOptionRes.status, 201);
    const eggOption = addOptionRes.body.modifierOption as { id: string; priceDelta: number };

    // Crear y luego eliminar una opción temporal
    const tempOptionRes = await sendHttpRequest(port, {
      method: 'POST',
      path: `/api/products/modifier-groups/${extrasGroup.id}/options`,
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: { name: 'Opción Temporal', priceDelta: 500 }
    });
    assert.equal(tempOptionRes.status, 201);
    const tempOption = tempOptionRes.body.modifierOption as { id: string };

    const deleteTempOptionRes = await sendHttpRequest(port, {
      method: 'DELETE',
      path: `/api/products/modifier-options/${tempOption.id}`,
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie
    });
    assert.equal(deleteTempOptionRes.status, 200);

    // Pausar Tocino Ahumado y actualizar precio de Huevo Frito
    const baconOptionId = extrasGroup.options[1]!.id;
    const [pauseBaconRes, updateEggRes, updateGroupRes] = await Promise.all([
      sendHttpRequest(port, {
        method: 'PATCH',
        path: `/api/products/modifier-options/${baconOptionId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { isAvailable: false }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: `/api/products/modifier-options/${eggOption.id}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { priceDelta: 1100 }
      }),
      sendHttpRequest(port, {
        method: 'PATCH',
        path: `/api/products/modifier-groups/${extrasGroup.id}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { maxSelect: 4 }
      })
    ]);
    assert.equal(pauseBaconRes.status, 200);
    assert.equal(updateEggRes.status, 200);
    assert.equal(updateGroupRes.status, 200);

    // 1.4 Crear segundo producto en hamburguesería (sin defaults de sushi) y asignar ambos grupos N:M
    const createSecondBurgerRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/products',
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: {
        name: 'Double Bacon Burger',
        description: 'Doble carne smash con salsa especial',
        price: 10990,
        categoryId: tenantBurger.categoryId,
        modifierGroupIds: [donenessGroup.id]
      }
    });
    assert.equal(createSecondBurgerRes.status, 201);
    const secondBurger = createSecondBurgerRes.body.product as {
      id: string;
      optionsJson: Record<string, unknown>;
      modifierGroups: Array<{ groupId: string }>;
    };
    assert.equal(secondBurger.optionsJson.fillings, undefined);
    assert.equal(secondBurger.optionsJson.addons, undefined);
    assert.equal(secondBurger.modifierGroups.length, 1);

    // Asignar los mismos grupos reutilizables al producto #1 y sumar Extras al producto #2
    const [replaceProd1Res, attachProd2Res] = await Promise.all([
      sendHttpRequest(port, {
        method: 'PUT',
        path: `/api/products/${tenantBurger.productId}/modifier-groups`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { groupIds: [donenessGroup.id, extrasGroup.id] }
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: `/api/products/${secondBurger.id}/modifier-groups/${extrasGroup.id}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { sortOrder: 2 }
      })
    ]);
    assert.equal(replaceProd1Res.status, 200);
    assert.equal(attachProd2Res.status, 201);

    // Desvincular Extras de producto #2 y comprobar que sigue activo en producto #1
    const detachProd2Res = await sendHttpRequest(port, {
      method: 'DELETE',
      path: `/api/products/${secondBurger.id}/modifier-groups/${extrasGroup.id}`,
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie
    });
    assert.equal(detachProd2Res.status, 200);

    // Verificar catálogo público del tenant hamburguesería
    const publicBurgerCatalogRes = await sendHttpRequest(port, {
      path: '/api/products',
      headers: { Host: tenantBurger.domain }
    });
    assert.equal(publicBurgerCatalogRes.status, 200);
    assert.equal(publicBurgerCatalogRes.body.customBuilderEnabled, false);
    assert.equal(publicBurgerCatalogRes.body.catalogOptions, null);

    const publicProducts = publicBurgerCatalogRes.body.products as Array<{
      id: string;
      modifierGroups: Array<{
        groupId: string;
        group: { maxSelect: number; options: Array<{ name: string; priceDelta: number }> };
      }>;
    }>;
    const classicBurger = publicProducts.find((p) => p.id === tenantBurger.productId);
    const doubleBurger = publicProducts.find((p) => p.id === secondBurger.id);
    assert.ok(classicBurger);
    assert.ok(doubleBurger);
    assert.equal(classicBurger.modifierGroups.length, 2);
    assert.equal(doubleBurger.modifierGroups.length, 1);
    assert.equal(classicBurger.modifierGroups[1]!.group.maxSelect, 4);

    // Opción pausada ("Tocino Ahumado") NO aparece en el catálogo público, pero sí "Huevo Frito" ($1100)
    const extrasPublicOptions = classicBurger.modifierGroups[1]!.group.options;
    assert.equal(extrasPublicOptions.length, 2);
    assert.ok(!extrasPublicOptions.some((o) => o.name === 'Tocino Ahumado'));
    assert.equal(extrasPublicOptions.find((o) => o.name === 'Huevo Frito')?.priceDelta, 1100);

    // 1.5 Preset opcional customBuilder: bloqueado (403) en hamburguesería, habilitado (200) en sushi
    const customBuilderDenied = await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/products/options',
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: { catalogOptions: { proteins: [], wrappings: [], addons: [] } }
    });
    assert.equal(customBuilderDenied.status, 403);
    assert.equal(customBuilderDenied.body.code, 'MODULE_DISABLED');

    const customBuilderAllowed = await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/products/options',
      headers: { Host: tenantSushi.domain },
      cookie: sushiAdminCookie,
      body: {
        catalogOptions: {
          modalCategories: [{ id: 'mcat-prot', name: 'Proteínas', kind: 'filling', sortOrder: 1 }],
          proteins: [{ id: 'prot-salmon', name: 'Salmón Fresco', price: 0, modalCategory: 'Proteínas' }],
          wrappings: [],
          addons: []
        },
        syncProducts: false
      }
    });
    assert.equal(customBuilderAllowed.status, 200);
    assert.ok(customBuilderAllowed.body.catalogOptions);

    // Crear y borrar un grupo temporal para completar ciclo CRUD
    const tempGroupRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/products/modifier-groups',
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: { name: 'Grupo Borrable', selectionType: 'SINGLE', minSelect: 0, maxSelect: 1 }
    });
    assert.equal(tempGroupRes.status, 201);
    const tempGroupId = (tempGroupRes.body.modifierGroup as { id: string }).id;

    const deleteTempGroupRes = await sendHttpRequest(port, {
      method: 'DELETE',
      path: `/api/products/modifier-groups/${tempGroupId}`,
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie
    });
    assert.equal(deleteTempGroupRes.status, 200);
  });

  test('2. Aislamiento cross-tenant estricto en ModifierGroup, ModifierOption, ProductModifierGroup y Product', async () => {
    const prismaBurger = createTenantPrisma(basePrisma, tenantBurger.tenantId);

    // 2.1 Verificación directa con tenantPrisma
    const [crossGroup, crossOption, groupsA] = await Promise.all([
      prismaBurger.modifierGroup.findUnique({ where: { id: tenantSushi.modifierGroupId } }),
      prismaBurger.modifierOption.findUnique({ where: { id: tenantSushi.modifierOptionId } }),
      prismaBurger.modifierGroup.findMany()
    ]);
    assert.equal(crossGroup, null);
    assert.equal(crossOption, null);
    assert.ok(groupsA.every((g) => g.tenantId === tenantBurger.tenantId));

    await assert.rejects(
      () =>
        prismaBurger.modifierGroup.update({
          where: { id: tenantSushi.modifierGroupId },
          data: { name: 'Cross Hack' }
        }),
      (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025'
    );

    await assert.rejects(
      () =>
        prismaBurger.modifierGroup.create({
          data: {
            tenantId: tenantSushi.tenantId,
            name: 'Inyectado',
            selectionType: 'SINGLE',
            minSelect: 0,
            maxSelect: 1
          }
        }),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 403 && err.code === 'TENANT_ISOLATION_VIOLATION'
    );

    // 2.2 Verificación HTTP cross-tenant desde TENANT_ADMIN de Burger House atacando IDs de Sushi Pro
    const burgerAdminCookie = buildCookieHeader(tenantBurger.tenantAdmin);
    const burgerBranchAdminCookie = buildCookieHeader(tenantBurger.branchAdmin);
    const burgerClientCookie = buildCookieHeader(tenantBurger.client);

    const crossAttempts = await Promise.all([
      sendHttpRequest(port, {
        path: `/api/products/modifier-groups/${tenantSushi.modifierGroupId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: `/api/products/modifier-groups/${tenantSushi.modifierGroupId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { name: 'Secuestro' }
      }),
      sendHttpRequest(port, {
        method: 'DELETE',
        path: `/api/products/modifier-groups/${tenantSushi.modifierGroupId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: `/api/products/modifier-groups/${tenantSushi.modifierGroupId}/options`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { name: 'Opción Ajena', priceDelta: 100 }
      }),
      sendHttpRequest(port, {
        method: 'PATCH',
        path: `/api/products/modifier-options/${tenantSushi.modifierOptionId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { priceDelta: 1 }
      }),
      sendHttpRequest(port, {
        method: 'DELETE',
        path: `/api/products/modifier-options/${tenantSushi.modifierOptionId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: `/api/products/${tenantBurger.productId}/modifier-groups/${tenantSushi.modifierGroupId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { sortOrder: 1 }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: `/api/products/${tenantBurger.productId}/modifier-groups`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { groupIds: [tenantSushi.modifierGroupId] }
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products',
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: {
          name: 'Producto Categoría Ajena',
          price: 5000,
          categoryId: tenantSushi.categoryId
        }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: `/api/products/${tenantSushi.productId}`,
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: { price: 1 }
      })
    ]);

    for (const attempt of crossAttempts) {
      assert.equal(attempt.status, 404);
    }

    // 2.3 RBAC: BRANCH_ADMIN y CLIENT bloqueados en mutaciones globales de modificadores y branding
    const [branchDeniedGroup, clientDeniedList] = await Promise.all([
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/modifier-groups',
        headers: { Host: tenantBurger.domain },
        cookie: burgerBranchAdminCookie,
        body: { name: 'No Autorizado', selectionType: 'SINGLE' }
      }),
      sendHttpRequest(port, {
        path: '/api/products/modifier-groups',
        headers: { Host: tenantBurger.domain },
        cookie: burgerClientCookie
      })
    ]);
    assert.equal(branchDeniedGroup.status, 403);
    assert.equal(clientDeniedList.status, 403);
  });

  test('3. GET /api/store/bootstrap, caché corta (MISS -> HIT -> 304) e invalidación aislada por tenant', async () => {
    clearStorefrontCache();
    const burgerAdminCookie = buildCookieHeader(tenantBurger.tenantAdmin);

    // 3.1 Primer bootstrap de Burger House -> MISS y contrato completo
    const bootstrapMiss = await sendHttpRequest(port, {
      path: '/api/store/bootstrap',
      headers: { Host: tenantBurger.domain }
    });
    assert.equal(bootstrapMiss.status, 200);
    assert.equal(bootstrapMiss.headers['x-cache'], 'MISS');
    assert.equal(bootstrapMiss.headers['x-cache-tag'], `bootstrap:${tenantBurger.tenantId}`);
    assert.equal(bootstrapMiss.headers.vary, 'Host, Origin');
    assert.ok(String(bootstrapMiss.headers['cache-control'] || '').includes('public, max-age='));
    const etag1 = String(bootstrapMiss.headers.etag || '');
    assert.ok(etag1.startsWith('W/"'));

    const tenantInfo = bootstrapMiss.body.tenant as { id: string; slug: string; currency: string };
    const branding = bootstrapMiss.body.branding as {
      logoUrl: string;
      faviconUrl: string;
      fontFamily: string;
      colors: Record<string, string>;
    };
    const activeBranches = bootstrapMiss.body.branches as Array<Record<string, unknown>>;
    const paymentMethods = bootstrapMiss.body.paymentMethods as Array<{ code: string; type: string }>;
    const i18n = bootstrapMiss.body.i18n as { defaultLocale: string; supportedLocales: string[] };
    const enabledModules = bootstrapMiss.body.enabledModules as Record<string, boolean>;

    assert.equal(tenantInfo.id, tenantBurger.tenantId);
    assert.equal(tenantInfo.slug, 'm4-burger-house');
    assert.equal(branding.fontFamily, 'Plus Jakarta Sans');
    assert.equal(branding.colors.primary, '#d97706');
    assert.equal(bootstrapMiss.body.totalBranchesCount, 2);
    assert.equal(bootstrapMiss.body.pausedBranchesCount, 1);
    assert.equal(activeBranches.length, 1);
    assert.equal(activeBranches[0]?.id, tenantBurger.branchActiveId);
    assert.equal('mpAccessToken' in activeBranches[0]!, false);
    assert.deepEqual(
      paymentMethods.map((pm) => pm.code),
      ['MERCADOPAGO', 'EFECTIVO', 'TRANSFERENCIA']
    );
    assert.equal(i18n.defaultLocale, 'es');
    assert.deepEqual(i18n.supportedLocales, ['es', 'en', 'pt']);
    assert.equal(enabledModules.customBuilder, false);
    assert.equal(enabledModules.transbank, false);

    // 3.2 Segunda llamada -> HIT + soporte If-None-Match (304)
    const bootstrapHit = await sendHttpRequest(port, {
      path: '/api/store/bootstrap',
      headers: { Host: tenantBurger.domain }
    });
    assert.equal(bootstrapHit.status, 200);
    assert.equal(bootstrapHit.headers['x-cache'], 'HIT');
    assert.equal(bootstrapHit.headers.etag, etag1);

    const bootstrap304 = await sendHttpRequest(port, {
      path: '/api/store/bootstrap',
      headers: { Host: tenantBurger.domain, 'If-None-Match': etag1 }
    });
    assert.equal(bootstrap304.status, 304);

    // 3.3 Calentar caché de Sushi Pro y catálogo de ambos tenants
    await Promise.all([
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantSushi.domain } }),
      sendHttpRequest(port, { path: '/api/products', headers: { Host: tenantBurger.domain } }),
      sendHttpRequest(port, { path: '/api/products', headers: { Host: tenantSushi.domain } })
    ]);
    const sushiBootstrapWarm = await sendHttpRequest(port, {
      path: '/api/store/bootstrap',
      headers: { Host: tenantSushi.domain }
    });
    const sushiCatalogWarm = await sendHttpRequest(port, {
      path: '/api/products',
      headers: { Host: tenantSushi.domain }
    });
    assert.equal(sushiBootstrapWarm.headers['x-cache'], 'HIT');
    assert.equal(sushiCatalogWarm.headers['x-cache'], 'HIT');

    // 3.4 Editar settings de Burger House invalida SU bootstrap (MISS) pero NO el de Sushi Pro (HIT)
    const updateSettingsRes = await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/store/settings',
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: {
        fontFamily: 'Outfit',
        enabledModulesJson: { transbank: true }
      }
    });
    assert.equal(updateSettingsRes.status, 200);

    const [burgerBootstrapAfterSettings, sushiBootstrapStillHit] = await Promise.all([
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantBurger.domain } }),
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantSushi.domain } })
    ]);
    assert.equal(burgerBootstrapAfterSettings.headers['x-cache'], 'MISS');
    assert.equal((burgerBootstrapAfterSettings.body.branding as { fontFamily: string }).fontFamily, 'Outfit');
    assert.ok(
      (burgerBootstrapAfterSettings.body.paymentMethods as Array<{ code: string }>).some(
        (m) => m.code === 'TRANSBANK'
      )
    );
    assert.equal(sushiBootstrapStillHit.headers['x-cache'], 'HIT');

    // 3.5 Activar sucursal pausada en Burger House invalida bootstrap -> ahora 2 sucursales activas
    const activateBranchRes = await sendHttpRequest(port, {
      method: 'PUT',
      path: `/api/store/branches/${tenantBurger.branchPausedId}`,
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: { isOpen: true }
    });
    assert.equal(activateBranchRes.status, 200);

    const bootstrapAfterBranch = await sendHttpRequest(port, {
      path: '/api/store/bootstrap',
      headers: { Host: tenantBurger.domain }
    });
    assert.equal(bootstrapAfterBranch.headers['x-cache'], 'MISS');
    assert.equal((bootstrapAfterBranch.body.branches as Array<unknown>).length, 2);

    // 3.6 Editar settings/sucursal invalidó el catálogo de Burger House (MISS); recalentar -> HIT -> editar producto -> MISS
    const burgerCatalogAfterStoreMutations = await sendHttpRequest(port, {
      path: '/api/products',
      headers: { Host: tenantBurger.domain }
    });
    assert.equal(burgerCatalogAfterStoreMutations.headers['x-cache'], 'MISS');

    const burgerCatalogWarmHit = await sendHttpRequest(port, {
      path: '/api/products',
      headers: { Host: tenantBurger.domain }
    });
    assert.equal(burgerCatalogWarmHit.headers['x-cache'], 'HIT');

    const updateProdRes = await sendHttpRequest(port, {
      method: 'PUT',
      path: `/api/products/${tenantBurger.productId}`,
      headers: { Host: tenantBurger.domain },
      cookie: burgerAdminCookie,
      body: { price: 8490 }
    });
    assert.equal(updateProdRes.status, 200);

    const [burgerCatalogInvalidated, sushiCatalogStillHit] = await Promise.all([
      sendHttpRequest(port, { path: '/api/products', headers: { Host: tenantBurger.domain } }),
      sendHttpRequest(port, { path: '/api/products', headers: { Host: tenantSushi.domain } })
    ]);
    assert.equal(burgerCatalogInvalidated.headers['x-cache'], 'MISS');
    assert.equal(sushiCatalogStillHit.headers['x-cache'], 'HIT');
    const updatedBurger = (
      burgerCatalogInvalidated.body.products as Array<{ id: string; price: number }>
    ).find((p) => p.id === tenantBurger.productId);
    assert.equal(updatedBurger?.price, 8490);
  });

  test('4. Upload de imágenes a Supabase Storage y R2, validación MIME/tamaño real y bloqueo estricto anti-SSRF', async () => {
    const burgerAdminCookie = buildCookieHeader(tenantBurger.tenantAdmin);
    const outboundRequests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const headersObj: Record<string, string> = {};
      if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
        for (const [k, v] of Object.entries(init.headers)) {
          headersObj[k.toLowerCase()] = String(v);
        }
      }
      outboundRequests.push({
        url,
        method: String(init?.method || 'GET').toUpperCase(),
        headers: headersObj
      });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    // Configurar Supabase Storage
    process.env.MEDIA_STORAGE_PROVIDER = 'supabase';
    process.env.MEDIA_UPLOAD_MAX_BYTES = String(5 * 1024 * 1024);
    process.env.SUPABASE_URL = 'https://demo-project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_service_role_test_secret';
    process.env.SUPABASE_STORAGE_BUCKET = 'catalog-media';
    delete process.env.SUPABASE_PUBLIC_CDN_URL;

    // 4.1 Rechazos de MIME falso, vacío, tamaño y SSRF deben ocurrir con 0 llamadas salientes a fetch
    const svgMultipart = await buildMultipartPayload({
      file: {
        filename: 'evil.jpg',
        contentType: 'image/jpeg',
        data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      }
    });
    const htmlMultipart = await buildMultipartPayload({
      file: {
        filename: 'fake.png',
        contentType: 'image/png',
        data: Buffer.from('<!doctype html><html><body>XSS</body></html>')
      }
    });
    const gifMultipart = await buildMultipartPayload({
      file: {
        filename: 'anim.webp',
        contentType: 'image/webp',
        data: Buffer.from(
          'GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;'
        )
      }
    });
    const emptyMultipart = await buildMultipartPayload({
      file: {
        filename: 'empty.png',
        contentType: 'image/png',
        data: Buffer.alloc(0)
      }
    });
    const ssrfMultipartField = await buildMultipartPayload({
      textFields: {
        url: 'http://169.254.169.254/latest/meta-data/iam/security-credentials/'
      },
      file: {
        filename: 'ok.png',
        contentType: 'image/png',
        data: createValidPngBuffer()
      }
    });
    const ssrfTextFileField = await buildMultipartPayload({
      textFields: {
        file: 'http://127.0.0.1:5432/secret'
      }
    });

    const invalidResponses = await Promise.all([
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/media/upload',
        headers: { Host: tenantBurger.domain, 'Content-Type': svgMultipart.contentType },
        rawBody: svgMultipart.body,
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/media/upload',
        headers: { Host: tenantBurger.domain, 'Content-Type': htmlMultipart.contentType },
        rawBody: htmlMultipart.body,
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/media/upload',
        headers: { Host: tenantBurger.domain, 'Content-Type': gifMultipart.contentType },
        rawBody: gifMultipart.body,
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/media/upload',
        headers: { Host: tenantBurger.domain, 'Content-Type': emptyMultipart.contentType },
        rawBody: emptyMultipart.body,
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/media/upload',
        headers: { Host: tenantBurger.domain, 'Content-Type': ssrfMultipartField.contentType },
        rawBody: ssrfMultipartField.body,
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/media/upload',
        headers: { Host: tenantBurger.domain, 'Content-Type': ssrfTextFileField.contentType },
        rawBody: ssrfTextFileField.body,
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products/media/upload',
        headers: { Host: tenantBurger.domain },
        body: { imageUrl: 'http://169.254.169.254/latest/meta-data/' },
        cookie: burgerAdminCookie
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/store/branding/upload',
        headers: { Host: tenantBurger.domain },
        body: { logoUrl: 'http://10.0.0.12/admin.png' },
        cookie: burgerAdminCookie
      })
    ]);

    assert.equal(invalidResponses[0]!.status, 400);
    assert.equal(invalidResponses[0]!.body.code, 'INVALID_IMAGE_MIME');
    assert.equal(invalidResponses[1]!.status, 400);
    assert.equal(invalidResponses[1]!.body.code, 'INVALID_IMAGE_MIME');
    assert.equal(invalidResponses[2]!.status, 400);
    assert.equal(invalidResponses[2]!.body.code, 'INVALID_IMAGE_MIME');
    assert.equal(invalidResponses[3]!.status, 400);
    assert.equal(invalidResponses[3]!.body.code, 'EMPTY_FILE');
    assert.equal(invalidResponses[4]!.status, 400);
    assert.equal(invalidResponses[4]!.body.code, 'SSRF_URL_UPLOAD_FORBIDDEN');
    assert.equal(invalidResponses[5]!.status, 400);
    assert.equal(invalidResponses[5]!.body.code, 'SSRF_URL_UPLOAD_FORBIDDEN');
    assert.equal(invalidResponses[6]!.status, 400);
    assert.equal(invalidResponses[6]!.body.code, 'SSRF_URL_UPLOAD_FORBIDDEN');
    assert.equal(invalidResponses[7]!.status, 400);
    assert.equal(invalidResponses[7]!.body.code, 'SSRF_URL_UPLOAD_FORBIDDEN');

    // Tamaño máximo superado -> 413 FILE_TOO_LARGE
    process.env.MEDIA_UPLOAD_MAX_BYTES = '256';
    const oversizedPng = await buildMultipartPayload({
      file: {
        filename: 'too-big.png',
        contentType: 'image/png',
        data: createValidPngBuffer(400)
      }
    });
    const tooLargeRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/products/media/upload',
      headers: { Host: tenantBurger.domain, 'Content-Type': oversizedPng.contentType },
      rawBody: oversizedPng.body,
      cookie: burgerAdminCookie
    });
    assert.equal(tooLargeRes.status, 413);
    assert.equal(tooLargeRes.body.code, 'FILE_TOO_LARGE');

    // Confirmar 0 fetch salientes tras todos los rechazos
    assert.equal(outboundRequests.length, 0);

    // Rechazo de URLs SSRF/XSS en creación de productos y settings de marca
    const [badProdUrlRes, badSettingsUrlRes] = await Promise.all([
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/products',
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: {
          name: 'Burger SSRF',
          price: 5000,
          categoryId: tenantBurger.categoryId,
          imageUrl: 'http://169.254.169.254/latest/meta-data/'
        }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/store/settings',
        headers: { Host: tenantBurger.domain },
        cookie: burgerAdminCookie,
        body: {
          logoUrl: 'javascript:alert(document.cookie)'
        }
      })
    ]);
    assert.equal(badProdUrlRes.status, 400);
    assert.equal(badSettingsUrlRes.status, 400);

    // 4.2 Subida válida PNG -> Supabase Storage asociado a producto
    process.env.MEDIA_UPLOAD_MAX_BYTES = String(5 * 1024 * 1024);
    const validPng = await buildMultipartPayload({
      textFields: { productId: tenantBurger.productId },
      file: {
        filename: '../../etc/passwd.png',
        contentType: 'image/png',
        data: createValidPngBuffer()
      }
    });
    const supabaseUploadRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/products/media/upload',
      headers: { Host: tenantBurger.domain, 'Content-Type': validPng.contentType },
      rawBody: validPng.body,
      cookie: burgerAdminCookie
    });
    assert.equal(supabaseUploadRes.status, 201);
    const sbMedia = supabaseUploadRes.body.media as {
      provider: string;
      mimeType: string;
      objectKey: string;
      url: string;
    };
    assert.equal(sbMedia.provider, 'supabase');
    assert.equal(sbMedia.mimeType, 'image/png');
    assert.ok(sbMedia.objectKey.startsWith(`tenants/${tenantBurger.tenantId}/products/`));
    assert.ok(sbMedia.objectKey.endsWith('.png'));
    assert.ok(!sbMedia.objectKey.includes('passwd'));
    assert.ok(
      sbMedia.url.startsWith('https://demo-project.supabase.co/storage/v1/object/public/catalog-media/')
    );
    assert.equal(outboundRequests.length, 1);
    assert.equal(outboundRequests[0]!.headers.authorization, 'Bearer sb_service_role_test_secret');

    const updatedProductInDb = await basePrisma.product.findUnique({
      where: { id: tenantBurger.productId },
      select: { imageUrl: true }
    });
    assert.equal(updatedProductInDb?.imageUrl, sbMedia.url);

    // 4.3 Subida válida JPEG -> Cloudflare R2 (verificando firma AWS4-HMAC-SHA256)
    process.env.MEDIA_STORAGE_PROVIDER = 'r2';
    process.env.R2_ACCOUNT_ID = 'demoaccount123';
    process.env.R2_ACCESS_KEY_ID = 'r2_access_key_demo';
    process.env.R2_SECRET_ACCESS_KEY = 'r2_secret_key_demo';
    process.env.R2_BUCKET = 'mountaincorp-media';
    process.env.R2_PUBLIC_CDN_URL = 'https://cdn.mountaincorp.cl';

    const validJpeg = await buildMultipartPayload({
      file: {
        filename: 'smashed.jpg',
        contentType: 'image/jpeg',
        data: createValidJpegBuffer()
      }
    });
    const r2UploadRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/products/media/upload',
      headers: { Host: tenantBurger.domain, 'Content-Type': validJpeg.contentType },
      rawBody: validJpeg.body,
      cookie: burgerAdminCookie
    });
    assert.equal(r2UploadRes.status, 201);
    const r2Media = r2UploadRes.body.media as {
      provider: string;
      mimeType: string;
      objectKey: string;
      url: string;
    };
    assert.equal(r2Media.provider, 'r2');
    assert.equal(r2Media.mimeType, 'image/jpeg');
    assert.ok(r2Media.objectKey.startsWith(`tenants/${tenantBurger.tenantId}/products/`));
    assert.ok(r2Media.objectKey.endsWith('.jpg'));
    assert.ok(r2Media.url.startsWith('https://cdn.mountaincorp.cl/tenants/'));
    assert.equal(outboundRequests.length, 2);
    assert.equal(outboundRequests[1]!.method, 'PUT');
    assert.ok(
      outboundRequests[1]!.headers.authorization.startsWith('AWS4-HMAC-SHA256 Credential=r2_access_key_demo/')
    );
    assert.ok(Boolean(outboundRequests[1]!.headers['x-amz-content-sha256']));

    // 4.4 Subida válida WebP hacia /api/store/branding/upload (logo) actualiza settings e invalida bootstrap
    const validWebp = await buildMultipartPayload({
      textFields: { assetType: 'logo' },
      file: {
        filename: 'logo.webp',
        contentType: 'image/webp',
        data: createValidWebpBuffer()
      }
    });
    const brandingUploadRes = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/store/branding/upload',
      headers: { Host: tenantBurger.domain, 'Content-Type': validWebp.contentType },
      rawBody: validWebp.body,
      cookie: burgerAdminCookie
    });
    assert.equal(brandingUploadRes.status, 201);
    const brandingMedia = brandingUploadRes.body.media as {
      objectKey: string;
      url: string;
      mimeType: string;
    };
    assert.equal(brandingMedia.mimeType, 'image/webp');
    assert.ok(brandingMedia.objectKey.startsWith(`tenants/${tenantBurger.tenantId}/branding/`));
    assert.ok(brandingMedia.objectKey.endsWith('.webp'));

    const bootstrapAfterLogo = await sendHttpRequest(port, {
      path: '/api/store/bootstrap',
      headers: { Host: tenantBurger.domain }
    });
    assert.equal(bootstrapAfterLogo.headers['x-cache'], 'MISS');
    assert.equal((bootstrapAfterLogo.body.branding as { logoUrl: string }).logoUrl, brandingMedia.url);
  });
});
