import type { NextFunction, Request, Response } from 'express';
import { getCurrentTenantId, type TenantPrismaClient } from '../../config/tenantPrisma';
import { AppError } from '../../shared/errors/AppError';
import type { IntegrationMode, IntegrationProvider } from '../../shared/types';
import {
  deleteTenantIntegration,
  getTenantIntegrationPublic,
  listTenantIntegrations,
  upsertTenantIntegration
} from './tenantIntegrations.service';

const { prisma } = require('../../config/db') as {
  prisma: TenantPrismaClient;
};

function resolveTenantDbContext(req: Request): { tenantId: string; db: TenantPrismaClient } {
  const tenantId = req.tenantId || getCurrentTenantId();
  if (!tenantId) {
    throw AppError.notFound('Tenant no resuelto para gestionar integraciones.', 'TENANT_NOT_FOUND');
  }
  return {
    tenantId,
    db: req.prisma ?? prisma
  };
}

function resolveActorUserId(req: Request): string {
  if (!req.user?.id) {
    throw AppError.unauthorized('Debes iniciar sesión para realizar esta acción.', 'UNAUTHORIZED');
  }
  return req.user.id;
}

export async function listIntegrationsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { db } = resolveTenantDbContext(req);
    const query = req.query as { provider?: IntegrationProvider; branchId?: string };
    const integrations = await listTenantIntegrations(db, query);
    res.json({ integrations });
  } catch (err) {
    next(err);
  }
}

export async function getIntegrationByProviderHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { db } = resolveTenantDbContext(req);
    const provider = req.params.provider as IntegrationProvider;
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : null;
    const integration = await getTenantIntegrationPublic(db, provider, branchId);
    res.json({ integration });
  } catch (err) {
    next(err);
  }
}

export async function upsertIntegrationHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveTenantDbContext(req);
    const userId = resolveActorUserId(req);
    const provider = req.params.provider as IntegrationProvider;
    const body = req.body as {
      branchId?: string | null;
      mode?: IntegrationMode;
      isActive?: boolean;
      configPublicJson?: Record<string, unknown>;
      secrets?: Record<string, string | null>;
    };

    const integration = await upsertTenantIntegration(db, tenantId, userId, provider, body);
    res.json({
      message: `Integración ${provider} guardada correctamente.`,
      integration
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteIntegrationHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, db } = resolveTenantDbContext(req);
    const userId = resolveActorUserId(req);
    await deleteTenantIntegration(db, tenantId, userId, String(req.params.id));
    res.json({ message: 'Integración eliminada correctamente.' });
  } catch (err) {
    next(err);
  }
}
