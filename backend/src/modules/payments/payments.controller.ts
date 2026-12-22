import type { WebhookEventStatus, WebhookProvider } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { getCurrentTenantId, type TenantPrismaClient } from '../../config/tenantPrisma';
import { AppError } from '../../shared/errors/AppError';
import {
  buildSimulatedMpHtml,
  confirmMercadoPagoReturnForTenant,
  findOrderByIdForTenant,
  markOrderAsFailed,
  markOrderAsPaidAndCooking,
  processMercadoPagoWebhook,
  processTransbankCommit
} from './payments.service';
import { listTenantWebhookEvents } from './webhookEvent.service';

const { prisma } = require('../../config/db') as {
  prisma: TenantPrismaClient;
};
const { sanitizeReturnBase } = require('../../config/urlUtils') as {
  sanitizeReturnBase: (raw: unknown) => string;
};

function resolveScopedContext(req: Request): { tenantId: string; db: TenantPrismaClient } {
  const tenantId = req.tenantId || getCurrentTenantId();
  if (!tenantId) {
    throw AppError.notFound('Tenant no resuelto para operaciones de pago.', 'TENANT_NOT_FOUND');
  }
  return {
    tenantId,
    db: req.prisma ?? prisma
  };
}

export async function confirmMercadoPagoReturn(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveScopedContext(req);
    const body = (req.body || {}) as {
      orderId?: string;
      paymentId?: string | number;
      mpOrderId?: string;
    };
    if (!body.orderId) {
      res.status(400).json({ error: 'orderId requerido' });
      return;
    }

    const result = await confirmMercadoPagoReturnForTenant({
      tenantId,
      db,
      req,
      orderId: body.orderId,
      paymentId: body.paymentId,
      mpOrderId: body.mpOrderId
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function mercadoPagoWebhookByTenant(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = String(req.params.tenantId || '').trim();
    const result = await processMercadoPagoWebhook({ tenantId, req });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
}

export async function mercadoPagoWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId } = resolveScopedContext(req);
    const result = await processMercadoPagoWebhook({ tenantId, req });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
}

export async function simulateMercadoPagoCallback(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (process.env.NODE_ENV === 'production') {
      res.status(403).json({
        error: 'El simulador Sandbox de pagos está deshabilitado en producción.'
      });
      return;
    }

    const { tenantId, db } = resolveScopedContext(req);
    const { orderId, decision, returnBase } = req.query;
    const targetBase = sanitizeReturnBase(returnBase);

    if (!orderId) {
      res.redirect(`${targetBase}/checkout.html?payment=failed`);
      return;
    }

    const cleanOrderId = String(orderId);
    if (decision === 'approved') {
      await markOrderAsPaidAndCooking(tenantId, cleanOrderId, { baseUrl: targetBase });
      res.redirect(`${targetBase}/pedidos.html?orderId=${encodeURIComponent(cleanOrderId)}&payment=success`);
      return;
    }

    if (decision === 'pending') {
      res.redirect(`${targetBase}/pedidos.html?orderId=${encodeURIComponent(cleanOrderId)}&payment=pending`);
      return;
    }

    if (decision === 'rejected') {
      await markOrderAsFailed(tenantId, cleanOrderId);
      res.redirect(`${targetBase}/checkout.html?orderId=${encodeURIComponent(cleanOrderId)}&payment=failed`);
      return;
    }

    const order = await findOrderByIdForTenant(db, cleanOrderId);
    if (!order) {
      res.redirect(`${targetBase}/checkout.html?payment=failed`);
      return;
    }

    const html = buildSimulatedMpHtml({
      order,
      tenantName: req.tenant?.name || 'Comercio SaaS',
      targetBase
    });
    res.status(200).send(html);
  } catch (err) {
    next(err);
  }
}

export async function transbankCommitByTenant(req: Request, res: Response): Promise<void> {
  const tenantId = String(req.params.tenantId || '').trim();
  const result = await processTransbankCommit({ tenantId, req });
  res.redirect(result.redirectUrl);
}

export async function transbankCommit(req: Request, res: Response): Promise<void> {
  const { tenantId } = resolveScopedContext(req);
  const result = await processTransbankCommit({ tenantId, req });
  res.redirect(result.redirectUrl);
}

export async function listWebhookEventsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { db } = resolveScopedContext(req);
    const query = req.query as {
      provider?: WebhookProvider;
      status?: WebhookEventStatus;
      limit?: number;
    };
    const events = await listTenantWebhookEvents(db, query);
    res.json({ events });
  } catch (err) {
    next(err);
  }
}
