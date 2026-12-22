import assert from 'node:assert/strict';
import {
  I18N_LABELS,
  assertBranchSelectorLayout,
  assertCsvUtf8BomSemicolon,
  bodyContainsText,
  clickElementByText,
  clickUntilText,
  fillInputByExactLabel,
  fillInputByLabelOrPlaceholder,
  openProductCard,
  selectByLabelOrId,
  loginAdminViaUi,
  waitForBodyText,
  waitForStubRequest
} from '../assertions.ts';
import type { RegisteredTest } from '../types.ts';

async function runAcrossViewports(
  cdp: Parameters<RegisteredTest['run']>[0]['cdp'],
  baseUrl: string,
  fn: (isMobile: boolean) => Promise<void>
): Promise<void> {
  const origin = baseUrl ? new URL(baseUrl).origin : undefined;
  await cdp.setViewport(1440, 900, false);
  await fn(false);
  await cdp.navigate('about:blank');
  await cdp.clearStorage(origin);
  await cdp.clearCookies();
  await cdp.setExtraHeaders({});
  await cdp.resetEmulatedMedia();
  cdp.clearTelemetry();
  await cdp.setViewport(375, 812, true);
  await fn(true);
  await cdp.assertNoHorizontalOverflow();
}

export const TIER4_TESTS: RegisteredTest[] = [
  {
    id: 'T4-J01',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'],
    title: 'Journey 1: Guest Full Delivery Order (Light default -> CookieBanner -> BranchSelector map -> rollBuilder -> Cart -> Checkout BOLETA + coupon -> /pedidos MP confirm & DTE PDF)',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        await cdp.navigate(baseUrl);
        assert.equal(await cdp.evaluate<string | null>(`document.documentElement.getAttribute('data-theme')`), 'light');
        await clickElementByText(cdp, 'Aceptar todo');
        await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
        await assertBranchSelectorLayout(cdp, isMobile);
        await fillInputByLabelOrPlaceholder(cdp, 'Bernardo', 'Av. Bernardo O Higgins 450');
        await waitForBodyText(cdp, 'Avenida Bernardo O’Higgins 450');
        await clickElementByText(cdp, 'Avenida Bernardo O’Higgins 450');
        await clickElementByText(cdp, 'Rancagua', '[role="dialog"]');
        await clickElementByText(cdp, I18N_LABELS.es.confirmLocation);
        await cdp.waitFor(`!document.querySelector('[role="dialog"]')`);
        await openProductCard(cdp, 'Promo 30 Piezas Mixtas');
        await waitForBodyText(cdp, 'Salmón Fresco');
        await clickElementByText(cdp, 'Salsa Soya', '[role="dialog"]');
        await clickElementByText(cdp, I18N_LABELS.es.goToPay, '[role="dialog"]');
        await cdp.waitFor(`window.location.pathname === '/checkout'`);
        await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Journey Guest');
        await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
        await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'jguest@ejemplo.cl');
        await fillInputByLabelOrPlaceholder(cdp, 'Ingresa tu código', 'BIENVENIDOSUSHI');
        await clickElementByText(cdp, 'Aplicar');
        await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
        await clickElementByText(cdp, 'Pagar ');
        await cdp.waitFor(`window.location.pathname === '/pedidos'`, 8000);
        await waitForBodyText(cdp, 'Descargar PDF DTE');
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J02',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F3', 'F5', 'F6', 'F7', 'F8'],
    title: 'Journey 2: Authenticated Pickup + SII Factura (Mod-11 RUT) + 1-Click Repeat Order',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await cdp.navigate(`${baseUrl}/perfil`);
        await clickElementByText(cdp, 'Crear cuenta');
        await fillInputByLabelOrPlaceholder(cdp, 'Nombre', 'Empresa Cliente');
        await fillInputByLabelOrPlaceholder(cdp, 'Correo', `empresa.${isMobile ? 'mob' : 'desk'}@ejemplo.cl`);
        await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'EmpPass123!');
        await clickElementByText(cdp, 'Registrarme');
        await waitForBodyText(cdp, 'Completa tu perfil');
        await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '912345678');
        await fillInputByLabelOrPlaceholder(cdp, 'calle', 'Av. O Higgins 450');
        await clickElementByText(cdp, 'Guardar y continuar');
        await waitForBodyText(cdp, 'Mi Cuenta');
        await cdp.navigate(baseUrl);
        await clickElementByText(cdp, 'Sucursal: Rancagua');
        await clickElementByText(cdp, I18N_LABELS.es.pickupMode);
        await clickElementByText(cdp, 'Rancagua', '[role="dialog"]');
        await clickElementByText(cdp, I18N_LABELS.es.confirmLocation);
        await cdp.waitFor(`!document.querySelector('[role="dialog"]')`);
        await openProductCard(cdp, 'Promo 20 Piezas Tempura');
        await waitForBodyText(cdp, I18N_LABELS.es.goToPay);
        await clickElementByText(cdp, I18N_LABELS.es.goToPay, '[role="dialog"]');
        await cdp.waitFor(`window.location.pathname === '/checkout'`);
        await clickElementByText(cdp, I18N_LABELS.es.dteFactura);
        await fillInputByLabelOrPlaceholder(cdp, 'RUT Empresa', '12.345.678-5');
        await fillInputByLabelOrPlaceholder(cdp, 'Razón Social', 'Sushi Corp SpA');
        await fillInputByLabelOrPlaceholder(cdp, 'Giro', 'Restaurante');
        await fillInputByLabelOrPlaceholder(cdp, 'Dirección Tributaria', 'Av. O Higgins 450');
        await fillInputByLabelOrPlaceholder(cdp, 'Comuna', 'Rancagua');
        await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
        await clickElementByText(cdp, 'Pagar ');
        await cdp.waitFor(`window.location.pathname === '/pedidos'`, 8000);
        await waitForBodyText(cdp, 'En preparación');
        await clickElementByText(cdp, 'Historial');
        await waitForBodyText(cdp, I18N_LABELS.es.repeatOrder);
        await clickElementByText(cdp, I18N_LABELS.es.repeatOrder);
        await waitForBodyText(cdp, I18N_LABELS.es.cartTitle);
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J03',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F1', 'F2', 'F3'],
    title: 'Journey 3: Multi-Language (ES->HT->EN), Dark Mode, Skip Link, LegalPolicyModal Focus Trap & Mobile Overflow',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        await cdp.navigate(baseUrl);
        await clickElementByText(cdp, 'Seleccionar idioma');
        await clickElementByText(cdp, 'Kreyòl Ayisyen', '[role="listbox"]');
        await cdp.waitFor(`document.documentElement.lang === 'ht'`);
        await clickElementByText(cdp, 'Chanje an mòd nwa');
        await cdp.waitFor(`document.documentElement.getAttribute('data-theme') === 'dark'`);
        await clickElementByText(cdp, 'Chwazi lang');
        await clickElementByText(cdp, 'English', '[role="listbox"]');
        await cdp.waitFor(`document.documentElement.lang === 'en'`);
        const skipHref = await cdp.evaluate<string | null>(
          `document.querySelector('a[href="#main-content"]')?.getAttribute('href') ?? null`
        );
        assert.equal(skipHref, '#main-content');
        await cdp.clickSelector('a[href="#main-content"]');
        await clickUntilText(cdp, 'Legal & Privacy Policies', 'Legal & Privacy Policies');
        await cdp.waitFor(`Boolean(document.querySelector('[aria-labelledby="legal-policy-modal-title"]'))`);
        for (let i = 0; i < 5; i += 1) {
          await cdp.pressKey('Tab');
          const insideDialog = await cdp.evaluate<boolean>(
            `Boolean(document.activeElement && document.activeElement.closest('[role="dialog"]'))`
          );
          assert.equal(insideDialog, true, `LegalPolicyModal focus escaped on Tab #${i + 1}`);
        }
        await cdp.pressKey('Escape');
        await cdp.waitFor(`!document.querySelector('[aria-labelledby="legal-policy-modal-title"]')`);
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J04',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F2', 'F8'],
    title: 'Journey 4: Ley 21.719 ARSOP Privacy, Saved Addresses, Coupon Redemption & Account Deletion',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await cdp.navigate(`${baseUrl}/perfil`);
        await clickElementByText(cdp, 'Iniciar sesión');
        await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
        await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
        await clickElementByText(cdp, 'Ingresar');
        await waitForBodyText(cdp, 'Mi Cuenta');
        await cdp.waitFor(`!document.querySelector('main .animate-spin')`);
        await clickElementByText(cdp, 'Agregar dirección');
        await waitForBodyText(cdp, 'Guardar dirección');
        await fillInputByLabelOrPlaceholder(cdp, 'Bernardo', 'Calle Nueva 777');
        await clickElementByText(cdp, 'Guardar dirección', undefined, 'button');
        await waitForBodyText(cdp, 'Calle Nueva 777');
        await fillInputByLabelOrPlaceholder(cdp, 'Código de cupón', '1010SUSHI');
        await clickElementByText(cdp, 'Canjear cupón', undefined, 'button');
        await waitForBodyText(cdp, '1010SUSHI');
        await clickUntilText(cdp, I18N_LABELS.es.deleteAccount, 'Confirmar eliminación definitiva');
        await fillInputByLabelOrPlaceholder(cdp, 'ELIMINAR MI CUENTA', 'ELIMINAR MI CUENTA');
        await clickElementByText(cdp, 'Confirmar eliminación definitiva');
        await waitForBodyText(cdp, I18N_LABELS.es.profileGuestTitle);
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J05',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F2', 'F9'],
    title: 'Journey 5: Storefront Discovery (/locales open+paused, /faq accordion, /contacto ticket, .html redirects & 404)',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        cdp.allowHttpStatus('/no-existe-j5', 404);
        await cdp.navigate(`${baseUrl}/locales.html`);
        await cdp.waitFor(`window.location.pathname === '/locales'`);
        await waitForBodyText(cdp, 'Pichilemu');
        await cdp.navigate(`${baseUrl}/faq`);
        await waitForBodyText(cdp, '30 a 45 minutos');
        await cdp.navigate(`${baseUrl}/contacto`);
        await selectByLabelOrId(cdp, 'Motivo de contacto', 'Consulta');
        await selectByLabelOrId(cdp, 'Sucursal asociada', 'branch-rancagua');
        await clickElementByText(cdp, 'Delivery Web');
        await fillInputByLabelOrPlaceholder(cdp, 'Tu nombre', 'Journey Support');
        await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '911112222');
        await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'jsup@ejemplo.cl');
        await fillInputByLabelOrPlaceholder(cdp, 'Cuéntanos', 'Consulta viaje 5');
        await clickElementByText(cdp, 'Enviar mensaje');
        await waitForBodyText(cdp, 'Recibimos tu mensaje');
        await cdp.navigate(`${baseUrl}/no-existe-j5`);
        await waitForBodyText(cdp, 'Error 404');
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J06',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F10', 'F11', 'F12', 'F13', 'F19'],
    title: 'Journey 6: Multi-Branch TENANT_ADMIN Ops (Login -> Kanban Ranking -> Advance Status -> ThermalTicket -> KDS -> Historial Incident)',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
        await waitForBodyText(cdp, '1001');
        await clickElementByText(cdp, 'Imprimir Comanda');
        await waitForBodyText(cdp, 'Comanda de Cocina');
        await cdp.pressKey('Escape');
        await cdp.navigate(`${baseUrl}/admin/kds`);
        await waitForBodyText(cdp, 'EN PREPARACIÓN');
        await cdp.navigate(`${baseUrl}/admin/historial`);
        await clickElementByText(cdp, 'Ver Comprobante');
        await fillInputByLabelOrPlaceholder(cdp, 'incidencia', 'Incidencia viaje 6');
        await clickElementByText(cdp, 'Registrar Incidencia', undefined, 'button');
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J07',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F11', 'F12', 'F14', 'F15', 'F18'],
    title: 'Journey 7: BRANCH_ADMIN Restricted Scope (Kanban, Productos stock/price, Sucursales zone, Configuracion quick panel)',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
        await waitForBodyText(cdp, '1001');
        await cdp.navigate(`${baseUrl}/admin/productos`);
        assert.equal(await bodyContainsText(cdp, 'Nuevo producto'), false);
        await clickElementByText(cdp, 'Disponib');
        await cdp.navigate(`${baseUrl}/admin/sucursales`);
        assert.equal(await bodyContainsText(cdp, 'Nueva sucursal'), false);
        await clickElementByText(cdp, 'Guardar Zona de Delivery');
        await cdp.navigate(`${baseUrl}/admin/configuracion`);
        assert.equal(await bodyContainsText(cdp, 'MERCADOPAGO'), false);
        await waitForBodyText(cdp, '1010 Sushi Rancagua Centro');
        await clickElementByText(cdp, 'Guardar Contacto de Sucursal');
        if (stub) {
          await waitForStubRequest(stub, (r) => r.path.includes('/availability') && r.method === 'PATCH');
          await waitForStubRequest(stub, (r) => r.path.includes('/delivery-config') && r.method === 'PATCH');
        }
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J08',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F10', 'F11', 'F13', 'F21'],
    title: 'Journey 8: KDS_OPERATOR & STAFF Role Isolation + Operational Change Password Modal',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
        await cdp.waitFor(`window.location.pathname === '/admin/kds'`);
        await cdp.navigate(`${baseUrl}/admin/productos`);
        await waitForBodyText(cdp, 'no tiene permisos');
        await cdp.navigate('about:blank');
        await cdp.clearCookies();
        await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
        await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
        await waitForBodyText(cdp, 'Responsable');
        await clickElementByText(cdp, I18N_LABELS.es.changePassword);
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J09',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F4', 'F14'],
    title: 'Journey 9: Catalog & N:M Modifier Merchandising (Create Category + ModifierGroup + Product -> Verify Storefront)',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
        await cdp.navigate(`${baseUrl}/admin/productos`);
        await clickUntilText(cdp, 'Categorías', 'Nueva categoría');
        await fillInputByLabelOrPlaceholder(cdp, 'Nueva categoría', 'Gohan Merch E2E');
        await clickElementByText(cdp, 'Crear Categoría');
        await waitForBodyText(cdp, 'Gohan Merch E2E');
        await clickUntilText(cdp, 'Modificadores', 'Nombre del Grupo');
        await fillInputByLabelOrPlaceholder(cdp, 'Nombre del grupo', 'Topping Merch E2E');
        await clickElementByText(cdp, 'Crear Grupo');
        await waitForBodyText(cdp, 'Topping Merch E2E');
        await clickUntilText(cdp, 'Productos y Editor', 'Nuevo producto');
        await clickUntilText(cdp, 'Nuevo producto', 'Crear Producto Maestro');
        await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Producto', 'Roll Merchandising E2E');
        await fillInputByLabelOrPlaceholder(cdp, 'Precio Base', '6490');
        await selectByLabelOrId(cdp, 'Categoría *', 'cat-handrolls');
        await clickElementByText(cdp, 'Crear Producto Maestro');
        await cdp.navigate(baseUrl);
        await waitForBodyText(cdp, 'Roll Merchandising E2E');
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J10',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F12', 'F20', 'F21'],
    title: 'Journey 10: Manual POS Cashier Shift (Operator RUT -> Combobox -> Print Comanda -> Edit -> Analiticas CSV)',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
        await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
        await fillInputByLabelOrPlaceholder(cdp, 'Responsable', 'Cajero Uno');
        await fillInputByLabelOrPlaceholder(cdp, 'RUT', '12.345.678-5');
        await fillInputByLabelOrPlaceholder(cdp, 'Producto / Promo', 'California');
        await waitForBodyText(cdp, 'California Kanikama');
        await clickElementByText(cdp, 'California Kanikama');
        await clickUntilText(cdp, 'Confirmar ítem en la comanda', 'COMANDA ACTUAL (1');
        await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Cliente', 'Cliente Turno');
        await clickElementByText(cdp, 'Enviar e Imprimir Comanda');
        await waitForBodyText(cdp, 'Comanda de Cocina');
        await clickElementByText(cdp, 'Cerrar', '[role="dialog"]');
        await cdp.waitFor(`!document.querySelector('[role="dialog"]')`);
        await waitForBodyText(cdp, 'Cliente Turno');
        await clickElementByText(cdp, 'Editar', 'tbody');
        await fillInputByLabelOrPlaceholder(cdp, 'Nota General', 'Editado Turno POS');
        await clickElementByText(cdp, 'Guardar Cambios');
        if (stub) {
          assert.ok(
            stub.getRequests().some((r) => r.path.startsWith('/api/admin/orders/') && r.method === 'PUT'),
            'Expected PUT /api/admin/orders/:id from POS Edit mode'
          );
        }
        await cdp.navigate(`${baseUrl}/admin/analiticas`);
        await cdp.evaluate(`(() => {
          window.__capturedBlobText = '';
          const origBlob = window.Blob;
          window.Blob = function(parts, opts) {
            if (Array.isArray(parts)) window.__capturedBlobText = parts.join('');
            return new origBlob(parts, opts);
          };
        })()`);
        await clickElementByText(cdp, 'Exportar CSV');
        assertCsvUtf8BomSemicolon(await cdp.evaluate<string>(`window.__capturedBlobText || ''`));
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J11',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F1', 'F2', 'F9', 'F18'],
    title: 'Journey 11: Tenant Config, Branding, enabledModules, TenantIntegration Vault, DNS Diagnostics & CMS',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        if (stub) stub.reset();
        await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
        await cdp.navigate(`${baseUrl}/admin/configuracion`);
        await clickElementByText(cdp, 'Marca y Apariencia');
        await clickElementByText(cdp, 'Guardar Marca y Apariencia');
        await clickElementByText(cdp, 'Horarios y Módulos');
        await clickElementByText(cdp, 'Guardar Módulos e Idiomas');
        await clickElementByText(cdp, 'Integraciones y Webhooks');
        await waitForBodyText(cdp, 'Mercado Pago');
        await clickElementByText(cdp, 'Correo');
        await waitForBodyText(cdp, 'SPF');
        await clickElementByText(cdp, 'Políticas Legales');
        await waitForBodyText(cdp, 'Términos y Condiciones');
        if (stub) {
          await waitForStubRequest(stub, (r) => r.path === '/api/store/settings' && r.method === 'PUT');
        }
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  },
  {
    id: 'T4-J12',
    tier: 'tier4',
    feature: 'JOURNEY',
    featuresCovered: ['F10', 'F11'],
    title: 'Journey 12: Password Recovery ("Olvidé mi contraseña" -> ?resetToken=) & RBAC Hardening across all 10 /admin/* routes',
    viewports: ['desktop', 'mobile'],
    async run({ baseUrl, cdp, stub }) {
      const adminRoutes = [
        '/admin/kanban',
        '/admin/kds',
        '/admin/productos',
        '/admin/sucursales',
        '/admin/cupones',
        '/admin/clientes',
        '/admin/configuracion',
        '/admin/historial',
        '/admin/analiticas',
        '/admin/ventas-manuales'
      ];
      await runAcrossViewports(cdp, baseUrl, async (isMobile) => {
        await cdp.navigate('about:blank');
        if (stub) stub.reset();
        await cdp.clearCookies();
        for (const route of adminRoutes) {
          await cdp.navigate(`${baseUrl}${route}`);
          await cdp.waitFor(`window.location.pathname === '/admin/login'`, 5000);
        }
        await clickElementByText(cdp, I18N_LABELS.es.forgotPassword);
        await fillInputByLabelOrPlaceholder(cdp, 'correo', 'super.admin@1010sushiexpress.cl');
        await clickElementByText(cdp, 'Enviar enlace de recuperación');
        await waitForBodyText(cdp, 'recibirás un enlace en minutos');
        const tok = stub?.getLastResetToken('super.admin@1010sushiexpress.cl') ?? 'a'.repeat(64);
        await cdp.navigate(`${baseUrl}/admin/login?resetToken=${tok}`);
        await fillInputByExactLabel(cdp, 'Nueva contraseña', 'RecoveredPass1!');
        await fillInputByExactLabel(cdp, 'Confirmar nueva contraseña', 'RecoveredPass1!');
        await clickElementByText(cdp, 'Guardar nueva contraseña');
        await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', 'RecoveredPass1!');
        await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
        if (isMobile) await cdp.assertNoHorizontalOverflow();
        cdp.assertZeroUnexpectedErrors();
      });
    }
  }
];
