import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { assertBranchSelectorLayout, clickElementByText, fillInputByLabelOrPlaceholder } from './assertions.ts';
import { CdpClient } from './cdp-client.ts';
import { normalizeRole, StubBackend } from './stub-backend.ts';
import { TIER1_TESTS } from './specs/tier1-features.ts';
import { TIER2_TESTS } from './specs/tier2-boundaries.ts';
import { TIER3_TESTS } from './specs/tier3-combinations.ts';
import { TIER4_TESTS } from './specs/tier4-journeys.ts';
import type { FeatureId, RegisteredTest } from './types.ts';

interface HttpRes {
  status: number;
  headers: http.IncomingHttpHeaders;
  bodyText: string;
  json: <T>() => T;
}

function httpRequest(
  baseUrl: string,
  method: string,
  reqPath: string,
  opts: {
    headers?: Record<string, string>;
    body?: string | Buffer;
  } = {}
): Promise<HttpRes> {
  return new Promise((resolve, reject) => {
    const target = new URL(reqPath, baseUrl);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method,
        headers: opts.headers
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const bodyText = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            bodyText,
            json: <T>() => JSON.parse(bodyText) as T
          });
        });
      }
    );
    req.on('error', reject);
    if (opts.body !== undefined) {
      req.write(opts.body);
    }
    req.end();
  });
}

function extractSessionCookie(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const raw of list) {
    const first = raw.split(';')[0] ?? '';
    if (first.startsWith('sushi_session=')) return first;
  }
  return '';
}

async function verifyStubBackendContracts(): Promise<void> {
  const stub = new StubBackend();
  const port = await stub.start(0);
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Multi-tenant resolution
    const health = await httpRequest(baseUrl, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json<{ ok: boolean }>().ok, true);

    const sakuraBoot = await httpRequest(baseUrl, 'GET', '/api/store/bootstrap', {
      headers: { 'X-Forwarded-Host': 'sakura-bar.local' }
    });
    assert.equal(sakuraBoot.status, 200);
    assert.equal(sakuraBoot.json<{ tenant: { slug: string } }>().tenant.slug, 'sakura-bar');

    const suspendedBoot = await httpRequest(baseUrl, 'GET', '/api/store/bootstrap', {
      headers: { 'X-Forwarded-Host': 'suspended.local' }
    });
    assert.equal(suspendedBoot.status, 403);
    assert.equal(suspendedBoot.json<{ code: string }>().code, 'TENANT_SUSPENDED');

    const unknownBoot = await httpRequest(baseUrl, 'GET', '/api/store/bootstrap', {
      headers: { 'X-Forwarded-Host': 'unknown-domain.local' }
    });
    assert.equal(unknownBoot.status, 404);
    assert.equal(unknownBoot.json<{ code: string }>().code, 'TENANT_NOT_FOUND');

    // 2. Bootstrap vs /locales (/store/status & /store/branches)
    const defaultBoot = await httpRequest(baseUrl, 'GET', '/api/store/bootstrap');
    assert.equal(defaultBoot.status, 200);
    const bootJson = defaultBoot.json<{ branches: Array<{ id: string }>; totalBranchesCount: number; pausedBranchesCount: number }>();
    assert.equal(bootJson.branches.length, 2);
    assert.equal(bootJson.totalBranchesCount, 3);
    assert.equal(bootJson.pausedBranchesCount, 1);

    const statusRes = await httpRequest(baseUrl, 'GET', '/api/store/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json<{ branches: Array<{ id: string }> }>().branches.length, 3);

    // 3. Catalog + N:M modifiers + customPrice
    const catalogRes = await httpRequest(baseUrl, 'GET', '/api/products?branchId=branch-san-fernando');
    assert.equal(catalogRes.status, 200);
    const catalog = catalogRes.json<{
      products: Array<{ id: string; price: number; isAvailable: boolean; modifierGroups: unknown[] }>;
    }>();
    const handroll = catalog.products.find((p) => p.id === 'prod-hr-1');
    assert.ok(handroll && handroll.price === 4290 && handroll.modifierGroups.length >= 2);
    const soldOut = catalog.products.find((p) => p.id === 'prod-ot-soldout');
    assert.ok(soldOut && soldOut.isAvailable === false);

    // 4. Delivery quote inside vs outside radius
    const quoteIn = await httpRequest(baseUrl, 'POST', '/api/store/delivery-quote', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branchId: 'branch-rancagua', lat: -34.1704, lng: -70.7407 })
    });
    assert.equal(quoteIn.status, 200);
    assert.equal(quoteIn.json<{ deliverable: boolean; fee: number }>().deliverable, true);
    assert.equal(quoteIn.json<{ fee: number }>().fee, 1500);

    const quoteOut = await httpRequest(baseUrl, 'POST', '/api/store/delivery-quote', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branchId: 'branch-rancagua', lat: -20.0, lng: -70.0 })
    });
    assert.equal(quoteOut.status, 200);
    assert.equal(quoteOut.json<{ deliverable: boolean }>().deliverable, false);

    // 5. Checkout + guestToken + MP confirm
    const checkoutRes = await httpRequest(baseUrl, 'POST', '/api/orders/checkout', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-trad-1', quantity: 2 }],
        deliveryType: 'PICKUP',
        branchId: 'branch-rancagua',
        address: { customerName: 'Self Check', customerPhone: '+56987654321', customerEmail: 'sc@ejemplo.cl' },
        paymentMethod: 'MERCADOPAGO',
        dteType: 'BOLETA',
        acceptedTerms: true,
        acceptedPrivacy: true
      })
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutData = checkoutRes.json<{ orderId: string; guestToken: string; totalAmount: number }>();
    assert.equal(checkoutData.totalAmount, 9980);
    assert.ok(checkoutData.guestToken.length === 64);

    const mpConfirm = await httpRequest(baseUrl, 'POST', '/api/payments/mp/confirm-return', {
      headers: { 'Content-Type': 'application/json', 'X-Guest-Token': checkoutData.guestToken },
      body: JSON.stringify({ orderId: checkoutData.orderId, paymentId: 'sim-1' })
    });
    assert.equal(mpConfirm.status, 200);
    assert.equal(mpConfirm.json<{ confirmed: boolean; order: { orderStatus: string } }>().confirmed, true);
    assert.equal(mpConfirm.json<{ order: { orderStatus: string } }>().order.orderStatus, 'COOKING');

    // 6. Admin login + CSRF enforcement + Kanban 409 conflict
    const adminLogin = await httpRequest(baseUrl, 'POST', '/api/auth/admin/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'super.admin@1010sushiexpress.cl',
        password: '1010SushiSuper!',
        turnstileToken: 'ok'
      })
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = extractSessionCookie(adminLogin.headers['set-cookie']);
    assert.ok(adminCookie.startsWith('sushi_session='));

    const csrfFail = await httpRequest(baseUrl, 'PATCH', `/api/orders/admin/${checkoutData.orderId}/status`, {
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ orderStatus: 'READY', version: 1 })
    });
    assert.equal(csrfFail.status, 403);

    stub.setModes({ forceNextKanbanConflict: true });
    const conflictRes = await httpRequest(baseUrl, 'PATCH', `/api/orders/admin/${checkoutData.orderId}/status`, {
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ orderStatus: 'READY', version: 1 })
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.json<{ code: string }>().code, 'ORDER_VERSION_CONFLICT');

    const statusOk = await httpRequest(baseUrl, 'PATCH', `/api/orders/admin/${checkoutData.orderId}/status`, {
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ orderStatus: 'READY', version: 1 })
    });
    assert.equal(statusOk.status, 200);

    // 7. Media upload 201 vs 503 toggle
    const upload201 = await httpRequest(baseUrl, 'POST', '/api/products/media/upload', {
      headers: { Cookie: adminCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: Buffer.from('fake-png-bytes')
    });
    assert.equal(upload201.status, 201);

    stub.setModes({ mediaUploadUnavailable: true });
    const upload503 = await httpRequest(baseUrl, 'POST', '/api/products/media/upload', {
      headers: { Cookie: adminCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: Buffer.from('fake-png-bytes')
    });
    assert.equal(upload503.status, 503);
    assert.equal(upload503.json<{ code: string }>().code, 'MEDIA_STORAGE_NOT_CONFIGURED');

    // 8. RBAC STAFF vs TENANT_ADMIN
    const staffLogin = await httpRequest(baseUrl, 'POST', '/api/auth/admin/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'staff.rancagua@1010sushiexpress.cl',
        password: '1010Staff1!',
        turnstileToken: 'ok'
      })
    });
    assert.equal(staffLogin.status, 200);
    const staffCookie = extractSessionCookie(staffLogin.headers['set-cookie']);
    const staffUsers = await httpRequest(baseUrl, 'GET', '/api/admin/users', { headers: { Cookie: staffCookie } });
    assert.equal(staffUsers.status, 403);
    const adminUsers = await httpRequest(baseUrl, 'GET', '/api/admin/users', { headers: { Cookie: adminCookie } });
    assert.equal(adminUsers.status, 200);

    // 9. Ley 21.719 ELIMINAR MI CUENTA phrase validation + reset()
    const clientLogin = await httpRequest(baseUrl, 'POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cliente@ejemplo.cl', password: 'Cliente123!' })
    });
    assert.equal(clientLogin.status, 200);
    const clientCookie = extractSessionCookie(clientLogin.headers['set-cookie']);

    const badDelete = await httpRequest(baseUrl, 'POST', '/api/users/privacy/delete-account', {
      headers: { 'Content-Type': 'application/json', Cookie: clientCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ confirmPhrase: 'ELIMINAR' })
    });
    assert.equal(badDelete.status, 400);

    const okDelete = await httpRequest(baseUrl, 'POST', '/api/users/privacy/delete-account', {
      headers: { 'Content-Type': 'application/json', Cookie: clientCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ confirmPhrase: 'ELIMINAR MI CUENTA' })
    });
    assert.equal(okDelete.status, 200);

    stub.reset();
    const reLoginAfterReset = await httpRequest(baseUrl, 'POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cliente@ejemplo.cl', password: 'Cliente123!' })
    });
    assert.equal(reLoginAfterReset.status, 200);

    // 10. Pre-tenant /api/platform/me on unknown host + SUPER_ADMIN role normalization
    assert.equal(normalizeRole('SUPER_ADMIN'), 'TENANT_ADMIN');
    assert.equal(normalizeRole('ADMIN'), 'TENANT_ADMIN');
    const platformLogin = await httpRequest(baseUrl, 'POST', '/api/auth/admin/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'platform@1010sushiexpress.cl',
        password: 'PlatformAdmin1!',
        turnstileToken: 'ok'
      })
    });
    assert.equal(platformLogin.status, 200);
    const platformCookie = extractSessionCookie(platformLogin.headers['set-cookie']);
    const platformMeUnknownHost = await httpRequest(baseUrl, 'GET', '/api/platform/me', {
      headers: { 'X-Forwarded-Host': 'unknown-host.example.com', Cookie: platformCookie }
    });
    assert.equal(platformMeUnknownHost.status, 200);
    assert.equal(platformMeUnknownHost.json<{ scope: string }>().scope, 'PLATFORM');

    const superAdminCreate = await httpRequest(baseUrl, 'POST', '/api/admin/users', {
      headers: { 'Content-Type': 'application/json', Cookie: platformCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({
        email: 'legacy.super@1010sushiexpress.cl',
        password: 'LegacyUser1!',
        firstName: 'Legacy',
        role: 'SUPER_ADMIN'
      })
    });
    assert.equal(superAdminCreate.status, 201);
    assert.equal(superAdminCreate.json<{ user: { role: string } }>().user.role, 'TENANT_ADMIN');

    // 11. EFECTIVO checkout preservation + PUT /api/admin/orders/:id item/total recalculation
    const cashCheckout = await httpRequest(baseUrl, 'POST', '/api/orders/checkout', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prod-trad-1', quantity: 1 }],
        deliveryType: 'PICKUP',
        branchId: 'branch-rancagua',
        address: { customerName: 'Cash Buyer', customerPhone: '+56987654321', customerEmail: 'cash@ejemplo.cl' },
        paymentMethod: 'EFECTIVO',
        dteType: 'BOLETA',
        acceptedTerms: true,
        acceptedPrivacy: true
      })
    });
    assert.equal(cashCheckout.status, 201);
    assert.equal(cashCheckout.json<{ paymentMethod: string }>().paymentMethod, 'EFECTIVO');

    const manualCreate = await httpRequest(baseUrl, 'POST', '/api/admin/orders/manual', {
      headers: { 'Content-Type': 'application/json', Cookie: platformCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({
        branchId: 'branch-rancagua',
        channel: 'PRESENCIAL',
        deliveryType: 'PICKUP',
        customerName: 'POS Edit Before',
        paymentMethod: 'EFECTIVO',
        items: [{ productId: 'prod-trad-1', quantity: 1 }]
      })
    });
    assert.equal(manualCreate.status, 201);
    const manualOrderId = manualCreate.json<{ order: { id: string } }>().order.id;

    const manualEdit = await httpRequest(baseUrl, 'PUT', `/api/admin/orders/${manualOrderId}`, {
      headers: { 'Content-Type': 'application/json', Cookie: platformCookie, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({
        items: [{ productId: 'prod-trad-1', quantity: 3 }],
        customerName: 'POS Edit After',
        notes: 'Updated notes'
      })
    });
    assert.equal(manualEdit.status, 200);
    const editedOrder = manualEdit.json<{ order: { subtotal: number; totalAmount: number; items: Array<{ quantity: number }> } }>().order;
    assert.equal(editedOrder.items[0]?.quantity, 3);
    assert.equal(editedOrder.subtotal, 14970);
    assert.equal(editedOrder.totalAmount, 14970);

    // 12. 423 ACCOUNT_LOCKED includes Retry-After: 900 header
    for (let i = 0; i < 4; i += 1) {
      const failRes = await httpRequest(baseUrl, 'POST', '/api/auth/admin/login', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'rancagua@1010sushiexpress.cl', password: 'WrongPassword!', turnstileToken: 'ok' })
      });
      assert.equal(failRes.status, 401);
    }
    const lockedRes = await httpRequest(baseUrl, 'POST', '/api/auth/admin/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rancagua@1010sushiexpress.cl', password: 'WrongPassword!', turnstileToken: 'ok' })
    });
    assert.equal(lockedRes.status, 423);
    assert.equal(lockedRes.headers['retry-after'], '900');

    // 13. Newly added Google/MP/TBK endpoints respond cleanly
    const mpWebhook = await httpRequest(baseUrl, 'POST', '/api/payments/mp/webhook', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'payment.updated', orderId: manualOrderId })
    });
    assert.equal(mpWebhook.status, 200);
    const mpSim = await httpRequest(baseUrl, 'GET', `/api/payments/mp/simulate?orderId=${manualOrderId}`);
    assert.equal(mpSim.status, 200);
    const tbkCommit = await httpRequest(baseUrl, 'GET', `/api/payments/tbk/commit?token_ws=tok123&orderId=${manualOrderId}`);
    assert.equal(tbkCommit.status, 302);
  } finally {
    await stub.stop();
  }
}

async function verifyCdpChromeDriver(): Promise<void> {
  let lastSeenForwardedHost = '';
  const probeHtml = `<!DOCTYPE html>
<html lang="es" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CDP Self-Check Probe</title>
  <style>
    body { margin: 0; font-family: sans-serif; }
    .card { max-width: 340px; padding: 12px; }
    .btn { min-width: 48px; min-height: 48px; display: inline-flex; align-items: center; padding: 8px 12px; }
    .map-box { margin-top: 8px; width: 100%; height: 140px; background: #e6ecea; }
  </style>
</head>
<body>
  <main class="card">
    <h2>¿Desde qué local quieres pedir hoy?</h2>
    <div>
      <button type="button" class="btn">Delivery a Domicilio</button>
      <button type="button" class="btn">Retiro en Local</button>
    </div>
    <button type="button" class="btn" id="gps-btn">Usar mi ubicación actual</button>
    <div id="branch-map" data-testid="branch-map-container" class="map-box">Mapa</div>
    <input type="text" placeholder="Buscar dirección" id="addr-input" />
    <div style="display:none"><button type="button" aria-label="Seleccionar idioma"><span>HIDDEN</span></button></div>
    <button type="button" id="lang-btn" aria-label="Seleccionar idioma"><span>ES</span></button>
    <div id="status-out"></div>
  </main>
  <script>
    document.getElementById('gps-btn').addEventListener('click', () => {
      document.getElementById('status-out').textContent = 'GPS_CLICKED:' + document.cookie;
    });
    document.getElementById('lang-btn').addEventListener('click', () => {
      document.getElementById('status-out').textContent = 'LANG_BTN_CLICKED';
    });
    if (location.search.includes('triggerError=1')) {
      console.error('INTENTIONAL_CONSOLE_ERROR');
      setTimeout(() => { throw new Error('INTENTIONAL_PAGE_EXCEPTION'); }, 10);
    }
  </script>
</body>
</html>`;

  const overflowHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Mobile Overflow Probe</title>
</head>
<body style="margin:0"><div style="width:450px;height:40px;background:red;">Overflow</div></body>
</html>`;

  const probeServer = http.createServer((req, res) => {
    lastSeenForwardedHost = String(req.headers['x-forwarded-host'] || '');
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/overflow') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(overflowHtml);
      return;
    }
    if (reqUrl.pathname === '/probe-500') {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal Server Error');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(probeHtml);
  });

  await new Promise<void>((resolve) => probeServer.listen(0, '127.0.0.1', () => resolve()));
  const probePort = (probeServer.address() as AddressInfo).port;
  const probeUrl = `http://127.0.0.1:${probePort}/`;

  const cdp = new CdpClient();
  try {
    await cdp.launch();
    await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
    await cdp.setCookie({ name: 'sushi1010_locale', value: 'en', domain: '127.0.0.1' });

    await cdp.setViewport(1440, 900, false);
    await cdp.navigate(probeUrl);
    assert.equal(lastSeenForwardedHost, 'sakura-bar.local');
    await assertBranchSelectorLayout(cdp, false);

    // Probe: aria-label concatenation + ignoring display:none parent
    await clickElementByText(cdp, 'Seleccionar idioma');
    const langClicked = await cdp.evaluate<string>(`document.getElementById('status-out').textContent`);
    assert.equal(langClicked, 'LANG_BTN_CLICKED');

    await cdp.setViewport(375, 812, true);
    await cdp.navigate(probeUrl);
    await assertBranchSelectorLayout(cdp, true);
    await cdp.assertNoHorizontalOverflow();

    await clickElementByText(cdp, 'Usar mi ubicación actual');
    await fillInputByLabelOrPlaceholder(cdp, 'Buscar dirección', 'O Higgins 450');
    const outText = await cdp.evaluate<string>(`document.getElementById('status-out').textContent`);
    assert.ok(outText.includes('GPS_CLICKED:') && outText.includes('sushi1010_locale=en'), `Unexpected outText: ${outText}`);

    // Probe: external Google Maps Log.entryAdded ignored while telemetry stays clean
    await cdp.evaluate(`fetch('https://www.googleapis.com/geolocation/v1/geolocate?key=AIzaSyE2EStubGoogleMapsKey', {
      method: 'POST',
      signal: AbortSignal.timeout(1200)
    }).catch(() => {})`);
    await new Promise((r) => setTimeout(r, 250));
    cdp.assertZeroUnexpectedErrors();

    // Probe: mobile 375x812 with <meta name="viewport"> + 450px element MUST reject in assertNoHorizontalOverflow()
    await cdp.navigate(`${probeUrl}overflow`);
    await assert.rejects(
      () => cdp.assertNoHorizontalOverflow(),
      /Horizontal overflow detected/,
      'Expected assertNoHorizontalOverflow() to reject on 450px element at 375x812 mobile'
    );

    // Probe: same-origin 500 still fails assertZeroUnexpectedErrors()
    await cdp.navigate(`${probeUrl}probe-500`);
    assert.throws(
      () => cdp.assertZeroUnexpectedErrors(),
      /Unexpected HTTP errors|Log errors/,
      'Expected same-origin 500 to fail assertZeroUnexpectedErrors()'
    );
    cdp.clearTelemetry();

    // Intentional console.error and uncaught exception capture
    await cdp.setViewport(1440, 900, false);
    await cdp.navigate(`${probeUrl}?triggerError=1`);
    await cdp.waitFor(`true`);
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(cdp.getConsoleErrors().some((e) => e.includes('INTENTIONAL_CONSOLE_ERROR')));
    assert.ok(cdp.getPageExceptions().some((e) => e.includes('INTENTIONAL_PAGE_EXCEPTION')));
  } finally {
    await cdp.close();
    probeServer.closeAllConnections();
    await new Promise<void>((resolve) => probeServer.close(() => resolve()));
  }
}

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      results.push(full);
    }
  }
  return results;
}

function auditSpecRegistryAndOpaqueIsolation(): void {
  const features: FeatureId[] = [
    'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10',
    'F11', 'F12', 'F13', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20', 'F21'
  ];

  assert.ok(TIER1_TESTS.length >= 105, `Tier 1 count ${TIER1_TESTS.length} < 105`);
  assert.ok(TIER2_TESTS.length >= 105, `Tier 2 count ${TIER2_TESTS.length} < 105`);
  assert.ok(TIER3_TESTS.length >= 21, `Tier 3 count ${TIER3_TESTS.length} < 21`);
  assert.ok(TIER4_TESTS.length >= 10, `Tier 4 count ${TIER4_TESTS.length} < 10`);

  for (const f of features) {
    const t1 = TIER1_TESTS.filter((t) => t.feature === f).length;
    const t2 = TIER2_TESTS.filter((t) => t.feature === f).length;
    assert.ok(t1 >= 5, `Tier 1 feature ${f} has ${t1} tests (< 5)`);
    assert.ok(t2 >= 5, `Tier 2 feature ${f} has ${t2} tests (< 5)`);
  }

  const allTests: RegisteredTest[] = [...TIER1_TESTS, ...TIER2_TESTS, ...TIER3_TESTS, ...TIER4_TESTS];
  const ids = new Set<string>();
  for (const t of allTests) {
    assert.ok(!ids.has(t.id), `Duplicate test ID: ${t.id}`);
    ids.add(t.id);
    assert.ok(t.featuresCovered.length >= 1, `Test ${t.id} missing featuresCovered`);
  }

  const forbiddenDangerously = 'dangerously' + 'SetInnerHTML';
  const e2eDir = path.dirname(fileURLToPath(import.meta.url));
  const files = collectTsFiles(e2eDir);
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(!/from\s+['"]\.\.\/src\//.test(content), `Forbidden ../src/ import in ${file}`);
    assert.ok(!/from\s+['"]@\//.test(content), `Forbidden @/ import in ${file}`);
    assert.ok(!content.includes(forbiddenDangerously), `Forbidden ${forbiddenDangerously} in ${file}`);
  }

  console.log(
    `Spec audit OK: Tier1=${TIER1_TESTS.length}, Tier2=${TIER2_TESTS.length}, Tier3=${TIER3_TESTS.length}, Tier4=${TIER4_TESTS.length}, Total=${allTests.length}`
  );
}

async function main(): Promise<void> {
  console.log('1/3 Verifying StubBackend HTTP contracts...');
  await verifyStubBackendContracts();
  console.log('    StubBackend HTTP contracts PASSED.');

  console.log('2/3 Verifying CdpClient headless Chrome driver & telemetry...');
  await verifyCdpChromeDriver();
  console.log('    CdpClient Chrome driver PASSED.');

  console.log('3/3 Auditing Tier 1-4 spec registry & opaque-box isolation...');
  auditSpecRegistryAndOpaqueIsolation();
  console.log('ALL SELF-CHECKS PASSED.');
}

void main().catch((err) => {
  console.error('SELF-CHECK FAILED:', err);
  process.exit(1);
});
