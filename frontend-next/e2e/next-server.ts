import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

export interface NextServerOptions {
  frontendDir: string;
  mode: 'start' | 'dev';
  port: number;
  stubPort: number;
  backendUrl?: string;
}

interface RoutesManifestRewrite {
  source?: string;
  destination?: string;
}

export function detectBakedBackendPort(frontendDir: string): number {
  const manifestPath = path.join(frontendDir, '.next', 'routes-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return 3001;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      rewrites?:
        | RoutesManifestRewrite[]
        | {
            afterFiles?: RoutesManifestRewrite[];
            beforeFiles?: RoutesManifestRewrite[];
            fallback?: RoutesManifestRewrite[];
          };
    };
    const rewrites = raw.rewrites;
    const list: RoutesManifestRewrite[] = Array.isArray(rewrites)
      ? rewrites
      : [
          ...(rewrites?.beforeFiles ?? []),
          ...(rewrites?.afterFiles ?? []),
          ...(rewrites?.fallback ?? [])
        ];
    const apiRule = list.find((r) => r.source?.includes('/api'));
    if (apiRule?.destination) {
      const m = apiRule.destination.match(/^https?:\/\/[^:/]+:(\d+)/);
      if (m) return Number(m[1]);
    }
  } catch (_err) {
    return 3001;
  }
  return 3001;
}

function probeHttpStatus(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class NextServerManager {
  private child: ChildProcess | null = null;
  private baseUrl = '';
  private sigHandlersRegistered = false;

  async start(opts: NextServerOptions): Promise<string> {
    if (this.child) return this.baseUrl;

    const nextBin = path.join(opts.frontendDir, 'node_modules', 'next', 'dist', 'bin', 'next');
    if (!fs.existsSync(nextBin)) {
      throw new Error(`Next.js binary not found at ${nextBin}`);
    }

    const args =
      opts.mode === 'dev'
        ? [nextBin, 'dev', '--turbopack', '-H', '127.0.0.1', '-p', String(opts.port)]
        : [nextBin, 'start', '-H', '127.0.0.1', '-p', String(opts.port)];

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v === undefined) continue;
      const upper = k.toUpperCase();
      if (upper === 'HTTP_PROXY' || upper === 'HTTPS_PROXY') continue;
      env[k] = v;
    }
    env.NO_PROXY = '*';
    env.BACKEND_INTERNAL_URL = opts.backendUrl || `http://127.0.0.1:${opts.stubPort}`;

    const child = spawn(process.execPath, args, {
      cwd: opts.frontendDir,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    this.child = child;
    this.registerSignalCleanup();

    let logs = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      logs += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      logs += chunk.toString('utf8');
    });

    const targetUrl = `http://127.0.0.1:${opts.port}`;
    this.baseUrl = targetUrl;

    const deadline = Date.now() + 40000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`Next.js exited prematurely (${child.exitCode}): ${logs}`);
      }
      try {
        const status = await probeHttpStatus(targetUrl);
        if (status > 0 && status < 500) {
          return targetUrl;
        }
      } catch (_err) {
        // retry until ready
      }
      await sleep(250);
    }

    await this.stop();
    throw new Error(`Timed out waiting for Next.js at ${targetUrl}. Logs: ${logs}`);
  }

  async stop(): Promise<void> {
    if (!this.child) return;
    const pid = this.child.pid;
    this.child = null;
    if (pid) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch (_err) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch (_inner) {
          // already terminated
        }
      }
    }
    await sleep(100);
  }

  private registerSignalCleanup(): void {
    if (this.sigHandlersRegistered) return;
    this.sigHandlersRegistered = true;
    const cleanup = () => {
      if (this.child?.pid) {
        try {
          process.kill(-this.child.pid, 'SIGKILL');
        } catch (_err) {
          // ignore
        }
      }
    };
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
  }
}
