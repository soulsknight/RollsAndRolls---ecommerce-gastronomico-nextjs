import crypto from 'node:crypto';
import type { Request } from 'express';
import { MercadoPagoConfig, Order as MpOrderClient, Payment as MpPaymentClient } from 'mercadopago';
import { getCurrentTenantId } from '../../config/tenantPrisma';
import { AppError } from '../../shared/errors/AppError';
import { resolveMercadoPagoCredentials } from '../tenants';

export interface MercadoPagoGatewayAdapter {
  createOrder(params: {
    tenantId: string;
    accessToken: string;
    body: Record<string, unknown>;
    idempotencyKey: string;
  }): Promise<Record<string, unknown>>;
  getOrder(params: {
    tenantId: string | null;
    accessToken: string;
    mpOrderId: string;
  }): Promise<Record<string, unknown> | null>;
  getPayment(params: {
    tenantId: string | null;
    accessToken: string;
    paymentId: string;
  }): Promise<Record<string, unknown> | null>;
}

export interface CreateMercadoPagoOrderParams {
  tenantId?: string | null;
  tenantName?: string | null;
  branchId?: string | null;
  order: {
    id: string;
    tenantId?: string;
    branchId?: string | null;
    orderNumber: number;
    totalAmount: number;
    deliveryFee?: number | null;
    discountTotal?: number | null;
    addressSnapshotJson?: Record<string, unknown> | null;
    createdAt?: Date | string | null;
  };
  items?: Array<{
    productId: string;
    productName: string;
    unitPrice: number;
    quantity: number;
    customizationsJson?: Record<string, unknown> | null;
  }>;
  payerEmail?: string | null;
  payerRegistrationDate?: Date | string | null;
  frontendBaseUrl?: string | null;
}

const tokenModeCache = new Map<string, boolean>();
let customGatewayForTests: MercadoPagoGatewayAdapter | null = null;

export function setMercadoPagoGatewayForTests(gateway: MercadoPagoGatewayAdapter | null): void {
  customGatewayForTests = gateway;
}

export async function isMercadoPagoConfigured(
  tenantId?: string | null,
  branchId?: string | null
): Promise<boolean> {
  const activeTenantId = tenantId || getCurrentTenantId() || null;
  if (!activeTenantId) return false;
  const creds = await resolveMercadoPagoCredentials(activeTenantId, branchId);
  return Boolean(creds?.configured && creds.accessToken);
}

export function buildMercadoPagoClient(accessToken: string): MercadoPagoConfig {
  return new MercadoPagoConfig({
    accessToken: String(accessToken || '').trim(),
    options: { timeout: 10000 }
  });
}

export function buildMercadoPagoSignatureHeader(params: {
  resourceId: string;
  requestId: string;
  timestampSeconds: number;
  webhookSecret: string;
}): string {
  const manifest = `id:${String(params.resourceId).toLowerCase()};request-id:${params.requestId};ts:${params.timestampSeconds};`;
  const v1 = crypto.createHmac('sha256', params.webhookSecret).update(manifest).digest('hex');
  return `ts=${params.timestampSeconds},v1=${v1}`;
}

/**
 * Valida la firma HMAC-SHA256 de los Webhooks de Mercado Pago (x-signature) contra el secreto del tenant.
 * Fail-closed en todos los entornos si falta `webhookSecret`, headers o la ventana de timestamp expira.
 */
export function verifyMercadoPagoSignature(
  req: Pick<Request, 'headers'>,
  resourceId: string | undefined | null,
  webhookSecret: string | undefined | null
): boolean {
  const secret = String(webhookSecret || '').trim();
  if (!secret) {
    return false;
  }

  const xSignature = req.headers['x-signature'];
  const xRequestId = req.headers['x-request-id'];
  if (!xSignature || !xRequestId || !resourceId) {
    return false;
  }

  const parts = String(xSignature).split(',');
  let ts = '';
  let v1 = '';
  for (const part of parts) {
    const [k, v] = part.split('=').map((s) => s.trim());
    if (k === 'ts') ts = v || '';
    if (k === 'v1') v1 = v || '';
  }

  if (!ts || !v1) {
    return false;
  }

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }

  const idNormalized = String(resourceId).toLowerCase();
  const manifest = `id:${idNormalized};request-id:${String(xRequestId)};ts:${ts};`;
  const expectedHash = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

  try {
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    const receivedBuf = Buffer.from(v1, 'hex');
    if (expectedBuf.length !== receivedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, receivedBuf);
  } catch {
    return false;
  }
}

export function buildTenantMercadoPagoWebhookUrl(baseOrFullUrl: string, tenantId: string): string {
  const cleanBase = String(baseOrFullUrl || '')
    .trim()
    .replace(/\/+$/, '');
  const encodedTenant = encodeURIComponent(tenantId);

  if (!cleanBase) return '';
  if (cleanBase.endsWith(`/api/payments/mp/webhook/${encodedTenant}`)) {
    return cleanBase;
  }
  if (cleanBase.endsWith('/api/payments/mp/webhook')) {
    return `${cleanBase}/${encodedTenant}`;
  }
  return `${cleanBase}/api/payments/mp/webhook/${encodedTenant}`;
}

async function isTestSellerToken(accessToken: string, mode: 'SANDBOX' | 'PRODUCTION'): Promise<boolean> {
  if (mode === 'SANDBOX') {
    return true;
  }
  const clean = String(accessToken || '').trim();
  if (!clean || clean.startsWith('TEST-')) {
    return true;
  }
  if (tokenModeCache.has(clean)) {
    return tokenModeCache.get(clean) ?? false;
  }
  try {
    const res = await fetch('https://api.mercadopago.com/users/me', {
      headers: { Authorization: `Bearer ${clean}` }
    });
    if (res.ok) {
      const me = (await res.json()) as { tags?: unknown[] };
      const isTest = Array.isArray(me?.tags) && me.tags.includes('test_user');
      tokenModeCache.set(clean, isTest);
      return isTest;
    }
  } catch {
    // No bloquear flujo por fallo de introspección
  }
  return false;
}

function buildPayerIdentification(
  rawDoc: unknown,
  isTestSeller: boolean
): { type: string; number: string } | undefined {
  const clean = String(rawDoc || '').trim();
  if (clean) {
    const normalized = clean.replace(/\./g, '').replace(/\s+/g, '').toUpperCase();
    const rutMatch = normalized.match(/^(\d{7,8})-?([\dK])$/);
    if (rutMatch) {
      return { type: 'RUT', number: `${rutMatch[1]}-${rutMatch[2]}` };
    }
    const digitsOnly = normalized.replace(/[^0-9A-Z]/g, '');
    if (digitsOnly.length >= 5) {
      return { type: 'Otro', number: digitsOnly };
    }
  }
  if (isTestSeller) {
    return { type: 'Otro', number: '123456789' };
  }
  return undefined;
}

export async function createMercadoPagoOrder(params: CreateMercadoPagoOrderParams) {
  const activeTenantId = params.tenantId || params.order.tenantId || getCurrentTenantId() || '';
  if (!activeTenantId) {
    throw AppError.badRequest('Tenant requerido para iniciar pago con Mercado Pago.', 'TENANT_REQUIRED');
  }

  const activeBranchId = params.branchId ?? params.order.branchId ?? null;
  const creds = await resolveMercadoPagoCredentials(activeTenantId, activeBranchId);

  const backendUrl = (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`).replace(
    /\/$/,
    ''
  );
  const returnBase = (params.frontendBaseUrl || process.env.FRONTEND_URL || backendUrl).replace(/\/$/, '');

  if (!creds?.configured || !creds.accessToken) {
    if (process.env.NODE_ENV === 'production') {
      throw new AppError(
        'Pasarela de pagos no configurada para este comercio.',
        502,
        'MERCADOPAGO_NOT_CONFIGURED'
      );
    }
    const simUrl = `${backendUrl}/api/payments/mp/simulate?orderId=${encodeURIComponent(
      params.order.id
    )}&returnBase=${encodeURIComponent(returnBase)}`;
    return {
      id: `mp-sim-${params.order.id}`,
      checkout_url: simUrl,
      init_point: simUrl,
      sandbox_init_point: simUrl
    };
  }

  const tenantLabel = String(params.tenantName || 'Comercio SaaS').trim() || 'Comercio SaaS';
  const totalAmountInt = Math.max(50, Math.round(Number(params.order.totalAmount) || 0));

  const detailedItems = (params.items || []).map((item) => {
    const cust = (item.customizationsJson || {}) as Record<string, unknown>;
    const fillings = Array.isArray(cust.selectedFillings) ? cust.selectedFillings : [];
    const addons = Array.isArray(cust.selectedAddons) ? cust.selectedAddons : [];
    const fillingsText = fillings
      .map((f) => String((f as { name?: string })?.name || ''))
      .filter(Boolean)
      .join(', ');
    const addonsText = addons
      .map((a) => String((a as { name?: string })?.name || ''))
      .filter(Boolean)
      .join(', ');
    const descParts = [fillingsText, addonsText, typeof cust.notes === 'string' ? cust.notes : '']
      .filter(Boolean)
      .join(' | ');
    const unitPriceInt = Math.round(Number(item.unitPrice) || 0);

    return {
      external_code: String(item.productId),
      title: String(item.productName).slice(0, 256),
      description: (descParts || `${item.productName} - ${tenantLabel}`).slice(0, 256),
      category_id: 'food',
      quantity: Number(item.quantity) || 1,
      unit_price: String(unitPriceInt)
    };
  });

  if (Number(params.order.deliveryFee) > 0) {
    detailedItems.push({
      external_code: 'delivery-fee',
      title: 'Costo de Despacho a Domicilio',
      description: `Servicio de entrega a domicilio ${tenantLabel}`.slice(0, 256),
      category_id: 'services',
      quantity: 1,
      unit_price: String(Math.round(Number(params.order.deliveryFee)))
    });
  }

  const detailedSum = detailedItems.reduce(
    (acc, it) => acc + Math.round(Number(it.unit_price)) * Number(it.quantity),
    0
  );

  const finalItems =
    Number(params.order.discountTotal) > 0 || detailedSum !== totalAmountInt || detailedItems.length === 0
      ? [
          {
            external_code: `order-${params.order.orderNumber}`,
            title: `Pedido #${params.order.orderNumber} - ${tenantLabel}`.slice(0, 256),
            description:
              Number(params.order.discountTotal) > 0
                ? `Compra en ${tenantLabel} (Descuento cupón aplicado: -$${params.order.discountTotal})`.slice(
                    0,
                    256
                  )
                : `Compra en ${tenantLabel}`.slice(0, 256),
            category_id: 'food',
            quantity: 1,
            unit_price: String(totalAmountInt)
          }
        ]
      : detailedItems;

  const isTestSeller = customGatewayForTests
    ? creds.mode === 'SANDBOX'
    : await isTestSellerToken(creds.accessToken, creds.mode);

  const snap = (params.order.addressSnapshotJson || {}) as Record<string, unknown>;
  const fullName = String(snap.customerName || 'Cliente').trim();
  const [firstName, ...restName] = fullName.split(' ');
  const surname = restName.join(' ') || 'Comercio';
  const cleanDigits = String(snap.customerPhone || '').replace(/\D/g, '');
  const rawEmail = String(params.payerEmail || snap.customerEmail || '').trim();
  const configuredTestPayerEmail = (creds.testPayerEmail || '').trim();

  let effectivePayerEmail: string | undefined;
  if (isTestSeller) {
    if (rawEmail.toLowerCase().endsWith('@testuser.com')) {
      effectivePayerEmail = rawEmail;
    } else if (configuredTestPayerEmail) {
      effectivePayerEmail = configuredTestPayerEmail;
    }
  } else {
    effectivePayerEmail = rawEmail || 'cliente@comercio.cl';
  }

  const identification = buildPayerIdentification(snap.customerDocument, isTestSeller);

  const payer = {
    first_name: firstName,
    last_name: surname,
    ...(effectivePayerEmail ? { email: effectivePayerEmail } : {}),
    ...(identification ? { identification } : {}),
    ...(cleanDigits
      ? {
          phone: {
            area_code: '56',
            number: cleanDigits.replace(/^56/, '')
          }
        }
      : {}),
    ...(snap.streetAndNumber
      ? {
          address: {
            street_name: String(snap.streetAndNumber).slice(0, 256)
          }
        }
      : {})
  };

  const registrationDateObj = params.payerRegistrationDate
    ? new Date(params.payerRegistrationDate)
    : params.order.createdAt
      ? new Date(params.order.createdAt)
      : new Date();
  const registrationDateIso = Number.isNaN(registrationDateObj.getTime())
    ? new Date().toISOString()
    : registrationDateObj.toISOString();

  const webhookBase = creds.webhookBaseUrl || backendUrl;
  const dynamicWebhookUrl = buildTenantMercadoPagoWebhookUrl(webhookBase, activeTenantId);
  const attachCallbackUrl = dynamicWebhookUrl.startsWith('https://') || Boolean(customGatewayForTests);

  const onlineConfig = {
    success_url: `${returnBase}/pedidos.html?orderId=${encodeURIComponent(params.order.id)}&payment=success`,
    failure_url: `${returnBase}/checkout.html?orderId=${encodeURIComponent(params.order.id)}&payment=failed`,
    pending_url: `${returnBase}/pedidos.html?orderId=${encodeURIComponent(params.order.id)}&payment=pending`,
    ...(attachCallbackUrl ? { callback_url: dynamicWebhookUrl } : {}),
    transaction_security: {
      validation: 'on_fraud_risk',
      liability_shift: 'required'
    }
  };

  const statementDescriptor = (creds.statementDescriptor || tenantLabel.toUpperCase()).trim().slice(0, 16);

  const body = {
    type: 'online',
    processing_mode: 'manual',
    total_amount: String(totalAmountInt),
    external_reference: String(params.order.id),
    description: `Pedido #${params.order.orderNumber} - ${tenantLabel}`,
    items: finalItems,
    payer,
    additional_info: {
      'payer.registration_date': registrationDateIso
    },
    config: {
      statement_descriptor: statementDescriptor,
      online: onlineConfig
    }
  };

  const idempotencyKey = crypto.randomUUID();

  try {
    let result: Record<string, unknown>;
    if (customGatewayForTests) {
      result = await customGatewayForTests.createOrder({
        tenantId: activeTenantId,
        accessToken: creds.accessToken,
        body,
        idempotencyKey
      });
    } else {
      const client = buildMercadoPagoClient(creds.accessToken);
      const orderClient = new MpOrderClient(client);
      const apiRes = await orderClient.create({
        body: body as unknown as Parameters<MpOrderClient['create']>[0]['body'],
        requestOptions: { idempotencyKey }
      });
      result = apiRes as unknown as Record<string, unknown>;
    }

    const checkoutUrl = String(result.checkout_url || result.init_point || '');
    return {
      ...result,
      checkout_url: checkoutUrl,
      init_point: checkoutUrl,
      sandbox_init_point: checkoutUrl,
      callback_url: dynamicWebhookUrl
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error llamando a Mercado Pago';
    console.error('⚠️ Error al crear orden en Mercado Pago Orders API:', message);
    if (process.env.NODE_ENV === 'production') {
      throw new AppError(
        'Pasarela de pagos temporalmente no disponible. Intenta nuevamente en unos minutos.',
        502,
        'MERCADOPAGO_UNAVAILABLE'
      );
    }
    const simUrl = `${backendUrl}/api/payments/mp/simulate?orderId=${encodeURIComponent(
      params.order.id
    )}&returnBase=${encodeURIComponent(returnBase)}`;
    return {
      id: `mp-sim-${params.order.id}`,
      checkout_url: simUrl,
      init_point: simUrl,
      sandbox_init_point: simUrl,
      callback_url: dynamicWebhookUrl
    };
  }
}

export async function getMercadoPagoOrder(
  mpOrderId: string,
  options: { tenantId?: string | null; branchId?: string | null } = {}
): Promise<Record<string, unknown> | null> {
  const activeTenantId = options.tenantId || getCurrentTenantId() || null;
  if (!activeTenantId) {
    throw AppError.badRequest('Tenant requerido para consultar orden en Mercado Pago.', 'TENANT_REQUIRED');
  }

  const creds = await resolveMercadoPagoCredentials(activeTenantId, options.branchId ?? null);
  if (!creds?.configured || !creds.accessToken) {
    throw new AppError(
      'Mercado Pago no está configurado para este tenant.',
      502,
      'MERCADOPAGO_NOT_CONFIGURED'
    );
  }

  if (customGatewayForTests) {
    return customGatewayForTests.getOrder({
      tenantId: activeTenantId,
      accessToken: creds.accessToken,
      mpOrderId: String(mpOrderId)
    });
  }

  const client = buildMercadoPagoClient(creds.accessToken);
  const orderClient = new MpOrderClient(client);
  const res = await orderClient.get({ id: String(mpOrderId) });
  return res as unknown as Record<string, unknown>;
}

export async function getMercadoPagoPayment(
  paymentId: string,
  options: { tenantId?: string | null; branchId?: string | null } = {}
): Promise<Record<string, unknown> | null> {
  const activeTenantId = options.tenantId || getCurrentTenantId() || null;
  if (!activeTenantId) {
    throw AppError.badRequest('Tenant requerido para consultar pago en Mercado Pago.', 'TENANT_REQUIRED');
  }

  const creds = await resolveMercadoPagoCredentials(activeTenantId, options.branchId ?? null);
  if (!creds?.configured || !creds.accessToken) {
    throw new AppError(
      'Mercado Pago no está configurado para este tenant.',
      502,
      'MERCADOPAGO_NOT_CONFIGURED'
    );
  }

  if (customGatewayForTests) {
    return customGatewayForTests.getPayment({
      tenantId: activeTenantId,
      accessToken: creds.accessToken,
      paymentId: String(paymentId)
    });
  }

  const client = buildMercadoPagoClient(creds.accessToken);
  const paymentClient = new MpPaymentClient(client);
  const res = await paymentClient.get({ id: String(paymentId) });
  return res as unknown as Record<string, unknown>;
}

export { createMercadoPagoOrder as createMercadoPagoPreference };
