import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { clearTenantCache } from '../../tenants/resolveTenant';
import { resetAllRateLimitStores } from '../index';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: import('@prisma/client').PrismaClient;
};
const app = require('../../../app') as import('express').Express;

const SLUG = 'm81-must-change';
const DOMAIN = 'm81-must-change.local';
const TEMP_PASSWORD = 'TempPass-2026-xyz';
const NEW_PASSWORD = 'NuevaClave2026!Ok';
const ADMIN_EMAIL = 'admin@m81-must-change.local';

interface Res {
  status: number;
  body: Record<string, unknown>;
  cookie: string;
}

function request(
  port: number,
  opts: { method?: string; path: string; body?: Record<string, unknown>; cookie?: string }
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const payload = opts.body ? JSON.stringify(opts.body) : undefined;
    const method = opts.method || 'GET';
    const headers: Record<string, string> = { Host: DOMAIN };
    if (opts.cookie) headers.Cookie = opts.cookie;
    if (method !== 'GET' && opts.cookie) headers['X-Requested-With'] = 'XMLHttpRequest';
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(payload));
    }
    const req = http.request({ host: '127.0.0.1', port, path: opts.path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body: Record<string, unknown> = {};
        try {
          body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        } catch {
          body = { raw };
        }
        const setCookie = res.headers['set-cookie'] || [];
        const session =
          setCookie.map((c) => c.split(';')[0] || '').find((c) => c.startsWith('sushi_session=')) || '';
        resolve({ status: res.statusCode || 0, body, cookie: session });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function cleanup(): Promise<void> {
  const t = await basePrisma.tenant.findUnique({ where: { slug: SLUG }, select: { id: true } });
  if (!t) return;
  await basePrisma.auditLog.deleteMany({ where: { tenantId: t.id } });
  await basePrisma.passwordResetToken.deleteMany({ where: { tenantId: t.id } });
  await basePrisma.user.deleteMany({ where: { tenantId: t.id } });
  await basePrisma.tenantSettings.deleteMany({ where: { tenantId: t.id } });
  await basePrisma.tenantDomain.deleteMany({ where: { tenantId: t.id } });
  await basePrisma.tenant.delete({ where: { id: t.id } });
}

describe('M8.1 — contraseña temporal obligatoria (mustChangePassword)', () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY
  };
  let server: http.Server;
  let port = 0;

  before(async () => {
    clearTenantCache();
    await resetAllRateLimitStores();
    await cleanup();

    const tenant = await basePrisma.tenant.create({ data: { slug: SLUG, name: 'Tenant M8.1 Test' } });
    await basePrisma.tenantDomain.create({ data: { tenantId: tenant.id, domain: DOMAIN, isPrimary: true } });
    await basePrisma.tenantSettings.create({ data: { tenantId: tenant.id } });
    await basePrisma.user.create({
      data: {
        tenantId: tenant.id,
        email: ADMIN_EMAIL,
        firstName: 'Admin',
        role: 'TENANT_ADMIN',
        passwordHash: await bcrypt.hash(TEMP_PASSWORD, 4),
        emailVerified: true,
        mustChangePassword: true
      }
    });

    process.env.TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    process.env.TURNSTILE_SECRET_KEY = '1x0000000000000000000000000000000AA';
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        return new Response(JSON.stringify({ success: true, 'error-codes': [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        port = (server.address() as AddressInfo).port;
        resolve();
      });
    });
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(originalEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    clearTenantCache();
    await resetAllRateLimitStores();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
    await basePrisma.$disconnect();
  });

  const login = (password: string) =>
    request(port, {
      method: 'POST',
      path: '/api/auth/admin/login',
      body: { email: ADMIN_EMAIL, password, turnstileToken: 'valid-turnstile-token' }
    });

  test('bloquea todo salvo cambiar contraseña, y se desbloquea al cambiarla invalidando la sesión previa', async () => {
    const first = await login(TEMP_PASSWORD);
    assert.equal(first.status, 200);
    assert.equal((first.body.user as Record<string, unknown>).mustChangePassword, true);
    assert.ok(first.cookie);

    // Rutas operativas: 403 con código estable
    const blocked = await request(port, { path: '/api/orders/admin/all', cookie: first.cookie });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');
    const blockedAdmin = await request(port, { path: '/api/admin/users', cookie: first.cookie });
    assert.equal(blockedAdmin.status, 403);
    assert.equal(blockedAdmin.body.code, 'PASSWORD_CHANGE_REQUIRED');

    // /me sigue disponible y expone el flag
    const me = await request(port, { path: '/api/auth/me', cookie: first.cookie });
    assert.equal(me.status, 200);
    assert.equal((me.body.user as Record<string, unknown>).mustChangePassword, true);

    // Cambio de contraseña permitido (llega al handler: contraseña actual errónea => 401 propio)
    const wrong = await request(port, {
      method: 'POST',
      path: '/api/admin/change-password',
      cookie: first.cookie,
      body: { currentPassword: 'ContraseñaIncorrecta1!', newPassword: NEW_PASSWORD }
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.code, 'INVALID_CURRENT_PASSWORD');

    const changed = await request(port, {
      method: 'POST',
      path: '/api/auth/change-password',
      cookie: first.cookie,
      body: { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD }
    });
    assert.equal(changed.status, 200);

    // Sesión anterior invalidada
    const revoked = await request(port, { path: '/api/orders/admin/all', cookie: first.cookie });
    assert.equal(revoked.status, 401);
    assert.equal(revoked.body.code, 'TOKEN_REVOKED');

    // Nuevo login: sin flag y con acceso
    const second = await login(NEW_PASSWORD);
    assert.equal(second.status, 200);
    assert.equal((second.body.user as Record<string, unknown>).mustChangePassword, false);
    const ok = await request(port, { path: '/api/orders/admin/all', cookie: second.cookie });
    assert.equal(ok.status, 200);
  });
});
