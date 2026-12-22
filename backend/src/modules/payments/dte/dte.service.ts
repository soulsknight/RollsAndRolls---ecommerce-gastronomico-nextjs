import type { PrismaClient } from '@prisma/client';
import { createTenantPrisma, getCurrentTenantId } from '../../../config/tenantPrisma';
import { AppError } from '../../../shared/errors/AppError';
import type { DteProviderCode } from '../../../shared/types';
import { resolveDteCredentials, type ResolvedDteEmisorConfig } from '../../tenants';
import { LibreDteAdapter } from './adapters/libreDte.adapter';
import { OpenFacturaDteAdapter } from './adapters/openFactura.adapter';
import { SimpleApiDteAdapter } from './adapters/simpleApi.adapter';
import { downloadPrivateDteArtifact, uploadPrivateDteArtifact } from './dteStorage.service';
import { isValidChileanRut, normalizeChileanRut, validateAndNormalizeDteInput } from './dteUtils';
import type { DteOrderInput, DteProviderAdapter } from './dte.types';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: PrismaClient | null;
};
const { PUBLIC_BRANCH_SELECT, sanitizeBranch } = require('../../../config/branchSelect') as {
  PUBLIC_BRANCH_SELECT: Record<string, boolean>;
  sanitizeBranch: (branch: Record<string, unknown> | null) => Record<string, unknown> | null;
};
const { USER_SUMMARY_SELECT } = require('../../../shared/security/userSelect') as {
  USER_SUMMARY_SELECT: Record<string, boolean>;
};

const defaultAdapters: Record<DteProviderCode, DteProviderAdapter> = {
  openfactura: new OpenFacturaDteAdapter(),
  simpleapi: new SimpleApiDteAdapter(),
  libredte: new LibreDteAdapter()
};

const testAdapterOverrides = new Map<DteProviderCode, DteProviderAdapter>();

export function registerDteProviderAdapterForTests(
  provider: DteProviderCode,
  adapter: DteProviderAdapter | null
): void {
  if (!adapter) {
    testAdapterOverrides.delete(provider);
    return;
  }
  testAdapterOverrides.set(provider, adapter);
}

export function clearDteProviderAdaptersForTests(): void {
  testAdapterOverrides.clear();
}

export function resolveDteProviderAdapter(provider: DteProviderCode): DteProviderAdapter {
  const override = testAdapterOverrides.get(provider);
  if (override) return override;

  const adapter = defaultAdapters[provider];
  if (!adapter) {
    throw AppError.badRequest(`Proveedor DTE no soportado: ${provider}`, 'UNSUPPORTED_DTE_PROVIDER');
  }
  return adapter;
}

export async function isDteSiiModuleEnabled(tenantId: string): Promise<boolean> {
  if (!basePrisma || !tenantId) return false;
  const tenantDb = createTenantPrisma(basePrisma, tenantId);
  const settings = await tenantDb.tenantSettings.findFirst({
    select: { enabledModulesJson: true }
  });
  const rawModules =
    settings?.enabledModulesJson &&
    typeof settings.enabledModulesJson === 'object' &&
    !Array.isArray(settings.enabledModulesJson)
      ? (settings.enabledModulesJson as Record<string, unknown>)
      : {};
  return rawModules.dteSii === true;
}

async function persistOrderDteFields(
  tenantId: string,
  orderId: string,
  data: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  if (!basePrisma) return null;
  const tenantDb = createTenantPrisma(basePrisma, tenantId);
  const updated = await tenantDb.order.update({
    where: { id: String(orderId) },
    data,
    include: {
      items: true,
      branch: { select: PUBLIC_BRANCH_SELECT },
      user: { select: USER_SUMMARY_SELECT }
    }
  });
  return updated as unknown as Record<string, unknown>;
}

function buildValidatedEmisorConfig(
  rawEmisor: Partial<ResolvedDteEmisorConfig>
): { valid: true; emisor: ResolvedDteEmisorConfig } | { valid: false; error: string } {
  const rut = normalizeChileanRut(rawEmisor.rut);
  if (!rut || !isValidChileanRut(rut)) {
    return {
      valid: false,
      error: 'Falta o es inválido el RUT del emisor SII en la integración DTE_SII del tenant.'
    };
  }

  const rznSoc = String(rawEmisor.rznSoc || '')
    .trim()
    .slice(0, 100);
  const giro = String(rawEmisor.giro || '')
    .trim()
    .slice(0, 80);
  const dirOrigen = String(rawEmisor.dirOrigen || '')
    .trim()
    .slice(0, 70);
  const cmnaOrigen = String(rawEmisor.cmnaOrigen || '')
    .trim()
    .slice(0, 20);
  if (!rznSoc || !giro || !dirOrigen || !cmnaOrigen) {
    return {
      valid: false,
      error:
        'Faltan datos obligatorios del emisor SII (rznSoc, giro, dirOrigen, cmnaOrigen) en TenantIntegration DTE_SII.'
    };
  }

  return {
    valid: true,
    emisor: {
      rut,
      rznSoc,
      giro,
      acteco: Number(rawEmisor.acteco) || 561000,
      dirOrigen,
      cmnaOrigen,
      cdgSIISucur: String(rawEmisor.cdgSIISucur || '1').trim(),
      ...(rawEmisor.resolutionNumber ? { resolutionNumber: rawEmisor.resolutionNumber } : {}),
      ...(rawEmisor.resolutionDate ? { resolutionDate: rawEmisor.resolutionDate } : {})
    }
  };
}

export interface EmitOrderDteResult {
  ok: boolean;
  alreadyIssued?: boolean;
  skipped?: boolean;
  blocked?: boolean;
  code?: string;
  folio?: number;
  token?: string | null;
  provider?: DteProviderCode;
  environment?: 'sandbox' | 'production';
  dtePdfStorageKey?: string | null;
  dteXmlStorageKey?: string | null;
  error?: string;
  order?: Record<string, unknown> | null;
}

/**
 * Emite Boleta (39) o Factura (33) mediante `DteProviderAdapter` desacoplado,
 * solo cuando `enabledModules.dteSii === true` (add-on Plan Pro).
 * Guarda PDF/XML exclusivamente en Storage privado (`tenants/{tenantId}/dte/`).
 */
export async function emitOrderDte(
  order: DteOrderInput,
  options: { tenantId?: string | null; forceRetry?: boolean } = {}
): Promise<EmitOrderDteResult> {
  const activeTenantId = String(options.tenantId || order?.tenantId || getCurrentTenantId() || '').trim();
  if (!order?.id || !activeTenantId) {
    return { ok: false, error: 'Pedido o tenant inválido para emisión DTE.' };
  }

  const dteEnabled = await isDteSiiModuleEnabled(activeTenantId);
  if (!dteEnabled) {
    const updated =
      order.dteStatus === 'ISSUED'
        ? (order as unknown as Record<string, unknown>)
        : await persistOrderDteFields(activeTenantId, order.id, {
            dteStatus: 'SKIPPED',
            dteError: null
          });

    return {
      ok: false,
      skipped: true,
      blocked: true,
      code: 'DTE_MODULE_DISABLED',
      error:
        'El módulo de Facturación Electrónica (DTE SII) no está habilitado para este tenant (add-on Plan Pro requerido).',
      order: updated
    };
  }

  if (order.dteStatus === 'ISSUED' && order.dteFolio && !options.forceRetry) {
    return {
      ok: true,
      alreadyIssued: true,
      folio: order.dteFolio,
      order: order as unknown as Record<string, unknown>
    };
  }

  const creds = await resolveDteCredentials(activeTenantId, order.branchId ?? null);
  if (!creds) {
    const msg = 'La integración DTE_SII no está configurada o se encuentra inactiva para este tenant.';
    const updated = await persistOrderDteFields(activeTenantId, order.id, {
      dteStatus: 'FAILED',
      dteError: msg
    });
    return { ok: false, code: 'DTE_NOT_CONFIGURED', error: msg, order: updated };
  }

  const environment: 'sandbox' | 'production' = creds.mode === 'PRODUCTION' ? 'production' : 'sandbox';

  if (!creds.apiKey) {
    const msg = `La integración DTE_SII (${creds.dteProvider}) no tiene apiKey configurada.`;
    const updated = await persistOrderDteFields(activeTenantId, order.id, {
      dteStatus: 'FAILED',
      dteProvider: creds.dteProvider,
      dteEnvironment: environment,
      dteError: msg
    });
    return { ok: false, code: 'DTE_API_KEY_MISSING', error: msg, order: updated };
  }

  const emisorCheck = buildValidatedEmisorConfig(creds.emisor);
  if (!emisorCheck.valid) {
    const updated = await persistOrderDteFields(activeTenantId, order.id, {
      dteStatus: 'FAILED',
      dteProvider: creds.dteProvider,
      dteEnvironment: environment,
      dteError: emisorCheck.error
    });
    return { ok: false, code: 'DTE_EMISOR_INVALID', error: emisorCheck.error, order: updated };
  }

  const idempotencyKey = options.forceRetry
    ? `dte-${activeTenantId}-${order.id}-retry-${Date.now()}`
    : `dte-${activeTenantId}-${order.id}`;

  try {
    const adapter = resolveDteProviderAdapter(creds.dteProvider);
    const result = await adapter.emitDocument({
      tenantId: activeTenantId,
      order,
      emisor: emisorCheck.emisor,
      credentials: creds,
      mode: creds.mode,
      idempotencyKey
    });

    let dtePdfStorageKey: string | null = null;
    let dteXmlStorageKey: string | null = null;

    if (result.pdfBuffer && result.pdfBuffer.length > 0) {
      const storedPdf = await uploadPrivateDteArtifact({
        tenantId: activeTenantId,
        orderId: order.id,
        folio: result.folio,
        extension: 'pdf',
        buffer: result.pdfBuffer
      });
      dtePdfStorageKey = storedPdf.objectKey;
    }

    if (result.xmlBuffer && result.xmlBuffer.length > 0) {
      const storedXml = await uploadPrivateDteArtifact({
        tenantId: activeTenantId,
        orderId: order.id,
        folio: result.folio,
        extension: 'xml',
        buffer: result.xmlBuffer
      });
      dteXmlStorageKey = storedXml.objectKey;
    }

    const updated = await persistOrderDteFields(activeTenantId, order.id, {
      dteStatus: 'ISSUED',
      dteFolio: result.folio,
      dteToken: result.token,
      dteProvider: creds.dteProvider,
      dteEnvironment: result.environment,
      dtePdfStorageKey,
      dteXmlStorageKey,
      dteIssuedAt: new Date(),
      dteError: null
    });

    return {
      ok: true,
      folio: result.folio,
      token: result.token,
      provider: creds.dteProvider,
      environment: result.environment,
      dtePdfStorageKey,
      dteXmlStorageKey,
      order: updated
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Error inesperado emitiendo DTE.';
    console.error(
      `[DTE] Error (${creds.dteProvider}/${environment}) pedido #${order.orderNumber}:`,
      errorMsg
    );

    const updated = await persistOrderDteFields(activeTenantId, order.id, {
      dteStatus: 'FAILED',
      dteProvider: creds.dteProvider,
      dteEnvironment: environment,
      dteError: errorMsg.slice(0, 500)
    });
    return {
      ok: false,
      provider: creds.dteProvider,
      environment,
      error: errorMsg,
      order: updated
    };
  }
}

export async function downloadOrderDtePdf(order: {
  tenantId: string;
  dtePdfStorageKey?: string | null;
}): Promise<Buffer | null> {
  if (!order?.tenantId || !order?.dtePdfStorageKey) {
    return null;
  }
  return downloadPrivateDteArtifact(order.tenantId, order.dtePdfStorageKey);
}

/**
 * Oculta las rutas internas de Storage privado en respuestas JSON de pedidos
 * y expone `hasDtePdf` / `hasDteXml`.
 */
export function stripHeavyDteFields<T extends Record<string, unknown> | null | undefined>(order: T): T {
  if (!order || typeof order !== 'object') {
    return order;
  }

  const {
    dtePdfStorageKey,
    dteXmlStorageKey,
    dtePdfBase64: _legacyPdf,
    dteXmlBase64: _legacyXml,
    ...rest
  } = order as Record<string, unknown>;

  if (rest.branch && typeof rest.branch === 'object') {
    rest.branch = sanitizeBranch(rest.branch as Record<string, unknown>);
  }

  const hasDtePdf =
    typeof order.hasDtePdf === 'boolean'
      ? order.hasDtePdf
      : Boolean(dtePdfStorageKey) || (rest.dteStatus === 'ISSUED' && Boolean(rest.dteFolio));
  const hasDteXml = typeof order.hasDteXml === 'boolean' ? order.hasDteXml : Boolean(dteXmlStorageKey);

  return {
    ...rest,
    hasDtePdf,
    hasDteXml
  } as unknown as T;
}

export { isValidChileanRut, normalizeChileanRut, validateAndNormalizeDteInput };
