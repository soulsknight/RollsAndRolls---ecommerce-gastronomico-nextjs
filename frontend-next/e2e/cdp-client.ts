import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { BoundingBox, BrowserSession } from './types.ts';

interface PendingCommand {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
}

interface CdpTargetInfo {
  id: string;
  type: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

function httpGetJson<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(JSON.parse(text) as T);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
    req.on('error', reject);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const KEY_DEFINITIONS: Record<string, { code: string; keyCode: number }> = {
  Escape: { code: 'Escape', keyCode: 27 },
  Enter: { code: 'Enter', keyCode: 13 },
  Tab: { code: 'Tab', keyCode: 9 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  Backspace: { code: 'Backspace', keyCode: 8 }
};

const IGNORED_EXTERNAL_LOG_URL_RE =
  /^https:\/\/(maps\.googleapis\.com|www\.googleapis\.com|challenges\.cloudflare\.com)\//;
const IGNORED_EXTERNAL_LOG_TEXT_RE =
  /https:\/\/(maps\.googleapis\.com|www\.googleapis\.com|challenges\.cloudflare\.com)\//;

/** Deterministic offline replacement for Nominatim geocoding used by the storefront address search. */
function stubNominatimResponse(rawUrl: string): unknown {
  const url = new URL(rawUrl);
  const sanFernando = {
    place_id: 910001,
    display_name: 'Avenida Manuel Rodríguez 700, San Fernando, Chile',
    lat: '-34.584',
    lon: '-70.989',
    address: { road: 'Avenida Manuel Rodríguez', house_number: '700', city: 'San Fernando' }
  };
  const rancagua = {
    place_id: 910002,
    display_name: 'Avenida Bernardo O’Higgins 450, Rancagua, Chile',
    lat: '-34.1704',
    lon: '-70.7407',
    address: { road: 'Avenida Bernardo O’Higgins', house_number: '450', city: 'Rancagua' }
  };
  if (url.pathname.startsWith('/reverse')) {
    const lat = Number(url.searchParams.get('lat') ?? '0');
    return lat < -34.4 ? sanFernando : rancagua;
  }
  const q = (url.searchParams.get('q') ?? '').toLowerCase();
  if (q.includes('manuel') || q.includes('fernando')) return [sanFernando];
  if (q.includes('bernardo') || q.includes('higgins') || q.includes('rancagua')) return [rancagua];
  return [];
}

export class CdpClient implements BrowserSession {
  private chromeProc: ChildProcess | null = null;
  private userDataDir: string | null = null;
  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCommand>();
  private eventWaiters = new Map<string, Array<(params: Record<string, unknown>) => void>>();
  private viewportWidth = 1440;

  private consoleErrors: string[] = [];
  private pageExceptions: string[] = [];
  private logErrors: Array<{ text: string; url: string }> = [];
  private httpErrors: Array<{ url: string; status: number }> = [];
  private allowedStatuses: Array<{ substring: string; status: number }> = [];

  async launch(): Promise<void> {
    if (this.ws) return;
    const chromePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e_chrome_'));
    this.userDataDir = userDataDir;

    const childEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v === undefined) continue;
      const upper = k.toUpperCase();
      if (upper === 'HTTP_PROXY' || upper === 'HTTPS_PROXY') continue;
      childEnv[k] = v;
    }
    childEnv.NO_PROXY = '*';

    const args = [
      '--headless=new',
      '--window-size=1440,900',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-proxy-server',
      'about:blank'
    ];

    const proc = spawn(chromePath, args, {
      env: childEnv,
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe']
    });
    this.chromeProc = proc;

    const port = await new Promise<number>((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for Chrome DevTools port. stderr=${stderrBuf}`));
      }, 15000);

      proc.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited prematurely (${String(code)}): ${stderrBuf}`));
      });

      proc.stderr?.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
        const match = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (match) {
          clearTimeout(timer);
          resolve(Number(match[1]));
        }
      });
    });

    let targetWsUrl: string | undefined;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const targets = await httpGetJson<CdpTargetInfo[]>(`http://127.0.0.1:${port}/json/list`);
      const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget?.webSocketDebuggerUrl) {
        targetWsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
      await sleep(100);
    }
    if (!targetWsUrl) {
      throw new Error('Could not find Chrome page target WebSocket URL');
    }

    const ws = new WebSocket(targetWsUrl);
    this.ws = ws;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket connect timeout')), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', (ev) => {
        clearTimeout(timer);
        reject(new Error(`WebSocket error: ${String(ev)}`));
      });
    });

    ws.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data);
      const msg = JSON.parse(raw) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: { message: string };
        method?: string;
        params?: Record<string, unknown>;
      };

      if (typeof msg.id === 'number') {
        const waiter = this.pending.get(msg.id);
        if (waiter) {
          this.pending.delete(msg.id);
          if (msg.error) {
            waiter.reject(new Error(msg.error.message));
          } else {
            waiter.resolve(msg.result ?? {});
          }
        }
        return;
      }

      if (msg.method) {
        this.handleEvent(msg.method, msg.params ?? {});
      }
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Network.enable');
    // Stub the external Google Maps SDK so the fake E2E key never reaches Google
    // (avoids InvalidKeyMapError). The stub triggers the app's own gm_authFailure fallback.
    await this.send('Fetch.enable', {
      patterns: [
        { urlPattern: 'https://maps.googleapis.com/maps/api/js*', requestStage: 'Request' },
        { urlPattern: 'https://nominatim.openstreetmap.org/*', requestStage: 'Request' }
      ]
    });
    await this.setViewport(1440, 900, false);
  }

  private handleEvent(method: string, params: Record<string, unknown>): void {
    if (method === 'Fetch.requestPaused') {
      const requestId = String(params.requestId ?? '');
      const req = (params.request ?? {}) as Record<string, unknown>;
      const reqUrl = typeof req.url === 'string' ? req.url : '';
      const isNominatim = reqUrl.startsWith('https://nominatim.openstreetmap.org/');
      const bodyText = isNominatim
        ? JSON.stringify(stubNominatimResponse(reqUrl))
        : 'window.setTimeout(function(){if(typeof window.gm_authFailure==="function"){window.gm_authFailure();}},0);';
      void this.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: isNominatim ? 'application/json' : 'application/javascript' },
          { name: 'Access-Control-Allow-Origin', value: '*' }
        ],
        body: Buffer.from(bodyText).toString('base64')
      }).catch(() => undefined);
      return;
    }
    if (method === 'Runtime.consoleAPICalled') {
      const type = params.type;
      if (type === 'error') {
        const args = Array.isArray(params.args) ? params.args : [];
        const text = args
          .map((a) => {
            const rec = a as Record<string, unknown>;
            return typeof rec.value === 'string'
              ? rec.value
              : typeof rec.description === 'string'
                ? rec.description
                : JSON.stringify(rec.value ?? rec);
          })
          .join(' ');
        this.consoleErrors.push(text);
      }
    } else if (method === 'Runtime.exceptionThrown') {
      const details = params.exceptionDetails as Record<string, unknown> | undefined;
      const exception = details?.exception as Record<string, unknown> | undefined;
      const msg =
        (typeof exception?.description === 'string' && exception.description) ||
        (typeof details?.text === 'string' && details.text) ||
        'Uncaught runtime exception';
      this.pageExceptions.push(msg);
    } else if (method === 'Log.entryAdded') {
      const entry = params.entry as Record<string, unknown> | undefined;
      if (entry?.level === 'error') {
        const text = String(entry.text ?? 'Browser log error');
        const url = typeof entry.url === 'string' ? entry.url : '';
        const httpStatusMatch = text.match(/the server responded with a status of (\d+)/i);
        const httpStatus = httpStatusMatch ? Number(httpStatusMatch[1]) : 0;
        const isAllowedHttp =
          httpStatus > 0 &&
          this.allowedStatuses.some(
            (rule) =>
              rule.status === httpStatus &&
              (url.includes(rule.substring) || text.includes(rule.substring))
          );
        if (
          !isAllowedHttp &&
          !IGNORED_EXTERNAL_LOG_URL_RE.test(url) &&
          !IGNORED_EXTERNAL_LOG_TEXT_RE.test(text)
        ) {
          this.logErrors.push({ text, url });
        }
      }
    } else if (method === 'Network.responseReceived') {
      const resp = params.response as Record<string, unknown> | undefined;
      const url = typeof resp?.url === 'string' ? resp.url : '';
      const status = typeof resp?.status === 'number' ? resp.status : 0;
      if (status >= 500 || status === 404) {
        const isAllowed = this.allowedStatuses.some(
          (rule) => rule.status === status && url.includes(rule.substring)
        );
        if (!isAllowed) {
          this.httpErrors.push({ url, status });
        }
      }
    }

    const waiters = this.eventWaiters.get(method);
    if (waiters && waiters.length > 0) {
      this.eventWaiters.delete(method);
      for (const fn of waiters) {
        fn(params);
      }
    }
  }

  private waitForEvent(method: string, timeoutMs: number): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      const list = this.eventWaiters.get(method) ?? [];
      list.push((params) => {
        clearTimeout(timer);
        resolve(params);
      });
      this.eventWaiters.set(method, list);
    });
  }

  async send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error(`CDP WebSocket is not open (calling ${method})`);
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command timed out: ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });
      this.ws?.send(JSON.stringify({ id, method, params }));
    });
  }

  async setViewport(width: number, height: number, isMobile = false): Promise<void> {
    this.viewportWidth = width;
    try {
      const { windowId } = await this.send('Browser.getWindowForTarget', {});
      await this.send('Browser.setWindowBounds', {
        windowId,
        bounds: { width, height, windowState: 'normal' }
      });
    } catch {
      // Fallback to Emulation.setDeviceMetricsOverride alone
    }
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: isMobile ? 2 : 1,
      mobile: isMobile
    });
  }

  async resetEmulatedMedia(): Promise<void> {
    await this.send('Emulation.setEmulatedMedia', { media: '', features: [] });
  }

  private consentSeedScriptId: string | null = null;

  /**
   * Pre-seeds cookie_consent in localStorage on every new document so the fixed bottom
   * CookieBanner never overlays footer/cart controls. Disabled for cookie-specific tests.
   */
  async setCookieConsentSeed(enabled: boolean): Promise<void> {
    if (this.consentSeedScriptId) {
      await this.send('Page.removeScriptToEvaluateOnNewDocument', {
        identifier: this.consentSeedScriptId
      });
      this.consentSeedScriptId = null;
    }
    if (!enabled) return;
    const res = await this.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try{if(!window.localStorage.getItem('cookie_consent')){window.localStorage.setItem('cookie_consent',JSON.stringify({essential:true,analytics:false,marketing:false,updatedAt:new Date().toISOString()}));}}catch(e){}`
    });
    this.consentSeedScriptId = typeof res.identifier === 'string' ? res.identifier : null;
  }

  async setExtraHeaders(headers: Record<string, string>): Promise<void> {
    await this.send('Network.setExtraHTTPHeaders', { headers });
  }

  async setCookie(cookie: {
    name: string;
    value: string;
    domain?: string;
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: 'Strict' | 'Lax' | 'None';
  }): Promise<void> {
    const res = await this.send('Network.setCookie', {
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain ?? '127.0.0.1',
      path: cookie.path ?? '/',
      httpOnly: cookie.httpOnly ?? false,
      secure: cookie.secure ?? false,
      sameSite: cookie.sameSite ?? 'Lax'
    });
    if (res.success === false) {
      throw new Error(`Failed to set cookie ${cookie.name}`);
    }
  }

  async clearCookies(): Promise<void> {
    await this.send('Network.clearBrowserCookies');
  }

  async clearStorage(origin?: string): Promise<void> {
    if (origin) {
      try {
        await this.send('Storage.clearDataForOrigin', {
          origin,
          storageTypes: 'local_storage,session_storage'
        });
      } catch (_err) {
        // ignore if origin unsupported
      }
    }
    await this.evaluate(`(() => {
      try {
        window.localStorage.clear();
        window.sessionStorage.clear();
      } catch (_err) {
        // ignore about:blank SecurityError
      }
    })()`);
  }

  async navigate(url: string, timeoutMs = 15000): Promise<void> {
    const loadPromise = this.waitForEvent('Page.loadEventFired', timeoutMs);
    loadPromise.catch(() => undefined);
    const navRes = await this.send('Page.navigate', { url });
    if (typeof navRes.errorText === 'string' && navRes.errorText.length > 0) {
      throw new Error(`Navigation to ${url} failed: ${navRes.errorText}`);
    }
    await loadPromise;
    await this.waitFor(`document.readyState === 'complete'`, 5000);
    await sleep(150);
  }

  async evaluate<T>(expression: string): Promise<T> {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res.exceptionDetails) {
      const details = res.exceptionDetails as Record<string, unknown>;
      const ex = details.exception as Record<string, unknown> | undefined;
      throw new Error(
        `Runtime.evaluate exception: ${String(ex?.description ?? details.text ?? 'Unknown error')}`
      );
    }
    const resultObj = res.result as Record<string, unknown> | undefined;
    return resultObj?.value as T;
  }

  async waitFor(predicateExpression: string, timeoutMs = 8000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ok = await this.evaluate<boolean>(`Boolean(${predicateExpression})`);
      if (ok) return;
      await sleep(75);
    }
    throw new Error(`Timed out waiting for predicate: ${predicateExpression}`);
  }

  async click(x: number, y: number): Promise<void> {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1
    });
  }

  async clickSelector(selector: string): Promise<void> {
    const box = await this.evaluate<BoundingBox | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return null;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
    })()`);
    if (!box || box.width <= 0 || box.height <= 0) {
      throw new Error(`Element not found or not visible for clickSelector: ${selector}`);
    }
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    await this.evaluate<void>(
      `(() => { window.__e2eClickFired = false; document.addEventListener('click', () => { window.__e2eClickFired = true; }, { capture: true, once: true }); })()`
    );
    await this.click(cx, cy);
    const fired = await this.evaluate<boolean>(`Boolean(window.__e2eClickFired)`);
    if (!fired) {
      await this.evaluate<void>(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && (el === hit || el.contains(hit))) {
          el.click();
        }
      })()`);
    }
  }

  async typeText(text: string): Promise<void> {
    for (const ch of text) {
      await this.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        text: ch
      });
      await this.send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        text: ch
      });
    }
  }

  async pressKey(key: string): Promise<void> {
    const def = KEY_DEFINITIONS[key];
    const code = def?.code ?? key;
    const windowsVirtualKeyCode = def?.keyCode ?? 0;
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key,
      code,
      windowsVirtualKeyCode
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode
    });
  }

  async getBoundingBox(selector: string): Promise<BoundingBox | null> {
    return this.evaluate<BoundingBox | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
    })()`);
  }

  async assertNoHorizontalOverflow(): Promise<void> {
    const metrics = await this.evaluate<{
      scrollWidth: number;
      innerWidth: number;
      clientWidth: number;
      offenders: string[];
    }>(`({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      clientWidth: document.documentElement.clientWidth,
      offenders: Array.from(document.querySelectorAll('*'))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > Math.min(window.innerWidth, document.documentElement.clientWidth) + 1;
        })
        .slice(0, 6)
        .map((el) => el.tagName + (el.id ? '#' + el.id : '') + ' right=' + Math.round(el.getBoundingClientRect().right))
    })`);
    const effectiveMaxWidth = Math.min(metrics.innerWidth, metrics.clientWidth, this.viewportWidth);
    assert.ok(
      metrics.scrollWidth <= effectiveMaxWidth,
      `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > effectiveWidth=${effectiveMaxWidth} (innerWidth=${metrics.innerWidth}, clientWidth=${metrics.clientWidth}, viewportWidth=${this.viewportWidth}) offenders=${JSON.stringify(metrics.offenders)}`
    );
  }

  allowHttpStatus(urlSubstring: string, status: number): void {
    this.allowedStatuses.push({ substring: urlSubstring, status });
  }

  clearTelemetry(): void {
    this.consoleErrors = [];
    this.pageExceptions = [];
    this.logErrors = [];
    this.httpErrors = [];
    this.allowedStatuses = [];
  }

  getConsoleErrors(): string[] {
    return [...this.consoleErrors];
  }

  getPageExceptions(): string[] {
    return [...this.pageExceptions];
  }

  getLogErrors(): string[] {
    return this.logErrors.map((e) => (e.url ? `${e.text} (${e.url})` : e.text));
  }

  getHttpErrors(): Array<{ url: string; status: number }> {
    return [...this.httpErrors];
  }

  assertZeroUnexpectedErrors(): void {
    assert.deepEqual(this.consoleErrors, [], `Console errors: ${this.consoleErrors.join(' | ')}`);
    assert.deepEqual(this.pageExceptions, [], `Page exceptions: ${this.pageExceptions.join(' | ')}`);
    const formattedLogs = this.getLogErrors();
    assert.deepEqual(formattedLogs, [], `Log errors: ${formattedLogs.join(' | ')}`);
    assert.deepEqual(
      this.httpErrors,
      [],
      `Unexpected HTTP errors: ${JSON.stringify(this.httpErrors)}`
    );
  }

  async close(): Promise<void> {
    if (this.ws) {
      try {
        this.ws.close();
      } catch (_err) {
        // ignore close error
      }
      this.ws = null;
    }
    if (this.chromeProc) {
      const proc = this.chromeProc;
      this.chromeProc = null;
      const exitPromise = new Promise<void>((resolve) => {
        if (proc.exitCode !== null) {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, 1000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      if (proc.pid) {
        try {
          process.kill(-proc.pid, 'SIGKILL');
        } catch (_err) {
          try {
            proc.kill('SIGKILL');
          } catch (_inner) {
            // already exited
          }
        }
      }
      await exitPromise;
      await sleep(80);
    }
    if (this.userDataDir) {
      const dir = this.userDataDir;
      this.userDataDir = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
          break;
        } catch (_err) {
          await sleep(50);
        }
      }
    }
  }
}
