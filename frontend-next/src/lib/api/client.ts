import type { ApiErrorDetail, ApiErrorPayload, DeliveryQuoteDto } from '@/types/api';

function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const publicBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
    return (publicBase || '/api').replace(/\/$/, '');
  }
  const internalBase = (process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
  return `${internalBase}/api`;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[] | unknown;
  readonly requiresCaptcha?: boolean;
  readonly lockedUntil?: string;
  readonly retryAfterSeconds?: number;
  readonly deliveryQuote?: DeliveryQuoteDto;
  readonly payload: ApiErrorPayload | null;

  constructor(message: string, status: number, payload: ApiErrorPayload | null = null) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = payload?.code || `HTTP_${status}`;
    this.details = payload?.details;
    this.requiresCaptcha = payload?.requiresCaptcha;
    this.lockedUntil = payload?.lockedUntil;
    this.retryAfterSeconds = payload?.retryAfterSeconds;
    this.deliveryQuote = payload?.deliveryQuote;
    this.payload = payload;
  }
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  guestToken?: string | null;
  signal?: AbortSignal;
  cache?: RequestCache;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function buildUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalizedPath}`;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.headers || {})
  };

  if (MUTATING_METHODS.has(method)) {
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }

  if (options.guestToken) {
    headers['X-Guest-Token'] = options.guestToken;
  }

  let bodyPayload: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      delete headers['Content-Type'];
      delete headers['content-type'];
      bodyPayload = options.body;
    } else if (typeof options.body === 'string') {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      bodyPayload = options.body;
    } else {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      bodyPayload = JSON.stringify(options.body);
    }
  }

  const response = await fetch(buildUrl(path), {
    method,
    headers,
    body: bodyPayload,
    credentials: 'include',
    signal: options.signal,
    cache: options.cache
  });

  const contentType = response.headers.get('content-type') || '';
  let parsedPayload: unknown = null;

  if (contentType.includes('application/json')) {
    try {
      parsedPayload = await response.json();
    } catch {
      parsedPayload = null;
    }
  }

  if (!response.ok) {
    const errorPayload =
      parsedPayload && typeof parsedPayload === 'object' ? (parsedPayload as ApiErrorPayload) : null;
    const message = errorPayload?.error || `Error HTTP ${response.status}`;
    throw new ApiClientError(message, response.status, errorPayload);
  }

  return parsedPayload as T;
}

export async function apiUpload<T>(
  path: string,
  formData: FormData,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers || {})
  };

  // Never set Content-Type explicitly on FormData so the browser supplies the multipart boundary.
  delete headers['Content-Type'];
  delete headers['content-type'];

  const response = await fetch(buildUrl(path), {
    method: 'POST',
    headers,
    body: formData,
    credentials: 'include',
    signal: options.signal
  });

  const contentType = response.headers.get('content-type') || '';
  let parsedPayload: unknown = null;

  if (contentType.includes('application/json')) {
    try {
      parsedPayload = await response.json();
    } catch {
      parsedPayload = null;
    }
  }

  if (!response.ok) {
    const errorPayload =
      parsedPayload && typeof parsedPayload === 'object' ? (parsedPayload as ApiErrorPayload) : null;
    const message = errorPayload?.error || `Error al subir archivo (HTTP ${response.status})`;
    throw new ApiClientError(message, response.status, errorPayload);
  }

  return parsedPayload as T;
}

export function buildQueryString(
  params: Record<string, string | number | boolean | null | undefined>
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}
