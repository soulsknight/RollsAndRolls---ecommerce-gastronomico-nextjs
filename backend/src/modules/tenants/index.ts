/**
 * Módulo Tenants (Módulo 1): resolución estricta por dominio/Origin y contexto Prisma multi-tenant.
 */
export {
  resolveTenant,
  createResolveTenantMiddleware,
  clearTenantCache,
  normalizeHostname,
  extractOriginHostname,
  extractRequestHostname,
  isLoopbackHost
} from './resolveTenant';
export {
  getTenantSecretsKey,
  encryptTenantSecrets,
  decryptTenantSecrets,
  extractConfiguredSecretKeys,
  redactSensitiveObject,
  isSecretFieldName,
  SECRET_FIELD_NAMES,
  type VaultAadContext
} from './secretsVault';
export {
  sanitizeIntegrationRecord,
  listTenantIntegrations,
  getTenantIntegrationPublic,
  upsertTenantIntegration,
  deleteTenantIntegration,
  resolveTenantIntegration,
  resolveMercadoPagoCredentials,
  resolveTransbankCredentials,
  resolveGoogleMapsCredentials,
  resolveEmailCredentials,
  resolveDteCredentials,
  type ResolvedTenantIntegrationData,
  type ResolvedMercadoPagoCredentials,
  type ResolvedTransbankCredentials,
  type ResolvedGoogleMapsCredentials,
  type ResolvedEmailCredentials,
  type ResolvedDteEmisorConfig,
  type ResolvedDteCredentials
} from './tenantIntegrations.service';
export const TENANTS_MODULE_READY = true;
