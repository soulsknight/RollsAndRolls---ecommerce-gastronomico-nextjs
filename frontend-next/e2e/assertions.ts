import assert from 'node:assert/strict';
import type { BoundingBox, BrowserSession, RecordedRequest, SupportedLocale } from './types.ts';


/** Re-runs an evaluation until it returns a truthy value (UI renders asynchronously). */
async function pollTruthy<T>(fn: () => Promise<T>, timeoutMs = 7000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!last && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    last = await fn();
  }
  return last;
}

export const I18N_LABELS: Record<
  SupportedLocale,
  {
    skipToContent: string;
    chooseBranch: string;
    branchModalTitle: string;
    useCurrentLocation: string;
    deliveryMode: string;
    pickupMode: string;
    confirmLocation: string;
    searchPlaceholder: string;
    soldOut: string;
    customize: string;
    buildPromo: string;
    addToCart: string;
    addAnotherBtn: string;
    goToPay: string;
    cartTitle: string;
    checkoutCta: string;
    checkoutTitle: string;
    dteBoleta: string;
    dteFactura: string;
    ordersTitle: string;
    repeatOrder: string;
    profileGuestTitle: string;
    deleteAccount: string;
    adminPortalTitle: string;
    adminSubmit: string;
    forgotPassword: string;
    changePassword: string;
  }
> = {
  es: {
    skipToContent: 'Saltar al contenido principal',
    chooseBranch: 'Elegir sucursal',
    branchModalTitle: '¿Desde qué local quieres pedir hoy?',
    useCurrentLocation: 'Usar mi ubicación actual',
    deliveryMode: 'Delivery a Domicilio',
    pickupMode: 'Retiro en Local',
    confirmLocation: 'Confirmar ubicación y ver carta',
    searchPlaceholder: 'Buscar sushi, handrolls, promos o bebidas...',
    soldOut: 'Agotado',
    customize: 'Personalizar',
    buildPromo: 'Armar promo',
    addToCart: 'Agregar al carrito',
    addAnotherBtn: '+ Agregar otro producto/promo',
    goToPay: 'Ir a pagar',
    cartTitle: 'Tu Pedido',
    checkoutCta: 'Ir a Pagar',
    checkoutTitle: 'Finalizar Pedido',
    dteBoleta: 'Boleta Electrónica',
    dteFactura: 'Factura Electrónica',
    ordersTitle: 'Seguimiento de Pedidos',
    repeatOrder: 'Repetir pedido',
    profileGuestTitle: 'Ingresa o crea tu cuenta',
    deleteAccount: 'Eliminar mi cuenta',
    adminPortalTitle: 'Portal Administrativo',
    adminSubmit: 'Ingresar al panel',
    forgotPassword: 'Olvidé mi contraseña',
    changePassword: 'Cambiar contraseña'
  },
  en: {
    skipToContent: 'Skip to main content',
    chooseBranch: 'Choose branch',
    branchModalTitle: 'Which branch would you like to order from today?',
    useCurrentLocation: 'Use my current location',
    deliveryMode: 'Home Delivery',
    pickupMode: 'Store Pickup',
    confirmLocation: 'Confirm location and view menu',
    searchPlaceholder: 'Search sushi, handrolls, combos or drinks...',
    soldOut: 'Sold out',
    customize: 'Customize',
    buildPromo: 'Build combo',
    addToCart: 'Add to cart',
    addAnotherBtn: '+ Add another item/combo',
    goToPay: 'Proceed to pay',
    cartTitle: 'Your Order',
    checkoutCta: 'Proceed to checkout',
    checkoutTitle: 'Checkout',
    dteBoleta: 'Electronic Receipt (Boleta)',
    dteFactura: 'Electronic Invoice (Factura)',
    ordersTitle: 'Order Tracker',
    repeatOrder: 'Repeat order',
    profileGuestTitle: 'Sign in or create an account',
    deleteAccount: 'Delete my account',
    adminPortalTitle: 'Admin Portal',
    adminSubmit: 'Sign in to panel',
    forgotPassword: 'Forgot my password',
    changePassword: 'Change password'
  },
  pt: {
    skipToContent: 'Ir para o conteúdo principal',
    chooseBranch: 'Escolher loja',
    branchModalTitle: 'De qual loja você quer pedir hoje?',
    useCurrentLocation: 'Usar minha localização atual',
    deliveryMode: 'Entrega em Domicílio',
    pickupMode: 'Retirada na Loja',
    confirmLocation: 'Confirmar localização e ver cardápio',
    searchPlaceholder: 'Buscar sushi, handrolls, combos ou bebidas...',
    soldOut: 'Esgotado',
    customize: 'Personalizar',
    buildPromo: 'Montar combo',
    addToCart: 'Adicionar ao carrinho',
    addAnotherBtn: '+ Adicionar outro item/combo',
    goToPay: 'Ir para pagar',
    cartTitle: 'Seu Pedido',
    checkoutCta: 'Continuar para pagamento',
    checkoutTitle: 'Finalizar Pedido',
    dteBoleta: 'Recibo Eletrônico (Boleta)',
    dteFactura: 'Fatura Eletrônica (Factura)',
    ordersTitle: 'Acompanhamento de Pedidos',
    repeatOrder: 'Repetir pedido',
    profileGuestTitle: 'Entre ou crie sua conta',
    deleteAccount: 'Excluir minha conta',
    adminPortalTitle: 'Portal Administrativo',
    adminSubmit: 'Entrar no painel',
    forgotPassword: 'Esqueci minha senha',
    changePassword: 'Alterar senha'
  },
  ht: {
    skipToContent: 'Ale nan kontni prensipal la',
    chooseBranch: 'Chwazi sikisal',
    branchModalTitle: 'Nan ki sikisal ou vle kòmande jodi a?',
    useCurrentLocation: 'Itilize kote mwen ye kounye a',
    deliveryMode: 'Livrezon Lakay',
    pickupMode: 'Pran nan Magazen',
    confirmLocation: 'Konfime adrès epi wè meni an',
    searchPlaceholder: 'Chèche sushi, handrolls, pwomo oswa bwason...',
    soldOut: 'Fini',
    customize: 'Pèsonalize',
    buildPromo: 'Konpoze pwomo',
    addToCart: 'Ajoute nan panye',
    addAnotherBtn: '+ Ajoute yon lòt pwodui/pwomo',
    goToPay: 'Ale peye',
    cartTitle: 'Kòmand Ou',
    checkoutCta: 'Kontinye pou peye',
    checkoutTitle: 'Finalize Kòmand',
    dteBoleta: 'Resi Elektwonik (Boleta)',
    dteFactura: 'Fakti Elektwonik (Factura)',
    ordersTitle: 'Swiv Kòmand yo',
    repeatOrder: 'Repete kòmand',
    profileGuestTitle: 'Konekte oswa kreye kont ou',
    deleteAccount: 'Efase kont mwen',
    adminPortalTitle: 'Pòtay Administratif',
    adminSubmit: 'Antre nan panèl la',
    forgotPassword: 'Mwen bliye modpas mwen',
    changePassword: 'Chanje modpas'
  }
};

export function computeMod11Dv(bodyDigits: string): string {
  let sum = 0;
  let weight = 2;
  for (let i = bodyDigits.length - 1; i >= 0; i -= 1) {
    sum += Number(bodyDigits[i]) * weight;
    weight = weight === 7 ? 2 : weight + 1;
  }
  const rem = 11 - (sum % 11);
  if (rem === 11) return '0';
  if (rem === 10) return 'K';
  return String(rem);
}

export function isValidChileanRut(raw: string): boolean {
  const clean = raw.replace(/[^0-9kK]/g, '').toUpperCase();
  if (clean.length < 7 || clean.length > 10) return false;
  return clean.slice(-1) === computeMod11Dv(clean.slice(0, -1));
}

export function isValidChileanLocalPhone(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith('56') && digits.length >= 10 ? digits.slice(2, 11) : digits.slice(0, 9);
  return /^[1-9]\d{7,8}$/.test(local);
}

export async function waitForBodyText(
  cdp: BrowserSession,
  substring: string,
  timeoutMs = 8000
): Promise<void> {
  await cdp.waitFor(
    `(document.body && document.body.innerText && document.body.innerText.toLowerCase().includes(${JSON.stringify(substring.toLowerCase())}))`,
    timeoutMs
  );
}

export async function bodyContainsText(cdp: BrowserSession, substring: string): Promise<boolean> {
  return cdp.evaluate<boolean>(
    `Boolean(document.body && document.body.innerText && document.body.innerText.toLowerCase().includes(${JSON.stringify(substring.toLowerCase())}))`
  );
}

export async function clickElementByText(
  cdp: BrowserSession,
  textSubstring: string,
  scopeSelector?: string,
  selectorList = 'button, a, [role="button"], [role="option"], [role="tab"], [role="switch"], label'
): Promise<void> {
  const measure = () => cdp.evaluate<BoundingBox | null>(`(() => {
    const needle = ${JSON.stringify(textSubstring)}.replace(/\\s+/g, ' ').trim().toLowerCase();
    const root = ${scopeSelector ? `document.querySelector(${JSON.stringify(scopeSelector)})` : 'document'};
    if (!root) return null;
    const nodes = Array.from(root.querySelectorAll(${JSON.stringify(selectorList)}));
    const visibleMatches = nodes.filter((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const txt = (
        (el.textContent || '') + ' ' +
        (el.getAttribute('aria-label') || '') + ' ' +
        (el.getAttribute('title') || '')
      ).replace(/\\s+/g, ' ').trim().toLowerCase();
      return txt.includes(needle);
    });
    if (visibleMatches.length === 0) return null;
    const leaf = visibleMatches.find((el) => !visibleMatches.some((other) => other !== el && el.contains(other)));
    const match = leaf || visibleMatches[0];
    if (!match) return null;
    match.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = match.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
  })()`);
  let box = await pollTruthy(measure);
  // Wait for entry animations (modals/drawers) to settle so the click lands on the final position.
  for (let i = 0; box && i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const again = await measure();
    if (!again) break;
    const stable =
      Math.abs(again.left - box.left) < 0.5 &&
      Math.abs(again.top - box.top) < 0.5 &&
      Math.abs(again.width - box.width) < 0.5;
    box = again;
    if (stable) break;
  }
  assert.ok(
    box,
    `Expected visible interactive element containing text "${textSubstring}"${scopeSelector ? ` inside "${scopeSelector}"` : ''}`
  );
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  if (process.env.E2E_DEBUG_CLICK) {
    const hit = await cdp.evaluate<string>(
      `(() => { const e = document.elementFromPoint(${cx}, ${cy}); return e ? e.tagName + '.' + String(e.className).slice(0, 80) + ' :: ' + (e.textContent || '').slice(0, 60) : 'none'; })()`
    );
    console.error(`  CLICK "${textSubstring}" -> ${hit}`);
  }
  await cdp.evaluate<void>(
    `(() => { window.__e2eClickFired = false; document.addEventListener('click', () => { window.__e2eClickFired = true; }, { capture: true, once: true }); })()`
  );
  await cdp.click(cx, cy);
  const fired = await cdp.evaluate<boolean>(`Boolean(window.__e2eClickFired)`);
  if (!fired) {
    await cdp.evaluate<void>(`(() => {
      const needle = ${JSON.stringify(textSubstring)}.replace(/\\s+/g, ' ').trim().toLowerCase();
      const root = ${scopeSelector ? `document.querySelector(${JSON.stringify(scopeSelector)})` : 'document'};
      const nodes = Array.from((root || document).querySelectorAll(${JSON.stringify(selectorList)}));
      const visible = nodes.filter((el) => {
        const s = window.getComputedStyle(el);
        if (s.display === 'none' || s.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const txt = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '')).replace(/\\s+/g, ' ').trim().toLowerCase();
        return txt.includes(needle);
      });
      const leaf = visible.find((el) => !visible.some((o) => o !== el && el.contains(o)));
      const target = leaf || visible[0];
      if (!target) return;
      const r = target.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && (target === hit || target.contains(hit))) {
        target.click();
      }
    })()`);
  }
}

export async function getBoxByText(
  cdp: BrowserSession,
  textSubstring: string,
  selectorList = 'button, a, [role="button"], [role="option"], [role="tab"], [role="switch"], label, div, section',
  scopeSelector?: string
): Promise<BoundingBox | null> {
  return cdp.evaluate<BoundingBox | null>(`(() => {
    const needle = ${JSON.stringify(textSubstring)}.replace(/\\s+/g, ' ').trim().toLowerCase();
    const root = ${scopeSelector ? `document.querySelector(${JSON.stringify(scopeSelector)})` : 'document'};
    if (!root) return null;
    const nodes = Array.from(root.querySelectorAll(${JSON.stringify(selectorList)}));
    const visibleMatches = nodes.filter((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const txt = (
        (el.textContent || '') + ' ' +
        (el.getAttribute('aria-label') || '') + ' ' +
        (el.getAttribute('title') || '')
      ).replace(/\\s+/g, ' ').trim().toLowerCase();
      return txt.includes(needle);
    });
    if (visibleMatches.length === 0) return null;
    const leafMatches = visibleMatches.filter((el) => !visibleMatches.some((other) => other !== el && el.contains(other)));
    const pool = leafMatches.length > 0 ? leafMatches : visibleMatches;
    const interactiveMatch = pool.find((el) =>
      el.matches('button, a, [role="button"], [role="option"], [role="tab"], [role="switch"], label')
    );
    const match = interactiveMatch || pool[0];
    if (!match) return null;
    const r = match.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
  })()`);
}

export async function fillInputByLabelOrPlaceholder(
  cdp: BrowserSession,
  pattern: string,
  value: string
): Promise<void> {
  const found = await pollTruthy(() => cdp.evaluate<boolean>(`(() => {
    const needle = ${JSON.stringify(pattern)}.toLowerCase();
    const inputs = Array.from(document.querySelectorAll('input, textarea'));
    let target = inputs.find((el) => {
      const ph = (el.getAttribute('placeholder') || '').toLowerCase();
      const aria = (el.getAttribute('aria-label') || '').toLowerCase();
      return ph.includes(needle) || aria.includes(needle);
    });
    if (!target) {
      const labels = Array.from(document.querySelectorAll('label'));
      const lbl = labels.find((l) => (l.textContent || '').toLowerCase().includes(needle));
      if (lbl) {
        const forId = lbl.getAttribute('for');
        target = forId
          ? document.getElementById(forId)
          : lbl.querySelector('input, textarea') || lbl.parentElement?.querySelector('input, textarea') || null;
      }
    }
    if (!target) return false;
    document.querySelectorAll('[data-e2e-last-set]').forEach((n) => n.removeAttribute('data-e2e-last-set'));
    target.setAttribute('data-e2e-last-set', '1');
    const proto = target.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(target, ${JSON.stringify(value)});
    else target.value = ${JSON.stringify(value)};
    if (target._valueTracker) target._valueTracker.setValue(${JSON.stringify(value)} === '' ? '__e2e__' : '');
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`));
  assert.ok(found, `Could not find input matching "${pattern}"`);
  await ensureLastSetValue(cdp, value);
}

export async function selectByLabelOrId(
  cdp: BrowserSession,
  labelPattern: string,
  optionValue: string
): Promise<void> {
  const ok = await pollTruthy(() => cdp.evaluate<boolean>(`(() => {
    const needle = ${JSON.stringify(labelPattern)}.toLowerCase();
    const selects = Array.from(document.querySelectorAll('select'));
    let target = selects.find((el) => {
      const aria = (el.getAttribute('aria-label') || '').toLowerCase();
      const id = (el.getAttribute('id') || '').toLowerCase();
      return aria.includes(needle) || id.includes(needle);
    });
    if (!target) {
      const labels = Array.from(document.querySelectorAll('label'));
      const lbl = labels.find((l) => (l.textContent || '').toLowerCase().includes(needle));
      if (lbl) {
        const forId = lbl.getAttribute('for');
        target = forId
          ? document.getElementById(forId)
          : lbl.querySelector('select') || lbl.parentElement?.querySelector('select') || null;
      }
    }
    if (!target) return false;
    document.querySelectorAll('[data-e2e-last-set]').forEach((n) => n.removeAttribute('data-e2e-last-set'));
    target.setAttribute('data-e2e-last-set', '1');
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    if (setter) setter.call(target, ${JSON.stringify(optionValue)});
    else target.value = ${JSON.stringify(optionValue)};
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`));
  assert.ok(ok, `Could not find select matching "${labelPattern}"`);
  // Controlled selects revert to state when React has not hydrated yet: verify and retry.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const persisted = await cdp.evaluate<boolean>(`(() => {
      const el = document.querySelector('[data-e2e-last-set="1"]');
      return Boolean(el && el.value === ${JSON.stringify(optionValue)});
    })()`);
    if (persisted) return;
    await pollTruthy(() => cdp.evaluate<boolean>(`(() => {
      const el = document.querySelector('[data-e2e-last-set="1"]');
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(optionValue)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`));
  }
}

export async function setInputValueReact(
  cdp: BrowserSession,
  selector: string,
  value: string
): Promise<void> {
  const ok = await cdp.evaluate<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto =
      el.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT'
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, ${JSON.stringify(value)});
    else el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.ok(ok, `Could not find input for setInputValueReact: ${selector}`);
}

export async function assertMinTouchTarget(
  box: BoundingBox | null,
  label: string,
  minWidth = 44,
  minHeight = 44
): Promise<void> {
  assert.ok(box, `Expected bounding box for "${label}"`);
  assert.ok(
    box.width >= minWidth && box.height >= minHeight,
    `Touch target "${label}" too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px (required >= ${minWidth}x${minHeight}px)`
  );
}

export async function assertBranchSelectorLayout(
  cdp: BrowserSession,
  isMobile: boolean
): Promise<void> {
  await waitForBodyText(cdp, I18N_LABELS.es.branchModalTitle);
  const layout = await cdp.evaluate<{
    gpsBox: BoundingBox | null;
    mapBox: BoundingBox | null;
    deliveryBox: BoundingBox | null;
    pickupBox: BoundingBox | null;
  }>(`(() => {
    const findBtn = (txt) => {
      const needle = txt.toLowerCase();
      const el = Array.from(document.querySelectorAll('button, [role="button"]')).find((b) => {
        const style = window.getComputedStyle(b);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const r = b.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const combined = (
          (b.textContent || '') + ' ' +
          (b.getAttribute('aria-label') || '') + ' ' +
          (b.getAttribute('title') || '')
        ).replace(/\\s+/g, ' ').trim().toLowerCase();
        return combined.includes(needle);
      });
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
    };
    const gpsBox = findBtn(${JSON.stringify(I18N_LABELS.es.useCurrentLocation)});
    const deliveryBox = findBtn(${JSON.stringify(I18N_LABELS.es.deliveryMode)});
    const pickupBox = findBtn(${JSON.stringify(I18N_LABELS.es.pickupMode)});
    const mapCandidates = [
      document.querySelector('[data-testid="branch-map-container"]'),
      document.querySelector('[aria-label*="mapa" i]'),
      document.querySelector('.gm-style'),
      ...Array.from(document.querySelectorAll('div, section')).filter((el) => {
        const id = (el.id || '').toLowerCase();
        const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
        return (id.includes('map') || cls.includes('map')) && el.getBoundingClientRect().height >= 80;
      })
    ].filter(Boolean);
    const mapEl = mapCandidates.find((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    let mapBox = null;
    if (mapEl) {
      const r = mapEl.getBoundingClientRect();
      mapBox = { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
    }
    return { gpsBox, mapBox, deliveryBox, pickupBox };
  })()`);

  assert.ok(layout.gpsBox, 'BranchSelector must render "Usar mi ubicación actual" button');
  assert.ok(
    layout.mapBox && layout.mapBox.width > 0 && layout.mapBox.height > 0,
    'BranchSelector must render a visible non-zero map container'
  );
  assert.ok(
    layout.mapBox.top >= layout.gpsBox.bottom - 4,
    `Map container (top=${layout.mapBox.top}) must be positioned directly below GPS button (bottom=${layout.gpsBox.bottom})`
  );

  if (isMobile) {
    await assertMinTouchTarget(layout.deliveryBox, 'Delivery a Domicilio');
    await assertMinTouchTarget(layout.pickupBox, 'Retiro en Local');
    await cdp.assertNoHorizontalOverflow();
  }
}

export function assertCsvUtf8BomSemicolon(csvText: string): void {
  assert.ok(csvText.startsWith('\uFEFF'), 'CSV export must start with UTF-8 BOM (\\uFEFF)');
  const firstLine = csvText.slice(1).split(/\r?\n/)[0] ?? '';
  assert.ok(firstLine.includes(';'), `CSV header must use semicolon delimiter: ${firstLine}`);
}

export async function openProductCard(cdp: BrowserSession, productName: string): Promise<void> {
  await waitForBodyText(cdp, productName);
  const box = await cdp.evaluate<BoundingBox | null>(`(() => {
    const needle = ${JSON.stringify(productName)}.replace(/\\s+/g, ' ').trim().toLowerCase();
    const root = document.querySelector('#main-content') || document;
    const articles = Array.from(root.querySelectorAll('article'));
    const card = articles.find((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const h3 = el.querySelector('h3');
      const title = (h3 ? h3.textContent : el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
      return title.includes(needle);
    });
    if (!card) return null;
    const btn = card.querySelector('button');
    const target = btn && !btn.disabled ? btn : card;
    target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = target.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
  })()`);
  assert.ok(box, `Expected visible product card <article> for "${productName}"`);
  await cdp.click(box.left + box.width / 2, box.top + box.height / 2);
}

export async function loginAdminViaUi(
  cdp: BrowserSession,
  baseUrl: string,
  email: string,
  password: string
): Promise<void> {
  await cdp.navigate(`${baseUrl}/admin/login`);
  await waitForBodyText(cdp, I18N_LABELS.es.adminPortalTitle);
  await fillInputByLabelOrPlaceholder(cdp, 'correo', email);
  await fillInputByLabelOrPlaceholder(cdp, 'contraseña', password);
  await clickElementByText(cdp, I18N_LABELS.es.adminSubmit);
  await cdp.waitFor(`!window.location.pathname.endsWith('/admin/login')`, 8000);
}

/**
 * Polls the stub backend request log until a matching request is recorded.
 * UI mutations are async, so asserting right after a click is racy.
 */
export async function waitForStubRequest(
  stub: { getRequests: () => RecordedRequest[] },
  predicate: (r: RecordedRequest) => boolean,
  description = 'matching request',
  timeoutMs = 6000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (stub.getRequests().some(predicate)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`Timed out waiting for stub ${description}`);
}

/**
 * Fills an input resolved by an exact (trimmed, case-insensitive, asterisk-stripped) label text.
 * Needed when one label/placeholder is a substring of another (e.g. "Nueva contraseña" vs
 * "Confirmar nueva contraseña").
 */
export async function fillInputByExactLabel(
  cdp: BrowserSession,
  label: string,
  value: string
): Promise<void> {
  const found = await pollTruthy(() => cdp.evaluate<boolean>(`(() => {
    const needle = ${JSON.stringify(label)}.trim().toLowerCase();
    const norm = (s) => (s || '').replace(/[*]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const lbl = Array.from(document.querySelectorAll('label')).find((l) => {
      const own = norm(Array.from(l.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ')) || norm(l.textContent);
      return own === needle;
    });
    if (!lbl) return false;
    const forId = lbl.getAttribute('for');
    const target = forId ? document.getElementById(forId) : lbl.querySelector('input, textarea');
    if (!target) return false;
    document.querySelectorAll('[data-e2e-last-set]').forEach((n) => n.removeAttribute('data-e2e-last-set'));
    target.setAttribute('data-e2e-last-set', '1');
    const proto = target.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(target, ${JSON.stringify(value)});
    else target.value = ${JSON.stringify(value)};
    if (target._valueTracker) target._valueTracker.setValue(${JSON.stringify(value)} === '' ? '__e2e__' : '');
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`));
  assert.ok(found, `Could not find input with exact label "${label}"`);
  await ensureLastSetValue(cdp, value);
}

/**
 * Clicks an element and retries the click until `expectText` shows up. Guards against clicks
 * that land before React hydration attached the handlers (dev-mode compile can be slow).
 */
export async function clickUntilText(
  cdp: BrowserSession,
  clickText: string,
  expectText: string,
  attempts = 4
): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    await clickElementByText(cdp, clickText);
    try {
      await waitForBodyText(cdp, expectText, 2500);
      return;
    } catch (_err) {
      // retry click
    }
  }
  await waitForBodyText(cdp, expectText);
}

/** Controlled inputs revert pre-hydration: verify the last programmatic value stuck and retry. */
async function ensureLastSetValue(cdp: BrowserSession, value: string): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const ok = await cdp.evaluate<boolean>(`(() => {
      const el = document.querySelector('[data-e2e-last-set="1"]');
      return Boolean(el && el.value === ${JSON.stringify(value)});
    })()`);
    if (ok) return;
    await cdp.evaluate<boolean>(`(() => {
      const el = document.querySelector('[data-e2e-last-set="1"]');
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(value)});
      if (el._valueTracker) el._valueTracker.setValue(${JSON.stringify(value)} === '' ? '__e2e__' : '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  }
}
