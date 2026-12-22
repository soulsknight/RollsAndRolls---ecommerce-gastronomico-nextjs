import {
  Environment,
  IntegrationApiKeys,
  IntegrationCommerceCodes,
  Options,
  WebpayPlus
} from 'transbank-sdk';
import { getCurrentTenantId } from '../../config/tenantPrisma';
import { AppError } from '../../shared/errors/AppError';
import { resolveTransbankCredentials, type ResolvedTransbankCredentials } from '../tenants';

export interface TransbankGatewayAdapter {
  createTransaction(params: {
    tenantId: string;
    mode: 'SANDBOX' | 'PRODUCTION';
    commerceCode: string;
    apiKey: string;
    buyOrder: string;
    sessionId: string;
    amount: number;
    returnUrl: string;
  }): Promise<{ token: string; url: string }>;
  commitTransaction(params: {
    tenantId: string;
    mode: 'SANDBOX' | 'PRODUCTION';
    commerceCode: string;
    apiKey: string;
    token: string;
  }): Promise<Record<string, unknown>>;
}

let customTransbankGateway: TransbankGatewayAdapter | null = null;

export function setTransbankGatewayForTests(gateway: TransbankGatewayAdapter | null): void {
  customTransbankGateway = gateway;
}

export function isTbkSimulationAllowed(creds?: ResolvedTransbankCredentials | null): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }
  if (creds?.mode === 'PRODUCTION') {
    return false;
  }
  return true;
}

function resolveSdkOptions(creds: ResolvedTransbankCredentials | null): {
  mode: 'SANDBOX' | 'PRODUCTION';
  commerceCode: string;
  apiKey: string;
  env: typeof Environment.Production | typeof Environment.Integration;
} {
  if (creds?.mode === 'PRODUCTION') {
    if (!creds.commerceCode || !creds.apiKey) {
      throw new AppError(
        'Credenciales de producción de Transbank no configuradas para este tenant.',
        502,
        'TRANSBANK_NOT_CONFIGURED'
      );
    }
    return {
      mode: 'PRODUCTION',
      commerceCode: creds.commerceCode,
      apiKey: creds.apiKey,
      env: Environment.Production
    };
  }

  return {
    mode: 'SANDBOX',
    commerceCode: creds?.commerceCode || IntegrationCommerceCodes.WEBPAY_PLUS,
    apiKey: creds?.apiKey || IntegrationApiKeys.WEBPAY,
    env: Environment.Integration
  };
}

export function getWebpayTransaction(creds: ResolvedTransbankCredentials | null = null) {
  const resolved = resolveSdkOptions(creds);
  return new WebpayPlus.Transaction(new Options(resolved.commerceCode, resolved.apiKey, resolved.env));
}

export async function createTransbankTransaction(params: {
  tenantId?: string | null;
  branchId?: string | null;
  order: {
    id: string;
    tenantId?: string;
    branchId?: string | null;
    orderNumber: number;
    totalAmount: number;
  };
  frontendBaseUrl?: string | null;
}) {
  const activeTenantId = params.tenantId || params.order.tenantId || getCurrentTenantId() || '';
  if (!activeTenantId) {
    throw AppError.badRequest('Tenant requerido para iniciar pago con Transbank.', 'TENANT_REQUIRED');
  }

  const activeBranchId = params.branchId ?? params.order.branchId ?? null;
  const creds = await resolveTransbankCredentials(activeTenantId, activeBranchId);

  const backendUrl = (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`).replace(
    /\/$/,
    ''
  );
  const returnBase = (params.frontendBaseUrl || process.env.FRONTEND_URL || backendUrl).replace(/\/$/, '');
  const buyOrder = `ORD-${params.order.orderNumber}-${Date.now().toString().slice(-6)}`.slice(0, 26);
  const sessionId = String(params.order.id).slice(0, 61);
  const amount = Math.round(Number(params.order.totalAmount));
  const returnUrl = `${backendUrl}/api/payments/tbk/commit/${encodeURIComponent(
    activeTenantId
  )}?orderId=${encodeURIComponent(params.order.id)}&returnBase=${encodeURIComponent(returnBase)}`;

  if (!creds && process.env.NODE_ENV === 'production') {
    throw new AppError(
      'Transbank Webpay Plus no está configurado para este comercio.',
      502,
      'TRANSBANK_NOT_CONFIGURED'
    );
  }

  try {
    const sdkOpts = resolveSdkOptions(creds);
    const response = customTransbankGateway
      ? await customTransbankGateway.createTransaction({
          tenantId: activeTenantId,
          mode: sdkOpts.mode,
          commerceCode: sdkOpts.commerceCode,
          apiKey: sdkOpts.apiKey,
          buyOrder,
          sessionId,
          amount,
          returnUrl
        })
      : await getWebpayTransaction(creds).create(buyOrder, sessionId, amount, returnUrl);

    return {
      token: response.token,
      url: response.url,
      redirectUrl: `${response.url}?token_ws=${response.token}`
    };
  } catch (err) {
    if (!isTbkSimulationAllowed(creds)) {
      throw err;
    }
    const errMsg = err instanceof Error ? err.message : 'Error Transbank';
    console.warn('⚠️ Transbank API no disponible o sin red, usando simulador local de Webpay:', errMsg);
    const simToken = `tbk_sim_${params.order.id}_${Date.now()}`;
    return {
      token: simToken,
      url: `${backendUrl}/api/payments/tbk/commit/${encodeURIComponent(activeTenantId)}`,
      redirectUrl: `${backendUrl}/api/payments/tbk/commit/${encodeURIComponent(
        activeTenantId
      )}?orderId=${encodeURIComponent(params.order.id)}&token_ws=${simToken}&simulated=1&returnBase=${encodeURIComponent(
        returnBase
      )}`
    };
  }
}

export async function commitTransbankTransaction(
  token: string,
  options: { tenantId?: string | null; branchId?: string | null } = {}
): Promise<Record<string, unknown>> {
  const activeTenantId = options.tenantId || getCurrentTenantId() || '';
  const creds = activeTenantId
    ? await resolveTransbankCredentials(activeTenantId, options.branchId ?? null)
    : null;

  if (String(token).startsWith('tbk_sim_')) {
    if (!isTbkSimulationAllowed(creds)) {
      return { status: 'FAILED', response_code: -1, amount: 0, buy_order: 'SIMULATION_DISABLED' };
    }
    return {
      vci: 'TSY',
      amount: 0,
      status: 'AUTHORIZED',
      buy_order: 'SIMULATED',
      response_code: 0
    };
  }

  const sdkOpts = resolveSdkOptions(creds);
  if (customTransbankGateway && activeTenantId) {
    return customTransbankGateway.commitTransaction({
      tenantId: activeTenantId,
      mode: sdkOpts.mode,
      commerceCode: sdkOpts.commerceCode,
      apiKey: sdkOpts.apiKey,
      token: String(token)
    });
  }

  const tx = getWebpayTransaction(creds);
  const res = await tx.commit(String(token));
  return res as unknown as Record<string, unknown>;
}
