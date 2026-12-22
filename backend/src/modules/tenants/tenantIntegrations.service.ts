import type { IntegrationMode, Prisma, PrismaClient, TenantIntegration } from '@prisma/client';
import { createTenantPrisma, type TenantPrismaClient } from '../../config/tenantPrisma';
import { invalidateTenantBootstrapCache } from '../../shared/cache/storefrontCache';
import { AppError } from '../../shared/errors/AppError';
import type { DteProviderCode, IntegrationProvider, TenantIntegrationPublicDto } from '../../shared/types';
import { validateProviderConfigAndSecrets } from './integrations.validation';
import {
  decryptTenantSecrets,
  encryptTenantSecrets,
  extractConfiguredSecretKeys,
  redactSensitiveObject
} from './secretsVault';

const { basePrisma, logAuditAction } = require('../../config/db') as {
  basePrisma: PrismaClient | null;
  logAuditAction: (params: {
    tenantId?: string | null;
    userId: string;
    branchId?: string | null;
    action: string;
    details: string;
  }) => Promise<void>;
};

export interface ResolvedTenantIntegrationData {
  id: string;
  tenantId: string;
  branchId: string | null;
  provider: IntegrationProvider;
  mode: IntegrationMode;
  configPublic: Record<string, unknown>;
  secrets: Record<string, string>;
  isActive: boolean;
}

export interface ResolvedMercadoPagoCredentials {
  mode: IntegrationMode;
  configured: boolean;
  accessToken: string | null;
  webhookSecret: string | null;
  publicKey: string | null;
  statementDescriptor: string | null;
  testPayerEmail: string | null;
  webhookBaseUrl: string | null;
}

export interface ResolvedTransbankCredentials {
  mode: IntegrationMode;
  commerceCode: string | null;
  apiKey: string | null;
}

export interface ResolvedGoogleMapsCredentials {
  mode: IntegrationMode;
  publicKey: string | null;
  serverKey: string | null;
  country: string;
}

export interface ResolvedEmailCredentials {
  mode: IntegrationMode;
  transport: 'resend' | 'smtp' | null;
  emailFrom: string | null;
  replyTo: string | null;
  emailDomain: string | null;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecure: boolean | null;
  smtpUser: string | null;
  resendApiKey: string | null;
  smtpPass: string | null;
}

export interface ResolvedDteEmisorConfig {
  rut: string;
  rznSoc: string;
  giro: string;
  acteco: number;
  dirOrigen: string;
  cmnaOrigen: string;
  cdgSIISucur: string;
  resolutionNumber?: string;
  resolutionDate?: string;
}

export interface ResolvedDteCredentials {
  mode: IntegrationMode;
  dteProvider: DteProviderCode;
  apiBaseUrl: string | null;
  emisor: Partial<ResolvedDteEmisorConfig>;
  apiKey: string | null;
  certificateBase64: string | null;
  certificatePassword: string | null;
  cafBoletaXml: string | null;
  cafFacturaXml: string | null;
}

function asPlainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function sanitizeIntegrationRecord(record: TenantIntegration): TenantIntegrationPublicDto {
  const configuredSecretKeys = extractConfiguredSecretKeys(record.secretsEncrypted, {
    tenantId: record.tenantId,
    provider: record.provider
  });

  return {
    id: record.id,
    tenantId: record.tenantId,
    branchId: record.branchId ?? null,
    provider: record.provider as IntegrationProvider,
    mode: record.mode as IntegrationMode,
    configPublicJson: redactSensitiveObject(asPlainObject(record.configPublicJson)),
    hasSecrets: Boolean(record.secretsEncrypted),
    configuredSecretKeys,
    isActive: record.isActive,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

export async function listTenantIntegrations(
  db: TenantPrismaClient,
  filters: { provider?: IntegrationProvider; branchId?: string } = {}
): Promise<TenantIntegrationPublicDto[]> {
  const rows = await db.tenantIntegration.findMany({
    where: {
      ...(filters.provider ? { provider: filters.provider } : {}),
      ...(filters.branchId ? { branchId: filters.branchId } : {})
    },
    orderBy: [{ provider: 'asc' }, { branchId: 'asc' }]
  });

  return rows.map(sanitizeIntegrationRecord);
}

export async function getTenantIntegrationPublic(
  db: TenantPrismaClient,
  provider: IntegrationProvider,
  branchId?: string | null
): Promise<TenantIntegrationPublicDto> {
  const normalizedBranchId = branchId && branchId.trim() ? branchId.trim() : null;
  const record = await db.tenantIntegration.findFirst({
    where: {
      provider,
      branchId: normalizedBranchId
    }
  });

  if (!record) {
    throw AppError.notFound('Integración no configurada para este tenant.', 'INTEGRATION_NOT_FOUND');
  }

  return sanitizeIntegrationRecord(record);
}

export async function upsertTenantIntegration(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  provider: IntegrationProvider,
  input: {
    branchId?: string | null;
    mode?: IntegrationMode;
    isActive?: boolean;
    configPublicJson?: Record<string, unknown>;
    secrets?: Record<string, string | null>;
  }
): Promise<TenantIntegrationPublicDto> {
  const normalizedBranchId =
    typeof input.branchId === 'string' && input.branchId.trim() ? input.branchId.trim() : null;

  const { configPublicJson: validatedPublic, secretsPatch } = validateProviderConfigAndSecrets(
    provider,
    input.configPublicJson,
    input.secrets
  );

  if (normalizedBranchId) {
    const branch = await db.branch.findUnique({
      where: { id: normalizedBranchId },
      select: { id: true }
    });
    if (!branch) {
      throw AppError.notFound('Sucursal no encontrada para asignar la integración.', 'BRANCH_NOT_FOUND');
    }
  }

  const saved = await db.$transaction(async (tx) => {
    const lockKey = `${tenantId}:${provider}:${normalizedBranchId ?? 'GLOBAL'}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const existing = await tx.tenantIntegration.findFirst({
      where: {
        provider,
        branchId: normalizedBranchId
      }
    });

    const nextConfigPublic =
      validatedPublic !== undefined
        ? {
            ...asPlainObject(existing?.configPublicJson),
            ...validatedPublic
          }
        : asPlainObject(existing?.configPublicJson);

    let nextSecretsEncrypted = existing?.secretsEncrypted ?? null;
    if (secretsPatch !== undefined) {
      const mergedSecrets: Record<string, string> = existing?.secretsEncrypted
        ? decryptTenantSecrets(existing.secretsEncrypted, { tenantId, provider })
        : {};

      for (const [key, val] of Object.entries(secretsPatch)) {
        if (val === null || val.trim() === '') {
          delete mergedSecrets[key];
        } else {
          mergedSecrets[key] = val.trim();
        }
      }

      nextSecretsEncrypted =
        Object.keys(mergedSecrets).length > 0
          ? encryptTenantSecrets(mergedSecrets, { tenantId, provider })
          : null;
    }

    const mode = input.mode ?? existing?.mode ?? 'SANDBOX';
    const isActive = input.isActive ?? existing?.isActive ?? true;

    if (existing) {
      return tx.tenantIntegration.update({
        where: { id: existing.id },
        data: {
          mode,
          isActive,
          configPublicJson: nextConfigPublic as Prisma.InputJsonValue,
          secretsEncrypted: nextSecretsEncrypted
        }
      });
    }

    return tx.tenantIntegration.create({
      data: {
        tenantId,
        branchId: normalizedBranchId,
        provider,
        mode,
        isActive,
        configPublicJson: nextConfigPublic as Prisma.InputJsonValue,
        secretsEncrypted: nextSecretsEncrypted
      }
    });
  });

  const configuredKeys = extractConfiguredSecretKeys(saved.secretsEncrypted, {
    tenantId,
    provider: saved.provider
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: normalizedBranchId,
    action: 'UPSERT_INTEGRATION',
    details: `Integración ${provider} actualizada (mode=${saved.mode}, scope=${
      normalizedBranchId || 'GLOBAL'
    }, isActive=${saved.isActive}, secretKeys=${configuredKeys.length})`
  });

  invalidateTenantBootstrapCache(tenantId);
  return sanitizeIntegrationRecord(saved);
}

export async function deleteTenantIntegration(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  integrationId: string
): Promise<void> {
  const existing = await db.tenantIntegration.findUnique({
    where: { id: integrationId }
  });

  if (!existing) {
    throw AppError.notFound('Integración no encontrada.', 'INTEGRATION_NOT_FOUND');
  }

  await db.tenantIntegration.delete({
    where: { id: existing.id }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: existing.branchId ?? null,
    action: 'DELETE_INTEGRATION',
    details: `Integración ${existing.provider} eliminada (scope=${existing.branchId || 'GLOBAL'})`
  });

  invalidateTenantBootstrapCache(tenantId);
}

export async function resolveTenantIntegration(
  tenantId: string,
  provider: IntegrationProvider,
  branchId?: string | null,
  prismaClientOverride?: PrismaClient
): Promise<ResolvedTenantIntegrationData | null> {
  const cleanTenantId = String(tenantId || '').trim();
  if (!cleanTenantId) return null;

  const rootPrisma = prismaClientOverride ?? basePrisma;
  if (!rootPrisma) return null;

  const tenantDb = createTenantPrisma(rootPrisma, cleanTenantId);
  const cleanBranchId = branchId && String(branchId).trim() ? String(branchId).trim() : null;

  const rows = await tenantDb.tenantIntegration.findMany({
    where: {
      provider,
      isActive: true,
      ...(cleanBranchId ? { OR: [{ branchId: null }, { branchId: cleanBranchId }] } : { branchId: null })
    }
  });

  const globalRow = rows.find((r) => r.branchId === null) ?? null;
  const branchRow = cleanBranchId ? (rows.find((r) => r.branchId === cleanBranchId) ?? null) : null;
  const primary = branchRow ?? globalRow;

  if (!primary) return null;

  const globalSecrets = globalRow?.secretsEncrypted
    ? decryptTenantSecrets(globalRow.secretsEncrypted, { tenantId: cleanTenantId, provider })
    : {};
  const branchSecrets = branchRow?.secretsEncrypted
    ? decryptTenantSecrets(branchRow.secretsEncrypted, { tenantId: cleanTenantId, provider })
    : {};

  return {
    id: primary.id,
    tenantId: cleanTenantId,
    branchId: primary.branchId ?? null,
    provider,
    mode: primary.mode,
    configPublic: {
      ...asPlainObject(globalRow?.configPublicJson),
      ...asPlainObject(branchRow?.configPublicJson)
    },
    secrets: {
      ...globalSecrets,
      ...branchSecrets
    },
    isActive: primary.isActive
  };
}

export async function resolveMercadoPagoCredentials(
  tenantId: string,
  branchId?: string | null
): Promise<ResolvedMercadoPagoCredentials | null> {
  const resolved = await resolveTenantIntegration(tenantId, 'MERCADOPAGO', branchId);
  if (!resolved) return null;

  const accessToken = asOptionalString(resolved.secrets.accessToken);
  return {
    mode: resolved.mode,
    configured: Boolean(accessToken),
    accessToken,
    webhookSecret: asOptionalString(resolved.secrets.webhookSecret),
    publicKey: asOptionalString(resolved.configPublic.publicKey),
    statementDescriptor: asOptionalString(resolved.configPublic.statementDescriptor),
    testPayerEmail: asOptionalString(resolved.configPublic.testPayerEmail),
    webhookBaseUrl: asOptionalString(resolved.configPublic.webhookBaseUrl)
  };
}

export async function resolveTransbankCredentials(
  tenantId: string,
  branchId?: string | null
): Promise<ResolvedTransbankCredentials | null> {
  const resolved = await resolveTenantIntegration(tenantId, 'TRANSBANK', branchId);
  if (!resolved) return null;

  return {
    mode: resolved.mode,
    commerceCode:
      asOptionalString(resolved.secrets.commerceCode) ?? asOptionalString(resolved.configPublic.commerceCode),
    apiKey: asOptionalString(resolved.secrets.apiKey)
  };
}

export async function resolveGoogleMapsCredentials(
  tenantId: string,
  branchId?: string | null
): Promise<ResolvedGoogleMapsCredentials | null> {
  const resolved = await resolveTenantIntegration(tenantId, 'GOOGLE_MAPS', branchId);
  if (!resolved) return null;

  return {
    mode: resolved.mode,
    publicKey: asOptionalString(resolved.configPublic.googleMapsPublicKey),
    serverKey: asOptionalString(resolved.secrets.googleMapsServerKey),
    country: asOptionalString(resolved.configPublic.country) ?? 'cl'
  };
}

export async function resolveEmailCredentials(
  tenantId: string,
  branchId?: string | null
): Promise<ResolvedEmailCredentials | null> {
  const resolved = await resolveTenantIntegration(tenantId, 'RESEND_SMTP', branchId);
  if (!resolved) return null;

  const rawTransport = asOptionalString(resolved.configPublic.transport);
  const transport = rawTransport === 'resend' || rawTransport === 'smtp' ? rawTransport : null;
  const rawPort = resolved.configPublic.smtpPort;
  const parsedPort = typeof rawPort === 'number' && Number.isFinite(rawPort) ? Math.round(rawPort) : null;

  return {
    mode: resolved.mode,
    transport,
    emailFrom: asOptionalString(resolved.configPublic.emailFrom),
    replyTo: asOptionalString(resolved.configPublic.replyTo),
    emailDomain: asOptionalString(resolved.configPublic.emailDomain),
    smtpHost: asOptionalString(resolved.configPublic.smtpHost),
    smtpPort: parsedPort,
    smtpSecure:
      typeof resolved.configPublic.smtpSecure === 'boolean' ? resolved.configPublic.smtpSecure : null,
    smtpUser: asOptionalString(resolved.configPublic.smtpUser),
    resendApiKey: asOptionalString(resolved.secrets.resendApiKey),
    smtpPass: asOptionalString(resolved.secrets.smtpPass)
  };
}

export async function resolveDteCredentials(
  tenantId: string,
  branchId?: string | null
): Promise<ResolvedDteCredentials | null> {
  const resolved = await resolveTenantIntegration(tenantId, 'DTE_SII', branchId);
  if (!resolved) return null;

  const rawProvider = (asOptionalString(resolved.configPublic.dteProvider) || 'openfactura').toLowerCase();
  const dteProvider: DteProviderCode =
    rawProvider === 'simpleapi' || rawProvider === 'libredte' ? rawProvider : 'openfactura';

  const rawEmisor = asPlainObject(resolved.configPublic.emisor);
  const emisor: Partial<ResolvedDteEmisorConfig> = {
    ...(asOptionalString(rawEmisor.rut) ? { rut: asOptionalString(rawEmisor.rut)! } : {}),
    ...(asOptionalString(rawEmisor.rznSoc) ? { rznSoc: asOptionalString(rawEmisor.rznSoc)! } : {}),
    ...(asOptionalString(rawEmisor.giro) ? { giro: asOptionalString(rawEmisor.giro)! } : {}),
    ...(typeof rawEmisor.acteco === 'number' && Number.isFinite(rawEmisor.acteco)
      ? { acteco: Math.round(rawEmisor.acteco) }
      : {}),
    ...(asOptionalString(rawEmisor.dirOrigen) ? { dirOrigen: asOptionalString(rawEmisor.dirOrigen)! } : {}),
    ...(asOptionalString(rawEmisor.cmnaOrigen)
      ? { cmnaOrigen: asOptionalString(rawEmisor.cmnaOrigen)! }
      : {}),
    ...(asOptionalString(rawEmisor.cdgSIISucur)
      ? { cdgSIISucur: asOptionalString(rawEmisor.cdgSIISucur)! }
      : {}),
    ...(asOptionalString(rawEmisor.resolutionNumber)
      ? { resolutionNumber: asOptionalString(rawEmisor.resolutionNumber)! }
      : {}),
    ...(asOptionalString(rawEmisor.resolutionDate)
      ? { resolutionDate: asOptionalString(rawEmisor.resolutionDate)! }
      : {})
  };

  return {
    mode: resolved.mode,
    dteProvider,
    apiBaseUrl: asOptionalString(resolved.configPublic.apiBaseUrl),
    emisor,
    apiKey: asOptionalString(resolved.secrets.apiKey),
    certificateBase64: asOptionalString(resolved.secrets.certificateBase64),
    certificatePassword: asOptionalString(resolved.secrets.certificatePassword),
    cafBoletaXml: asOptionalString(resolved.secrets.cafBoletaXml),
    cafFacturaXml: asOptionalString(resolved.secrets.cafFacturaXml)
  };
}
