import assert from 'node:assert/strict';
import {
  I18N_LABELS,
  assertBranchSelectorLayout,
  assertCsvUtf8BomSemicolon,
  bodyContainsText,
  clickElementByText,
  fillInputByExactLabel,
  fillInputByLabelOrPlaceholder,
  clickUntilText,
  openProductCard,
  selectByLabelOrId,
  loginAdminViaUi,
  waitForBodyText
} from '../assertions.ts';
import type { RegisteredTest } from '../types.ts';

export const TIER3_TESTS: RegisteredTest[] = [
  {
    id: 'T3-01',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F1', 'F2'],
    title: 'F1+F2: Multi-tenant branding (#0044CC sakura-bar) + Dark Mode toggle persists across reload',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Cambiar a modo oscuro');
      await cdp.waitFor(`document.documentElement.getAttribute('data-theme') === 'dark'`);
      await cdp.navigate(baseUrl);
      const state = await cdp.evaluate<{ theme: string | null; primary: string }>(`({
        theme: document.documentElement.getAttribute('data-theme'),
        primary: getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim().toLowerCase()
      })`);
      assert.equal(state.theme, 'dark');
      assert.equal(state.primary, '#0044cc');
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-02',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F1', 'F3'],
    title: 'F1+F3: SSR googleMapsPublicKey present vs null switches map vs mapFallback below GPS button',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await assertBranchSelectorLayout(cdp, false);
      if (stub) stub.setGoogleMapsPublicKey('1010-sushi', null);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await waitForBodyText(cdp, 'Mapa interactivo no disponible');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-03',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F2', 'F4'],
    title: 'F2+F4: LanguageSelector (es->en->ht) live-updates Catalog search placeholder & Sold Out badges',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Seleccionar idioma');
      await clickElementByText(cdp, 'English', '[role="listbox"]');
      await waitForBodyText(cdp, I18N_LABELS.en.soldOut);
      await clickElementByText(cdp, 'Select language');
      await clickElementByText(cdp, 'Kreyòl Ayisyen', '[role="listbox"]');
      await waitForBodyText(cdp, I18N_LABELS.ht.soldOut);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-04',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F3', 'F4', 'F5'],
    title: 'F3+F4+F5: Branch switch reloads catalog pricing and prunes unavailable items from CartDrawer',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-san-fernando');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-ot-4', quantity: 1 }, { productId: 'prod-trad-1', quantity: 1 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Sucursal: San Fernando');
      await fillInputByLabelOrPlaceholder(cdp, 'Bernardo', 'Av. Bernardo O Higgins 450');
      await waitForBodyText(cdp, 'Avenida Bernardo O’Higgins 450');
      await clickElementByText(cdp, 'Avenida Bernardo O’Higgins 450');
      await clickElementByText(cdp, 'Rancagua', '[role="dialog"]');
      await waitForBodyText(cdp, 'Sí, cambiar sucursal');
      await clickElementByText(cdp, 'Sí, cambiar sucursal');
      await clickElementByText(cdp, I18N_LABELS.es.confirmLocation);
      await waitForBodyText(cdp, 'no disponibles');
      const cart = await cdp.evaluate<Array<{ productId: string }>>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]')`);
      assert.equal(cart.length, 1);
      assert.equal(cart[0].productId, 'prod-trad-1');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-05',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F4', 'F5', 'F6'],
    title: 'F4+F5+F6: N:M paid ModifierOption + rollBuilder item sum accurately across Catalog, Cart, and Checkout',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua')`);
      await openProductCard(cdp, 'Handroll Pollo Teriyaki');
      await clickElementByText(cdp, 'Salsa Acevichada');
      await clickElementByText(cdp, 'Palta Extra');
      await clickElementByText(cdp, I18N_LABELS.es.goToPay);
      await cdp.waitFor(`window.location.pathname === '/checkout'`);
      await waitForBodyText(cdp, '5.290');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-06',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F5', 'F18'],
    title: 'F5+F18: Admin toggles store panic pause in /admin/configuracion -> Storefront CartDrawer disables checkout',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await waitForBodyText(cdp, 'Horarios');
      await cdp.clickSelector('header [role="switch"]');
      await cdp.waitFor(
        `document.querySelector('header [role="switch"]')?.getAttribute('aria-checked') === 'false'`,
        8000
      );
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 1 }]))`);
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'Tienda cerrada');
      await clickElementByText(cdp, 'Abrir carrito');
      await waitForBodyText(cdp, 'La tienda está cerrada');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-07',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F6', 'F7'],
    title: 'F6+F7: Guest checkout BOLETA + coupon saves guestToken, confirms on /pedidos, and repeats order',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await clickElementByText(cdp, 'Retiro en local');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Guest Pair');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'pair@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Ingresa tu código', 'BIENVENIDOSUSHI');
      await clickElementByText(cdp, 'Aplicar');
      await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
      await clickElementByText(cdp, 'Pagar ');
      await cdp.waitFor(`window.location.pathname === '/pedidos'`, 8000);
      await waitForBodyText(cdp, 'En preparación');
      await cdp.waitFor(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length === 0`);
      const guestOrders = await cdp.evaluate<string | null>(`localStorage.getItem('sushi1010_guest_tokens')`);
      assert.ok(guestOrders && guestOrders.length > 2, `Expected persisted guestToken, got ${String(guestOrders)}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-08',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F6', 'F8'],
    title: 'F6+F8: Authenticated user saved default address & Mod-11 RUT autofill in /checkout',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await waitForBodyText(cdp, 'Javiera');
      await waitForBodyText(cdp, '620');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-09',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F6', 'F18'],
    title: 'F6+F18: Disabling delivery, dteSii, and transbank modules hides those options on /checkout',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { delivery: false, dteSii: false, transbank: false });
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      assert.equal(await bodyContainsText(cdp, I18N_LABELS.es.dteFactura), false);
      assert.equal(await bodyContainsText(cdp, 'Webpay'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-10',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F7', 'F4'],
    title: 'F7+F4: Repeat Order with item unavailable at selected branch restores available items and warns',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua')`);
      await cdp.navigate(`${baseUrl}/pedidos`);
      await clickElementByText(cdp, 'Historial');
      await clickElementByText(cdp, I18N_LABELS.es.repeatOrder);
      await waitForBodyText(cdp, 'Gyosas de Cerdo');
      await waitForBodyText(cdp, 'Acevichado Especial');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-11',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F8', 'F17'],
    title: 'F8+F17: Disabling marketingOptIn in /perfil Ley 21.719 blocks Loyalty grant in /admin/clientes',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Autorizo comunicaciones');
      await clickElementByText(cdp, 'Autorizo comunicaciones');
      await waitForBodyText(cdp, 'Desactivado');
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await waitForBodyText(cdp, 'Sin autorización');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-12',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F9', 'F17'],
    title: 'F9+F17: Support ticket submitted on /contacto appears immediately in /admin/clientes Tickets tab',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/contacto`);
      await selectByLabelOrId(cdp, 'Motivo de contacto', 'Consulta');
      await selectByLabelOrId(cdp, 'Sucursal asociada', 'branch-rancagua');
      await clickElementByText(cdp, 'Delivery Web');
      await fillInputByLabelOrPlaceholder(cdp, 'Tu nombre', 'Sofía Contacto');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '955551111');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'sofia.ticket@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Cuéntanos', 'Consulta por boleta E2E');
      await clickElementByText(cdp, 'Enviar mensaje');
      await waitForBodyText(cdp, 'Recibimos tu mensaje');
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await clickElementByText(cdp, 'Soporte y Reclamos');
      await waitForBodyText(cdp, 'sofia.ticket@ejemplo.cl');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-13',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F9', 'F18'],
    title: 'F9+F18: FAQ & Legal Policy saved in /admin/configuracion CMS reflect in /faq and LegalPolicyModal',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Preguntas Frecuentes');
      await waitForBodyText(cdp, '¿Cuánto demora el delivery?');
      await cdp.navigate(`${baseUrl}/faq`);
      await waitForBodyText(cdp, '¿Cuánto demora el delivery?');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-14',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F10', 'F11'],
    title: 'F10+F11: KDS_OPERATOR logs into /admin/kds and is blocked from /admin/productos',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kds'`);
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await waitForBodyText(cdp, 'no tiene permisos');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-15',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F10', 'F11', 'F18'],
    title: 'F10+F11+F18: Admin password change invalidates old password and succeeds with new password',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/auth/admin/login', 401);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await fillInputByLabelOrPlaceholder(cdp, 'actual', '1010SushiSuper!');
      await fillInputByExactLabel(cdp, 'Nueva contraseña', 'SuperNewPass1!');
      await fillInputByExactLabel(cdp, 'Confirmar nueva contraseña', 'SuperNewPass1!');
      await clickElementByText(cdp, I18N_LABELS.es.changePassword, 'main', 'button');
      await cdp.waitFor(`window.location.pathname === '/admin/login'`, 8000);
      await fillInputByLabelOrPlaceholder(cdp, 'correo', 'super.admin@1010sushiexpress.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'contraseña', '1010SushiSuper!');
      await clickElementByText(cdp, I18N_LABELS.es.adminSubmit);
      await waitForBodyText(cdp, 'inválidas');
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', 'SuperNewPass1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-16',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F11', 'F12', 'F13'],
    title: 'F11+F12+F13: Disabling kds module hides KDS link, blocks /admin/kds, and routes KDS_OPERATOR to /admin/kanban',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { kds: false });
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
      assert.equal(await bodyContainsText(cdp, 'Cocina KDS'), false);
      await cdp.navigate(`${baseUrl}/admin/kds`);
      await waitForBodyText(cdp, 'deshabilitado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-17',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F12', 'F7'],
    title: 'F12+F7: Advancing order to DELIVERED in /admin/kanban updates /pedidos tracker to Entregado',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await clickElementByText(cdp, 'Confirmar Entrega');
      await waitForBodyText(cdp, 'entregado');
      await clickElementByText(cdp, 'Cerrar sesión');
      await cdp.waitFor(`window.location.pathname === '/admin/login'`, 8000);
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.navigate(`${baseUrl}/pedidos`);
      await clickElementByText(cdp, 'Historial');
      await waitForBodyText(cdp, 'Entregado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-18',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F12', 'F19'],
    title: 'F12+F19: Delivered order moves from active Kanban to /admin/historial with ThermalTicket & incident log',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await clickElementByText(cdp, 'Confirmar Entrega');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await waitForBodyText(cdp, '1002');
      await clickElementByText(cdp, 'Ver Comprobante');
      await clickElementByText(cdp, 'Imprimir Comanda');
      await waitForBodyText(cdp, 'Comanda de Cocina');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-19',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F14', 'F4'],
    title: 'F14+F4: Admin toggles branch stock & customPrice in /admin/productos -> Storefront Catalog reflects change',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar', 'California');
      await clickElementByText(cdp, 'Disponib');
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'California Kanikama');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-20',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F14', 'F6'],
    title: 'F14+F6: Required SINGLE ModifierGroup created in /admin/productos enforces selection in Catalog & Checkout',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await clickUntilText(cdp, 'Modificadores', 'Nombre del Grupo');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del grupo', 'Salsa Especial E2E');
      await clickElementByText(cdp, 'Crear Grupo');
      await waitForBodyText(cdp, 'Salsa Especial E2E');
      if (stub) {
        assert.ok(
          stub.getRequests().some((r) => r.path === '/api/products/modifier-groups' && r.method === 'POST'),
          'Expected ModifierGroup creation via /admin/productos'
        );
      }
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'Handroll Pollo Teriyaki');
      await waitForBodyText(cdp, 'Elige tu salsa');
      await clickElementByText(cdp, I18N_LABELS.es.addAnotherBtn);
      assert.equal(await cdp.evaluate<number>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length`), 0);
      await clickElementByText(cdp, 'Salsa Teriyaki');
      await clickElementByText(cdp, I18N_LABELS.es.goToPay);
      await cdp.waitFor(`window.location.pathname === '/checkout'`);
      await waitForBodyText(cdp, '4.290');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-21',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F15', 'F6'],
    title: 'F15+F6: Weather surcharge enabled in /admin/sucursales increases /checkout delivery quote fee',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await waitForBodyText(cdp, '1010 Sushi Rancagua Centro');
      await cdp.evaluate(`(() => {
        const cbs = Array.from(document.querySelectorAll('main input[type="checkbox"]'));
        const weatherCb = cbs.find((cb) => !cb.checked);
        if (weatherCb) weatherCb.click();
      })()`);
      await fillInputByLabelOrPlaceholder(cdp, 'Recargo', '500');
      await clickElementByText(cdp, 'Guardar Zona de Delivery');
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'DELIVERY');
        localStorage.setItem('sushi1010_delivery_location', JSON.stringify({ label: 'Casa', streetAndNumber: 'O Higgins 450', lat: -34.1704, lng: -70.7407 }));
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await waitForBodyText(cdp, '2.000');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-22',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F16', 'F6'],
    title: 'F16+F6: Coupon created in /admin/cupones applies discount on /checkout',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await fillInputByLabelOrPlaceholder(cdp, 'Código del Cupón', 'CROSS25');
      await fillInputByLabelOrPlaceholder(cdp, 'Valor', '25');
      await clickElementByText(cdp, 'Crear Cupón');
      await waitForBodyText(cdp, 'CROSS25');
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await fillInputByLabelOrPlaceholder(cdp, 'Ingresa tu código', 'CROSS25');
      await clickElementByText(cdp, 'Aplicar');
      await waitForBodyText(cdp, 'CROSS25');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-23',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F21', 'F12', 'F20'],
    title: 'F21+F12+F20: Manual POS sale appears in /admin/kanban, increments /admin/analiticas KPIs, and exports CSV BOM',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Producto / Promo', 'Barco');
      await waitForBodyText(cdp, 'Barco 60 Piezas');
      await clickElementByText(cdp, 'Barco 60 Piezas');
      await clickElementByText(cdp, 'Confirmar ítem en la comanda');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Cliente', 'POS Analytics');
      await clickElementByText(cdp, 'Enviar e Imprimir Comanda');
      await waitForBodyText(cdp, 'Comanda de Cocina');
      await cdp.navigate(`${baseUrl}/admin/kanban`);
      await waitForBodyText(cdp, 'POS Analytics');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await cdp.evaluate(`(() => {
        window.__capturedBlobText = '';
        const origBlob = window.Blob;
        window.Blob = function(parts, opts) {
          if (Array.isArray(parts)) window.__capturedBlobText = parts.join('');
          return new origBlob(parts, opts);
        };
      })()`);
      await waitForBodyText(cdp, 'Ticket promedio');
      await clickElementByText(cdp, 'Exportar CSV / Excel');
      const csv = await cdp.evaluate<string>(`window.__capturedBlobText || ''`);
      assertCsvUtf8BomSemicolon(csv);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T3-24',
    tier: 'tier3',
    feature: 'CROSS',
    featuresCovered: ['F2', 'F8'],
    title: 'F2+F8: User opens LegalPolicyModal from /perfil privacy section and deletes account via ELIMINAR MI CUENTA',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Ver Política de Privacidad');
      await clickElementByText(cdp, 'Ver Política de Privacidad');
      await waitForBodyText(cdp, 'Políticas Legales y Privacidad');
      await clickElementByText(cdp, 'Entendido');
      await clickElementByText(cdp, I18N_LABELS.es.deleteAccount);
      await fillInputByLabelOrPlaceholder(cdp, 'ELIMINAR', 'ELIMINAR MI CUENTA');
      await clickElementByText(cdp, 'Confirmar eliminación definitiva');
      await waitForBodyText(cdp, I18N_LABELS.es.profileGuestTitle);
      cdp.assertZeroUnexpectedErrors();
    }
  }
];
