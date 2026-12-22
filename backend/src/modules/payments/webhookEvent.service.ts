import crypto from 'node:crypto';
import { Prisma, type WebhookEvent, type WebhookEventStatus, type WebhookProvider } from '@prisma/client';
import type { TenantPrismaClient } from '../../config/tenantPrisma';
import type { WebhookEventPublicDto } from '../../shared/types';

export interface ClaimWebhookEventParams {
  tenantId: string;
  provider: WebhookProvider;
  externalEventId: string;
  eventType: string;
  payloadHash: string;
}

export interface ClaimWebhookEventResult {
  claimed: boolean;
  duplicated: boolean;
  event: WebhookEvent;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function computeWebhookPayloadHash(rawBody: Buffer | undefined, parsedBody: unknown): string {
  if (Buffer.isBuffer(rawBody) && rawBody.length > 0) {
    return crypto.createHash('sha256').update(rawBody).digest('hex');
  }
  const serialized = stableStringify(parsedBody ?? {});
  return crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function deriveMercadoPagoExternalEventId(params: {
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  resourceId?: string | null;
  topic?: string;
  action?: string;
  payloadHash: string;
}): string {
  const rawBodyId = params.body?.id;
  if (rawBodyId !== undefined && rawBodyId !== null && String(rawBodyId).trim() !== '') {
    return String(rawBodyId).trim().slice(0, 180);
  }

  const queryEventId = params.query?.event_id ?? params.query?.notification_id;
  if (queryEventId !== undefined && queryEventId !== null && String(queryEventId).trim() !== '') {
    return String(queryEventId).trim().slice(0, 180);
  }

  const topicPart = (params.topic || 'unknown').trim() || 'unknown';
  const actionPart = (params.action || 'event').trim() || 'event';
  const resourcePart = (params.resourceId || '').trim() || params.payloadHash.slice(0, 24);
  return `${topicPart}:${actionPart}:${resourcePart}`.slice(0, 180);
}

/**
 * Registra o reclama idempotentemente un evento de webhook bajo el índice único
 * `(tenantId, provider, externalEventId)`.
 * - Si ya existe como RECEIVED, PROCESSED o IGNORED, devuelve `duplicated: true` sin reprocesar.
 * - Si el intento previo terminó en FAILED, permite reintento atómico pasando a RECEIVED.
 */
export async function claimWebhookEvent(
  db: TenantPrismaClient,
  params: ClaimWebhookEventParams
): Promise<ClaimWebhookEventResult> {
  try {
    const created = await db.webhookEvent.create({
      data: {
        tenantId: params.tenantId,
        provider: params.provider,
        externalEventId: params.externalEventId,
        eventType: params.eventType,
        payloadHash: params.payloadHash,
        status: 'RECEIVED'
      }
    });
    return {
      claimed: true,
      duplicated: false,
      event: created
    };
  } catch (err) {
    const isUniqueConflict = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
    if (!isUniqueConflict) {
      throw err;
    }

    const existing = await db.webhookEvent.findFirst({
      where: {
        provider: params.provider,
        externalEventId: params.externalEventId
      }
    });

    if (!existing) {
      throw err;
    }

    if (existing.status === 'FAILED') {
      const reclaimed = await db.webhookEvent.updateMany({
        where: {
          id: existing.id,
          status: 'FAILED'
        },
        data: {
          status: 'RECEIVED',
          errorMessage: null,
          payloadHash: params.payloadHash
        }
      });

      if (reclaimed.count === 1) {
        const refreshed = await db.webhookEvent.findUnique({
          where: { id: existing.id }
        });
        if (refreshed) {
          return {
            claimed: true,
            duplicated: false,
            event: refreshed
          };
        }
      }
    }

    return {
      claimed: false,
      duplicated: true,
      event: existing
    };
  }
}

export async function markWebhookEventProcessed(
  db: TenantPrismaClient,
  eventId: string
): Promise<WebhookEvent> {
  return db.webhookEvent.update({
    where: { id: eventId },
    data: {
      status: 'PROCESSED',
      processedAt: new Date(),
      errorMessage: null
    }
  });
}

export async function markWebhookEventIgnored(
  db: TenantPrismaClient,
  eventId: string,
  reason?: string
): Promise<WebhookEvent> {
  return db.webhookEvent.update({
    where: { id: eventId },
    data: {
      status: 'IGNORED',
      processedAt: new Date(),
      errorMessage: reason ? reason.slice(0, 500) : null
    }
  });
}

export async function markWebhookEventFailed(
  db: TenantPrismaClient,
  eventId: string,
  errorMessage: string
): Promise<WebhookEvent> {
  return db.webhookEvent.update({
    where: { id: eventId },
    data: {
      status: 'FAILED',
      processedAt: new Date(),
      errorMessage: String(errorMessage || 'Error procesando webhook.').slice(0, 500)
    }
  });
}

export async function listTenantWebhookEvents(
  db: TenantPrismaClient,
  filters: {
    provider?: WebhookProvider;
    status?: WebhookEventStatus;
    limit?: number;
  } = {}
): Promise<WebhookEventPublicDto[]> {
  const limit = Math.min(Math.max(1, Number(filters.limit) || 25), 100);
  const rows = await db.webhookEvent.findMany({
    where: {
      ...(filters.provider ? { provider: filters.provider } : {}),
      ...(filters.status ? { status: filters.status } : {})
    },
    orderBy: { createdAt: 'desc' },
    take: limit
  });

  return rows.map((row) => ({
    id: row.id,
    tenantId: row.tenantId,
    provider: row.provider,
    externalEventId: row.externalEventId,
    eventType: row.eventType,
    payloadHash: row.payloadHash,
    status: row.status,
    processedAt: row.processedAt,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }));
}
