import type { Request, Response } from 'express';
import { AppError } from '../../shared/errors/AppError';
import { subscribeToOrderEvents, type OrderEvent } from './orderEvents.service';

export const STREAM_HEARTBEAT_MS = 25_000;
const CLIENT_RETRY_MS = 5_000;

function writeSse(res: Response, chunk: string): void {
  res.write(chunk);
  // Con compresión u otros middlewares puede existir flush(); en caso contrario write() ya envía.
  (res as Response & { flush?: () => void }).flush?.();
}

function formatEvent(event: OrderEvent): string {
  const { seq, ...payload } = event;
  return `id: ${seq}\nevent: order\ndata: ${JSON.stringify(payload)}\n\n`;
}

/**
 * GET /api/orders/admin/stream — Server-Sent Events de pedidos para Kanban/KDS (M5.2).
 *
 * - Requiere sesión operativa (cookie HttpOnly) y queda acotado al tenant resuelto en servidor.
 * - Roles de sucursal (BRANCH_ADMIN/STAFF/KDS_OPERATOR) solo reciben su `enforcedBranchId`.
 * - TENANT_ADMIN puede escuchar todas las sucursales o filtrar con `?branchId=`.
 * - Heartbeat cada 25 s (mantiene vivo el proxy/balanceador) y limpieza al cerrar la conexión.
 */
export function streamOrderEvents(req: Request, res: Response): void {
  const tenantId = req.tenantId;
  if (!tenantId) {
    throw AppError.badRequest('No se pudo resolver el tenant de la solicitud.', 'TENANT_REQUIRED');
  }

  const requestedBranch =
    req.query.branchId && req.query.branchId !== 'ALL' ? String(req.query.branchId) : null;
  const branchId = req.enforcedBranchId || requestedBranch;

  // Registra la suscripción ANTES de enviar cabeceras: si supera el tope responde 429 JSON normal.
  const unsubscribe = subscribeToOrderEvents({
    tenantId,
    branchId,
    send: (event) => writeSse(res, formatEvent(event))
  });

  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);
  req.socket.setKeepAlive(true);

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Nginx / Railway: no almacenar en buffer
  res.flushHeaders();

  writeSse(res, `retry: ${CLIENT_RETRY_MS}\n`);
  writeSse(
    res,
    `event: ready\ndata: ${JSON.stringify({ tenantId, branchId, at: new Date().toISOString() })}\n\n`
  );

  const heartbeat = setInterval(() => writeSse(res, `: ping ${Date.now()}\n\n`), STREAM_HEARTBEAT_MS);
  heartbeat.unref?.();

  let closed = false;
  const cleanup = (): void => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
  res.on('error', cleanup);
}
