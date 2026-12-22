import { z } from 'zod';
import { AppError } from '../../shared/errors/AppError';
import { assertSafeRemoteEndpointUrl } from '../../shared/security/mediaUrl';
import type { IntegrationProvider } from '../../shared/types';
import { isSecretFieldName } from './secretsVault';

const INTEGRATION_PROVIDERS = ['MERCADOPAGO', 'TRANSBANK', 'GOOGLE_MAPS', 'RESEND_SMTP', 'DTE_SII'] as const;

const INTEGRATION_MODES = ['SANDBOX', 'PRODUCTION'] as const;

const safeHttpsEndpointSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .superRefine((val, ctx) => {
    try {
      assertSafeRemoteEndpointUrl(val, 'URL de integración');
    } catch (err) {
      ctx.addIssue({
        code: 'custom',
        message: err instanceof Error ? err.message : 'URL HTTPS inválida.'
      });
    }
  });

const nullableSecretString = z.union([z.string().max(16384), z.null()]);

export const integrationProviderParamSchema = z
  .object({
    provider: z.enum(INTEGRATION_PROVIDERS)
  })
  .strict();

export const integrationIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'ID de integración requerido.').max(120)
  })
  .strict();

export const listIntegrationsQuerySchema = z
  .object({
    provider: z.enum(INTEGRATION_PROVIDERS).optional(),
    branchId: z.string().trim().min(1).max(120).optional()
  })
  .strict();

export const getIntegrationQuerySchema = z
  .object({
    branchId: z.string().trim().min(1).max(120).optional()
  })
  .strict();

export const listWebhookEventsQuerySchema = z
  .object({
    provider: z.enum(['MERCADOPAGO', 'TRANSBANK']).optional(),
    status: z.enum(['RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED']).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25)
  })
  .strict();

export const upsertIntegrationBodySchema = z
  .object({
    branchId: z.union([z.string().trim().min(1).max(120), z.null()]).optional(),
    mode: z.enum(INTEGRATION_MODES).optional().default('SANDBOX'),
    isActive: z.boolean().optional().default(true),
    configPublicJson: z.record(z.string().trim().min(1).max(80), z.unknown()).optional(),
    secrets: z.record(z.string().trim().min(1).max(80), nullableSecretString).optional()
  })
  .strict();

const mercadopagoPublicSchema = z
  .object({
    publicKey: z.string().trim().max(200).optional(),
    statementDescriptor: z.string().trim().max(16).optional(),
    testPayerEmail: z.string().trim().email().max(180).optional(),
    webhookBaseUrl: safeHttpsEndpointSchema.optional()
  })
  .strict();

const mercadopagoSecretsSchema = z
  .object({
    accessToken: nullableSecretString.optional(),
    webhookSecret: nullableSecretString.optional()
  })
  .strict();

const transbankPublicSchema = z
  .object({
    commerceCode: z.string().trim().max(64).optional()
  })
  .strict();

const transbankSecretsSchema = z
  .object({
    commerceCode: nullableSecretString.optional(),
    apiKey: nullableSecretString.optional()
  })
  .strict();

const googleMapsPublicSchema = z
  .object({
    googleMapsPublicKey: z.string().trim().max(200).optional(),
    country: z
      .string()
      .trim()
      .regex(/^[a-zA-Z]{2}$/, 'El código de país debe tener 2 letras (ej. cl).')
      .transform((val) => val.toLowerCase())
      .optional()
  })
  .strict();

const googleMapsSecretsSchema = z
  .object({
    googleMapsServerKey: nullableSecretString.optional()
  })
  .strict();

const resendSmtpPublicSchema = z
  .object({
    transport: z.enum(['resend', 'smtp']).optional(),
    emailFrom: z.string().trim().max(200).optional(),
    replyTo: z.string().trim().email().max(200).optional(),
    emailDomain: z.string().trim().max(180).optional(),
    smtpHost: z.string().trim().max(180).optional(),
    smtpPort: z.coerce.number().int().min(1).max(65535).optional(),
    smtpSecure: z.boolean().optional(),
    smtpUser: z.string().trim().max(200).optional()
  })
  .strict();

const resendSmtpSecretsSchema = z
  .object({
    resendApiKey: nullableSecretString.optional(),
    smtpPass: nullableSecretString.optional()
  })
  .strict();

const dteEmisorPublicSchema = z
  .object({
    rut: z.string().trim().min(3).max(20),
    rznSoc: z.string().trim().min(2).max(100),
    giro: z.string().trim().min(2).max(80),
    acteco: z.coerce.number().int().min(1).max(999999).optional(),
    dirOrigen: z.string().trim().min(2).max(70),
    cmnaOrigen: z.string().trim().min(2).max(20),
    cdgSIISucur: z.string().trim().max(20).optional(),
    resolutionNumber: z.string().trim().max(40).optional(),
    resolutionDate: z.string().trim().max(20).optional()
  })
  .strict();

const dtePublicSchema = z
  .object({
    dteProvider: z.enum(['openfactura', 'simpleapi', 'libredte']).optional(),
    apiBaseUrl: safeHttpsEndpointSchema.optional(),
    emisor: dteEmisorPublicSchema.optional()
  })
  .strict();

const dteSecretsSchema = z
  .object({
    apiKey: nullableSecretString.optional(),
    certificateBase64: nullableSecretString.optional(),
    certificatePassword: nullableSecretString.optional(),
    cafBoletaXml: nullableSecretString.optional(),
    cafFacturaXml: nullableSecretString.optional()
  })
  .strict();

function assertNoSecretsInsidePublicConfig(rawPublic: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(rawPublic)) {
    if (isSecretFieldName(key)) {
      throw AppError.badRequest(
        `El campo "${key}" contiene credenciales sensibles y debe enviarse en "secrets", nunca en "configPublicJson".`,
        'SECRET_IN_PUBLIC_CONFIG'
      );
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      assertNoSecretsInsidePublicConfig(value as Record<string, unknown>);
    }
  }
}

export function validateProviderConfigAndSecrets(
  provider: IntegrationProvider,
  rawConfigPublic?: Record<string, unknown>,
  rawSecrets?: Record<string, string | null>
): {
  configPublicJson?: Record<string, unknown>;
  secretsPatch?: Record<string, string | null>;
} {
  if (rawConfigPublic !== undefined) {
    assertNoSecretsInsidePublicConfig(rawConfigPublic);
  }

  let validatedPublic: Record<string, unknown> | undefined;
  let validatedSecrets: Record<string, string | null> | undefined;

  switch (provider) {
    case 'MERCADOPAGO': {
      if (rawConfigPublic !== undefined) {
        validatedPublic = mercadopagoPublicSchema.parse(rawConfigPublic);
      }
      if (rawSecrets !== undefined) {
        validatedSecrets = mercadopagoSecretsSchema.parse(rawSecrets);
      }
      break;
    }
    case 'TRANSBANK': {
      if (rawConfigPublic !== undefined) {
        validatedPublic = transbankPublicSchema.parse(rawConfigPublic);
      }
      if (rawSecrets !== undefined) {
        validatedSecrets = transbankSecretsSchema.parse(rawSecrets);
      }
      break;
    }
    case 'GOOGLE_MAPS': {
      if (rawConfigPublic !== undefined) {
        validatedPublic = googleMapsPublicSchema.parse(rawConfigPublic);
      }
      if (rawSecrets !== undefined) {
        validatedSecrets = googleMapsSecretsSchema.parse(rawSecrets);
      }
      break;
    }
    case 'RESEND_SMTP': {
      if (rawConfigPublic !== undefined) {
        validatedPublic = resendSmtpPublicSchema.parse(rawConfigPublic);
      }
      if (rawSecrets !== undefined) {
        validatedSecrets = resendSmtpSecretsSchema.parse(rawSecrets);
      }
      break;
    }
    case 'DTE_SII': {
      if (rawConfigPublic !== undefined) {
        validatedPublic = dtePublicSchema.parse(rawConfigPublic);
      }
      if (rawSecrets !== undefined) {
        validatedSecrets = dteSecretsSchema.parse(rawSecrets);
      }
      break;
    }
    default: {
      throw AppError.badRequest('Proveedor de integración no soportado.', 'UNSUPPORTED_PROVIDER');
    }
  }

  return {
    configPublicJson: validatedPublic,
    secretsPatch: validatedSecrets
  };
}
