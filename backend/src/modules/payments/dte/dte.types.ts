import type { IntegrationMode } from '@prisma/client';
import type { DteProviderCode } from '../../../shared/types';
import type { ResolvedDteCredentials, ResolvedDteEmisorConfig } from '../../tenants';

export interface DteOrderItemSnapshot {
  productName: string;
  unitPrice: number;
  quantity: number;
}

export interface DteOrderInput {
  id: string;
  tenantId: string;
  branchId?: string | null;
  orderNumber: number;
  dteType: 'BOLETA' | 'FACTURA';
  dteStatus?: string | null;
  dteFolio?: number | null;
  dteBillingJson?: unknown;
  addressSnapshotJson?: unknown;
  subtotal?: number | null;
  discountTotal?: number | null;
  deliveryFee?: number | null;
  totalAmount: number;
  couponCode?: string | null;
  items?: DteOrderItemSnapshot[];
}

export interface DteEmitRequest {
  tenantId: string;
  order: DteOrderInput;
  emisor: ResolvedDteEmisorConfig;
  credentials: ResolvedDteCredentials;
  mode: IntegrationMode;
  idempotencyKey: string;
}

export interface DteEmitAdapterResult {
  folio: number;
  token: string | null;
  environment: 'sandbox' | 'production';
  pdfBuffer: Buffer | null;
  xmlBuffer: Buffer | null;
}

export interface DteProviderAdapter {
  readonly provider: DteProviderCode;
  emitDocument(request: DteEmitRequest): Promise<DteEmitAdapterResult>;
}
