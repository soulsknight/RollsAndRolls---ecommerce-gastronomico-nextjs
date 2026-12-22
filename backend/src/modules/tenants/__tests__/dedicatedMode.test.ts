import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { createInternalUserSchema } from '../../admin/admin.validation';
import { getCookieOptions, signSessionToken } from '../../auth/verifySession';
import { clearTenantCache } from '../resolveTenant';
import { runStartupChecks, validateDeploymentEnv, type StartupDb } from '../../../config/deployment';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: import('@prisma/client').PrismaClient;
};
const { isAllowedFrontendOrigin } = require('../../../config/urlUtils') as {
  isAllowedFrontendOrigin: (origin: string) => boolean;
};
const app = require('../../../app') as import('express').Express;

const SLUG = 'm82-dedicated';
const OTHER_SLUG = 'm82-otro-tenant';
const DEDICATED_ENV = {
  DEPLOYMENT_MODE: 'dedicated',
  DEFAULT_TENANT_SLUG: SLUG,
  FRONTEND_URL: 'https://cliente.cl',
  BACKEND_URL: 'https://api.cliente.cl'
};

/** Aplica variables de entorno durante `fn` y las restaura siempre. `undefined` borra la variable. */
async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

interface Res {
  status: number;
  body: Record<string, unknown>;
  setCookie: string[];
}

function request(
  port: number,
  opts: { method?: string; path: string; headers?: Record<string, string> }
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: opts.path, method: opts.method || 'GET', headers: opts.headers || {} },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          let body: Record<string, unknown> = {};
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
          } catch {
            body = {};
          }
          resolve({ status: res.statusCode || 0, body, setCookie: res.headers['set-cookie'] || [] });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function cleanup(): Promise<void> {
  const tenants = await basePrisma.tenant.findMany({
    where: { slug: { in: [SLUG, OTHER_SLUG] } },
    select: { id: true }
  });
  const ids = tenants.map((t) => t.id);
  if (ids.length === 0) return;
  // OrderItem -> Product es RESTRICT: primero ítems y pedidos, luego productos.
  await basePrisma.orderItem.deleteMany({ where: { order: { tenantId: { in: ids } } } });
  await basePrisma.order.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.auditLog.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.product.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.category.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.user.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.branch.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.tenantSettings.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.tenantDomain.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.tenant.deleteMany({ where: { id: { in: ids } } });
}

function fakeDb(opts: {
  tenants?: number;
  tenant?: { id: string; status: string } | null;
  platformAdmins?: number;
}): StartupDb {
  return {
    tenant: {
      count: async () => opts.tenants ?? 1,
      findUnique: async () => (opts.tenant === undefined ? { id: 'x', status: 'ACTIVE' } : opts.tenant)
    },
    user: { count: async () => opts.platformAdmins ?? 0 }
  };
}

describe('M8.2 — modo de despliegue dedicado', () => {
  let server: http.Server;
  let port = 0;
  let platformAdminToken = '';
  let tenantAdminToken = '';

  before(async () => {
    clearTenantCache();
    await cleanup();
    const tenant = await basePrisma.tenant.create({
      data: { slug: SLUG, name: 'Instalación Dedicada Test' }
    });
    await basePrisma.tenantSettings.create({ data: { tenantId: tenant.id } });
    const platformAdmin = await basePrisma.user.create({
      data: { tenantId: tenant.id, email: 'platform@m82.test', firstName: 'Plat', role: 'PLATFORM_ADMIN' }
    });
    platformAdminToken = signSessionToken(platformAdmin);
    const tenantAdmin = await basePrisma.user.create({
      data: { tenantId: tenant.id, email: 'admin@m82.test', firstName: 'Adm', role: 'TENANT_ADMIN' }
    });
    tenantAdminToken = signSessionToken(tenantAdmin);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        port = (server.address() as AddressInfo).port;
        resolve();
      });
    });
  });

  after(async () => {
    clearTenantCache();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
    await basePrisma.$disconnect();
  });

  test('dedicated: cualquier Host (y X-Tenant-Slug ajeno) resuelve al tenant fijo', async () => {
    await withEnv(DEDICATED_ENV, async () => {
      clearTenantCache();
      for (const headers of <Record<string, string>[]>[
        { Host: 'dominio-cualquiera.example.com' },
        { Host: 'otro.local', 'X-Tenant-Slug': 'no-existe' },
        { Host: 'localhost' }
      ]) {
        const res = await request(port, { path: '/api/store/bootstrap', headers });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal((res.body.tenant as { slug: string }).slug, SLUG);
      }
    });
  });

  test('dedicated: SUSPENDED responde 503, TRIAL se acepta y un slug inexistente responde 503', async () => {
    await withEnv(DEDICATED_ENV, async () => {
      try {
        await basePrisma.tenant.update({ where: { slug: SLUG }, data: { status: 'SUSPENDED' } });
        clearTenantCache();
        const suspended = await request(port, {
          path: '/api/store/bootstrap',
          headers: { Host: 'x.example.com' }
        });
        assert.equal(suspended.status, 503);
        assert.equal(suspended.body.code, 'TENANT_SUSPENDED');

        await basePrisma.tenant.update({ where: { slug: SLUG }, data: { status: 'TRIAL' } });
        clearTenantCache();
        const trial = await request(port, {
          path: '/api/store/bootstrap',
          headers: { Host: 'x.example.com' }
        });
        assert.equal(trial.status, 200);
      } finally {
        await basePrisma.tenant.update({ where: { slug: SLUG }, data: { status: 'ACTIVE' } });
        clearTenantCache();
      }
    });

    await withEnv({ ...DEDICATED_ENV, DEFAULT_TENANT_SLUG: 'slug-inexistente' }, async () => {
      clearTenantCache();
      const res = await request(port, { path: '/api/store/bootstrap', headers: { Host: 'x.example.com' } });
      assert.equal(res.status, 503);
      assert.equal(res.body.code, 'TENANT_NOT_CONFIGURED');
    });
    clearTenantCache();
  });

  test('shared (por defecto): el Host sin dominio registrado sigue dando 404 y /api/platform sigue montado', async () => {
    await withEnv({ DEPLOYMENT_MODE: undefined, DEFAULT_TENANT_SLUG: SLUG }, async () => {
      clearTenantCache();
      const res = await request(port, {
        path: '/api/store/bootstrap',
        headers: { Host: 'sin-registrar.example.com' }
      });
      assert.equal(res.status, 404);
      const platform = await request(port, {
        path: '/api/platform/me',
        headers: { Host: 'sin-registrar.example.com', Cookie: `sushi_session=${platformAdminToken}` }
      });
      assert.equal(platform.status, 200, 'en shared PLATFORM_ADMIN sigue funcionando');
    });
  });

  test('dedicated: /api/platform/* responde 404 y un JWT PLATFORM_ADMIN responde 403 en cualquier ruta', async () => {
    await withEnv(DEDICATED_ENV, async () => {
      clearTenantCache();
      const cookie = `sushi_session=${platformAdminToken}`;
      const platform = await request(port, { path: '/api/platform/me', headers: { Cookie: cookie } });
      assert.equal(platform.status, 404);
      const anonymousPlatform = await request(port, { path: '/api/platform/me' });
      assert.equal(anonymousPlatform.status, 404);

      const admin = await request(port, { path: '/api/orders/admin/all', headers: { Cookie: cookie } });
      assert.equal(admin.status, 403);
      assert.equal(admin.body.code, 'FORBIDDEN');

      const ok = await request(port, {
        path: '/api/orders/admin/all',
        headers: { Cookie: `sushi_session=${tenantAdminToken}` }
      });
      assert.equal(ok.status, 200, 'el TENANT_ADMIN sigue operando');
    });
    clearTenantCache();
  });

  test('/admin/users no permite crear PLATFORM_ADMIN', () => {
    const base = { email: 'a@b.cl', password: 'Clave-segura-1' };
    assert.equal(createInternalUserSchema.safeParse({ ...base, role: 'PLATFORM_ADMIN' }).success, false);
    assert.equal(createInternalUserSchema.safeParse({ ...base, role: 'STAFF' }).success, true);
  });

  test('validación de arranque: los 3 errores del modo dedicado y el caso correcto', async () => {
    // 1. Falta DEFAULT_TENANT_SLUG
    const noSlug = await runStartupChecks(fakeDb({}), { ...DEDICATED_ENV, DEFAULT_TENANT_SLUG: '' });
    assert.equal(noSlug.errors.length, 1);
    assert.match(noSlug.errors[0]!, /DEFAULT_TENANT_SLUG/);

    // 2. El tenant no existe: indica provision:tenant
    const missing = await runStartupChecks(fakeDb({ tenants: 0, tenant: null }), DEDICATED_ENV);
    assert.equal(missing.errors.length, 1);
    assert.match(missing.errors[0]!, /npm run provision:tenant/);

    // 3. Más de un tenant
    const many = await runStartupChecks(fakeDb({ tenants: 2 }), DEDICATED_ENV);
    assert.equal(many.errors.length, 1);
    assert.match(many.errors[0]!, /2 tenants/);

    // Correcto, con y sin advertencia de PLATFORM_ADMIN
    const ok = await runStartupChecks(fakeDb({}), DEDICATED_ENV);
    assert.deepEqual(ok, { errors: [], warnings: [] });
    const warn = await runStartupChecks(fakeDb({ platformAdmins: 1 }), DEDICATED_ENV);
    assert.equal(warn.errors.length, 0);
    assert.match(warn.warnings[0]!, /PLATFORM_ADMIN/);

    // Estado no habilitado
    const suspended = await runStartupChecks(
      fakeDb({ tenant: { id: 'x', status: 'SUSPENDED' } }),
      DEDICATED_ENV
    );
    assert.match(suspended.errors[0]!, /SUSPENDED/);

    // En shared no se valida nada de la base
    const shared = await runStartupChecks(null, { DEPLOYMENT_MODE: 'shared' });
    assert.deepEqual(shared, { errors: [], warnings: [] });
  });

  test('validación de variables: modo inválido, CORS sin comodines y COOKIE_DOMAIN coherente', () => {
    assert.match(validateDeploymentEnv({ DEPLOYMENT_MODE: 'dedicado' })[0]!, /DEPLOYMENT_MODE/);
    assert.deepEqual(validateDeploymentEnv({}), []);

    const wildcard = validateDeploymentEnv({ ...DEDICATED_ENV, ALLOWED_ORIGINS: 'https://*.vercel.app' });
    assert.match(wildcard.join('\n'), /comodines/);
    const noScheme = validateDeploymentEnv({ ...DEDICATED_ENV, ALLOWED_ORIGINS: 'www.cliente.cl' });
    assert.match(noScheme.join('\n'), /esquema/);
    assert.deepEqual(
      validateDeploymentEnv({ ...DEDICATED_ENV, ALLOWED_ORIGINS: 'https://www.cliente.cl' }),
      []
    );

    const noUrls = validateDeploymentEnv({ DEPLOYMENT_MODE: 'dedicated', DEFAULT_TENANT_SLUG: SLUG });
    assert.equal(noUrls.length, 2);

    assert.deepEqual(validateDeploymentEnv({ ...DEDICATED_ENV, COOKIE_DOMAIN: '.cliente.cl' }), []);
    const badSuffix = validateDeploymentEnv({ ...DEDICATED_ENV, COOKIE_DOMAIN: '.otro.cl' });
    assert.equal(badSuffix.length, 2, 'no es sufijo ni del frontend ni del backend');
    assert.match(validateDeploymentEnv({ COOKIE_DOMAIN: 'sin_punto' })[0]!, /COOKIE_DOMAIN/);
  });

  test('CORS dedicado: rechaza *.vercel.app, túneles y red local; acepta orígenes exactos configurados', async () => {
    await withEnv(
      { ...DEDICATED_ENV, NODE_ENV: 'development', ALLOWED_ORIGINS: 'https://www.cliente.cl' },
      async () => {
        for (const origin of [
          'https://tienda.vercel.app',
          'https://abc.ngrok-free.app',
          'https://x.trycloudflare.com',
          'https://algo.ts.net',
          'http://192.168.1.10:3000',
          'https://evil.com'
        ]) {
          assert.equal(isAllowedFrontendOrigin(origin), false, origin);
        }
        for (const origin of [
          'https://cliente.cl',
          'https://api.cliente.cl',
          'https://www.cliente.cl',
          'http://localhost:3000'
        ]) {
          assert.equal(isAllowedFrontendOrigin(origin), true, origin);
        }

        const blocked = await request(port, {
          path: '/api/store/bootstrap',
          headers: { Origin: 'https://tienda.vercel.app' }
        });
        assert.equal(blocked.status, 403);
        const allowed = await request(port, {
          path: '/api/store/bootstrap',
          headers: { Origin: 'https://cliente.cl' }
        });
        assert.equal(allowed.status, 200);
      }
    );

    // En producción dedicado, tampoco localhost
    await withEnv({ ...DEDICATED_ENV, NODE_ENV: 'production' }, () => {
      assert.equal(isAllowedFrontendOrigin('http://localhost:3000'), false);
    });

    // shared sin cambios: *.vercel.app se sigue aceptando fuera de producción
    await withEnv({ DEPLOYMENT_MODE: undefined, NODE_ENV: 'development' }, () => {
      assert.equal(isAllowedFrontendOrigin('https://tienda.vercel.app'), true);
    });
  });

  test('COOKIE_DOMAIN: se aplica al emitir y al borrar la cookie de sesión; sin definir no hay atributo Domain', async () => {
    await withEnv({ ...DEDICATED_ENV, COOKIE_DOMAIN: '.cliente.cl' }, async () => {
      clearTenantCache();
      assert.equal(getCookieOptions().domain, '.cliente.cl');
      const logout = await request(port, {
        method: 'POST',
        path: '/api/auth/logout',
        headers: { Cookie: 'sushi_session=x', 'X-Requested-With': 'XMLHttpRequest' }
      });
      assert.equal(logout.status, 200);
      const cleared = logout.setCookie.find((c) => c.startsWith('sushi_session='));
      assert.ok(cleared, 'el logout debe enviar Set-Cookie para borrar la sesión');
      assert.match(cleared!, /Domain=\.cliente\.cl/i);
    });

    await withEnv({ ...DEDICATED_ENV, COOKIE_DOMAIN: undefined }, async () => {
      clearTenantCache();
      assert.equal('domain' in getCookieOptions(), false);
      const logout = await request(port, {
        method: 'POST',
        path: '/api/auth/logout',
        headers: { Cookie: 'sushi_session=x', 'X-Requested-With': 'XMLHttpRequest' }
      });
      const cleared = logout.setCookie.find((c) => c.startsWith('sushi_session='));
      assert.ok(cleared);
      assert.doesNotMatch(cleared!, /Domain=/i);
    });
    clearTenantCache();
  });
});
