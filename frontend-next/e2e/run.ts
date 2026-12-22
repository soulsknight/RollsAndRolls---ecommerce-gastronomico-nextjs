import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpClient } from './cdp-client.ts';
import { detectBakedBackendPort, NextServerManager } from './next-server.ts';
import { StubBackend } from './stub-backend.ts';
import { TIER1_TESTS } from './specs/tier1-features.ts';
import { TIER2_TESTS } from './specs/tier2-boundaries.ts';
import { TIER3_TESTS } from './specs/tier3-combinations.ts';
import { TIER4_TESTS } from './specs/tier4-journeys.ts';
import type { FeatureId, RegisteredTest, TestRunResult, TierId } from './types.ts';

interface CliOptions {
  tier: TierId | 'all';
  mode: 'start' | 'dev';
  feature: FeatureId | null;
  listOnly: boolean;
  help: boolean;
}

const VALID_FEATURES = new Set<FeatureId>([
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10',
  'F11', 'F12', 'F13', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20', 'F21'
]);

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    tier: 'all',
    mode: 'start',
    feature: null,
    listOnly: false,
    help: false
  };

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--list') {
      opts.listOnly = true;
    } else if (arg.startsWith('--tier=')) {
      const val = arg.slice('--tier='.length).toLowerCase();
      if (val === '1' || val === 'tier1') opts.tier = 'tier1';
      else if (val === '2' || val === 'tier2') opts.tier = 'tier2';
      else if (val === '3' || val === 'tier3') opts.tier = 'tier3';
      else if (val === '4' || val === 'tier4') opts.tier = 'tier4';
      else if (val === 'all') opts.tier = 'all';
      else throw new Error(`Invalid --tier value "${val}". Expected 1|2|3|4|all.`);
    } else if (arg.startsWith('--mode=')) {
      const val = arg.slice('--mode='.length).toLowerCase();
      if (val === 'dev' || val === 'start') opts.mode = val;
      else throw new Error(`Invalid --mode value "${val}". Expected start|dev.`);
    } else if (arg.startsWith('--feature=')) {
      const val = arg.slice('--feature='.length).toUpperCase() as FeatureId;
      if (!VALID_FEATURES.has(val)) {
        throw new Error(`Invalid --feature value "${val}". Expected F1..F21.`);
      }
      opts.feature = val;
    } else {
      throw new Error(`Unknown CLI argument "${arg}". Run with --help for usage.`);
    }
  }
  return opts;
}

function selectTests(opts: CliOptions): RegisteredTest[] {
  let pool: RegisteredTest[] = [];
  if (opts.tier === 'all' || opts.tier === 'tier1') pool = pool.concat(TIER1_TESTS);
  if (opts.tier === 'all' || opts.tier === 'tier2') pool = pool.concat(TIER2_TESTS);
  if (opts.tier === 'all' || opts.tier === 'tier3') pool = pool.concat(TIER3_TESTS);
  if (opts.tier === 'all' || opts.tier === 'tier4') pool = pool.concat(TIER4_TESTS);

  if (process.env.E2E_TEST_ID) {
    pool = pool.filter((t) => t.id === process.env.E2E_TEST_ID);
  }
  if (opts.feature) {
    const targetFeature = opts.feature;
    pool = pool.filter((t) => t.feature === targetFeature || t.featuresCovered.includes(targetFeature));
  }
  return pool;
}

function printUsage(): void {
  console.log(`Usage: node e2e/run.ts [options]
Options:
  --tier=1|2|3|4|all    Select test tier (default: all)
  --mode=start|dev      Next.js server mode (default: start)
  --feature=F1..F21     Filter tests covering a specific feature
  --list                Print registered tests and exit 0
  --help                Show this help message`);
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const tests = selectTests(opts);
  if (opts.listOnly) {
    for (const t of tests) {
      console.log(`${t.id} | ${t.tier} | ${t.feature} | [${t.viewports.join(',')}] | ${t.title}`);
    }
    console.log(`Total registered tests: ${tests.length}`);
    return;
  }

  const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const externalTargetUrl = process.env.E2E_TARGET_URL || '';
  const externalApiUrl = process.env.E2E_API_URL || '';

  const stub = externalApiUrl ? null : new StubBackend();
  const nextMgr = externalTargetUrl ? null : new NextServerManager();
  const cdp = new CdpClient();

  let baseUrl = externalTargetUrl;
  let apiUrl = externalApiUrl;
  let shuttingDown = false;

  const cleanupResources = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await cdp.close();
    if (nextMgr) await nextMgr.stop();
    if (stub) await stub.stop();
  };

  const onSignal = (code: number) => {
    void cleanupResources().finally(() => {
      process.exit(code);
    });
  };
  process.once('SIGINT', () => onSignal(130));
  process.once('SIGTERM', () => onSignal(143));

  try {
    let stubPort = opts.mode === 'dev' ? 3011 : detectBakedBackendPort(frontendDir);
    if (stub) {
      await stub.start(stubPort);
      apiUrl = stub.getBaseUrl();
    } else if (externalApiUrl) {
      try {
        const parsed = new URL(externalApiUrl);
        if (parsed.port) {
          stubPort = Number(parsed.port);
        } else {
          stubPort = parsed.protocol === 'https:' ? 443 : 80;
        }
      } catch (_err) {
        // keep default stubPort fallback if externalApiUrl cannot be parsed
      }
    }

    if (nextMgr) {
      const nextPort = Number(process.env.E2E_NEXT_PORT || 3012);
      baseUrl = await nextMgr.start({
        frontendDir,
        mode: opts.mode,
        port: nextPort,
        stubPort,
        backendUrl: apiUrl || undefined
      });
    }

    const targetOrigin = baseUrl ? new URL(baseUrl).origin : undefined;

    await cdp.launch();

    const results: TestRunResult[] = [];
    for (const testCase of tests) {
      if (stub) stub.reset();
      // Detach the previous page so lingering admin polling cannot hit 401s after cookie reset
      await cdp.navigate('about:blank');
      await cdp.clearStorage(targetOrigin);
      await cdp.clearCookies();
      await cdp.setCookieConsentSeed(!/cookie/i.test(`${testCase.title} ${testCase.id}`));
      await cdp.setExtraHeaders({});
      await cdp.resetEmulatedMedia();
      cdp.clearTelemetry();
      if (testCase.viewports[0] === 'mobile') {
        await cdp.setViewport(375, 812, true);
      } else {
        await cdp.setViewport(1440, 900, false);
      }

      const startedAt = Date.now();
      try {
        await testCase.run({
          baseUrl,
          apiUrl,
          cdp,
          stub: stub ? stub.getController() : null
        });
        results.push({
          id: testCase.id,
          tier: testCase.tier,
          feature: testCase.feature,
          title: testCase.title,
          passed: true,
          durationMs: Date.now() - startedAt
        });
        console.log(`PASS ${testCase.id} (${Date.now() - startedAt}ms) - ${testCase.title}`);
      } catch (err) {
        const msg = err instanceof Error ? err.stack || err.message : String(err);
        results.push({
          id: testCase.id,
          tier: testCase.tier,
          feature: testCase.feature,
          title: testCase.title,
          passed: false,
          durationMs: Date.now() - startedAt,
          error: msg
        });
        console.error(`FAIL ${testCase.id} (${Date.now() - startedAt}ms) - ${testCase.title}\n  ${msg}`);
        if (process.env.E2E_DEBUG_DOM) {
          try {
            const snap = await cdp.evaluate<string>(
              `location.pathname + ' :: ' + document.body.innerText.replace(/\\s+/g,' ').slice(0, ${Number(process.env.E2E_DEBUG_DOM_LEN || 900)})`
            );
            console.error(`  DOM> ${snap}`);
            if (stub) {
              const reqs = stub.getController().getRequests().slice(-10).map((r) => `${r.method} ${r.path}`);
              console.error(`  REQS> ${reqs.join(' | ')}`);
            }
          } catch (_e) {
            // ignore
          }
        }
      }
    }

    const passed = results.filter((r) => r.passed).length;
    const failed = results.length - passed;
    console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed.`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await cleanupResources();
  }
}

void main().catch((err) => {
  console.error('E2E RUNNER CRASHED:', err);
  process.exit(1);
});
