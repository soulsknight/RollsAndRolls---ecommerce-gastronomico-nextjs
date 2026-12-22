import { NextRequest, NextResponse } from 'next/server';

const SLUG_REGEX = /^[a-z0-9-]+$/i;
const BOOTSTRAP_PROBE_TIMEOUT_MS = 1500;

function extractTenantHost(req: NextRequest): string {
  const forwardedHost = req.headers.get('x-forwarded-host');
  if (forwardedHost) {
    const first = forwardedHost.split(',')[0]?.trim();
    if (first) {
      return first;
    }
  }

  const host = req.headers.get('host');
  if (host) {
    return host.trim();
  }

  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.host) {
        return parsed.host;
      }
    } catch {
      // Ignore malformed Origin header
    }
  }

  return req.nextUrl.host || 'localhost';
}

function extractDevTenantSlug(req: NextRequest): string | null {
  if (process.env.NODE_ENV === 'production') {
    return null;
  }
  const candidate = req.headers.get('x-tenant-slug') || req.nextUrl.searchParams.get('tenant') || '';
  const trimmed = candidate.trim();
  if (trimmed && SLUG_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return null;
}

export async function middleware(req: NextRequest): Promise<NextResponse> {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.delete('x-tenant-slug');
  requestHeaders.delete('x-resolved-tenant-slug');
  requestHeaders.delete('x-resolved-tenant-id');
  requestHeaders.delete('x-tenant-status');

  const tenantHost = extractTenantHost(req);
  const devSlug = extractDevTenantSlug(req);

  requestHeaders.set('x-forwarded-host', tenantHost);
  requestHeaders.set('x-tenant-host', tenantHost);
  if (devSlug) {
    requestHeaders.set('x-tenant-slug', devSlug);
  }

  // Avoid double hop on proxied /api/* requests; forwarding x-forwarded-host is sufficient.
  if (req.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.next({
      request: {
        headers: requestHeaders
      }
    });
  }

  // Probe tenant resolution on page requests with short timeout and graceful offline fallback.
  const backendInternalUrl = (process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
  try {
    const probeHeaders: Record<string, string> = {
      'x-forwarded-host': tenantHost
    };
    if (devSlug) {
      probeHeaders['x-tenant-slug'] = devSlug;
    }

    const res = await fetch(`${backendInternalUrl}/api/store/bootstrap`, {
      method: 'GET',
      headers: probeHeaders,
      cache: 'no-store',
      signal: AbortSignal.timeout(BOOTSTRAP_PROBE_TIMEOUT_MS)
    });

    if (res.ok) {
      const data = (await res.json()) as {
        tenant?: { id?: string; slug?: string; status?: string };
      };
      if (data.tenant?.slug) {
        requestHeaders.set('x-resolved-tenant-slug', data.tenant.slug);
      }
      if (data.tenant?.id) {
        requestHeaders.set('x-resolved-tenant-id', data.tenant.id);
      }
      if (data.tenant?.status) {
        requestHeaders.set('x-tenant-status', data.tenant.status);
      }
    } else if (res.status === 403) {
      requestHeaders.set('x-tenant-status', 'SUSPENDED');
    } else if (res.status === 503) {
      // Modo dedicado: el backend responde 503 TENANT_SUSPENDED (un 503 por BD caída no trae ese código).
      const body = (await res.json().catch(() => null)) as { code?: string } | null;
      if (body?.code === 'TENANT_SUSPENDED') {
        requestHeaders.set('x-tenant-status', 'SUSPENDED');
      }
    }
  } catch {
    // Graceful fallback when backend is offline during build/test
  }

  return NextResponse.next({
    request: {
      headers: requestHeaders
    }
  });
}

export const config = {
  matcher: [
    '/api/:path*',
    '/((?!_next/static|_next/image|favicon\\.ico|assets/|.*\\.(?:svg|png|jpg|jpeg|webp|ico|css|js|map)$).*)'
  ]
};
