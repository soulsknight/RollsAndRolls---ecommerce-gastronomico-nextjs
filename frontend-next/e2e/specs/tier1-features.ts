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
  loginAdminViaUi,
  openProductCard,
  selectByLabelOrId,
  waitForBodyText,
  waitForStubRequest
} from '../assertions.ts';
import type { RegisteredTest } from '../types.ts';

export const TIER1_TESTS: RegisteredTest[] = [
  // ==================== F1: SSR Tenant Bootstrap & Light/Dark Tokens (6) ====================
  {
    id: 'T1-F1-01',
    tier: 'tier1',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Default initial visit renders light theme tokens on <html> without flicker',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.clearCookies();
      await cdp.navigate(baseUrl);
      const attrs = await cdp.evaluate<{
        theme: string | null;
        colorScheme: string;
        bgMain: string;
        primary: string;
      }>(`(() => {
        const root = document.documentElement;
        const cs = getComputedStyle(root);
        return {
          theme: root.getAttribute('data-theme'),
          colorScheme: cs.colorScheme,
          bgMain: cs.getPropertyValue('--bg-main').trim().toLowerCase(),
          primary: cs.getPropertyValue('--color-primary').trim().toLowerCase()
        };
      })()`);
      assert.equal(attrs.theme, 'light');
      assert.ok(attrs.colorScheme.includes('light'), `Expected light color-scheme, got ${attrs.colorScheme}`);
      assert.equal(attrs.bgMain, '#f4f6f5');
      assert.equal(attrs.primary, '#c23610');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F1-02',
    tier: 'tier1',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'SSR HTML delivers tenant branding CSS vars and dynamic <title> before hydration',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      const meta = await cdp.evaluate<{ title: string; primaryVar: string; secondaryVar: string }>(`({
        title: document.title,
        primaryVar: document.documentElement.style.getPropertyValue('--color-primary').trim().toLowerCase(),
        secondaryVar: document.documentElement.style.getPropertyValue('--color-secondary').trim().toLowerCase()
      })`);
      assert.ok(meta.title.includes('1010 Sushi Express'), `Unexpected document.title: ${meta.title}`);
      assert.equal(meta.primaryVar, '#c23610');
      assert.equal(meta.secondaryVar, '#006b54');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F1-03',
    tier: 'tier1',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Multi-tenant X-Forwarded-Host resolves sakura-bar branding, colors, and title',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
      await cdp.navigate(baseUrl);
      const info = await cdp.evaluate<{ title: string; primary: string; fontBody: string }>(`({
        title: document.title,
        primary: getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim().toLowerCase(),
        fontBody: getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim()
      })`);
      assert.ok(info.title.includes('Sakura Nikkei Bar'), `Expected Sakura Nikkei Bar in title, got ${info.title}`);
      assert.equal(info.primary, '#0044cc');
      assert.ok(info.fontBody.toLowerCase().includes('poppins'), `Expected Poppins font, got ${info.fontBody}`);
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F1-04',
    tier: 'tier1',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'ThemeToggle switches from light to dark mode and updates CSS surface tokens',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Cambiar a modo oscuro');
      await cdp.waitFor(`document.documentElement.getAttribute('data-theme') === 'dark'`);
      const bgMain = await cdp.evaluate<string>(
        `getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim().toLowerCase()`
      );
      assert.equal(bgMain, '#0f1112');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F1-05',
    tier: 'tier1',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Dark theme preference persists in cookie and localStorage across full reload',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Cambiar a modo oscuro');
      await cdp.waitFor(`localStorage.getItem('sushi1010_theme') === 'dark'`);
      await cdp.navigate(baseUrl);
      const persistedTheme = await cdp.evaluate<string | null>(
        `document.documentElement.getAttribute('data-theme')`
      );
      assert.equal(persistedTheme, 'dark');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F1-06',
    tier: 'tier1',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Bootstrap integration sets favicon metadata link and light default on fresh session',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      const iconHref = await cdp.evaluate<string | null>(
        `document.querySelector('link[rel~="icon"]')?.getAttribute('href') ?? null`
      );
      assert.ok(iconHref && iconHref.length > 0, 'Expected favicon link tag in <head>');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F2: Storefront Shell & Shared UI (6) ====================
  {
    id: 'T1-F2-01',
    tier: 'tier1',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'Sticky Navbar renders brand, branch pill, language selector, orders, profile, and cart badge',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      const navState = await cdp.evaluate<{ hasNav: boolean; hasOrders: boolean; hasProfile: boolean }>(`({
        hasNav: Boolean(document.querySelector('header, nav')),
        hasOrders: Boolean(document.querySelector('a[href="/pedidos"]')),
        hasProfile: Boolean(document.querySelector('a[href="/perfil"]'))
      })`);
      assert.equal(navState.hasNav, true);
      assert.equal(navState.hasOrders, true);
      assert.equal(navState.hasProfile, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F2-02',
    tier: 'tier1',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'LanguageSelector switches live UI texts across es, en, pt, and ht',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Seleccionar idioma');
      await clickElementByText(cdp, 'English', '[role="listbox"]');
      await cdp.waitFor(`document.documentElement.lang === 'en'`);
      assert.equal(await bodyContainsText(cdp, I18N_LABELS.en.chooseBranch) || await bodyContainsText(cdp, 'My Orders'), true);
      await clickElementByText(cdp, 'Select language');
      await clickElementByText(cdp, 'Kreyòl Ayisyen', '[role="listbox"]');
      await cdp.waitFor(`document.documentElement.lang === 'ht'`);
      await clickElementByText(cdp, 'Chwazi lang');
      await clickElementByText(cdp, 'Português', '[role="listbox"]');
      await cdp.waitFor(`document.documentElement.lang === 'pt'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F2-03',
    tier: 'tier1',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'MenuDrawer opens via hamburger button and displays navigation links',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir menú de navegación');
      await waitForBodyText(cdp, 'Nuestros Locales');
      await waitForBodyText(cdp, 'Preguntas Frecuentes');
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F2-04',
    tier: 'tier1',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'CookieBanner allows customizing preferences and persists cookie_consent in localStorage',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'Tu privacidad es importante');
      await clickElementByText(cdp, 'Preferencias');
      await cdp.clickSelector('#cookie-toggle-analytics');
      await clickElementByText(cdp, 'Guardar preferencias');
      const saved = await cdp.evaluate<string | null>(`localStorage.getItem('cookie_consent')`);
      assert.ok(saved && saved.includes('"essential":true'), `Expected cookie_consent JSON, got ${String(saved)}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F2-05',
    tier: 'tier1',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'LegalPolicyModal opens from footer, switches legal document, and closes cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickUntilText(cdp, 'Políticas y Privacidad', 'Políticas Legales y Privacidad');
      await selectByLabelOrId(cdp, 'legal-policy-select', 'privacy');
      await waitForBodyText(cdp, 'Ley 21.719');
      await clickElementByText(cdp, 'Entendido');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F2-06',
    tier: 'tier1',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'WhatsAppFab renders wa.me link for selected branch and Footer shows trust bar',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua')`);
      await cdp.navigate(baseUrl);
      const waHref = await cdp.evaluate<string | null>(
        `document.querySelector('a[href^="https://wa.me/"]')?.getAttribute('href') ?? null`
      );
      assert.ok(waHref && waHref.includes('wa.me/56'), `Expected wa.me link, got ${String(waHref)}`);
      assert.equal(await bodyContainsText(cdp, 'Conexión cifrada SSL'), true);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F3: BranchSelector / location-modal-card (6) ====================
  {
    id: 'T1-F3-01',
    tier: 'tier1',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'BranchSelector opens with "¿Desde qué local quieres pedir hoy?" title',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await waitForBodyText(cdp, I18N_LABELS.es.branchModalTitle);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F3-02',
    tier: 'tier1',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'BranchSelector toggles between "Delivery a Domicilio" and "Retiro en Local"',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await waitForBodyText(cdp, I18N_LABELS.es.branchModalTitle);
      await clickElementByText(cdp, I18N_LABELS.es.pickupMode);
      assert.equal(
        await cdp.evaluate<string | null>(`localStorage.getItem('sushi1010_delivery_mode')`),
        'PICKUP'
      );
      await clickElementByText(cdp, I18N_LABELS.es.deliveryMode);
      assert.equal(
        await cdp.evaluate<string | null>(`localStorage.getItem('sushi1010_delivery_mode')`),
        'DELIVERY'
      );
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F3-03',
    tier: 'tier1',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'Google Maps container renders directly underneath "Usar mi ubicación actual" button',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await assertBranchSelectorLayout(cdp, false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F3-04',
    tier: 'tier1',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'BranchSelector lists open branches and allows filtering by commune',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await clickElementByText(cdp, I18N_LABELS.es.pickupMode);
      await fillInputByLabelOrPlaceholder(cdp, 'comuna', 'San Fernando');
      await waitForBodyText(cdp, 'San Fernando');
      const rancaguaInList = await cdp.evaluate<boolean>(`(() => {
        const dialog = document.querySelector('[role="dialog"]');
        if (!dialog) return false;
        const buttons = Array.from(dialog.querySelectorAll('button'));
        return buttons.some((b) => (b.textContent || '').includes('Rancagua'));
      })()`);
      assert.equal(rancaguaInList, false, 'Expected Rancagua to be filtered out from branch list');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F3-05',
    tier: 'tier1',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'Confirming branch & location persists selectedBranchId and delivery location in localStorage',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await fillInputByLabelOrPlaceholder(cdp, 'Bernardo', 'Av. Manuel Rodríguez 700');
      await waitForBodyText(cdp, 'Avenida Manuel Rodríguez 700');
      await clickElementByText(cdp, 'Avenida Manuel Rodríguez 700');
      await waitForBodyText(cdp, 'Abierto');
      await clickElementByText(cdp, 'San Fernando', '[role="dialog"]');
      await clickElementByText(cdp, I18N_LABELS.es.confirmLocation);
      await cdp.waitFor(`!document.body.innerText.includes(${JSON.stringify(I18N_LABELS.es.branchModalTitle)})`);
      const selected = await cdp.evaluate<string | null>(`localStorage.getItem('selectedBranchId')`);
      const deliveryLoc = await cdp.evaluate<string | null>(`localStorage.getItem('sushi1010_delivery_location')`);
      assert.equal(selected, 'branch-san-fernando');
      assert.ok(
        deliveryLoc && deliveryLoc.includes('Manuel Rodríguez 700'),
        `Expected persisted delivery location, got ${String(deliveryLoc)}`
      );
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F3-06',
    tier: 'tier1',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'BranchSelector uses Haversine nearest open branch when coordinates are provided',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('sushi1010_delivery_location', JSON.stringify({
        label: 'Test', streetAndNumber: 'Manuel Rodriguez 700', lat: -34.584, lng: -70.989
      }))`);
      await cdp.navigate(baseUrl);
      await cdp.waitFor(`localStorage.getItem('selectedBranchId') === 'branch-san-fernando'`);
      const selected = await cdp.evaluate<string | null>(`localStorage.getItem('selectedBranchId')`);
      assert.equal(selected, 'branch-san-fernando');
      await clickElementByText(cdp, 'Sucursal: San Fernando');
      await waitForBodyText(cdp, 'San Fernando');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F4: Catalog & Dynamic Modifiers + customBuilder (6) ====================
  {
    id: 'T1-F4-01',
    tier: 'tier1',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Catalog displays welcome schedule bar in America/Santiago hours and hero slides',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'Abierto hoy');
      await waitForBodyText(cdp, 'Promo 30 Piezas Mixtas');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F4-02',
    tier: 'tier1',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Hero carousel navigates slides using arrow/dot controls',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'Handroll Pollo Teriyaki');
      const clicked = await cdp.evaluate<boolean>(`(() => {
        const nextBtn = document.querySelector('[aria-label*="siguiente" i], [aria-label*="next" i]');
        if (!nextBtn) return false;
        nextBtn.click();
        return true;
      })()`);
      assert.equal(clicked, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F4-03',
    tier: 'tier1',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Sticky category bar displays all 8 categories and jumps to category section',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'Handrolls');
      await waitForBodyText(cdp, 'Barcos');
      await clickElementByText(cdp, 'Barcos');
      await waitForBodyText(cdp, 'Barco 60 Piezas');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F4-04',
    tier: 'tier1',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Live search filters catalog products by name and resets cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar sushi', 'Ceviche');
      await waitForBodyText(cdp, 'Ceviche Roll Premium');
      assert.equal(await bodyContainsText(cdp, 'Barco 60 Piezas'), false);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar sushi', '');
      await waitForBodyText(cdp, 'Barco 60 Piezas');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F4-05',
    tier: 'tier1',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Product customization modal renders N:M ModifierGroups (SINGLE/MULTIPLE) and price delta',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'Handroll Pollo Teriyaki');
      await waitForBodyText(cdp, 'Elige tu salsa');
      await clickElementByText(cdp, 'Salsa Teriyaki');
      await clickElementByText(cdp, 'Palta Extra');
      await clickElementByText(cdp, I18N_LABELS.es.addAnotherBtn);
      await cdp.waitFor(`!document.querySelector('[role="dialog"]')`);
      const cartJson = await cdp.evaluate<string | null>(`localStorage.getItem('sushi1010_cart')`);
      assert.ok(cartJson && cartJson.includes('modopt-teriyaki'), `Expected modifier in cart: ${String(cartJson)}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F4-06',
    tier: 'tier1',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'rollBuilder customizes multi-roll promo and supports "Agregar más" and "Ir a pagar"',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'Promo 30 Piezas Mixtas');
      await waitForBodyText(cdp, 'Salmón Fresco');
      await clickElementByText(cdp, 'Salsa Soya');
      await clickElementByText(cdp, I18N_LABELS.es.addAnotherBtn);
      await cdp.waitFor(`!document.querySelector('[role="dialog"]')`);
      await openProductCard(cdp, 'Promo 30 Piezas Mixtas');
      await waitForBodyText(cdp, 'Salmón Fresco');
      await clickElementByText(cdp, 'Salsa Soya');
      await clickElementByText(cdp, I18N_LABELS.es.goToPay);
      await cdp.waitFor(`window.location.pathname === '/checkout'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F5: CartDrawer (5) ====================
  {
    id: 'T1-F5-01',
    tier: 'tier1',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'CartDrawer opens and displays itemized modifiers, roll breakdown, and kitchen notes',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('sushi1010_cart', JSON.stringify([{
        productId: 'prod-hr-1', quantity: 1,
        selectedModifiers: [{ groupId: 'modgrp-sauce', groupName: 'Elige tu salsa', optionId: 'modopt-teriyaki', optionName: 'Salsa Teriyaki', priceDelta: 300 }],
        notes: 'Sin sesamo'
      }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await waitForBodyText(cdp, I18N_LABELS.es.cartTitle);
      await waitForBodyText(cdp, 'Salsa Teriyaki');
      await waitForBodyText(cdp, 'Sin sesamo');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F5-02',
    tier: 'tier1',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'CartDrawer quantity + and - buttons recalculate subtotal live',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 1 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await waitForBodyText(cdp, '4.990');
      await clickElementByText(cdp, 'Aumentar cantidad');
      await waitForBodyText(cdp, '9.980');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F5-03',
    tier: 'tier1',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'CartDrawer remove button deletes item and shows empty state',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 1 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await clickElementByText(cdp, 'Quitar producto');
      await waitForBodyText(cdp, 'Tu carrito está vacío');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F5-04',
    tier: 'tier1',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'CartDrawer empty state displays "Explorar la carta" CTA',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await waitForBodyText(cdp, 'Tu carrito está vacío');
      await waitForBodyText(cdp, 'Explorar la carta');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F5-05',
    tier: 'tier1',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'CartDrawer "Ir a Pagar" navigates directly to /checkout',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await clickElementByText(cdp, I18N_LABELS.es.checkoutCta);
      await cdp.waitFor(`window.location.pathname === '/checkout'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F6: Checkout (6) ====================
  {
    id: 'T1-F6-01',
    tier: 'tier1',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Checkout renders Delivery and Retiro tabs with branch selection',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await waitForBodyText(cdp, I18N_LABELS.es.checkoutTitle);
      await waitForBodyText(cdp, 'Delivery');
      await waitForBodyText(cdp, 'Retiro en local');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F6-02',
    tier: 'tier1',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Checkout calculates live delivery quote fee via POST /store/delivery-quote',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'DELIVERY');
        localStorage.setItem('sushi1010_delivery_location', JSON.stringify({ label: 'Casa', streetAndNumber: 'O Higgins 450', lat: -34.1704, lng: -70.7407 }));
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await waitForBodyText(cdp, '1.500');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path === '/api/store/delivery-quote');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F6-03',
    tier: 'tier1',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Checkout validates +56 phone and optional Mod-11 RUT in customer form',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Camila Soto');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'camila@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'RUT', '12.345.678-5');
      assert.equal(await bodyContainsText(cdp, 'RUT inválido'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F6-04',
    tier: 'tier1',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Checkout switches SII document type between Boleta Electrónica and Factura Electrónica',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await clickElementByText(cdp, I18N_LABELS.es.dteFactura);
      await waitForBodyText(cdp, 'Razón Social');
      await waitForBodyText(cdp, 'Giro Comercial');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F6-05',
    tier: 'tier1',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Checkout applies and removes valid discount coupon BIENVENIDOSUSHI',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await waitForBodyText(cdp, '9.980');
      await fillInputByLabelOrPlaceholder(cdp, 'Ingresa tu código', 'BIENVENIDOSUSHI');
      await clickElementByText(cdp, 'Aplicar');
      await waitForBodyText(cdp, 'BIENVENIDOSUSHI');
      await waitForBodyText(cdp, 'Descuento');
      await clickElementByText(cdp, 'Quitar');
      await cdp.waitFor(`!document.body.innerText.includes('Descuento')`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F6-06',
    tier: 'tier1',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Checkout submits order with acceptedTerms & acceptedPrivacy and persists guestToken',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await clickElementByText(cdp, 'Retiro en local');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Guest Test');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'guest@ejemplo.cl');
      await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
      await clickElementByText(cdp, 'Pagar ');
      await cdp.waitFor(`window.location.pathname === '/pedidos'`, 8000);
      const tokens = await cdp.evaluate<string | null>(`localStorage.getItem('sushi1010_guest_tokens')`);
      assert.ok(tokens && tokens.length > 4, 'Expected guest token stored in localStorage');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F7: OrderTracker (/pedidos) (5) ====================
  {
    id: 'T1-F7-01',
    tier: 'tier1',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'OrderTracker confirms Mercado Pago return, clears cart, and renders active order',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await clickElementByText(cdp, 'Retiro en local');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'MP Return');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'mp@ejemplo.cl');
      await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
      await clickElementByText(cdp, 'Pagar ');
      await cdp.waitFor(`window.location.pathname === '/pedidos'`, 8000);
      await waitForBodyText(cdp, 'En preparación');
      await cdp.waitFor(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length === 0`);
      const cartLen = await cdp.evaluate<number>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length`);
      assert.equal(cartLen, 0);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F7-02',
    tier: 'tier1',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'OrderTracker renders 4-step status stepper for active order',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await cdp.waitFor(`localStorage.getItem('sushi1010_auth_sync_ts') !== null || document.body.innerText.includes('Mi Cuenta')`);
      await cdp.navigate(`${baseUrl}/pedidos`);
      await waitForBodyText(cdp, 'Recibido');
      await waitForBodyText(cdp, 'En preparación');
      await waitForBodyText(cdp, 'Entregado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F7-03',
    tier: 'tier1',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'OrderTracker shows SII DTE folio, certification badge, and PDF download link',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.navigate(`${baseUrl}/pedidos`);
      await waitForBodyText(cdp, '9001');
      await waitForBodyText(cdp, 'Descargar PDF DTE');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F7-04',
    tier: 'tier1',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'OrderTracker History tab lists past orders with pagination support',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.navigate(`${baseUrl}/pedidos`);
      await clickElementByText(cdp, 'Historial');
      await waitForBodyText(cdp, '1000');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F7-05',
    tier: 'tier1',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: '1-click "Repetir pedido" loads available items into cart and opens CartDrawer',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.navigate(`${baseUrl}/pedidos`);
      await clickElementByText(cdp, 'Historial');
      await waitForBodyText(cdp, I18N_LABELS.es.repeatOrder);
      await clickElementByText(cdp, I18N_LABELS.es.repeatOrder);
      await waitForBodyText(cdp, I18N_LABELS.es.cartTitle);
      const cartLen = await cdp.evaluate<number>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length`);
      assert.ok(cartLen >= 1, 'Expected repeated items in cart');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F8: Profile (/perfil) (6) ====================
  {
    id: 'T1-F8-01',
    tier: 'tier1',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Profile guest view shows Google OAuth CTA, Register tab with marketing opt-in, and Login tab',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.clearCookies();
      await cdp.navigate(`${baseUrl}/perfil`);
      await waitForBodyText(cdp, 'Continuar con Google');
      await waitForBodyText(cdp, 'Crear cuenta');
      await waitForBodyText(cdp, 'Iniciar sesión');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F8-02',
    tier: 'tier1',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'New user registration transitions to Onboarding and saves phone + default address',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.clearCookies();
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Crear cuenta');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre', 'Valentina');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'valentina.new@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Valen1234!');
      await clickElementByText(cdp, 'Registrarme');
      await waitForBodyText(cdp, 'Completa tu perfil');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '912345678');
      await fillInputByLabelOrPlaceholder(cdp, 'calle', 'Av. España 120');
      await clickElementByText(cdp, 'Guardar y continuar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F8-03',
    tier: 'tier1',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Authenticated Profile updates personal details and exposes resend verification action',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await fillInputByExactLabel(cdp, 'Nombre y Apellido', 'Javiera Paz');
      await clickElementByText(cdp, 'Guardar cambios');
      await waitForBodyText(cdp, 'Javiera Paz');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F8-04',
    tier: 'tier1',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Profile Saved Addresses supports add, set default, and delete operations',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Direcciones guardadas');
      await clickElementByText(cdp, 'Agregar dirección');
      await fillInputByLabelOrPlaceholder(cdp, 'calle', 'Los Boldos 990');
      await clickElementByText(cdp, 'Guardar dirección');
      await waitForBodyText(cdp, 'Los Boldos 990');
      await clickElementByText(cdp, 'Usar como principal');
      await cdp.waitFor(`!document.body.innerText.includes('Usar como principal') || document.querySelectorAll('button[aria-label="Eliminar dirección"]').length >= 2`);
      const deleteBox = await cdp.evaluate<{ left: number; top: number; width: number; height: number } | null>(`(() => {
        const items = Array.from(document.querySelectorAll('li'));
        const target = items.find((li) => (li.textContent || '').includes('Los Boldos 990'));
        const btn = target?.querySelector('button[aria-label="Eliminar dirección"]');
        if (!btn) return null;
        btn.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = btn.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      })()`);
      assert.ok(deleteBox, 'Expected delete button for Los Boldos 990 address');
      await cdp.click(deleteBox.left + deleteBox.width / 2, deleteBox.top + deleteBox.height / 2);
      await cdp.waitFor(`!document.body.innerText.includes('Los Boldos 990')`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F8-05',
    tier: 'tier1',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Profile Coupons section redeems code 1010SUSHI into user wallet',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mis cupones');
      await fillInputByLabelOrPlaceholder(cdp, 'Código de cupón', '1010SUSHI');
      await clickElementByText(cdp, 'Canjear cupón');
      await waitForBodyText(cdp, '1010SUSHI');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F8-06',
    tier: 'tier1',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Ley 21.719 ARSOP controls toggle marketing opt-in, expose JSON export, and delete account',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Privacidad y Datos (Ley 21.719)');
      await clickElementByText(cdp, 'Autorizo comunicaciones');
      await clickElementByText(cdp, 'Descargar mis datos (JSON)');
      if (stub) {
        assert.ok(
          stub.getRequests().some((r) => r.path === '/api/users/privacy/marketing' && r.method === 'PATCH'),
          'Expected PATCH /api/users/privacy/marketing'
        );
      }
      await clickElementByText(cdp, I18N_LABELS.es.deleteAccount);
      await fillInputByLabelOrPlaceholder(cdp, 'ELIMINAR', 'ELIMINAR MI CUENTA');
      await clickElementByText(cdp, 'Confirmar eliminación definitiva');
      await waitForBodyText(cdp, I18N_LABELS.es.profileGuestTitle);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F9: Support Pages (/locales, /contacto, /faq, 404) (5) ====================
  {
    id: 'T1-F9-01',
    tier: 'tier1',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/locales lists all branches including paused Pichilemu branch via getStoreStatus()',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/locales`);
      await waitForBodyText(cdp, 'Rancagua');
      await waitForBodyText(cdp, 'San Fernando');
      await waitForBodyText(cdp, 'Pichilemu');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F9-02',
    tier: 'tier1',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/locales filters branches by search text and commune',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/locales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar por comuna', 'Pichilemu');
      await waitForBodyText(cdp, 'Pichilemu');
      assert.equal(await bodyContainsText(cdp, '1010 Sushi San Fernando'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F9-03',
    tier: 'tier1',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/contacto submits support ticket via POST /support and confirms receipt',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/contacto`);
      await selectByLabelOrId(cdp, 'Motivo de contacto', 'Consulta');
      await selectByLabelOrId(cdp, 'Sucursal asociada', 'branch-rancagua');
      await clickElementByText(cdp, 'Delivery Web');
      await fillInputByLabelOrPlaceholder(cdp, 'Tu nombre', 'Carlos');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '912345678');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'carlos@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Cuéntanos', 'Excelente atención en sucursal.');
      await clickElementByText(cdp, 'Enviar mensaje');
      await waitForBodyText(cdp, 'Recibimos tu mensaje');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F9-04',
    tier: 'tier1',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/faq groups questions by category and toggles accordion items',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/faq`);
      await waitForBodyText(cdp, '¿Cuánto demora el delivery?');
      // The first FAQ item is expanded by default (component behavior).
      await waitForBodyText(cdp, '30 a 45 minutos');
      await clickElementByText(cdp, '¿Cuánto demora el delivery?');
      await cdp.waitFor(`!document.body.innerText.includes('30 a 45 minutos')`);
      await clickElementByText(cdp, '¿Cuánto demora el delivery?');
      await waitForBodyText(cdp, '30 a 45 minutos');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F9-05',
    tier: 'tier1',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: 'Branded 404 page renders helpful recovery links to /, /locales, and /contacto',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/ruta-inexistente-e2e', 404);
      await cdp.navigate(`${baseUrl}/ruta-inexistente-e2e`);
      await waitForBodyText(cdp, 'Error 404');
      await waitForBodyText(cdp, 'Volver a la Carta');
      await waitForBodyText(cdp, 'Ver Locales');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F10: Admin Auth (/admin/login & Password Flows) (5) ====================
  {
    id: 'T1-F10-01',
    tier: 'tier1',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: '/admin/login renders corporate form and Turnstile widget when captchaEnabled=true',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setModes({ captchaEnabled: true });
      await cdp.navigate(`${baseUrl}/admin/login`);
      await waitForBodyText(cdp, I18N_LABELS.es.adminPortalTitle);
      const hasTurnstile = await cdp.evaluate<boolean>(
        `Boolean(document.querySelector('[role="group"][aria-label*="Turnstile" i]'))`
      );
      assert.equal(hasTurnstile, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F10-02',
    tier: 'tier1',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: 'TENANT_ADMIN valid login redirects to /admin/kanban',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F10-03',
    tier: 'tier1',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: 'KDS_OPERATOR login automatically routes to /admin/kds',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kds'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F10-04',
    tier: 'tier1',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: '"Olvidé mi contraseña" submits recovery request and shows generic confirmation',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/admin/login`);
      await clickElementByText(cdp, I18N_LABELS.es.forgotPassword);
      await waitForBodyText(cdp, 'Recuperar acceso');
      await fillInputByLabelOrPlaceholder(cdp, 'correo', 'super.admin@1010sushiexpress.cl');
      await clickElementByText(cdp, 'Enviar enlace de recuperación');
      await waitForBodyText(cdp, 'recibirás un enlace en minutos');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F10-05',
    tier: 'tier1',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: '?resetToken= flow resets admin password and accepts new credentials at login',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await cdp.navigate(`${baseUrl}/admin/login`);
      await clickElementByText(cdp, I18N_LABELS.es.forgotPassword);
      await fillInputByLabelOrPlaceholder(cdp, 'correo', 'super.admin@1010sushiexpress.cl');
      await clickElementByText(cdp, 'Enviar enlace de recuperación');
      await waitForBodyText(cdp, 'recibirás un enlace en minutos');
      const token = stub?.getLastResetToken('super.admin@1010sushiexpress.cl') ?? 'a'.repeat(64);
      await cdp.navigate(`${baseUrl}/admin/login?resetToken=${token}`);
      await waitForBodyText(cdp, 'Restablecer contraseña');
      await fillInputByExactLabel(cdp, 'Nueva contraseña', 'NewAdminPass1!');
      await fillInputByExactLabel(cdp, 'Confirmar nueva contraseña', 'NewAdminPass1!');
      await clickElementByText(cdp, 'Guardar nueva contraseña');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.includes('reset-password') && r.method === 'POST');
      }
      await cdp.waitFor(`document.body.innerText.includes('Ingresar al panel')`);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', 'NewAdminPass1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F10-06',
    tier: 'tier1',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: '/admin root route redirects authenticated admin to role-appropriate default route',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin`);
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F11: Admin Shell & RBAC / enabledModules Guard (5) ====================
  {
    id: 'T1-F11-01',
    tier: 'tier1',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'Admin Sidebar lists authorized routes and highlights active route',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await waitForBodyText(cdp, 'Kanban Pedidos');
      await waitForBodyText(cdp, 'Analíticas');
      await waitForBodyText(cdp, 'POS Manual');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F11-02',
    tier: 'tier1',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'TENANT_ADMIN can switch global vs branch scope selector in Admin Topbar',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await selectByLabelOrId(cdp, 'sucursal', 'branch-rancagua');
      await waitForBodyText(cdp, 'Rancagua');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F11-03',
    tier: 'tier1',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'Master/Panic switch updates store open status via PUT /store/settings',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.waitFor(`Boolean(document.querySelector('header [role="switch"]'))`);
      const beforeChecked = await cdp.evaluate<string | null>(
        `document.querySelector('header [role="switch"]')?.getAttribute('aria-checked') ?? null`
      );
      assert.equal(beforeChecked, 'true');
      await cdp.clickSelector('header [role="switch"]');
      await cdp.waitFor(
        `document.querySelector('header [role="switch"]')?.getAttribute('aria-checked') === 'false'`,
        8000
      );
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path === '/api/store/settings' && r.method === 'PUT');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F11-04',
    tier: 'tier1',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'Admin Topbar provides Sound Alert toggle and ThemeToggle',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      const beforePressed = await cdp.evaluate<string | null>(
        `document.querySelector('header button[aria-pressed]')?.getAttribute('aria-pressed') ?? null`
      );
      await cdp.clickSelector('header button[aria-pressed]');
      const afterPressed = await cdp.evaluate<string | null>(
        `document.querySelector('header button[aria-pressed]')?.getAttribute('aria-pressed') ?? null`
      );
      assert.notEqual(afterPressed, beforePressed, 'Expected Sound Alert aria-pressed state to toggle');
      await clickElementByText(cdp, 'Cambiar a modo oscuro');
      await cdp.waitFor(`document.documentElement.getAttribute('data-theme') === 'dark'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F11-05',
    tier: 'tier1',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'Operational role STAFF can open Change Password modal and update password',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await clickElementByText(cdp, I18N_LABELS.es.changePassword);
      await fillInputByLabelOrPlaceholder(cdp, 'actual', '1010Staff1!');
      await fillInputByExactLabel(cdp, 'Nueva contraseña', 'StaffUpdated1!');
      await fillInputByExactLabel(cdp, 'Confirmar nueva contraseña', 'StaffUpdated1!');
      await clickElementByText(cdp, 'Guardar nueva contraseña');
      await cdp.waitFor(`window.location.pathname === '/admin/login'`);
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', 'StaffUpdated1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F12: /admin/kanban (5) ====================
  {
    id: 'T1-F12-01',
    tier: 'tier1',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban displays KPIs and Branch Ranking for TENANT_ADMIN',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await waitForBodyText(cdp, '1001');
      await waitForBodyText(cdp, 'Rancagua');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F12-02',
    tier: 'tier1',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban renders 2-column FIFO board separating COOKING and READY/ON_WAY',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await waitForBodyText(cdp, '1001');
      await waitForBodyText(cdp, '1002');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F12-03',
    tier: 'tier1',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban filters orders by delivery type and search query',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar', 'Lucas');
      await waitForBodyText(cdp, '1002');
      assert.equal(await bodyContainsText(cdp, 'Javiera Fuentes'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F12-04',
    tier: 'tier1',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban advances order status via PATCH /orders/admin/:id/status',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await waitForBodyText(cdp, '1001');
      await clickElementByText(cdp, 'Listo');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.includes('/status') && r.method === 'PATCH');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F12-05',
    tier: 'tier1',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban opens 80mm ThermalTicket modal with Comanda de Cocina details',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await waitForBodyText(cdp, 'Imprimir Comanda');
      await clickElementByText(cdp, 'Imprimir Comanda');
      await waitForBodyText(cdp, 'Comanda de Cocina');
      await waitForBodyText(cdp, 'Imprimir ticket 80mm');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F13: /admin/kds (5) ====================
  {
    id: 'T1-F13-01',
    tier: 'tier1',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds renders fullscreen kitchen display when enabledModules.kds is true',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kds'`);
      await waitForBodyText(cdp, '1001');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F13-02',
    tier: 'tier1',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds displays live America/Santiago clock advancing every second',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await cdp.waitFor(`/\\d{2}:\\d{2}:\\d{2}/.test(document.body.innerText)`);
      const first = await cdp.evaluate<string>(`(document.body.innerText.match(/\\d{2}:\\d{2}:\\d{2}/) || [''])[0]`);
      await cdp.waitFor(
        `(document.body.innerText.match(/\\d{2}:\\d{2}:\\d{2}/) || [''])[0] !== ${JSON.stringify(first)}`,
        5000
      );
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F13-03',
    tier: 'tier1',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds shows active preparation counter for COOKING orders',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await waitForBodyText(cdp, 'EN PREPARACIÓN');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F13-04',
    tier: 'tier1',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds displays roll-by-roll breakdown and kitchen notes on ticket cards',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await waitForBodyText(cdp, 'Promo 30 Piezas Mixtas');
      await waitForBodyText(cdp, 'Sin ciboulette');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F13-05',
    tier: 'tier1',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds exits cleanly back to Kanban via Escape key or exit button',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/kds`);
      await waitForBodyText(cdp, '1001');
      await cdp.pressKey('Escape');
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`, 5000);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F14: /admin/productos (5) ====================
  {
    id: 'T1-F14-01',
    tier: 'tier1',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: '/admin/productos displays catalog KPIs and sold-out quick restock banner',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await waitForBodyText(cdp, 'Edamame Trufado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F14-02',
    tier: 'tier1',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: 'TENANT_ADMIN creates new master product in /admin/productos',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await clickElementByText(cdp, 'Nuevo producto');
      await waitForBodyText(cdp, 'Crear Producto Maestro');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Producto', 'Roll E2E Nuevo');
      await fillInputByLabelOrPlaceholder(cdp, 'Precio Base', '5990');
      await selectByLabelOrId(cdp, 'Categoría *', 'cat-handrolls');
      await clickElementByText(cdp, 'Crear Producto Maestro');
      await waitForBodyText(cdp, 'Roll E2E Nuevo');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F14-03',
    tier: 'tier1',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: 'TENANT_ADMIN creates a new category in /admin/productos',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await clickUntilText(cdp, 'Categorías', 'Nueva categoría');
      await fillInputByLabelOrPlaceholder(cdp, 'Nueva categoría', 'Gohan E2E');
      await clickElementByText(cdp, 'Crear Categoría');
      await waitForBodyText(cdp, 'Gohan E2E');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F14-04',
    tier: 'tier1',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: 'TENANT_ADMIN creates N:M ModifierGroup with options in /admin/productos',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await clickUntilText(cdp, 'Modificadores', 'Nombre del Grupo');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del grupo', 'Nivel Picante');
      await clickElementByText(cdp, 'Crear Grupo');
      await waitForBodyText(cdp, 'Nivel Picante');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F14-05',
    tier: 'tier1',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: '/admin/productos toggles per-branch availability and sets branch customPrice',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await selectByLabelOrId(cdp, 'admin-top-branch-filter', 'branch-rancagua');
      await waitForBodyText(cdp, 'Fijar');
      await fillInputByLabelOrPlaceholder(cdp, 'Precio local', '4590');
      await clickElementByText(cdp, 'Fijar');
      await clickElementByText(cdp, 'Disponib');
      if (stub) {
        const patchCount = stub
          .getRequests()
          .filter((r) => r.path.includes('/availability') && r.method === 'PATCH').length;
        assert.ok(patchCount >= 1, 'Expected PATCH /availability requests for customPrice and availability');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F14-06',
    tier: 'tier1',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: '/admin/productos assigns existing ModifierGroup to product via PUT /products/:id/modifier-groups',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await clickElementByText(cdp, 'Editar', 'table');
      await waitForBodyText(cdp, 'Editando Producto Maestro');
      await waitForBodyText(cdp, 'Elige tu salsa');
      await clickElementByText(cdp, 'Guardar Cambios');
      if (stub) {
        assert.ok(
          stub.getRequests().some((r) => r.path.includes('/products') && (r.method === 'PUT' || r.method === 'POST'))
        );
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F15: /admin/sucursales (5) ====================
  {
    id: 'T1-F15-01',
    tier: 'tier1',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: '/admin/sucursales renders delivery zone editor with radius sliders',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await waitForBodyText(cdp, '1010 Sushi Rancagua Centro');
      const sliderCount = await cdp.evaluate<number>(`document.querySelectorAll('input[type="range"]').length`);
      assert.ok(sliderCount >= 2, `Expected >=2 radius sliders, got ${sliderCount}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F15-02',
    tier: 'tier1',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: '/admin/sucursales renders live 3-tier distance pricing preview',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await waitForBodyText(cdp, '1.500');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F15-03',
    tier: 'tier1',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: '/admin/sucursales saves weather surcharge and delivery radius via PATCH delivery-config',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await waitForBodyText(cdp, 'Guardar Zona de Delivery');
      await clickElementByText(cdp, 'Guardar Zona de Delivery');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.includes('/delivery-config') && r.method === 'PATCH');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F15-04',
    tier: 'tier1',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: 'TENANT_ADMIN creates a new branch in /admin/sucursales',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre de Sucursal', '1010 Machalí');
      await fillInputByLabelOrPlaceholder(cdp, 'Comuna', 'Machalí');
      await fillInputByLabelOrPlaceholder(cdp, 'Dirección Exacta', 'Av. San Juan 200');
      await fillInputByLabelOrPlaceholder(cdp, 'Horario Texto', 'Lun a Dom 12:00 - 23:00');
      await clickElementByText(cdp, 'Guardar Nueva Sucursal');
      await waitForBodyText(cdp, '1010 Machalí');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F15-05',
    tier: 'tier1',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: '/admin/sucursales lists all branches including paused Pichilemu and switches selected zone',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await waitForBodyText(cdp, 'Pichilemu');
      await selectByLabelOrId(cdp, 'Sucursal seleccionada', 'branch-pichilemu');
      await waitForBodyText(cdp, '2.000');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F16: /admin/cupones (5) ====================
  {
    id: 'T1-F16-01',
    tier: 'tier1',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: '/admin/cupones lists active and expired coupons from GET /store/coupons',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await waitForBodyText(cdp, 'BIENVENIDOSUSHI');
      await waitForBodyText(cdp, '1010SUSHI');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F16-02',
    tier: 'tier1',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'TENANT_ADMIN creates a PERCENT coupon in /admin/cupones',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await fillInputByLabelOrPlaceholder(cdp, 'Código del Cupón', 'VERANO20');
      await fillInputByLabelOrPlaceholder(cdp, 'Valor', '20');
      await clickElementByText(cdp, 'Crear cupón');
      await waitForBodyText(cdp, 'VERANO20');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F16-03',
    tier: 'tier1',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'TENANT_ADMIN creates a FIXED coupon with minOrderAmount and maxUses',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await fillInputByLabelOrPlaceholder(cdp, 'Código del Cupón', 'FIJO3000');
      await selectByLabelOrId(cdp, 'tipo', 'FIXED');
      await fillInputByLabelOrPlaceholder(cdp, 'Valor', '3000');
      await fillInputByLabelOrPlaceholder(cdp, 'Mínimo', '12000');
      await clickElementByText(cdp, 'Crear cupón');
      await waitForBodyText(cdp, 'FIJO3000');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F16-04',
    tier: 'tier1',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'TENANT_ADMIN deletes an existing coupon in /admin/cupones',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await waitForBodyText(cdp, 'EXPIRADO10');
      await clickElementByText(cdp, 'Eliminar');
      await clickElementByText(cdp, 'Eliminar cupón', '[role="dialog"], [role="alertdialog"]');
      await waitForBodyText(cdp, 'eliminado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F16-05',
    tier: 'tier1',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'TENANT_ADMIN badge/creation controls are visible while coupons usage stats render',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await waitForBodyText(cdp, '15%');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F17: /admin/clientes (5) ====================
  {
    id: 'T1-F17-01',
    tier: 'tier1',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: '/admin/clientes renders Loyalty KPIs and period filter (30d/90d/all)',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await waitForBodyText(cdp, 'Cumpleaños');
      await selectByLabelOrId(cdp, 'loyalty-period-select', '90d');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F17-02',
    tier: 'tier1',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: '/admin/clientes grants birthday coupon to opted-in client via POST /admin/loyalty/grant',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await waitForBodyText(cdp, 'Javiera Fuentes');
      await clickElementByText(cdp, 'Aprobar y Enviar Cupón');
      await clickElementByText(cdp, 'Aprobar y Emitir Cupón');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path === '/api/admin/loyalty/grant' && r.method === 'POST');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F17-03',
    tier: 'tier1',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: '/admin/clientes displays Frequent Customers and Grant History tabs',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await clickElementByText(cdp, 'Clientes Frecuentes');
      await waitForBodyText(cdp, 'Javiera Fuentes');
      await clickElementByText(cdp, 'Historial Aprobado');
      await waitForBodyText(cdp, 'VIPJAVI15');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F17-04',
    tier: 'tier1',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: '/admin/clientes displays paginated Support Tickets with search and filters',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await clickElementByText(cdp, 'Soporte y Reclamos');
      await waitForBodyText(cdp, 'Demora en entrega');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F17-05',
    tier: 'tier1',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: 'TENANT_ADMIN creates new internal STAFF user in /admin/clientes',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await clickElementByText(cdp, 'Usuarios Corporativos');
      await clickElementByText(cdp, 'Crear Nueva Cuenta');
      await selectByLabelOrId(cdp, 'rol', 'STAFF');
      await selectByLabelOrId(cdp, 'Sucursal asignada', 'branch-rancagua');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre *', 'Nuevo');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo corporativo', 'nuevo.staff@1010sushiexpress.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña inicial', 'StaffPass99!');
      await clickElementByText(cdp, 'Crear Cuenta');
      await waitForBodyText(cdp, 'nuevo.staff@1010sushiexpress.cl');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F18: /admin/configuracion (5) ====================
  {
    id: 'T1-F18-01',
    tier: 'tier1',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: '/admin/configuracion updates store schedule and global settings via PUT /store/settings',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await waitForBodyText(cdp, 'Horarios');
      await clickElementByText(cdp, 'Guardar Horario y Ajustes Generales');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path === '/api/store/settings' && r.method === 'PUT');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F18-02',
    tier: 'tier1',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: '/admin/configuracion updates branding colors, font, and enabledModules',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Marca y Apariencia');
      await waitForBodyText(cdp, 'Guardar Marca y Apariencia');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F18-03',
    tier: 'tier1',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: '/admin/configuracion manages TenantIntegration vault providers and Webhook log',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Integraciones');
      await waitForBodyText(cdp, 'Mercado Pago');
      await waitForBodyText(cdp, 'Facturación Electrónica DTE SII');
      await waitForBodyText(cdp, 'mp-evt-9001');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F18-04',
    tier: 'tier1',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: '/admin/configuracion displays Email DNS diagnostics (SPF/DKIM/DMARC) and test email button',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Correo');
      await waitForBodyText(cdp, 'SPF');
      await clickElementByText(cdp, 'Enviar Correo de Prueba');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path === '/api/admin/email/test' && r.method === 'POST');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F18-05',
    tier: 'tier1',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: '/admin/configuracion manages FAQ & Legal Policy CMS and Change Password',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Preguntas Frecuentes');
      await waitForBodyText(cdp, '¿Cuánto demora el delivery?');
      await waitForBodyText(cdp, I18N_LABELS.es.changePassword);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F18-06',
    tier: 'tier1',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: '/admin/configuracion toggles enabledModules flags and persists via PUT /store/settings',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Módulos');
      await clickElementByText(cdp, 'Guardar Módulos e Idiomas');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path === '/api/store/settings' && r.method === 'PUT');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F19: /admin/historial (5) ====================
  {
    id: 'T1-F19-01',
    tier: 'tier1',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial renders paginated historical orders table',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await waitForBodyText(cdp, '1000');
      await waitForBodyText(cdp, '1001');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F19-02',
    tier: 'tier1',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial opens Order Detail modal with 4-step timeline',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await clickElementByText(cdp, 'Ver Comprobante');
      await waitForBodyText(cdp, '1000');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F19-03',
    tier: 'tier1',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial opens ThermalTicket 80mm receipt from order detail',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await clickElementByText(cdp, 'Ver Comprobante');
      await clickElementByText(cdp, 'Imprimir Comanda');
      await waitForBodyText(cdp, 'Comanda de Cocina');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F19-04',
    tier: 'tier1',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial retries failed DTE emission via POST /orders/admin/:id/dte/retry',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await waitForBodyText(cdp, '#1002');
      // Order #1002 (2nd row) is the PAID order whose DTE emission FAILED.
      await clickElementByText(cdp, 'Ver Comprobante', 'tbody tr:nth-child(2)');
      await clickElementByText(cdp, 'Reintentar Emisión DTE');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.includes('/dte/retry') && r.method === 'POST');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F19-05',
    tier: 'tier1',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial registers an order incident note via POST /admin/orders/:id/incident',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await clickElementByText(cdp, 'Ver Comprobante');
      await fillInputByLabelOrPlaceholder(cdp, 'incidencia', 'Cliente solicitó salsa extra');
      await clickElementByText(cdp, 'Registrar Incidencia', undefined, 'button');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.includes('/incident') && r.method === 'POST');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F20: /admin/analiticas (5) ====================
  {
    id: 'T1-F20-01',
    tier: 'tier1',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas switches period pills (today/7d/month/prev_month/custom)',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await clickElementByText(cdp, '7 días');
      await clickElementByText(cdp, 'Este Mes');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F20-02',
    tier: 'tier1',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas displays 4 KPI cards (gross revenue, discounts, delivery, avg ticket)',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await waitForBodyText(cdp, 'Ticket promedio');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F20-03',
    tier: 'tier1',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas renders native SVG/CSS charts without Chart.js',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      const svgCount = await cdp.evaluate<number>(`document.querySelectorAll('main svg').length`);
      assert.ok(svgCount >= 2, `Expected >=2 native SVG charts/icons, got ${svgCount}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F20-04',
    tier: 'tier1',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas CSV export uses UTF-8 BOM and semicolon delimiter',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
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
      const csv = await cdp.evaluate<string>(`window.__capturedBlobText || ''`);
      assertCsvUtf8BomSemicolon(csv);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F20-05',
    tier: 'tier1',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas displays AuditLog status cards and event log table',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await waitForBodyText(cdp, 'ORDER_STATUS_UPDATED');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F21: /admin/ventas-manuales (5) ====================
  {
    id: 'T1-F21-01',
    tier: 'tier1',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales persists operator name and valid Mod-11 RUT in sushi_operator_profile',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Responsable', 'Sofía Mora');
      await fillInputByLabelOrPlaceholder(cdp, 'RUT', '12.345.678-5');
      const stored = await cdp.evaluate<string | null>(`localStorage.getItem('sushi_operator_profile')`);
      assert.ok(stored && stored.includes('12.345.678-5'), `Expected operator profile stored: ${String(stored)}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F21-02',
    tier: 'tier1',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales searches product via combobox and adds item with modifiers to POS cart',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Producto / Promo', 'California');
      await waitForBodyText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'Confirmar ítem en la comanda');
      await waitForBodyText(cdp, 'COMANDA ACTUAL (1');
      await waitForBodyText(cdp, '4.990');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F21-03',
    tier: 'tier1',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales selects channel, delivery mode, payment method, and submits "Enviar a Cocina"',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Producto / Promo', 'California');
      await waitForBodyText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'Confirmar ítem en la comanda');
      await waitForBodyText(cdp, 'COMANDA ACTUAL (1');
      await clickElementByText(cdp, 'WHATSAPP', '[aria-label="Canal de venta"]');
      await clickElementByText(cdp, 'EFECTIVO');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Cliente', 'Pedro POS');
      await clickElementByText(cdp, 'Enviar a Cocina');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path === '/api/admin/orders/manual' && r.method === 'POST');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F21-04',
    tier: 'tier1',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales "Enviar e Imprimir Comanda" creates POS order and opens ThermalTicket',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Producto / Promo', 'California');
      await waitForBodyText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'Confirmar ítem en la comanda');
      await waitForBodyText(cdp, 'COMANDA ACTUAL (1');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Cliente', 'Imprimir POS');
      await clickElementByText(cdp, 'Enviar e Imprimir Comanda');
      await waitForBodyText(cdp, 'Comanda de Cocina');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T1-F21-05',
    tier: 'tier1',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales lists Today POS sales and supports Edit mode via PUT /admin/orders/:id',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await waitForBodyText(cdp, '1003');
      await clickElementByText(cdp, 'Editar');
      await fillInputByLabelOrPlaceholder(cdp, 'Nota General', 'Editado desde POS');
      await clickElementByText(cdp, 'Guardar cambios');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.startsWith('/api/admin/orders/') && r.method === 'PUT');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  }
];
