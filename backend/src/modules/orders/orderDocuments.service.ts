import type { PrismaClient } from '@prisma/client';
import type { Request } from 'express';
import { AppError } from '../../shared/errors/AppError';
import { downloadOrderDtePdf } from '../payments/dte/dte.service';
import { canAccessOrder } from './orderAccess';

const { prisma } = require('../../config/db') as { prisma: PrismaClient };

export interface OrderDtePdf {
  buffer: Buffer;
  filename: string;
}

/** Descarga del PDF tributario desde Storage privado, tras validar tenant + acceso (cliente/invitado/staff). */
export async function getOrderDtePdf(req: Request, id: string): Promise<OrderDtePdf> {
  const tenantId = String(req.tenantId || '').trim();
  if (!tenantId)
    throw AppError.badRequest('No se pudo resolver el tenant de la solicitud.', 'TENANT_REQUIRED');

  const order = await prisma.order.findFirst({ where: { id, tenantId } });
  if (!order) throw AppError.notFound('Pedido no encontrado.', 'ORDER_NOT_FOUND');

  if (!canAccessOrder(req, order)) {
    throw AppError.forbidden(
      'No tienes permiso para descargar este documento tributario.',
      'ORDER_FORBIDDEN'
    );
  }
  if (!order.dtePdfStorageKey) {
    throw AppError.notFound(
      'El documento tributario (PDF) aún no está disponible para este pedido.',
      'DTE_PDF_NOT_READY'
    );
  }

  const buffer = await downloadOrderDtePdf(order);
  if (!buffer) {
    throw AppError.notFound(
      'El documento tributario (PDF) no se encontró en el almacenamiento privado.',
      'DTE_PDF_NOT_FOUND'
    );
  }

  const docLabel = order.dteType === 'FACTURA' ? 'factura' : 'boleta';
  const fileRef = order.dteFolio || order.orderNumber || id;
  return { buffer, filename: `${docLabel}-${fileRef}.pdf` };
}
