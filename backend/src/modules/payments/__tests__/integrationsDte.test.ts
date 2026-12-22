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
import {
  clearTenantCache,
  decryptTenantSecrets,
  encryptTenantSecrets,
  resolveMercadoPagoCredentials
} from '../../tenants';
import {
  assertDteStorageKeyBelongsToTenant,
  buildMercadoPagoSignatureHeader,
  clearDteProviderAdaptersForTests,
  downloadPrivateDteArtifact,
  emitOrderDte,
  registerDteProviderAdapterForTests,
  setMercadoPagoGatewayForTests,
  setPrivateDteStorageAdapterForTests,
  setTransbankGatewayForTests,
  type PrivateDteStorageAdapter
} from '../index';
import { markOrderAsPaidAndCooking } from '../payments.service';
import { allocateOrderNumber } from '../../orders/orderNumber.service';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: import('@prisma/client').PrismaClient;
};
const { setEmailDispatcherForTests } = require('../../../config/mailer') as {
  setEmailDispatcherForTests: (
    dispatcher:
      | ((payload: {
          tenantId: string | null;
          branchId: string | null;
          toEmail: string;
          subject: string;
          replyTo: string;
          emailConfig: Record<string, unknown> | null;
          html: string;
          logContext: string;
        }) => Promise<Record<string, unknown>>)
      | null
  ) => void;
};
const { clearRouteDistanceCache, setGoogleRoutesFetcherForTests } =
  require('../../orders/deliveryPricing.service') as {
    clearRouteDistanceCache: () => void;
    setGoogleRoutesFetcherForTests: (
      fetcher:
        | ((params: {
            tenantId: string | null;
            branchId: string | null;
            serverKey: string;
            endpoint: string;
            body: Record<string, unknown>;
          }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>)
        | null
    ) => void;
  };
const app = require('../../../app') as import('express').Express;

/** Fixture: siguiente correlativo del tenant (mismo allocator que usa el checkout; sin DEFAULT en BD). */
async function nextTestOrderNumber(tenantId: string): Promise<number> {
  return basePrisma.$transaction((tx) => allocateOrderNumber(tx, tenantId));
}

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
  rawBuffer: Buffer;
}

interface SeededUser {
  id: string;
  tenantId: string;
  email: string;
  role: CanonicalRole;
  branchId: string | null;
  tokenVersion: number;
}

interface TenantFixture {
  tenantId: string;
  slug: string;
  domain: string;
  branchMainId: string;
  branchSecondaryId: string;
  categoryId: string;
  productId: string;
  tenantAdmin: SeededUser;
  branchAdmin: SeededUser;
  client: SeededUser;
}

const TEST_SECRETS_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_SLUGS = ['m6-alpha-pro', 'm6-beta-base'];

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
      if (!headers['Content-Type'] && !headers['content-type']) {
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
          const rawBuffer = Buffer.concat(chunks);
          const contentType = String(res.headers['content-type'] || '').toLowerCase();
          let parsed: Record<string, unknown> = {};
          if (!contentType.includes('application/pdf') && rawBuffer.length > 0) {
            const text = rawBuffer.toString('utf8');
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
            rawBuffer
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

function buildCookieHeader(user: SeededUser): string {
  const token = jwt.sign(
    {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
      tokenVersion: user.tokenVersion
    },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: '1h' }
  );
  return `sushi_session=${encodeURIComponent(token)}`;
}

async function cleanupTestTenantsBySlugs(slugs: string[]): Promise<void> {
  const existing = await basePrisma.tenant.findMany({
    where: { slug: { in: slugs } },
    select: { id: true }
  });
  const tenantIds = existing.map((t) => t.id);
  if (tenantIds.length === 0) return;

  await basePrisma.webhookEvent.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.tenantIntegration.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.loyaltyGrant.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.auditLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.orderItem.deleteMany({ where: { order: { tenantId: { in: tenantIds } } } });
  await basePrisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.supportTicket.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.branchProduct.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.productModifierGroup.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.modifierOption.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.modifierGroup.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.product.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.category.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.address.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.coupon.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.passwordResetToken.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.branch.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.tenantSettings.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.tenantDomain.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await basePrisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
}

async function seedTenantFixture(params: {
  slug: string;
  name: string;
  domain: string;
  planCode: 'PRO' | 'BASE';
  dteSii: boolean;
  transferEnabled: boolean;
  productName: string;
}): Promise<TenantFixture> {
  const passwordHash = await bcrypt.hash('TestPassM6!', 10);

  const tenant = await basePrisma.tenant.create({
    data: {
      slug: params.slug,
      name: params.name,
      legalName: `${params.name} SpA`,
      rut: '76123456-7',
      status: 'ACTIVE',
      planCode: params.planCode,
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
      openTime: '00:00',
      closeTime: '23:59',
      enabledModulesJson: {
        delivery: true,
        pickup: true,
        mercadopago: true,
        transbank: true,
        cash: true,
        transfer: params.transferEnabled,
        dteSii: params.dteSii,
        loyalty: true,
        customBuilder: false,
        manualPos: true,
        kds: true,
        multiLang: false
      }
    }
  });

  const branchMain = await basePrisma.branch.create({
    data: {
      tenantId: tenant.id,
      name: `${params.name} Centro`,
      address: 'Av. Providencia 1000',
      commune: 'Providencia',
      phone: '+56911112222',
      whatsapp: '56911112222',
      scheduleText: 'Lun a Dom 00:00 - 23:59',
      mapsUrl: 'https://maps.google.com',
      lat: -33.4263,
      lng: -70.617,
      deliveryBaseFee: 1500,
      deliveryBaseRadiusKm: 3,
      deliveryExtraPerKm: 400,
      deliveryMaxRadiusKm: 12,
      isOpen: true
    }
  });

  const branchSecondary = await basePrisma.branch.create({
    data: {
      tenantId: tenant.id,
      name: `${params.name} Oriente`,
      address: 'Av. Apoquindo 4500',
      commune: 'Las Condes',
      phone: '+56933334444',
      whatsapp: '56933334444',
      scheduleText: 'Lun a Dom 00:00 - 23:59',
      mapsUrl: 'https://maps.google.com',
      lat: -33.412,
      lng: -70.583,
      isOpen: true
    }
  });

  const category = await basePrisma.category.create({
    data: {
      tenantId: tenant.id,
      name: 'Especialidades',
      slug: 'especialidades',
      sortOrder: 1
    }
  });

  const product = await basePrisma.product.create({
    data: {
      tenantId: tenant.id,
      categoryId: category.id,
      name: params.productName,
      description: `Producto ${params.productName}`,
      price: 11900,
      imageUrl: '/assets/products/test.jpg',
      isAvailable: true
    }
  });

  await basePrisma.branchProduct.createMany({
    data: [
      {
        tenantId: tenant.id,
        branchId: branchMain.id,
        productId: product.id,
        isAvailable: true
      },
      {
        tenantId: tenant.id,
        branchId: branchSecondary.id,
        productId: product.id,
        isAvailable: true
      }
    ]
  });

  const tenantAdminRow = await basePrisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `admin@${params.slug}.cl`,
      passwordHash,
      emailVerified: true,
      firstName: 'Admin',
      lastName: params.name,
      role: 'TENANT_ADMIN',
      branchId: null
    }
  });

  const branchAdminRow = await basePrisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `jefe@${params.slug}.cl`,
      passwordHash,
      emailVerified: true,
      firstName: 'Jefe',
      lastName: 'Local',
      role: 'BRANCH_ADMIN',
      branchId: branchMain.id
    }
  });

  const clientRow = await basePrisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `cliente@${params.slug}.cl`,
      passwordHash,
      emailVerified: true,
      firstName: 'Cliente',
      lastName: params.name,
      role: 'CLIENT',
      branchId: branchMain.id
    }
  });

  return {
    tenantId: tenant.id,
    slug: tenant.slug,
    domain: params.domain,
    branchMainId: branchMain.id,
    branchSecondaryId: branchSecondary.id,
    categoryId: category.id,
    productId: product.id,
    tenantAdmin: {
      id: tenantAdminRow.id,
      tenantId: tenant.id,
      email: tenantAdminRow.email,
      role: 'TENANT_ADMIN',
      branchId: null,
      tokenVersion: tenantAdminRow.tokenVersion
    },
    branchAdmin: {
      id: branchAdminRow.id,
      tenantId: tenant.id,
      email: branchAdminRow.email,
      role: 'BRANCH_ADMIN',
      branchId: branchMain.id,
      tokenVersion: branchAdminRow.tokenVersion
    },
    client: {
      id: clientRow.id,
      tenantId: tenant.id,
      email: clientRow.email,
      role: 'CLIENT',
      branchId: branchMain.id,
      tokenVersion: clientRow.tokenVersion
    }
  };
}

describe('Módulo 6 — Bóveda AES-256-GCM, Webhooks Idempotentes, DTE SII y Bootstrap Multi-Tenant', () => {
  let server: http.Server;
  let port = 0;
  let tenantAlpha: TenantFixture;
  let tenantBeta: TenantFixture;
  const savedEnv = { ...process.env };

  const privateDteStore = new Map<string, { buffer: Buffer; mimeType: string }>();
  const mockDteStorageAdapter: PrivateDteStorageAdapter = {
    provider: 'supabase',
    async putPrivateObject(params) {
      privateDteStore.set(params.objectKey, {
        buffer: Buffer.from(params.buffer),
        mimeType: params.mimeType
      });
      return { objectKey: params.objectKey, provider: 'supabase' };
    },
    async getPrivateObject(objectKey) {
      const entry = privateDteStore.get(objectKey);
      return entry ? Buffer.from(entry.buffer) : null;
    }
  };

  before(async () => {
    // Señuelos globales para garantizar que ningún flujo lea credenciales de un solo comercio desde env
    process.env.TENANT_SECRETS_KEY = TEST_SECRETS_KEY;
    process.env.GOOGLE_MAPS_PUBLIC_KEY = 'DECOY_GLOBAL_MAPS_PUBLIC_KEY';
    process.env.GOOGLE_MAPS_SERVER_KEY = 'DECOY_GLOBAL_MAPS_SERVER_KEY';
    process.env.MP_ACCESS_TOKEN = 'TEST-DECOY-GLOBAL-MP-ACCESS-TOKEN';
    process.env.MP_WEBHOOK_SECRET = 'decoy-global-mp-webhook-secret';
    process.env.TBK_COMMERCE_CODE = '597055555532';
    process.env.TBK_API_KEY = 'decoy-global-tbk-api-key';
    process.env.RESEND_API_KEY = 're_decoy_global_resend_key_123456';
    process.env.OPENFACTURA_API_KEY = 'decoy-global-openfactura-key';

    clearTenantCache();
    clearStorefrontCache();
    clearRouteDistanceCache();
    resetAllRateLimitStores();
    setPrivateDteStorageAdapterForTests(mockDteStorageAdapter);

    await cleanupTestTenantsBySlugs(TEST_SLUGS);

    tenantAlpha = await seedTenantFixture({
      slug: 'm6-alpha-pro',
      name: 'Alpha Bistro Pro',
      domain: 'm6-alpha.local',
      planCode: 'PRO',
      dteSii: true,
      transferEnabled: false,
      productName: 'Burger Trufada Alpha'
    });

    tenantBeta = await seedTenantFixture({
      slug: 'm6-beta-base',
      name: 'Beta Café Base',
      domain: 'm6-beta.local',
      planCode: 'BASE',
      dteSii: false,
      transferEnabled: true,
      productName: 'Flat White Beta'
    });

    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    port = (server.address() as AddressInfo).port;
  });

  after(async () => {
    setMercadoPagoGatewayForTests(null);
    setTransbankGatewayForTests(null);
    setPrivateDteStorageAdapterForTests(null);
    clearDteProviderAdaptersForTests();
    setEmailDispatcherForTests(null);
    setGoogleRoutesFetcherForTests(null);
    clearTenantCache();
    clearStorefrontCache();
    clearRouteDistanceCache();
    resetAllRateLimitStores();

    await cleanupTestTenantsBySlugs(TEST_SLUGS);

    process.env = savedEnv;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  test('1. Bóveda AES-256-GCM, CRUD seguro /api/admin/integrations y aislamiento cross-tenant', async () => {
    // 1.1 Cifrado/descifrado AES-256-GCM con IV único por llamada, authTag y AAD por tenant+provider
    const aadAlpha = { tenantId: tenantAlpha.tenantId, provider: 'MERCADOPAGO' };
    const plainSecrets = {
      accessToken: 'APP_USR-alpha-secret-token-1',
      webhookSecret: 'whsec_alpha_secret_1'
    };
    const enc1 = encryptTenantSecrets(plainSecrets, aadAlpha);
    const enc2 = encryptTenantSecrets(plainSecrets, aadAlpha);

    assert.ok(enc1.startsWith('v1:'));
    assert.notEqual(enc1, enc2, 'Cada cifrado debe generar un IV aleatorio distinto');
    assert.equal(enc1.includes('APP_USR-alpha'), false);
    assert.equal(enc1.includes('whsec_alpha'), false);

    const dec1 = decryptTenantSecrets(enc1, aadAlpha);
    assert.deepEqual(dec1, plainSecrets);

    // Manipulación de ciphertext o tag falla sin filtrar secretos
    const parts = enc1.split(':');
    // Se altera el PRIMER carácter (6 bits significativos): el último puede contener solo bits de relleno
    // base64url y no cambiar ningún byte (~24 % de falsos negativos medidos), lo que volvía el test intermitente.
    const firstChar = parts[3]![0]!;
    const tamperedCt = `${parts[0]}:${parts[1]}:${parts[2]}:${firstChar === 'A' ? 'B' : 'A'}${parts[3]!.slice(1)}`;
    assert.throws(
      () => decryptTenantSecrets(tamperedCt, aadAlpha),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === 'SECRET_DECRYPTION_FAILED' &&
        !err.message.includes('APP_USR-alpha')
    );

    // AAD de otro tenant invalida el descifrado (impide trasplante entre tenants)
    assert.throws(
      () => decryptTenantSecrets(enc1, { tenantId: tenantBeta.tenantId, provider: 'MERCADOPAGO' }),
      (err: unknown) => err instanceof AppError && err.code === 'SECRET_DECRYPTION_FAILED'
    );

    // TENANT_SECRETS_KEY faltante o inválida lanza AppError controlado
    const prevKey = process.env.TENANT_SECRETS_KEY;
    try {
      delete process.env.TENANT_SECRETS_KEY;
      assert.throws(
        () => encryptTenantSecrets(plainSecrets, aadAlpha),
        (err: unknown) => err instanceof AppError && err.code === 'TENANT_SECRETS_KEY_MISSING'
      );
      process.env.TENANT_SECRETS_KEY = 'muy-corta';
      assert.throws(
        () => encryptTenantSecrets(plainSecrets, aadAlpha),
        (err: unknown) => err instanceof AppError && err.code === 'INVALID_TENANT_SECRETS_KEY'
      );
    } finally {
      process.env.TENANT_SECRETS_KEY = prevKey;
    }

    const alphaAdminCookie = buildCookieHeader(tenantAlpha.tenantAdmin);
    const alphaBranchCookie = buildCookieHeader(tenantAlpha.branchAdmin);
    const alphaClientCookie = buildCookieHeader(tenantAlpha.client);
    const betaAdminCookie = buildCookieHeader(tenantBeta.tenantAdmin);

    // 1.2 RBAC y validaciones anti-IDOR / anti-fuga en /api/admin/integrations
    const [deniedBranch, deniedClient, injectedTenantBody, secretInPublic, foreignBranch] = await Promise.all(
      [
        sendHttpRequest(port, {
          path: '/api/admin/integrations',
          headers: { Host: tenantAlpha.domain },
          cookie: alphaBranchCookie
        }),
        sendHttpRequest(port, {
          method: 'PUT',
          path: '/api/admin/integrations/MERCADOPAGO',
          headers: { Host: tenantAlpha.domain },
          cookie: alphaClientCookie,
          body: { mode: 'SANDBOX' }
        }),
        sendHttpRequest(port, {
          method: 'PUT',
          path: '/api/admin/integrations/MERCADOPAGO',
          headers: { Host: tenantAlpha.domain },
          cookie: alphaAdminCookie,
          body: { tenantId: tenantBeta.tenantId, mode: 'SANDBOX' }
        }),
        sendHttpRequest(port, {
          method: 'PUT',
          path: '/api/admin/integrations/MERCADOPAGO',
          headers: { Host: tenantAlpha.domain },
          cookie: alphaAdminCookie,
          body: { configPublicJson: { accessToken: 'no-permitido-en-public' } }
        }),
        sendHttpRequest(port, {
          method: 'PUT',
          path: '/api/admin/integrations/MERCADOPAGO',
          headers: { Host: tenantAlpha.domain },
          cookie: alphaAdminCookie,
          body: { branchId: tenantBeta.branchMainId, mode: 'SANDBOX' }
        })
      ]
    );

    assert.equal(deniedBranch.status, 403);
    assert.equal(deniedClient.status, 403);
    assert.equal(injectedTenantBody.status, 400);
    assert.equal(secretInPublic.status, 400);
    assert.equal(secretInPublic.body.code, 'SECRET_IN_PUBLIC_CONFIG');
    assert.equal(foreignBranch.status, 404);

    // 1.3 Guardar integraciones en Tenant Alpha y verificar cifrado real en PostgreSQL sin exposición en JSON/AuditLog
    const saveMpAlpha = await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/MERCADOPAGO',
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie,
      body: {
        mode: 'SANDBOX',
        isActive: true,
        configPublicJson: {
          publicKey: 'APP_USR_PUB_ALPHA_1',
          statementDescriptor: 'ALPHA BISTRO'
        },
        secrets: {
          accessToken: 'APP_USR-ALPHA-111111',
          webhookSecret: 'whsec-alpha-vault-111'
        }
      }
    });
    assert.equal(saveMpAlpha.status, 200);
    const savedIntegration = saveMpAlpha.body.integration as Record<string, unknown>;
    assert.equal('secretsEncrypted' in savedIntegration, false);
    assert.equal('secrets' in savedIntegration, false);
    assert.equal(savedIntegration.hasSecrets, true);
    assert.deepEqual(savedIntegration.configuredSecretKeys, ['accessToken', 'webhookSecret']);
    const alphaMpSerialized = JSON.stringify(saveMpAlpha.body);
    assert.equal(alphaMpSerialized.includes('APP_USR-ALPHA-111111'), false);
    assert.equal(alphaMpSerialized.includes('whsec-alpha-vault-111'), false);

    // Override de accessToken en sucursal secundaria de Alpha heredando webhookSecret del tenant
    const saveMpAlphaBranch = await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/MERCADOPAGO',
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie,
      body: {
        branchId: tenantAlpha.branchSecondaryId,
        mode: 'SANDBOX',
        isActive: true,
        secrets: {
          accessToken: 'APP_USR-ALPHA-BRANCH-2'
        }
      }
    });
    assert.equal(saveMpAlphaBranch.status, 200);

    // Actualizar solo configPublicJson de MP global preserva sus secretos cifrados
    const updatePublicOnly = await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/MERCADOPAGO',
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie,
      body: {
        configPublicJson: {
          publicKey: 'APP_USR_PUB_ALPHA_2',
          statementDescriptor: 'ALPHA PRO'
        }
      }
    });
    assert.equal(updatePublicOnly.status, 200);

    const [resolvedGlobalMp, resolvedBranchMp] = await Promise.all([
      resolveMercadoPagoCredentials(tenantAlpha.tenantId, tenantAlpha.branchMainId),
      resolveMercadoPagoCredentials(tenantAlpha.tenantId, tenantAlpha.branchSecondaryId)
    ]);
    assert.equal(resolvedGlobalMp?.accessToken, 'APP_USR-ALPHA-111111');
    assert.equal(resolvedGlobalMp?.webhookSecret, 'whsec-alpha-vault-111');
    assert.equal(resolvedBranchMp?.accessToken, 'APP_USR-ALPHA-BRANCH-2');
    assert.equal(resolvedBranchMp?.webhookSecret, 'whsec-alpha-vault-111');

    // Verificar en PostgreSQL que secretsEncrypted está cifrado y AuditLog no contiene secretos
    const dbMpRow = await basePrisma.tenantIntegration.findUnique({
      where: { id: String(savedIntegration.id) }
    });
    assert.ok(dbMpRow?.secretsEncrypted?.startsWith('v1:'));
    assert.equal(dbMpRow?.secretsEncrypted?.includes('APP_USR-ALPHA-111111'), false);

    const auditRows = await basePrisma.auditLog.findMany({
      where: { tenantId: tenantAlpha.tenantId, action: 'UPSERT_INTEGRATION' }
    });
    assert.ok(auditRows.length >= 2);
    for (const row of auditRows) {
      assert.equal(row.details.includes('APP_USR-ALPHA'), false);
      assert.equal(row.details.includes('whsec-alpha'), false);
    }

    // 1.4 Aislamiento cross-tenant vía HTTP y tenantPrisma
    const betaListsIntegrations = await sendHttpRequest(port, {
      path: '/api/admin/integrations',
      headers: { Host: tenantBeta.domain },
      cookie: betaAdminCookie
    });
    assert.equal(betaListsIntegrations.status, 200);
    assert.equal((betaListsIntegrations.body.integrations as unknown[]).length, 0);

    const betaTriesDeleteAlpha = await sendHttpRequest(port, {
      method: 'DELETE',
      path: `/api/admin/integrations/${String(savedIntegration.id)}`,
      headers: { Host: tenantBeta.domain },
      cookie: betaAdminCookie
    });
    assert.equal(betaTriesDeleteAlpha.status, 404);

    const betaPrisma = createTenantPrisma(basePrisma, tenantBeta.tenantId);
    assert.equal((await betaPrisma.tenantIntegration.findMany()).length, 0);
    await assert.rejects(
      () =>
        betaPrisma.tenantIntegration.update({
          where: { id: String(savedIntegration.id) },
          data: { isActive: false }
        }),
      (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025'
    );
    await assert.rejects(
      () =>
        betaPrisma.tenantIntegration.create({
          data: {
            tenantId: tenantAlpha.tenantId,
            provider: 'GOOGLE_MAPS',
            mode: 'SANDBOX'
          }
        }),
      (err: unknown) => err instanceof AppError && err.code === 'TENANT_ISOLATION_VIOLATION'
    );

    // 1.5 Google Maps serverKey por tenant en /api/store/delivery-quote (ignorando env global)
    const saveMapsAlpha = await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/GOOGLE_MAPS',
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie,
      body: {
        mode: 'PRODUCTION',
        isActive: true,
        configPublicJson: { googleMapsPublicKey: 'AIzaAlphaPublicKey-001', country: 'cl' },
        secrets: { googleMapsServerKey: 'AIzaAlphaServerKey-999' }
      }
    });
    assert.equal(saveMapsAlpha.status, 200);

    const seenRoutesServerKeys: Array<{ tenantId: string | null; serverKey: string }> = [];
    setGoogleRoutesFetcherForTests(async ({ tenantId, serverKey }) => {
      seenRoutesServerKeys.push({ tenantId, serverKey });
      return {
        ok: true,
        status: 200,
        json: async () => ({ routes: [{ distanceMeters: 2400, duration: '480s' }] })
      };
    });
    clearRouteDistanceCache();

    const [quoteAlpha, quoteBeta] = await Promise.all([
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/store/delivery-quote',
        headers: { Host: tenantAlpha.domain },
        body: { branchId: tenantAlpha.branchMainId, lat: -33.435, lng: -70.61 }
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: '/api/store/delivery-quote',
        headers: { Host: tenantBeta.domain },
        body: { branchId: tenantBeta.branchMainId, lat: -33.435, lng: -70.61 }
      })
    ]);

    assert.equal(quoteAlpha.status, 200);
    assert.equal(quoteAlpha.body.source, 'GOOGLE_ROUTES');
    assert.equal(quoteBeta.status, 200);
    assert.equal(quoteBeta.body.source, 'HAVERSINE_FALLBACK');
    assert.deepEqual(seenRoutesServerKeys, [
      { tenantId: tenantAlpha.tenantId, serverKey: 'AIzaAlphaServerKey-999' }
    ]);
  });

  test('2. Cobro multi-tenant, webhook HMAC dinámico :tenantId e idempotencia estricta en WebhookEvent', async () => {
    const alphaAdminCookie = buildCookieHeader(tenantAlpha.tenantAdmin);
    const betaAdminCookie = buildCookieHeader(tenantBeta.tenantAdmin);

    // Configurar MP, Email y DTE en Alpha; MP, Transbank y Email en Beta
    const setupResults = await Promise.all([
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/MERCADOPAGO',
        headers: { Host: tenantAlpha.domain },
        cookie: alphaAdminCookie,
        body: {
          mode: 'SANDBOX',
          isActive: true,
          configPublicJson: {
            publicKey: 'APP_USR_PUB_ALPHA_2',
            webhookBaseUrl: 'https://api.alpha-bistro.cl'
          },
          secrets: {
            accessToken: 'APP_USR-ALPHA-111111',
            webhookSecret: 'whsec-alpha-vault-111'
          }
        }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/RESEND_SMTP',
        headers: { Host: tenantAlpha.domain },
        cookie: alphaAdminCookie,
        body: {
          mode: 'PRODUCTION',
          isActive: true,
          configPublicJson: {
            transport: 'resend',
            emailFrom: 'Alpha Bistro <pedidos@alpha.cl>',
            replyTo: 'contacto@alpha.cl'
          },
          secrets: { resendApiKey: 're_alpha_resend_key_12345' }
        }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/DTE_SII',
        headers: { Host: tenantAlpha.domain },
        cookie: alphaAdminCookie,
        body: {
          mode: 'SANDBOX',
          isActive: true,
          configPublicJson: {
            dteProvider: 'openfactura',
            emisor: {
              rut: '76795561-8',
              rznSoc: 'ALPHA BISTRO SPA',
              giro: 'RESTAURANTES',
              acteco: 561000,
              dirOrigen: 'AV PROVIDENCIA 1000',
              cmnaOrigen: 'Providencia',
              cdgSIISucur: '1001'
            }
          },
          secrets: { apiKey: 'of-alpha-api-key-111' }
        }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/MERCADOPAGO',
        headers: { Host: tenantBeta.domain },
        cookie: betaAdminCookie,
        body: {
          mode: 'SANDBOX',
          isActive: true,
          configPublicJson: {
            publicKey: 'APP_USR_PUB_BETA_1',
            webhookBaseUrl: 'https://api.beta-cafe.cl'
          },
          secrets: {
            accessToken: 'APP_USR-BETA-222222',
            webhookSecret: 'whsec-beta-vault-222'
          }
        }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/TRANSBANK',
        headers: { Host: tenantBeta.domain },
        cookie: betaAdminCookie,
        body: {
          mode: 'SANDBOX',
          isActive: true,
          configPublicJson: { commerceCode: '597099990002' },
          secrets: { commerceCode: '597099990002', apiKey: 'tbk-beta-secret-key-222' }
        }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/RESEND_SMTP',
        headers: { Host: tenantBeta.domain },
        cookie: betaAdminCookie,
        body: {
          mode: 'PRODUCTION',
          isActive: true,
          configPublicJson: {
            transport: 'resend',
            emailFrom: 'Beta Cafe <hola@beta.cl>',
            replyTo: 'soporte@beta.cl'
          },
          secrets: { resendApiKey: 're_beta_resend_key_67890' }
        }
      })
    ]);
    for (const setupRes of setupResults) {
      assert.equal(setupRes.status, 200);
    }

    const mpCreatedCalls: Array<{ tenantId: string; accessToken: string; callbackUrl?: string }> = [];
    let mpGetOrderCalls = 0;
    let dteEmitCalls = 0;
    const emailDispatches: Array<{ tenantId: string | null; resendApiKey: unknown; toEmail: string }> = [];

    const mockOrderStatusByMpId = new Map<string, Record<string, unknown>>();

    setMercadoPagoGatewayForTests({
      async createOrder({ tenantId, accessToken, body }) {
        const config = body.config as { online?: { callback_url?: string } } | undefined;
        const callbackUrl = config?.online?.callback_url;
        mpCreatedCalls.push({ tenantId, accessToken, callbackUrl });
        const mpId = `ORD-${tenantId.slice(0, 6)}-${mpCreatedCalls.length}`;
        mockOrderStatusByMpId.set(mpId, {
          id: mpId,
          status: 'processed',
          external_reference: body.external_reference,
          transactions: { payments: [{ status: 'approved' }] }
        });
        return {
          id: mpId,
          checkout_url: `https://checkout.mercadopago.cl/init/${mpId}`
        };
      },
      async getOrder({ accessToken, mpOrderId }) {
        mpGetOrderCalls += 1;
        assert.equal(accessToken, 'APP_USR-ALPHA-111111');
        return mockOrderStatusByMpId.get(mpOrderId) ?? null;
      },
      async getPayment() {
        return null;
      }
    });

    setEmailDispatcherForTests(async ({ tenantId, emailConfig, toEmail }) => {
      emailDispatches.push({
        tenantId,
        resendApiKey: emailConfig?.resendApiKey ?? null,
        toEmail
      });
      return { sent: true, simulated: false, mode: 'resend', messageId: `msg-${emailDispatches.length}` };
    });

    registerDteProviderAdapterForTests('openfactura', {
      provider: 'openfactura',
      async emitDocument(request) {
        dteEmitCalls += 1;
        assert.equal(request.credentials.apiKey, 'of-alpha-api-key-111');
        return {
          folio: 9001,
          token: 'tok-of-9001',
          environment: 'sandbox',
          pdfBuffer: Buffer.from('%PDF-1.4\n%AlphaBoleta\n', 'utf8'),
          xmlBuffer: Buffer.from('<DTE><Folio>9001</Folio></DTE>', 'utf8')
        };
      }
    });

    // 2.1 Checkout en Alpha y Beta usa llaves y webhook URL propios de cada tenant
    const alphaCheckout = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/orders/checkout',
      headers: { Host: tenantAlpha.domain },
      body: {
        items: [{ productId: tenantAlpha.productId, quantity: 1 }],
        deliveryType: 'PICKUP',
        branchId: tenantAlpha.branchMainId,
        paymentMethod: 'MERCADOPAGO',
        dteType: 'BOLETA',
        address: {
          customerName: 'Sofía Alpha',
          customerEmail: 'sofia@alpha-client.cl',
          customerPhone: '+56988887777'
        },
        acceptedTerms: true,
        acceptedPrivacy: true
      }
    });
    assert.equal(alphaCheckout.status, 201);
    const alphaOrderId = String(alphaCheckout.body.orderId);
    const alphaMpOrderId = String(alphaCheckout.body.mpOrderId);

    const betaCheckout = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/orders/checkout',
      headers: { Host: tenantBeta.domain },
      body: {
        items: [{ productId: tenantBeta.productId, quantity: 1 }],
        deliveryType: 'PICKUP',
        branchId: tenantBeta.branchMainId,
        paymentMethod: 'MERCADOPAGO',
        dteType: 'BOLETA',
        address: {
          customerName: 'Lucas Beta',
          customerEmail: 'lucas@beta-client.cl',
          customerPhone: '+56977776666'
        },
        acceptedTerms: true,
        acceptedPrivacy: true
      }
    });
    assert.equal(betaCheckout.status, 201);
    const betaOrderId = String(betaCheckout.body.orderId);

    assert.equal(mpCreatedCalls.length, 2);
    assert.equal(mpCreatedCalls[0]?.accessToken, 'APP_USR-ALPHA-111111');
    assert.ok(mpCreatedCalls[0]?.callbackUrl?.endsWith(`/api/payments/mp/webhook/${tenantAlpha.tenantId}`));
    assert.equal(mpCreatedCalls[1]?.accessToken, 'APP_USR-BETA-222222');
    assert.ok(mpCreatedCalls[1]?.callbackUrl?.endsWith(`/api/payments/mp/webhook/${tenantBeta.tenantId}`));

    // 2.2 Verificación HMAC-SHA256 fail-closed en /api/payments/mp/webhook/:tenantId
    const webhookPathAlpha = `/api/payments/mp/webhook/${tenantAlpha.tenantId}`;
    const validTs = Math.floor(Date.now() / 1000);
    const expiredTs = validTs - 400;
    const reqId = 'req-mp-alpha-1';

    const [noSigRes, wrongTenantSecretRes, expiredSigRes] = await Promise.all([
      sendHttpRequest(port, {
        method: 'POST',
        path: webhookPathAlpha,
        body: { id: 'evt-no-sig', type: 'order', action: 'order.processed', data: { id: alphaMpOrderId } }
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: webhookPathAlpha,
        headers: {
          'x-request-id': reqId,
          'x-signature': buildMercadoPagoSignatureHeader({
            resourceId: alphaMpOrderId,
            requestId: reqId,
            timestampSeconds: validTs,
            webhookSecret: 'whsec-beta-vault-222'
          })
        },
        body: { id: 'evt-wrong-sec', type: 'order', action: 'order.processed', data: { id: alphaMpOrderId } }
      }),
      sendHttpRequest(port, {
        method: 'POST',
        path: webhookPathAlpha,
        headers: {
          'x-request-id': reqId,
          'x-signature': buildMercadoPagoSignatureHeader({
            resourceId: alphaMpOrderId,
            requestId: reqId,
            timestampSeconds: expiredTs,
            webhookSecret: 'whsec-alpha-vault-111'
          })
        },
        body: { id: 'evt-expired', type: 'order', action: 'order.processed', data: { id: alphaMpOrderId } }
      })
    ]);

    assert.equal(noSigRes.status, 401);
    assert.equal(wrongTenantSecretRes.status, 401);
    assert.equal(expiredSigRes.status, 401);

    // 2.3 Primera entrega válida -> PROCESSED, 1 orden pagada, 1 correo, 1 DTE
    const validSigHeader = buildMercadoPagoSignatureHeader({
      resourceId: alphaMpOrderId,
      requestId: reqId,
      timestampSeconds: validTs,
      webhookSecret: 'whsec-alpha-vault-111'
    });
    const webhookPayload = {
      id: 'mp-evt-alpha-001',
      type: 'order',
      action: 'order.processed',
      data: { id: alphaMpOrderId }
    };

    const firstWebhook = await sendHttpRequest(port, {
      method: 'POST',
      path: webhookPathAlpha,
      headers: {
        Host: 'external-webhook-proxy.mercadopago.com',
        'x-request-id': reqId,
        'x-signature': validSigHeader
      },
      body: webhookPayload
    });
    assert.equal(firstWebhook.status, 200);
    assert.equal(firstWebhook.body.processed, true);

    const alphaOrderAfter = await basePrisma.order.findUnique({ where: { id: alphaOrderId } });
    assert.equal(alphaOrderAfter?.paymentStatus, 'PAID');
    assert.equal(alphaOrderAfter?.orderStatus, 'COOKING');
    assert.equal(alphaOrderAfter?.dteStatus, 'ISSUED');
    assert.equal(alphaOrderAfter?.dteFolio, 9001);
    assert.equal(mpGetOrderCalls, 1);
    assert.equal(dteEmitCalls, 1);
    assert.equal(emailDispatches.length, 1);
    assert.equal(emailDispatches[0]?.tenantId, tenantAlpha.tenantId);
    assert.equal(emailDispatches[0]?.resendApiKey, 're_alpha_resend_key_12345');

    // 2.4 Reintentos concurrentes + secuenciales del mismo webhook -> idempotencia total
    const concurrentRetries = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        sendHttpRequest(port, {
          method: 'POST',
          path: webhookPathAlpha,
          headers: {
            'x-request-id': reqId,
            'x-signature': validSigHeader
          },
          body: { ...webhookPayload, retryIndex: idx }
        })
      )
    );
    for (const retryRes of concurrentRetries) {
      assert.equal(retryRes.status, 200);
      assert.equal(retryRes.body.duplicated, true);
    }

    const webhookRowsAlpha = await basePrisma.webhookEvent.findMany({
      where: { tenantId: tenantAlpha.tenantId, externalEventId: 'mp-evt-alpha-001' }
    });
    assert.equal(webhookRowsAlpha.length, 1);
    assert.equal(webhookRowsAlpha[0]?.status, 'PROCESSED');
    assert.equal(mpGetOrderCalls, 1);
    assert.equal(dteEmitCalls, 1);
    assert.equal(emailDispatches.length, 1);

    // 2.5 Webhook firmado de Alpha intentando apuntar a una orden de Beta -> IGNORED sin mutar Beta
    const crossMpId = 'ORD-CROSS-BETA-99';
    mockOrderStatusByMpId.set(crossMpId, {
      id: crossMpId,
      status: 'processed',
      external_reference: betaOrderId,
      transactions: { payments: [{ status: 'approved' }] }
    });
    const crossSig = buildMercadoPagoSignatureHeader({
      resourceId: crossMpId,
      requestId: 'req-cross-1',
      timestampSeconds: validTs,
      webhookSecret: 'whsec-alpha-vault-111'
    });
    const crossRes = await sendHttpRequest(port, {
      method: 'POST',
      path: webhookPathAlpha,
      headers: { 'x-request-id': 'req-cross-1', 'x-signature': crossSig },
      body: { id: 'mp-evt-cross-001', type: 'order', action: 'order.processed', data: { id: crossMpId } }
    });
    assert.equal(crossRes.status, 200);
    assert.equal(crossRes.body.ignored, true);

    const betaOrderUntouched = await basePrisma.order.findUnique({ where: { id: betaOrderId } });
    assert.equal(betaOrderUntouched?.paymentStatus, 'PENDING');

    // 2.6 Transbank multi-tenant + idempotencia en /api/payments/tbk/commit/:tenantId
    const tbkCreatedCalls: Array<{
      tenantId: string;
      commerceCode: string;
      apiKey: string;
      returnUrl: string;
    }> = [];
    let tbkCommitCalls = 0;

    setTransbankGatewayForTests({
      async createTransaction(txParams) {
        tbkCreatedCalls.push({
          tenantId: txParams.tenantId,
          commerceCode: txParams.commerceCode,
          apiKey: txParams.apiKey,
          returnUrl: txParams.returnUrl
        });
        return {
          token: `tbk_live_beta_${txParams.amount}`,
          url: 'https://webpay3gint.transbank.cl/webpayserver/initTransaction'
        };
      },
      async commitTransaction(commitParams) {
        tbkCommitCalls += 1;
        assert.equal(commitParams.commerceCode, '597099990002');
        assert.equal(commitParams.apiKey, 'tbk-beta-secret-key-222');
        return {
          status: 'AUTHORIZED',
          response_code: 0,
          amount: 11900,
          session_id: betaTbkOrderId.slice(0, 61)
        };
      }
    });

    const betaTbkCheckout = await sendHttpRequest(port, {
      method: 'POST',
      path: '/api/orders/checkout',
      headers: { Host: tenantBeta.domain },
      body: {
        items: [{ productId: tenantBeta.productId, quantity: 1 }],
        deliveryType: 'PICKUP',
        branchId: tenantBeta.branchMainId,
        paymentMethod: 'TRANSBANK',
        dteType: 'BOLETA',
        address: {
          customerName: 'Camila Beta',
          customerEmail: 'camila@beta-client.cl'
        },
        acceptedTerms: true,
        acceptedPrivacy: true
      }
    });
    assert.equal(betaTbkCheckout.status, 201);
    const betaTbkOrderId = String(betaTbkCheckout.body.orderId);

    assert.equal(tbkCreatedCalls.length, 1);
    assert.equal(tbkCreatedCalls[0]?.commerceCode, '597099990002');
    assert.equal(tbkCreatedCalls[0]?.apiKey, 'tbk-beta-secret-key-222');
    assert.ok(tbkCreatedCalls[0]?.returnUrl.includes(`/api/payments/tbk/commit/${tenantBeta.tenantId}`));

    const tbkToken = 'tbk_live_beta_11900';
    const commitPath = `/api/payments/tbk/commit/${tenantBeta.tenantId}?token_ws=${tbkToken}&orderId=${encodeURIComponent(betaTbkOrderId)}`;

    const firstCommit = await sendHttpRequest(port, { path: commitPath });
    const secondCommit = await sendHttpRequest(port, { path: commitPath });

    assert.equal(firstCommit.status, 302);
    assert.ok(String(firstCommit.headers.location || '').includes('payment=success'));
    assert.equal(secondCommit.status, 302);
    assert.ok(String(secondCommit.headers.location || '').includes('payment=success'));
    assert.equal(tbkCommitCalls, 1);
    assert.equal(emailDispatches.length, 2);
    assert.equal(emailDispatches[1]?.tenantId, tenantBeta.tenantId);
    assert.equal(emailDispatches[1]?.resendApiKey, 're_beta_resend_key_67890');

    // Bitácora WebhookEvent aislada por tenant en /api/admin/webhooks
    const [alphaWebhooksRes, betaWebhooksRes] = await Promise.all([
      sendHttpRequest(port, {
        path: '/api/admin/webhooks',
        headers: { Host: tenantAlpha.domain },
        cookie: alphaAdminCookie
      }),
      sendHttpRequest(port, {
        path: '/api/admin/webhooks',
        headers: { Host: tenantBeta.domain },
        cookie: betaAdminCookie
      })
    ]);
    assert.equal(alphaWebhooksRes.status, 200);
    assert.equal(betaWebhooksRes.status, 200);
    const alphaEventIds = (alphaWebhooksRes.body.events as Array<{ externalEventId: string }>).map(
      (e) => e.externalEventId
    );
    const betaEventIds = (betaWebhooksRes.body.events as Array<{ externalEventId: string }>).map(
      (e) => e.externalEventId
    );
    assert.ok(alphaEventIds.includes('mp-evt-alpha-001'));
    assert.equal(alphaEventIds.includes(tbkToken), false);
    assert.ok(betaEventIds.includes(tbkToken));
    assert.equal(betaEventIds.includes('mp-evt-alpha-001'), false);
  });

  test('3. Bloqueo DTE con enabledModules.dteSii=false, adaptadores DTE SII y Storage privado', async () => {
    const alphaAdminCookie = buildCookieHeader(tenantAlpha.tenantAdmin);
    const betaAdminCookie = buildCookieHeader(tenantBeta.tenantAdmin);

    // 3.1 Configurar DTE_SII en Tenant Beta (Plan Base con dteSii=false) -> debe bloquearse siempre
    await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/DTE_SII',
      headers: { Host: tenantBeta.domain },
      cookie: betaAdminCookie,
      body: {
        mode: 'SANDBOX',
        isActive: true,
        configPublicJson: {
          dteProvider: 'simpleapi',
          emisor: {
            rut: '76795561-8',
            rznSoc: 'BETA CAFE SPA',
            giro: 'CAFETERIA',
            dirOrigen: 'AV APOQUINDO 200',
            cmnaOrigen: 'Las Condes'
          }
        },
        secrets: { apiKey: 'simpleapi-beta-blocked' }
      }
    });

    let blockedAdapterCalls = 0;
    const providerHits: string[] = [];

    registerDteProviderAdapterForTests('openfactura', {
      provider: 'openfactura',
      async emitDocument(req) {
        providerHits.push(`openfactura:${req.tenantId}:${req.credentials.apiKey}`);
        return {
          folio: 3101,
          token: 'tok-of-3101',
          environment: 'sandbox',
          pdfBuffer: Buffer.from('%PDF-1.4\n%OpenFacturaPDF\n', 'utf8'),
          xmlBuffer: Buffer.from('<DTE provider="openfactura"><Folio>3101</Folio></DTE>', 'utf8')
        };
      }
    });
    registerDteProviderAdapterForTests('simpleapi', {
      provider: 'simpleapi',
      async emitDocument(req) {
        if (req.tenantId === tenantBeta.tenantId) {
          blockedAdapterCalls += 1;
        }
        providerHits.push(`simpleapi:${req.tenantId}:${req.credentials.apiKey}`);
        return {
          folio: 3202,
          token: 'tok-sa-3202',
          environment: 'sandbox',
          pdfBuffer: Buffer.from('%PDF-1.4\n%SimpleApiPDF\n', 'utf8'),
          xmlBuffer: Buffer.from('<DTE provider="simpleapi"><Folio>3202</Folio></DTE>', 'utf8')
        };
      }
    });
    registerDteProviderAdapterForTests('libredte', {
      provider: 'libredte',
      async emitDocument(req) {
        providerHits.push(`libredte:${req.tenantId}:${req.credentials.apiKey}`);
        return {
          folio: 3303,
          token: 'tok-ld-3303',
          environment: 'sandbox',
          pdfBuffer: Buffer.from('%PDF-1.4\n%LibreDtePDF\n', 'utf8'),
          xmlBuffer: Buffer.from('<DTE provider="libredte"><Folio>3303</Folio></DTE>', 'utf8')
        };
      }
    });

    const betaOrder = await basePrisma.order.create({
      data: {
        tenantId: tenantBeta.tenantId,
        orderNumber: await nextTestOrderNumber(tenantBeta.tenantId),
        branchId: tenantBeta.branchMainId,
        subtotal: 11900,
        totalAmount: 11900,
        paymentMethod: 'EFECTIVO',
        paymentStatus: 'PENDING',
        orderStatus: 'RECEIVED',
        dteType: 'BOLETA',
        dteStatus: 'PENDING'
      }
    });

    const betaPaidOrder = await markOrderAsPaidAndCooking(tenantBeta.tenantId, betaOrder.id);
    assert.equal(betaPaidOrder?.dteStatus, 'SKIPPED');
    assert.equal(betaPaidOrder?.dtePdfStorageKey, null);
    assert.equal(betaPaidOrder?.dteXmlStorageKey, null);
    assert.equal(blockedAdapterCalls, 0);

    const betaRetryRes = await sendHttpRequest(port, {
      method: 'POST',
      path: `/api/orders/admin/${betaOrder.id}/dte/retry`,
      headers: { Host: tenantBeta.domain },
      cookie: betaAdminCookie
    });
    assert.equal(betaRetryRes.status, 403);
    assert.equal(betaRetryRes.body.code, 'DTE_MODULE_DISABLED');
    assert.equal(blockedAdapterCalls, 0);

    // 3.2 Tenant Alpha (dteSii=true) emite con los 3 adaptadores desacoplados y guarda en Storage privado
    const alphaOrder = await basePrisma.order.create({
      data: {
        tenantId: tenantAlpha.tenantId,
        orderNumber: await nextTestOrderNumber(tenantAlpha.tenantId),
        branchId: tenantAlpha.branchMainId,
        subtotal: 11900,
        totalAmount: 11900,
        paymentMethod: 'MERCADOPAGO',
        paymentStatus: 'PAID',
        orderStatus: 'COOKING',
        dteType: 'BOLETA',
        dteStatus: 'PENDING',
        items: {
          create: [
            {
              productId: tenantAlpha.productId,
              productName: 'Burger Trufada Alpha',
              unitPrice: 11900,
              quantity: 1
            }
          ]
        }
      },
      include: { items: true }
    });

    // A) OpenFactura
    const retryOpenFactura = await sendHttpRequest(port, {
      method: 'POST',
      path: `/api/orders/admin/${alphaOrder.id}/dte/retry`,
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie
    });
    assert.equal(retryOpenFactura.status, 200);
    assert.equal(retryOpenFactura.body.folio, 3101);
    const orderJson = retryOpenFactura.body.order as Record<string, unknown>;
    assert.equal(orderJson.hasDtePdf, true);
    assert.equal(orderJson.hasDteXml, true);
    assert.equal(orderJson.dteProvider, 'openfactura');
    assert.equal('dtePdfStorageKey' in orderJson, false);
    assert.equal('dteXmlStorageKey' in orderJson, false);
    assert.equal('dtePdfBase64' in orderJson, false);
    assert.equal('dteXmlBase64' in orderJson, false);

    const dbAlphaOrder = await basePrisma.order.findUnique({ where: { id: alphaOrder.id } });
    const expectedPdfKey = `tenants/${tenantAlpha.tenantId}/dte/${alphaOrder.id}-folio-3101.pdf`;
    const expectedXmlKey = `tenants/${tenantAlpha.tenantId}/dte/${alphaOrder.id}-folio-3101.xml`;
    assert.equal(dbAlphaOrder?.dtePdfStorageKey, expectedPdfKey);
    assert.equal(dbAlphaOrder?.dteXmlStorageKey, expectedXmlKey);
    assert.ok(privateDteStore.has(expectedPdfKey));
    assert.ok(privateDteStore.has(expectedXmlKey));

    // Descarga PDF vía endpoint autenticado y bloqueo cross-tenant
    const [pdfDownloadAlpha, pdfCrossTenantBeta] = await Promise.all([
      sendHttpRequest(port, {
        path: `/api/orders/${alphaOrder.id}/dte/pdf`,
        headers: { Host: tenantAlpha.domain },
        cookie: alphaAdminCookie
      }),
      sendHttpRequest(port, {
        path: `/api/orders/${alphaOrder.id}/dte/pdf`,
        headers: { Host: tenantBeta.domain },
        cookie: betaAdminCookie
      })
    ]);
    assert.equal(pdfDownloadAlpha.status, 200);
    assert.equal(pdfDownloadAlpha.headers['content-type'], 'application/pdf');
    assert.equal(pdfDownloadAlpha.rawBuffer.toString('utf8'), '%PDF-1.4\n%OpenFacturaPDF\n');
    assert.equal(pdfCrossTenantBeta.status, 404);

    assert.throws(
      () => assertDteStorageKeyBelongsToTenant(tenantBeta.tenantId, expectedPdfKey),
      (err: unknown) => err instanceof AppError && err.code === 'TENANT_ISOLATION_VIOLATION'
    );
    await assert.rejects(
      () => downloadPrivateDteArtifact(tenantBeta.tenantId, expectedPdfKey),
      (err: unknown) => err instanceof AppError && err.code === 'TENANT_ISOLATION_VIOLATION'
    );

    // B) SimpleAPI
    await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/DTE_SII',
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie,
      body: {
        configPublicJson: { dteProvider: 'simpleapi' },
        secrets: { apiKey: 'sa-alpha-key-222' }
      }
    });
    const simpleRes = await emitOrderDte(
      {
        id: alphaOrder.id,
        tenantId: tenantAlpha.tenantId,
        orderNumber: alphaOrder.orderNumber,
        dteType: 'BOLETA',
        totalAmount: alphaOrder.totalAmount,
        items: alphaOrder.items
      },
      { tenantId: tenantAlpha.tenantId, forceRetry: true }
    );
    assert.equal(simpleRes.ok, true);
    assert.equal(simpleRes.provider, 'simpleapi');
    assert.equal(simpleRes.folio, 3202);

    // C) LibreDTE
    await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/DTE_SII',
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie,
      body: {
        configPublicJson: { dteProvider: 'libredte' },
        secrets: { apiKey: 'ld-alpha-key-333' }
      }
    });
    const libreRes = await emitOrderDte(
      {
        id: alphaOrder.id,
        tenantId: tenantAlpha.tenantId,
        orderNumber: alphaOrder.orderNumber,
        dteType: 'BOLETA',
        totalAmount: alphaOrder.totalAmount,
        items: alphaOrder.items
      },
      { tenantId: tenantAlpha.tenantId, forceRetry: true }
    );
    assert.equal(libreRes.ok, true);
    assert.equal(libreRes.provider, 'libredte');
    assert.equal(libreRes.folio, 3303);

    assert.deepEqual(providerHits, [
      `openfactura:${tenantAlpha.tenantId}:of-alpha-api-key-111`,
      `simpleapi:${tenantAlpha.tenantId}:sa-alpha-key-222`,
      `libredte:${tenantAlpha.tenantId}:ld-alpha-key-333`
    ]);
  });

  test('4. Exposición segura en /api/store/bootstrap y /api/store/maps-config con invalidación por tenant', async () => {
    clearStorefrontCache();
    const alphaAdminCookie = buildCookieHeader(tenantAlpha.tenantAdmin);
    const betaAdminCookie = buildCookieHeader(tenantBeta.tenantAdmin);

    // En Alpha: MP activo, Transbank desactivado; Google Maps activo
    // En Beta: MP desactivado, Transbank activo; sin Google Maps activo
    await Promise.all([
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/TRANSBANK',
        headers: { Host: tenantAlpha.domain },
        cookie: alphaAdminCookie,
        body: { mode: 'SANDBOX', isActive: false }
      }),
      sendHttpRequest(port, {
        method: 'PUT',
        path: '/api/admin/integrations/MERCADOPAGO',
        headers: { Host: tenantBeta.domain },
        cookie: betaAdminCookie,
        body: { mode: 'SANDBOX', isActive: false }
      })
    ]);

    const [alphaBootstrap, betaBootstrap, alphaMaps, betaMaps] = await Promise.all([
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantAlpha.domain } }),
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantBeta.domain } }),
      sendHttpRequest(port, { path: '/api/store/maps-config', headers: { Host: tenantAlpha.domain } }),
      sendHttpRequest(port, { path: '/api/store/maps-config', headers: { Host: tenantBeta.domain } })
    ]);

    assert.equal(alphaBootstrap.status, 200);
    assert.equal(betaBootstrap.status, 200);
    assert.equal(alphaBootstrap.body.googleMapsPublicKey, 'AIzaAlphaPublicKey-001');
    assert.equal(betaBootstrap.body.googleMapsPublicKey, null);

    const alphaIntegrations = alphaBootstrap.body.integrations as Record<string, unknown>;
    const betaIntegrations = betaBootstrap.body.integrations as Record<string, unknown>;
    assert.equal(alphaIntegrations.googleMapsEnabled, true);
    assert.equal(alphaIntegrations.dteSiiEnabled, true);
    assert.equal(alphaIntegrations.dteSiiConfigured, true);
    assert.equal(betaIntegrations.googleMapsEnabled, false);
    assert.equal(betaIntegrations.dteSiiEnabled, false);
    assert.equal(betaIntegrations.dteSiiConfigured, false);

    const alphaMethods = alphaBootstrap.body.paymentMethods as Array<{ code: string; publicKey?: string }>;
    const betaMethods = betaBootstrap.body.paymentMethods as Array<{ code: string }>;
    assert.deepEqual(
      alphaMethods.map((m) => m.code),
      ['MERCADOPAGO', 'EFECTIVO']
    );
    assert.equal(alphaMethods[0]?.publicKey, 'APP_USR_PUB_ALPHA_2');
    assert.deepEqual(
      betaMethods.map((m) => m.code),
      ['TRANSBANK', 'EFECTIVO', 'TRANSFERENCIA']
    );

    assert.equal(alphaMaps.status, 200);
    assert.equal(alphaMaps.body.enabled, true);
    assert.equal(alphaMaps.body.publicKey, 'AIzaAlphaPublicKey-001');
    assert.equal(betaMaps.status, 200);
    assert.equal(betaMaps.body.enabled, false);
    assert.equal(betaMaps.body.publicKey, null);

    // Verificar ausencia absoluta de secretos y de llaves globales en bootstrap
    const combinedBootstrapJson = `${JSON.stringify(alphaBootstrap.body)}${JSON.stringify(betaBootstrap.body)}`;
    const forbiddenTokens = [
      'secretsEncrypted',
      'AIzaAlphaServerKey-999',
      'APP_USR-ALPHA-111111',
      'whsec-alpha-vault-111',
      'tbk-beta-secret-key-222',
      're_alpha_resend_key_12345',
      'ld-alpha-key-333',
      'DECOY_GLOBAL_'
    ];
    for (const secretFragment of forbiddenTokens) {
      assert.equal(
        combinedBootstrapJson.includes(secretFragment),
        false,
        `Bootstrap no debe filtrar ${secretFragment}`
      );
    }

    // Calentar caché (HIT) y validar invalidación aislada tras editar integración en Alpha
    const [alphaHit, betaHit] = await Promise.all([
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantAlpha.domain } }),
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantBeta.domain } })
    ]);
    assert.equal(alphaHit.headers['x-cache'], 'HIT');
    assert.equal(betaHit.headers['x-cache'], 'HIT');

    await sendHttpRequest(port, {
      method: 'PUT',
      path: '/api/admin/integrations/GOOGLE_MAPS',
      headers: { Host: tenantAlpha.domain },
      cookie: alphaAdminCookie,
      body: {
        configPublicJson: { googleMapsPublicKey: 'AIzaAlphaPublicKey-ROTATED' }
      }
    });

    const [alphaAfterRotation, betaStillHit] = await Promise.all([
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantAlpha.domain } }),
      sendHttpRequest(port, { path: '/api/store/bootstrap', headers: { Host: tenantBeta.domain } })
    ]);
    assert.equal(alphaAfterRotation.headers['x-cache'], 'MISS');
    assert.equal(alphaAfterRotation.body.googleMapsPublicKey, 'AIzaAlphaPublicKey-ROTATED');
    assert.equal(betaStillHit.headers['x-cache'], 'HIT');
  });
});
