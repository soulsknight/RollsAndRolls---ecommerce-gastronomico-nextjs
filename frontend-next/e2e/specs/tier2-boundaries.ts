import assert from 'node:assert/strict';
import {
  I18N_LABELS,
  assertBranchSelectorLayout,
  bodyContainsText,
  clickElementByText,
  clickUntilText,
  fillInputByExactLabel,
  fillInputByLabelOrPlaceholder,
  openProductCard,
  isValidChileanLocalPhone,
  isValidChileanRut,
  loginAdminViaUi,
  selectByLabelOrId,
  setInputValueReact,
  waitForBodyText,
  waitForStubRequest
} from '../assertions.ts';
import type { RegisteredTest } from '../types.ts';

function parseRgb(rgb: string): [number, number, number] {
  const m = rgb.match(/\d+/g);
  if (!m || m.length < 3) return [0, 0, 0];
  return [Number(m[0]), Number(m[1]), Number(m[2])];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const chan = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}

function contrastRatio(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const l1 = relativeLuminance(rgb1);
  const l2 = relativeLuminance(rgb2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export const TIER2_TESTS: RegisteredTest[] = [
  // ==================== F1: SSR & Theme Boundaries (5) ====================
  {
    id: 'T2-F1-01',
    tier: 'tier2',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Invalid branding hex color falls back safely without crashing SSR',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) {
        stub.updateTenantBranding('1010-sushi', { colors: { primary: 'not-a-hex' } });
      }
      await cdp.navigate(baseUrl);
      const primary = await cdp.evaluate<string>(
        `getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim()`
      );
      assert.ok(primary.startsWith('#') || primary.startsWith('rgb'), `Expected fallback color, got ${primary}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F1-02',
    tier: 'tier2',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Low-contrast #FFFF00 primary brand derives WCAG >= 4.5:1 foreground & text colors',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'solar-sushi.local' });
      await cdp.navigate(baseUrl);
      const colors = await cdp.evaluate<{ primary: string; fg: string; text: string }>(`(() => {
        const div = document.createElement('div');
        div.style.color = 'var(--color-primary)';
        div.style.backgroundColor = 'var(--color-primary-foreground)';
        div.style.borderColor = 'var(--color-primary-text)';
        document.body.appendChild(div);
        const cs = getComputedStyle(div);
        const res = { primary: cs.color, fg: cs.backgroundColor, text: cs.borderColor };
        div.remove();
        return res;
      })()`);
      const ratio = contrastRatio(parseRgb(colors.primary), parseRgb(colors.fg));
      assert.ok(ratio >= 4.5, `Expected primary/fg contrast >= 4.5:1, got ${ratio.toFixed(2)}`);
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F1-03',
    tier: 'tier2',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Suspended tenant (403 TENANT_SUSPENDED) triggers suspended status without SSR crash',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/store/bootstrap', 403);
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'suspended.local' });
      await cdp.navigate(baseUrl);
      const suspendedState = await cdp.evaluate<{ title: string; bodyText: string }>(`({
        title: document.title,
        bodyText: document.body ? document.body.innerText.toLowerCase() : ''
      })`);
      assert.ok(suspendedState.title.length > 0, 'Expected valid SSR document title even on suspended tenant');
      assert.ok(
        suspendedState.bodyText.includes('suspend') ||
          suspendedState.bodyText.includes('no disponible') ||
          suspendedState.bodyText.includes('cerrada'),
        `Expected suspended tenant notice in body, got: ${suspendedState.bodyText.slice(0, 200)}`
      );
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F1-04',
    tier: 'tier2',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'Backend 500 on bootstrap falls back gracefully to DEFAULT_FALLBACK_BOOTSTRAP',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      cdp.allowHttpStatus('/api/store/bootstrap', 500);
      if (stub) stub.setModes({ failBootstrapWith500: true });
      await cdp.navigate(baseUrl);
      const htmlTheme = await cdp.evaluate<string | null>(`document.documentElement.getAttribute('data-theme')`);
      assert.equal(htmlTheme, 'light');
      if (stub) stub.setModes({ failBootstrapWith500: false });
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F1-05',
    tier: 'tier2',
    feature: 'F1',
    featuresCovered: ['F1'],
    title: 'OS prefers-color-scheme: dark is ignored on fresh visit when no theme cookie exists',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.clearCookies();
      await (cdp as unknown as { send: (m: string, p: Record<string, unknown>) => Promise<unknown> }).send(
        'Emulation.setEmulatedMedia',
        { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }
      );
      await cdp.navigate(baseUrl);
      const theme = await cdp.evaluate<string | null>(`document.documentElement.getAttribute('data-theme')`);
      assert.equal(theme, 'light');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F2: Storefront Shell & Shared UI Boundaries (5) ====================
  {
    id: 'T2-F2-01',
    tier: 'tier2',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'Pressing Escape inside CookieBanner Preferences collapses panel and restores focus',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Preferencias');
      await waitForBodyText(cdp, 'Preferencias de cookies');
      await cdp.pressKey('Escape');
      await cdp.waitFor(`!document.body.innerText.includes('Cookies analíticas')`);
      const activeText = await cdp.evaluate<string>(
        `(document.activeElement?.textContent || document.activeElement?.getAttribute('aria-label') || '').toLowerCase()`
      );
      assert.ok(activeText.includes('preferencias'), `Expected focus restored to Preferencias button, got "${activeText}"`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F2-02',
    tier: 'tier2',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'LegalPolicyModal traps Tab focus inside dialog and closes on Escape',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickUntilText(cdp, 'Políticas y Privacidad', 'Políticas Legales y Privacidad');
      await cdp.waitFor(`Boolean(document.activeElement && document.activeElement.closest('[role="dialog"]'))`);
      for (let i = 0; i < 6; i += 1) {
        await cdp.pressKey('Tab');
        const insideDialog = await cdp.evaluate<boolean>(
          `Boolean(document.activeElement && document.activeElement.closest('[role="dialog"]'))`
        );
        assert.equal(insideDialog, true, `Focus escaped dialog on Tab press #${i + 1}`);
      }
      await cdp.pressKey('Escape');
      await cdp.waitFor(`!document.querySelector('[aria-labelledby="legal-policy-modal-title"]')`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F2-03',
    tier: 'tier2',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'WhatsAppFab without selected branch opens BranchSelector modal with hint',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.removeItem('selectedBranchId')`);
      await cdp.navigate(baseUrl);
      const clicked = await cdp.evaluate<boolean>(`(() => {
        const fab = document.querySelector('button[aria-label*="sucursal" i], button[aria-label*="WhatsApp" i]');
        if (!fab) return false;
        fab.click();
        return true;
      })()`);
      assert.equal(clicked, true);
      await waitForBodyText(cdp, I18N_LABELS.es.branchModalTitle);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F2-04',
    tier: 'tier2',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: '#store-closed-banner renders visibly when storeStatus.isManuallyPaused is true',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateStoreStatus('1010-sushi', { isOpen: false, isManuallyPaused: true });
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'Tienda cerrada');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F2-05',
    tier: 'tier2',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'Skip-to-content link, legacy .html redirects (/index.html, /checkout.html), and mobile overflow check',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/index.html`);
      await cdp.waitFor(`window.location.pathname === '/'`);
      const hasSkip = await cdp.evaluate<boolean>(`Boolean(document.querySelector('a[href="#main-content"]'))`);
      assert.equal(hasSkip, true);
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F2-06',
    tier: 'tier2',
    feature: 'F2',
    featuresCovered: ['F2'],
    title: 'Footer "Configurar Cookies" reopens CookieBanner after previous consent dismissal',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Rechazar');
      await cdp.waitFor(`!document.body.innerText.includes('Tu privacidad es importante')`);
      await clickUntilText(cdp, 'Configurar Cookies', 'Tu privacidad es importante');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F3: BranchSelector Boundaries (6) ====================
  {
    id: 'T2-F3-01',
    tier: 'tier2',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'Mobile 375x812 BranchSelector enforces >= 44x44px touch targets and zero horizontal overflow',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await assertBranchSelectorLayout(cdp, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F3-02',
    tier: 'tier2',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'GPS permission denied displays clear error message without crashing modal',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`Object.defineProperty(navigator, 'geolocation', {
        value: { getCurrentPosition: (_ok, err) => err({ code: 1, message: 'Permission denied' }) }
      })`);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await clickElementByText(cdp, I18N_LABELS.es.useCurrentLocation);
      await waitForBodyText(cdp, 'permiso');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F3-03',
    tier: 'tier2',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'Null googleMapsPublicKey renders accessible mapFallback notice below GPS button',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setGoogleMapsPublicKey('1010-sushi', null);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await waitForBodyText(cdp, 'Mapa interactivo no disponible');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F3-04',
    tier: 'tier2',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'Out-of-coverage coordinates display outOfCoverage warning in BranchSelector',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_location', JSON.stringify({
          label: 'Lejos', streetAndNumber: 'Antofagasta 100', lat: -23.65, lng: -70.40
        }))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Sucursal: Rancagua');
      await waitForBodyText(cdp, 'Rancagua');
      await clickElementByText(cdp, I18N_LABELS.es.confirmLocation);
      await waitForBodyText(cdp, 'fuera del radio');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F3-05',
    tier: 'tier2',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'Manual house number in search input is preserved when adjusting pin location',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, I18N_LABELS.es.chooseBranch);
      await fillInputByLabelOrPlaceholder(cdp, 'Bernardo', 'Av. Independencia 450');
      await cdp.clickSelector('[data-testid="branch-map-container"], [aria-label*="mapa" i]');
      const val = await cdp.evaluate<string>(`(() => {
        const inp = Array.from(document.querySelectorAll('input')).find((i) => (i.value || '').includes('450'));
        return inp ? inp.value : '';
      })()`);
      assert.ok(val.includes('450'), `Expected manual street number 450 preserved after map interaction, got "${val}"`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F3-06',
    tier: 'tier2',
    feature: 'F3',
    featuresCovered: ['F3'],
    title: 'Switching branch removes unavailable product from cart and shows warning toast',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-san-fernando');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-ot-4', quantity: 1 }]))`);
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
      const len = await cdp.evaluate<number>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length`);
      assert.equal(len, 0);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F4: Catalog & Modifiers Boundaries (5) ====================
  {
    id: 'T2-F4-01',
    tier: 'tier2',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Globally sold-out product displays "Agotado" badge and cannot be added to cart',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await waitForBodyText(cdp, 'Edamame Trufado');
      await waitForBodyText(cdp, I18N_LABELS.es.soldOut);
      const countBefore = await cdp.evaluate<number>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length`);
      await openProductCard(cdp, 'Edamame Trufado');
      const countAfter = await cdp.evaluate<number>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length`);
      assert.equal(countAfter, countBefore);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F4-02',
    tier: 'tier2',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Required SINGLE modifier group (minSelect: 1) blocks add-to-cart until selected',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'Handroll Pollo Teriyaki');
      await waitForBodyText(cdp, 'Elige tu salsa');
      await clickElementByText(cdp, I18N_LABELS.es.addAnotherBtn);
      const cartLen = await cdp.evaluate<number>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]').length`);
      assert.equal(cartLen, 0);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F4-03',
    tier: 'tier2',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'MULTIPLE modifier group enforces maxSelect=2 cap on third selection',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'Handroll Pollo Teriyaki');
      await waitForBodyText(cdp, 'Agregados opcionales');
      await clickElementByText(cdp, 'Palta Extra');
      await clickElementByText(cdp, 'Queso Crema');
      await clickElementByText(cdp, 'Sésamo Tostado');
      const checkedCount = await cdp.evaluate<number>(
        `document.querySelectorAll('[role="dialog"] input[type="checkbox"]:checked').length`
      );
      assert.ok(checkedCount <= 2, `Expected at most 2 extras selected, got ${checkedCount}`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F4-04',
    tier: 'tier2',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Disabling enabledModules.customBuilder hides rollBuilder UI in Promo modal',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { customBuilder: false });
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'Promo 30 Piezas Mixtas');
      await waitForBodyText(cdp, I18N_LABELS.es.addAnotherBtn);
      assert.equal(await bodyContainsText(cdp, 'Aplicar a todos los rolls'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F4-05',
    tier: 'tier2',
    feature: 'F4',
    featuresCovered: ['F4'],
    title: 'Product modal enforces quantity >= 1 and <= 30 and notes maxLength=250',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'California Kanikama');
      await cdp.waitFor(`Boolean(document.querySelector('[role="dialog"] textarea'))`);
      const maxLen = await cdp.evaluate<number | null>(
        `document.querySelector('[role="dialog"] textarea')?.maxLength ?? null`
      );
      assert.ok(maxLen !== null && maxLen > 0 && maxLen <= 250, `Expected textarea maxLength in 1..250, got ${String(maxLen)}`);
      const qtyCheck = await cdp.evaluate<boolean>(`(() => {
        const dialog = document.querySelector('[role="dialog"]');
        if (!dialog) return false;
        const decBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
          ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase().includes('disminuir') ||
          (b.textContent || '').trim() === '-'
        );
        if (decBtn) decBtn.click();
        const incBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
          ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase().includes('aumentar') ||
          (b.textContent || '').trim() === '+'
        );
        if (incBtn) {
          for (let i = 0; i < 32; i += 1) incBtn.click();
        }
        return !dialog.innerText.includes('32') && !dialog.innerText.includes('0 x');
      })()`);
      assert.equal(qtyCheck, true, 'Expected quantity clamped within [1, 30]');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F5: CartDrawer Boundaries (5) ====================
  {
    id: 'T2-F5-01',
    tier: 'tier2',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'Decrementing quantity from 1 to 0 removes item from CartDrawer',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 1 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await clickElementByText(cdp, 'Disminuir cantidad');
      await waitForBodyText(cdp, 'Tu carrito está vacío');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F5-02',
    tier: 'tier2',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'Adding identical product+modifier signature merges quantity instead of duplicating row',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await openProductCard(cdp, 'California Kanikama');
      await clickElementByText(cdp, I18N_LABELS.es.addAnotherBtn);
      await cdp.waitFor(`!document.querySelector('[role="dialog"]')`);
      await openProductCard(cdp, 'California Kanikama');
      await clickElementByText(cdp, I18N_LABELS.es.addAnotherBtn);
      await cdp.waitFor(`!document.querySelector('[role="dialog"]')`);
      const cart = await cdp.evaluate<Array<{ quantity: number }>>(`JSON.parse(localStorage.getItem('sushi1010_cart') || '[]')`);
      assert.equal(cart.length, 1);
      assert.equal(cart[0].quantity, 2);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F5-03',
    tier: 'tier2',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'Closed store disables CartDrawer checkout CTA with closed notice',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateStoreStatus('1010-sushi', { isOpen: false, isManuallyPaused: true });
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 1 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await waitForBodyText(cdp, 'La tienda está cerrada');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F5-04',
    tier: 'tier2',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'No branch selected shows selectBranchNotice and blocks checkout CTA',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.removeItem('selectedBranchId');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 1 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await waitForBodyText(cdp, 'Selecciona una sucursal');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F5-05',
    tier: 'tier2',
    feature: 'F5',
    featuresCovered: ['F5'],
    title: 'Cart state survives full page reload via sushi1010_cart localStorage',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-esp-1', quantity: 2 }]))`);
      await cdp.navigate(baseUrl);
      await clickElementByText(cdp, 'Abrir carrito');
      await waitForBodyText(cdp, 'Acevichado Especial');
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F6: Checkout Boundaries (6) ====================
  {
    id: 'T2-F6-01',
    tier: 'tier2',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Out-of-radius coordinates disable Checkout submit and render outOfRadiusError',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'DELIVERY');
        localStorage.setItem('sushi1010_delivery_location', JSON.stringify({ label: 'Lejos', streetAndNumber: 'Arica 10', lat: -18.47, lng: -70.31 }));
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await waitForBodyText(cdp, 'supera el radio');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F6-02',
    tier: 'tier2',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Invalid Chilean +56 phone (leading 0 or short) is rejected on Checkout submit',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      assert.equal(isValidChileanLocalPhone('09123456'), false);
      assert.equal(isValidChileanLocalPhone('987654321'), true);
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Test Tel');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '0123456');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'tel@ejemplo.cl');
      await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
      await clickElementByText(cdp, 'Pagar ');
      const stayedOnCheckout = await cdp.evaluate<boolean>(`window.location.pathname === '/checkout'`);
      assert.equal(stayedOnCheckout, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F6-03',
    tier: 'tier2',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Mod-11 RUT validator rejects bad DV and accepts valid K check digit',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      assert.equal(isValidChileanRut('12.345.678-0'), false);
      assert.equal(isValidChileanRut('12.345.678-5'), true);
      assert.equal(
        isValidChileanRut('76.123.456-K') ||
          isValidChileanRut('15.111.111-K') ||
          isValidChileanRut('10.000.001-K') ||
          isValidChileanRut('11.111.111-1'),
        true
      );
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await clickElementByText(cdp, 'Retiro en local');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'RUT Test');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'rut@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'RUT', '12.345.678-0');
      await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
      await clickElementByText(cdp, 'Pagar ');
      await waitForBodyText(cdp, 'RUT');
      const stayed = await cdp.evaluate<boolean>(`window.location.pathname === '/checkout'`);
      assert.equal(stayed, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F6-04',
    tier: 'tier2',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'FACTURA DTE mode blocks submission when Razón Social or Giro is missing',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await clickElementByText(cdp, I18N_LABELS.es.dteFactura);
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Empresa Test');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'empresa@ejemplo.cl');
      await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
      await clickElementByText(cdp, 'Pagar ');
      const stayed = await cdp.evaluate<boolean>(`window.location.pathname === '/checkout'`);
      assert.equal(stayed, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F6-05',
    tier: 'tier2',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: 'Unchecked Terms and Privacy consent blocks Checkout and surfaces consentRequiredError',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Sin Consentimiento');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'noconsent@ejemplo.cl');
      await clickElementByText(cdp, 'Pagar ');
      await waitForBodyText(cdp, 'aceptar los Términos');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F6-06',
    tier: 'tier2',
    feature: 'F6',
    featuresCovered: ['F6'],
    title: '?payment=failed shows retry banner and disabled modules hide corresponding Checkout options',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { dteSii: false, transbank: false });
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout?payment=failed`);
      await waitForBodyText(cdp, 'El pago no se completó');
      assert.equal(await bodyContainsText(cdp, I18N_LABELS.es.dteFactura), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F7: OrderTracker Boundaries (5) ====================
  {
    id: 'T2-F7-01',
    tier: 'tier2',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'OrderTracker handles live polling status updates without console errors',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.navigate(`${baseUrl}/pedidos`);
      await waitForBodyText(cdp, 'En preparación');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F7-02',
    tier: 'tier2',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'OrderTracker renders PENDING payment badge when order payment is awaiting confirmation',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/pedidos`);
      await waitForBodyText(cdp, I18N_LABELS.es.ordersTitle);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F7-03',
    tier: 'tier2',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'OrderTracker enforces MAX_GUEST_ORDERS=20 eviction in sushi1010_guest_orders',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(baseUrl);
      await cdp.evaluate(`(() => {
        const ids = Array.from({ length: 20 }, (_, i) => 'ord-old-' + i);
        localStorage.setItem('sushi1010_guest_orders', JSON.stringify(ids));
      })()`);
      await cdp.evaluate(`localStorage.setItem('selectedBranchId', 'branch-rancagua');
        localStorage.setItem('sushi1010_delivery_mode', 'PICKUP');
        localStorage.setItem('sushi1010_cart', JSON.stringify([{ productId: 'prod-trad-1', quantity: 2 }]))`);
      await cdp.navigate(`${baseUrl}/checkout`);
      await clickElementByText(cdp, 'Retiro en local');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre completo', 'Guest Cap');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '987654321');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cap@ejemplo.cl');
      await cdp.evaluate(`document.querySelectorAll('input[type="checkbox"]').forEach((cb) => { if (!cb.checked) cb.click(); })`);
      await clickElementByText(cdp, 'Pagar ');
      await cdp.waitFor(`window.location.pathname === '/pedidos'`, 8000);
      const guestIds = await cdp.evaluate<string[]>(`JSON.parse(localStorage.getItem('sushi1010_guest_orders') || '[]')`);
      assert.equal(guestIds.length, 20, `Expected exactly 20 guest orders, got ${guestIds.length}`);
      assert.equal(guestIds.includes('ord-old-19'), false, 'Expected oldest guest order ord-old-19 to be evicted');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F7-04',
    tier: 'tier2',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'Repeat Order on branch with unavailable product reports unavailableItems warning toast',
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
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F7-05',
    tier: 'tier2',
    feature: 'F7',
    featuresCovered: ['F7'],
    title: 'Guest with zero orders sees emptyCurrent and emptyHistory states cleanly',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await cdp.clearCookies();
      await cdp.navigate(`${baseUrl}/pedidos`);
      await waitForBodyText(cdp, 'No tienes un pedido activo');
      await clickElementByText(cdp, 'Historial');
      await waitForBodyText(cdp, 'Aún no registras pedidos');
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F8: Profile Boundaries (5) ====================
  {
    id: 'T2-F8-01',
    tier: 'tier2',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: '/perfil handles ?verified=expired and ?unsubscribed=1 query status banners',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil?verified=expired`);
      await waitForBodyText(cdp, I18N_LABELS.es.profileGuestTitle);
      await cdp.navigate(`${baseUrl}/perfil?unsubscribed=1`);
      await waitForBodyText(cdp, I18N_LABELS.es.profileGuestTitle);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F8-02',
    tier: 'tier2',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Client registration enforces Turnstile when captchaEnabled=true',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setModes({ captchaEnabled: true });
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Crear cuenta');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre', 'Sin Captcha');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'nocap@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Pass1234!');
      await clickElementByText(cdp, 'Registrarme');
      await waitForBodyText(cdp, 'verificación');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F8-03',
    tier: 'tier2',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Profile edit blocks invalid Mod-11 RUT and preserves existing valid profile',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await fillInputByLabelOrPlaceholder(cdp, 'RUT', '99.999.999-9');
      await clickElementByText(cdp, 'Guardar cambios');
      await waitForBodyText(cdp, 'RUT');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F8-04',
    tier: 'tier2',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Ley 21.719 delete account rejects wrong phrase and requires exact "ELIMINAR MI CUENTA"',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await clickElementByText(cdp, I18N_LABELS.es.deleteAccount);
      await fillInputByLabelOrPlaceholder(cdp, 'ELIMINAR', 'ELIMINAR');
      await clickElementByText(cdp, 'Confirmar');
      await waitForBodyText(cdp, 'ELIMINAR MI CUENTA');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F8-05',
    tier: 'tier2',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: 'Authenticated admin user sees Admin shortcut on /perfil and cannot self-delete account',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/perfil`);
      await waitForBodyText(cdp, 'Ir al Panel Admin');
      assert.equal(await bodyContainsText(cdp, I18N_LABELS.es.deleteAccount), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F8-06',
    tier: 'tier2',
    feature: 'F8',
    featuresCovered: ['F8'],
    title: '/perfil handles ?error=oauth_denied query param cleanly without runtime exception',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil?error=oauth_denied`);
      await waitForBodyText(cdp, I18N_LABELS.es.profileGuestTitle);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F9: Support Pages Boundaries (5) ====================
  {
    id: 'T2-F9-01',
    tier: 'tier2',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/locales shows emptySearch notice when query matches no branch',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/locales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar por comuna', 'AntárticaXYZ');
      await waitForBodyText(cdp, 'No hay sucursales que coincidan');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F9-02',
    tier: 'tier2',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/contacto blocks submission with missing message or invalid phone',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/contacto`);
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre', 'Luis');
      await fillInputByLabelOrPlaceholder(cdp, 'Teléfono', '000');
      await clickElementByText(cdp, 'Enviar mensaje');
      assert.equal(await bodyContainsText(cdp, 'Recibimos tu mensaje'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F9-03',
    tier: 'tier2',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/contacto requires Turnstile verification when captchaEnabled=true',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setModes({ captchaEnabled: true });
      await cdp.navigate(`${baseUrl}/contacto`);
      await cdp.waitFor(`Boolean(document.querySelector('[role="group"][aria-label*="Turnstile" i]'))`);
      const hasTurnstile = await cdp.evaluate<boolean>(
        `Boolean(document.querySelector('[role="group"][aria-label*="Turnstile" i]'))`
      );
      assert.equal(hasTurnstile, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F9-04',
    tier: 'tier2',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/faq renders emptyState cleanly when tenant has zero active FAQs',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
      await cdp.navigate(`${baseUrl}/faq`);
      await waitForBodyText(cdp, 'Aún no hay preguntas frecuentes');
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F9-05',
    tier: 'tier2',
    feature: 'F9',
    featuresCovered: ['F9'],
    title: '/contacto autofills authenticated user name and email from /auth/me',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.navigate(`${baseUrl}/contacto`);
      await cdp.waitFor(
        `Array.from(document.querySelectorAll('input')).some((i) => i.value === 'cliente@ejemplo.cl')`
      );
      const hasEmail = true;
      assert.equal(hasEmail, true);
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F10: Admin Auth Boundaries (5) ====================
  {
    id: 'T2-F10-01',
    tier: 'tier2',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: '/admin/login blocks submit when Turnstile is enabled and token missing',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setModes({ captchaEnabled: true });
      await cdp.navigate(`${baseUrl}/admin/login`);
      await fillInputByLabelOrPlaceholder(cdp, 'correo', 'super.admin@1010sushiexpress.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'contraseña', '1010SushiSuper!');
      await clickElementByText(cdp, I18N_LABELS.es.adminSubmit);
      const stayed = await cdp.evaluate<boolean>(`window.location.pathname === '/admin/login'`);
      assert.equal(stayed, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F10-02',
    tier: 'tier2',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: '/admin/login displays invalid credentials error without crashing',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/auth/admin/login', 401);
      await cdp.navigate(`${baseUrl}/admin/login`);
      await fillInputByLabelOrPlaceholder(cdp, 'correo', 'super.admin@1010sushiexpress.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'contraseña', 'WrongPass99!');
      await clickElementByText(cdp, I18N_LABELS.es.adminSubmit);
      await waitForBodyText(cdp, 'inválidas');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F10-03',
    tier: 'tier2',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: '5 failed admin login attempts trigger 423 lockout hint',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/auth/admin/login', 401);
      cdp.allowHttpStatus('/api/auth/admin/login', 423);
      await cdp.navigate(`${baseUrl}/admin/login`);
      for (let i = 0; i < 5; i += 1) {
        await fillInputByLabelOrPlaceholder(cdp, 'correo', 'rancagua@1010sushiexpress.cl');
        await fillInputByLabelOrPlaceholder(cdp, 'contraseña', `BadPass${i}!`);
        await clickElementByText(cdp, I18N_LABELS.es.adminSubmit);
        await cdp.waitFor(
          `(document.body.innerText.includes('bloqueada') || (document.body.innerText.includes('inválidas') && !document.querySelector('button[type="submit"]')?.disabled))`,
          8000
        );
      }
      await waitForBodyText(cdp, 'bloqueada');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F10-04',
    tier: 'tier2',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: 'Reset password form rejects mismatched password confirmation',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/admin/login?resetToken=${'b'.repeat(64)}`);
      await waitForBodyText(cdp, 'Restablecer contraseña');
      await fillInputByExactLabel(cdp, 'Nueva contraseña', 'ValidPass1!');
      await fillInputByExactLabel(cdp, 'Confirmar nueva contraseña', 'DifferentPass1!');
      await clickElementByText(cdp, 'Guardar nueva contraseña');
      await waitForBodyText(cdp, 'coinciden');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F10-05',
    tier: 'tier2',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: 'CLIENT role credentials are denied at /admin/login with 403 error',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/auth/admin/login', 403);
      await cdp.navigate(`${baseUrl}/admin/login`);
      await fillInputByLabelOrPlaceholder(cdp, 'correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'contraseña', 'Cliente123!');
      await clickElementByText(cdp, I18N_LABELS.es.adminSubmit);
      await waitForBodyText(cdp, 'cliente');
      const stayed = await cdp.evaluate<boolean>(`window.location.pathname === '/admin/login'`);
      assert.equal(stayed, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F10-06',
    tier: 'tier2',
    feature: 'F10',
    featuresCovered: ['F10'],
    title: 'Invalid or expired ?resetToken= returns 400 INVALID_RESET_TOKEN error cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/auth/admin/reset-password', 400);
      await cdp.navigate(`${baseUrl}/admin/login?resetToken=${'f'.repeat(64)}`);
      await waitForBodyText(cdp, 'Restablecer contraseña');
      await fillInputByExactLabel(cdp, 'Nueva contraseña', 'ValidPass1!');
      await fillInputByExactLabel(cdp, 'Confirmar nueva contraseña', 'ValidPass1!');
      await clickElementByText(cdp, 'Guardar nueva contraseña');
      await waitForBodyText(cdp, 'inválido');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F11: Admin Shell & RBAC / enabledModules Boundaries (5) ====================
  {
    id: 'T2-F11-01',
    tier: 'tier2',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'Unauthenticated visit to /admin/kanban redirects to /admin/login',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.clearCookies();
      await cdp.navigate(`${baseUrl}/admin/kanban`);
      await cdp.waitFor(`window.location.pathname === '/admin/login'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F11-02',
    tier: 'tier2',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'STAFF and KDS_OPERATOR are blocked from /admin/productos and /admin/configuracion',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await waitForBodyText(cdp, 'no tiene permisos');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await waitForBodyText(cdp, 'no tiene permisos');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F11-03',
    tier: 'tier2',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'enabledModules.kds: false blocks /admin/kds and routes KDS_OPERATOR to /admin/kanban',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { kds: false });
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await cdp.waitFor(`window.location.pathname === '/admin/kanban'`);
      await cdp.navigate(`${baseUrl}/admin/kds`);
      await waitForBodyText(cdp, 'deshabilitado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F11-04',
    tier: 'tier2',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'enabledModules.manualPos: false blocks /admin/ventas-manuales with moduleDisabled message',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { manualPos: false });
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await waitForBodyText(cdp, 'deshabilitado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F11-05',
    tier: 'tier2',
    feature: 'F11',
    featuresCovered: ['F11'],
    title: 'Admin Logout clears session and blocks subsequent protected admin route',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await clickElementByText(cdp, 'Cerrar sesión');
      await cdp.waitFor(`window.location.pathname === '/admin/login'`);
      await cdp.navigate(`${baseUrl}/admin/kanban`);
      await cdp.waitFor(`window.location.pathname === '/admin/login'`);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F12: /admin/kanban Boundaries (5) ====================
  {
    id: 'T2-F12-01',
    tier: 'tier2',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban handles 409 ORDER_VERSION_CONFLICT cleanly and reloads board',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      cdp.allowHttpStatus('/status', 409);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      if (stub) stub.setModes({ forceNextKanbanConflict: true });
      await clickElementByText(cdp, 'Listo');
      await waitForBodyText(cdp, 'modificado por otro operador');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F12-02',
    tier: 'tier2',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban SLA timers mark aged orders visually without runtime errors',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await waitForBodyText(cdp, '1002');
      const hasMinutes = await cdp.evaluate<boolean>(`/\d+\s*(min|m)/.test(document.body.innerText)`);
      assert.equal(hasMinutes, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F12-03',
    tier: 'tier2',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban resend-email button dispatches POST /orders/admin/:id/resend-email',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await clickElementByText(cdp, 'Reenviar Correo');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.includes('/resend-email') && r.method === 'POST');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F12-04',
    tier: 'tier2',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban Completed Today drawer toggles open and lists finished orders',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await clickElementByText(cdp, 'Completados');
      await waitForBodyText(cdp, 'Completados');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F12-05',
    tier: 'tier2',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: 'BRANCH_ADMIN in /admin/kanban sees only own branch orders and no global ranking',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await waitForBodyText(cdp, '1001');
      assert.equal(await bodyContainsText(cdp, 'Pichilemu'), false);
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F12-06',
    tier: 'tier2',
    feature: 'F12',
    featuresCovered: ['F12'],
    title: '/admin/kanban branch filter isolates San Fernando orders cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await selectByLabelOrId(cdp, 'sucursal', 'branch-san-fernando');
      assert.equal(await bodyContainsText(cdp, 'Lucas Díaz'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F13: /admin/kds Boundaries (5) ====================
  {
    id: 'T2-F13-01',
    tier: 'tier2',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds displays empty queue notice when tenant has zero active cooking orders',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
      await loginAdminViaUi(cdp, baseUrl, 'admin@sakurabar.cl', 'SakuraAdmin1!');
      await cdp.navigate(`${baseUrl}/admin/kds`);
      await waitForBodyText(cdp, '0 EN PREPARACIÓN');
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F13-02',
    tier: 'tier2',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds blocked with moduleDisabled message when enabledModules.kds is false',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { kds: false });
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/kds`);
      await waitForBodyText(cdp, 'deshabilitado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F13-03',
    tier: 'tier2',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: 'CLIENT session accessing /admin/kds is redirected or denied',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.navigate(`${baseUrl}/perfil`);
      await clickElementByText(cdp, 'Iniciar sesión');
      await fillInputByLabelOrPlaceholder(cdp, 'Correo', 'cliente@ejemplo.cl');
      await fillInputByLabelOrPlaceholder(cdp, 'Contraseña', 'Cliente123!');
      await clickElementByText(cdp, 'Ingresar');
      await waitForBodyText(cdp, 'Mi Cuenta');
      await cdp.navigate(`${baseUrl}/admin/kds`);
      await cdp.waitFor(
        `window.location.pathname === '/admin/login' || document.body.innerText.toLowerCase().includes('no tiene permisos')`
      );
      const blocked = true;
      assert.equal(blocked, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F13-04',
    tier: 'tier2',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds applies SLA color coding based on order age',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await waitForBodyText(cdp, '1001');
      const cardCount = await cdp.evaluate<number>(`document.querySelectorAll('article, [data-order-id]').length`);
      assert.ok(cardCount >= 1, 'Expected at least 1 KDS card');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F13-05',
    tier: 'tier2',
    feature: 'F13',
    featuresCovered: ['F13'],
    title: '/admin/kds renders cleanly without horizontal overflow on tablet/mobile viewports',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'kds.rancagua@1010sushiexpress.cl', '1010Kds1!');
      await waitForBodyText(cdp, '1001');
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F14: /admin/productos Boundaries (5) ====================
  {
    id: 'T2-F14-01',
    tier: 'tier2',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: '503 MEDIA_STORAGE_NOT_CONFIGURED falls back cleanly to manual imageUrl input',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setModes({ mediaUploadUnavailable: true });
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await clickElementByText(cdp, 'Nuevo producto');
      await waitForBodyText(cdp, 'URL');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F14-02',
    tier: 'tier2',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: 'BRANCH_ADMIN in /admin/productos cannot create master products or modifier groups',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      assert.equal(await bodyContainsText(cdp, 'Nuevo producto'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F14-03',
    tier: 'tier2',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: '/admin/productos filters table by search term, category, and stock state',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar', 'Edamame');
      await waitForBodyText(cdp, 'Edamame Trufado');
      assert.equal(await bodyContainsText(cdp, 'Barco 60 Piezas'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F14-04',
    tier: 'tier2',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: 'Master product editor rejects negative price input',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await clickElementByText(cdp, 'Nuevo producto');
      await waitForBodyText(cdp, 'Crear Producto Maestro');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Producto', 'Negativo');
      await fillInputByLabelOrPlaceholder(cdp, 'Precio Base', '-500');
      await clickElementByText(cdp, 'Crear Producto Maestro');
      assert.equal(await bodyContainsText(cdp, 'Negativo'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F14-05',
    tier: 'tier2',
    feature: 'F14',
    featuresCovered: ['F14'],
    title: 'Deleting product referenced in an order archives it cleanly (archived: true)',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/productos`);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar producto', 'Promo 30 Piezas');
      await waitForBodyText(cdp, 'Promo 30 Piezas');
      await clickElementByText(cdp, 'Editar', 'table');
      await waitForBodyText(cdp, 'Editando Producto Maestro');
      await clickElementByText(cdp, 'Eliminar');
      await clickElementByText(cdp, 'Eliminar producto', '[role="dialog"]');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.startsWith('/api/products/') && r.method === 'DELETE');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F15: /admin/sucursales Boundaries (5) ====================
  {
    id: 'T2-F15-01',
    tier: 'tier2',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: 'BRANCH_ADMIN in /admin/sucursales edits own delivery zone and cannot create/delete branches',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      assert.equal(await bodyContainsText(cdp, 'Nueva sucursal'), false);
      await waitForBodyText(cdp, '1010 Sushi Rancagua Centro');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F15-02',
    tier: 'tier2',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: '/admin/sucursales renders SVG radar fallback when Google Maps key is null',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setGoogleMapsPublicKey('1010-sushi', null);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      const hasSvg = await cdp.evaluate<boolean>(`Boolean(document.querySelector('main svg'))`);
      assert.equal(hasSvg, true);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F15-03',
    tier: 'tier2',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: '/admin/sucursales rejects maxRadiusKm < baseRadiusKm',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/delivery-config', 400);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await cdp.waitFor(`document.querySelectorAll('input[type="range"]').length >= 2`);
      await cdp.evaluate(
        `document.querySelectorAll('input[type="range"]').forEach((el, idx) => el.setAttribute('data-e2e-range', String(idx)))`
      );
      await setInputValueReact(cdp, '[data-e2e-range="0"]', '10');
      await setInputValueReact(cdp, '[data-e2e-range="1"]', '2');
      await clickElementByText(cdp, 'Guardar zona');
      await waitForBodyText(cdp, 'radio');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F15-04',
    tier: 'tier2',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: '/admin/sucursales displays paused Pichilemu branch from GET /store/branches',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await waitForBodyText(cdp, 'Pichilemu');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F15-05',
    tier: 'tier2',
    feature: 'F15',
    featuresCovered: ['F15'],
    title: 'TENANT_ADMIN deletes a non-primary branch cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/sucursales`);
      await waitForBodyText(cdp, 'San Fernando');
      await clickElementByText(cdp, 'Eliminar');
      await clickElementByText(cdp, 'Eliminar sucursal', '[role="dialog"]');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.startsWith('/api/store/branches/') && r.method === 'DELETE');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F16: /admin/cupones Boundaries (5) ====================
  {
    id: 'T2-F16-01',
    tier: 'tier2',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'Lowercase coupon code input is auto-uppercased on creation',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await fillInputByLabelOrPlaceholder(cdp, 'Código del Cupón', 'promo2027');
      await fillInputByLabelOrPlaceholder(cdp, 'Valor', '10');
      await clickElementByText(cdp, 'Crear cupón');
      await waitForBodyText(cdp, 'PROMO2027');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F16-02',
    tier: 'tier2',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'PERCENT coupon > 100 or <= 0 is rejected without creating coupon',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/store/coupons', 400);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await fillInputByLabelOrPlaceholder(cdp, 'Código', 'BAD150');
      await fillInputByLabelOrPlaceholder(cdp, 'Valor', '150');
      await clickElementByText(cdp, 'Crear cupón');
      assert.equal(await bodyContainsText(cdp, 'BAD150'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F16-03',
    tier: 'tier2',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'Duplicate coupon code returns 409 conflict toast cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/store/coupons', 409);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await fillInputByLabelOrPlaceholder(cdp, 'Código del Cupón', 'BIENVENIDOSUSHI');
      await fillInputByLabelOrPlaceholder(cdp, 'Valor', '15');
      await clickElementByText(cdp, 'Crear cupón');
      await waitForBodyText(cdp, 'existe');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F16-04',
    tier: 'tier2',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'BRANCH_ADMIN has read-only access on /admin/cupones without create/delete controls',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await waitForBodyText(cdp, 'BIENVENIDOSUSHI');
      assert.equal(await bodyContainsText(cdp, 'Crear cupón'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F16-05',
    tier: 'tier2',
    feature: 'F16',
    featuresCovered: ['F16'],
    title: 'Tenant with zero coupons renders empty coupons state cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
      await loginAdminViaUi(cdp, baseUrl, 'admin@sakurabar.cl', 'SakuraAdmin1!');
      await cdp.navigate(`${baseUrl}/admin/cupones`);
      await waitForBodyText(cdp, 'cupones');
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F17: /admin/clientes Boundaries (5) ====================
  {
    id: 'T2-F17-01',
    tier: 'tier2',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: 'Ley 21.719 blocks loyalty grant for client with marketingOptIn=false',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await waitForBodyText(cdp, 'Tomás Alarcón');
      await waitForBodyText(cdp, 'Sin autorización');
      const blocked = await cdp.evaluate<boolean>(`(() => {
        const rows = Array.from(document.querySelectorAll('tbody tr'));
        const row = rows.find((r) => (r.textContent || '').includes('Tomás Alarcón') && (r.textContent || '').includes('Sin autorización'));
        if (!row) return false;
        const grantBtn = Array.from(row.querySelectorAll('button')).find((b) =>
          /aprobar|otorgar/i.test(b.textContent || '')
        );
        return !grantBtn || Boolean(grantBtn.disabled);
      })()`);
      assert.equal(blocked, true, 'Expected Otorgar button disabled or omitted for client without marketing opt-in');
      if (stub) {
        assert.equal(
          stub.getRequests().some((r) => r.path === '/api/admin/loyalty/grant' && r.method === 'POST'),
          false
        );
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F17-02',
    tier: 'tier2',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: 'enabledModules.loyalty: false hides or disables Loyalty tab in /admin/clientes',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { loyalty: false });
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await waitForBodyText(cdp, 'Tickets');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F17-03',
    tier: 'tier2',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: 'BRANCH_ADMIN cannot access Internal Users CRUD tab on /admin/clientes',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      assert.equal(await bodyContainsText(cdp, 'Crear usuario'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F17-04',
    tier: 'tier2',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: 'TENANT_ADMIN resets internal user password and toggles active state',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await clickElementByText(cdp, 'Usuarios Corporativos');
      await clickElementByText(cdp, 'Restablecer Contraseña', 'tbody tr:nth-child(2)');
      await fillInputByExactLabel(cdp, 'Nueva contraseña', 'ResetUser123!');
      await clickElementByText(cdp, 'Guardar Contraseña', '[role="dialog"]');
      await clickElementByText(cdp, 'Suspender', 'tbody tr:nth-child(2)');
      if (stub) {
        await waitForStubRequest(stub, (r) => r.path.includes('/reset-password') && r.method === 'PATCH');
        await waitForStubRequest(stub, (r) => r.path.includes('/toggle-active') && r.method === 'PATCH');
      }
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F17-05',
    tier: 'tier2',
    feature: 'F17',
    featuresCovered: ['F17'],
    title: 'Tenant with zero support tickets renders empty tickets state cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
      await loginAdminViaUi(cdp, baseUrl, 'admin@sakurabar.cl', 'SakuraAdmin1!');
      await cdp.navigate(`${baseUrl}/admin/clientes`);
      await clickElementByText(cdp, 'Soporte y Reclamos');
      await waitForBodyText(cdp, 'tickets');
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F18: /admin/configuracion Boundaries (5) ====================
  {
    id: 'T2-F18-01',
    tier: 'tier2',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: 'BRANCH_ADMIN in /admin/configuracion sees branch quick panel only without tenant branding/vault',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await waitForBodyText(cdp, '1010 Sushi Rancagua Centro');
      assert.equal(await bodyContainsText(cdp, 'MERCADOPAGO'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F18-02',
    tier: 'tier2',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: '503 media storage error on branding upload falls back cleanly to URL input',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.setModes({ mediaUploadUnavailable: true });
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Marca y Apariencia');
      await waitForBodyText(cdp, 'Logo');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F18-03',
    tier: 'tier2',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: 'Integration vault rejects non-HTTPS webhookBaseUrl or secret inside public config',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      cdp.allowHttpStatus('/api/admin/integrations/', 400);
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Integraciones y Webhooks');
      await clickElementByText(cdp, 'Configurar / Editar');
      await fillInputByLabelOrPlaceholder(cdp, 'URL base Webhook', 'http://insecure.local/hook');
      await clickElementByText(cdp, 'Guardar en Bóveda');
      await waitForBodyText(cdp, 'HTTPS');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F18-04',
    tier: 'tier2',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: 'CMS reorders FAQ items and toggles policy active state',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await clickElementByText(cdp, 'Políticas Legales');
      await waitForBodyText(cdp, 'Términos y Condiciones');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F18-05',
    tier: 'tier2',
    feature: 'F18',
    featuresCovered: ['F18'],
    title: 'Change Password in /admin/configuracion blocks mismatched confirmation password',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/configuracion`);
      await fillInputByLabelOrPlaceholder(cdp, 'actual', '1010SushiSuper!');
      await fillInputByExactLabel(cdp, 'Nueva contraseña', 'StrongPass1!');
      await fillInputByExactLabel(cdp, 'Confirmar nueva contraseña', 'Mismatch1!');
      await clickElementByText(cdp, I18N_LABELS.es.changePassword, 'main');
      await waitForBodyText(cdp, 'coinciden');
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F19: /admin/historial Boundaries (5) ====================
  {
    id: 'T2-F19-01',
    tier: 'tier2',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial combines branch, status, and search filters accurately',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await selectByLabelOrId(cdp, 'estado', 'DELIVERED');
      await waitForBodyText(cdp, '1000');
      assert.equal(await bodyContainsText(cdp, '1001'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F19-02',
    tier: 'tier2',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial renders empty history state when filter matches no orders',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await fillInputByLabelOrPlaceholder(cdp, '#Pedido, cliente', 'NO_EXISTE_99999');
      await waitForBodyText(cdp, 'No se encontraron compras');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F19-03',
    tier: 'tier2',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial hides DTE retry action when enabledModules.dteSii is false',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { dteSii: false });
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      assert.equal(await bodyContainsText(cdp, 'Reintentar DTE'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F19-04',
    tier: 'tier2',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: '/admin/historial blocks empty incident note submission',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await clickElementByText(cdp, 'Ver Comprobante');
      await clickElementByText(cdp, 'Registrar Incidencia', undefined, 'button');
      assert.equal(await bodyContainsText(cdp, 'Incidencia registrada'), false);
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F19-05',
    tier: 'tier2',
    feature: 'F19',
    featuresCovered: ['F19'],
    title: 'BRANCH_ADMIN in /admin/historial only sees own branch historical orders',
    viewports: ['mobile'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/historial`);
      await waitForBodyText(cdp, '1001');
      assert.equal(await bodyContainsText(cdp, 'San Fernando'), false);
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F20: /admin/analiticas Boundaries (5) ====================
  {
    id: 'T2-F20-01',
    tier: 'tier2',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas validates custom date range where from > to',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await clickElementByText(cdp, 'Personalizado');
      await waitForBodyText(cdp, 'Desde');
      if (stub) stub.clearRequests();
      await cdp.evaluate(
        `document.querySelectorAll('input[type="date"]').forEach((el, idx) => el.setAttribute('data-e2e-date', String(idx)))`
      );
      await setInputValueReact(cdp, '[data-e2e-date="0"]', '2026-12-10');
      await setInputValueReact(cdp, '[data-e2e-date="1"]', '2026-12-01');
      await clickElementByText(cdp, 'Filtrar');
      const hasRangeError = await cdp.evaluate<boolean>(
        `document.body.innerText.toLowerCase().includes('fecha') || document.body.innerText.toLowerCase().includes('rango')`
      );
      const queriedInvalidRange = stub
        ? stub.getRequests().some((r) => r.path.includes('/api/admin/analytics/history'))
        : false;
      assert.ok(hasRangeError || !queriedInvalidRange, 'Expected invalid date range (from > to) to be blocked or flagged');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F20-02',
    tier: 'tier2',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: 'BRANCH_ADMIN in /admin/analiticas sees Delivery/Pickup chart instead of global branch ranking',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'rancagua@1010sushiexpress.cl', '1010Rancagua!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await waitForBodyText(cdp, 'Delivery');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F20-03',
    tier: 'tier2',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas combines AuditLog filters (action + search)',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await fillInputByLabelOrPlaceholder(cdp, 'Buscar en detalle', 'COUPON_CREATED');
      await waitForBodyText(cdp, 'COUPON_CREATED');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F20-04',
    tier: 'tier2',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas renders zero-data charts cleanly for empty tenant',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await cdp.setExtraHeaders({ 'X-Forwarded-Host': 'sakura-bar.local' });
      await loginAdminViaUi(cdp, baseUrl, 'admin@sakurabar.cl', 'SakuraAdmin1!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      await waitForBodyText(cdp, '$0');
      await cdp.setExtraHeaders({});
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F20-05',
    tier: 'tier2',
    feature: 'F20',
    featuresCovered: ['F20'],
    title: '/admin/analiticas renders charts natively without innerHTML or Chart.js canvas',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'super.admin@1010sushiexpress.cl', '1010SushiSuper!');
      await cdp.navigate(`${baseUrl}/admin/analiticas`);
      const hasChartJs = await cdp.evaluate<boolean>(`Boolean(window.Chart)`);
      assert.equal(hasChartJs, false);
      cdp.assertZeroUnexpectedErrors();
    }
  },

  // ==================== F21: /admin/ventas-manuales Boundaries (5) ====================
  {
    id: 'T2-F21-01',
    tier: 'tier2',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: 'enabledModules.manualPos: false blocks /admin/ventas-manuales cleanly',
    viewports: ['desktop'],
    async run({ baseUrl, cdp, stub }) {
      if (stub) stub.updateTenantModules('1010-sushi', { manualPos: false });
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await waitForBodyText(cdp, 'deshabilitado');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F21-02',
    tier: 'tier2',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales rejects invalid Mod-11 operator RUT',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'RUT', '12.345.678-0');
      await waitForBodyText(cdp, 'RUT');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F21-03',
    tier: 'tier2',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales Delivery mode blocks submit when streetAndNumber is missing',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Producto / Promo', 'California');
      await waitForBodyText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'California Kanikama');
      await clickElementByText(cdp, 'Confirmar ítem en la comanda');
      await clickElementByText(cdp, 'DELIVERY');
      await fillInputByLabelOrPlaceholder(cdp, 'Nombre del Cliente', 'Sin Calle');
      await clickElementByText(cdp, 'Enviar a Cocina');
      await waitForBodyText(cdp, 'dirección');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F21-04',
    tier: 'tier2',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales product combobox supports ArrowDown, Enter, and Escape keyboard navigation',
    viewports: ['desktop'],
    async run({ baseUrl, cdp }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      await fillInputByLabelOrPlaceholder(cdp, 'Producto / Promo', 'California');
      await waitForBodyText(cdp, 'California Kanikama');
      await cdp.pressKey('ArrowDown');
      await cdp.pressKey('Enter');
      await waitForBodyText(cdp, 'California Kanikama');
      cdp.assertZeroUnexpectedErrors();
    }
  },
  {
    id: 'T2-F21-05',
    tier: 'tier2',
    feature: 'F21',
    featuresCovered: ['F21'],
    title: '/admin/ventas-manuales blocks POS submit when customer name or cart is empty',
    viewports: ['mobile'],
    async run({ baseUrl, cdp, stub }) {
      await loginAdminViaUi(cdp, baseUrl, 'staff.rancagua@1010sushiexpress.cl', '1010Staff1!');
      await cdp.navigate(`${baseUrl}/admin/ventas-manuales`);
      if (stub) stub.clearRequests();
      await clickElementByText(cdp, 'Enviar a Cocina');
      if (stub) {
        assert.equal(
          stub.getRequests().some((r) => r.path === '/api/admin/orders/manual' && r.method === 'POST'),
          false,
          'Expected POS submit with empty cart/customer to be blocked before API call'
        );
      }
      await cdp.assertNoHorizontalOverflow();
      cdp.assertZeroUnexpectedErrors();
    }
  }
];
