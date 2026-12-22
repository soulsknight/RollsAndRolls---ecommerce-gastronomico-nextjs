import { Router } from 'express';
import { optionalSession, paymentConfirmReturnRateLimiter } from '../auth';
import { validate } from '../../shared/validation/validate';
import {
  confirmMercadoPagoReturn,
  mercadoPagoWebhook,
  mercadoPagoWebhookByTenant,
  simulateMercadoPagoCallback,
  transbankCommit,
  transbankCommitByTenant
} from './payments.controller';
import { confirmMercadoPagoReturnSchema, webhookTenantParamSchema } from './payments.validation';

/**
 * Webhooks y callbacks externos parametrizados por `:tenantId` (se montan ANTES de `resolveTenant`
 * para no depender del header Host cuando Mercado Pago o Transbank envían notificaciones).
 */
export const publicPaymentWebhookRoutes = Router();

publicPaymentWebhookRoutes.post(
  '/mp/webhook/:tenantId',
  validate({ params: webhookTenantParamSchema }),
  mercadoPagoWebhookByTenant
);
publicPaymentWebhookRoutes.all(
  '/tbk/commit/:tenantId',
  validate({ params: webhookTenantParamSchema }),
  transbankCommitByTenant
);

export const paymentsRoutes = Router();

paymentsRoutes.post('/mp/webhook', mercadoPagoWebhook);
paymentsRoutes.post(
  '/mp/confirm-return',
  paymentConfirmReturnRateLimiter,
  optionalSession,
  validate({ body: confirmMercadoPagoReturnSchema }),
  confirmMercadoPagoReturn
);
paymentsRoutes.get('/mp/simulate', simulateMercadoPagoCallback);
paymentsRoutes.all('/tbk/commit', transbankCommit);
