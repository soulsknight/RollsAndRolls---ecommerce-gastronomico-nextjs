import type { Request, Response } from 'express';
import { AppError } from '../../shared/errors/AppError';
import { asyncHandler } from '../../shared/http/asyncHandler';
import * as orderService from './order.service';
import {
  listAdminOrders,
  resendOrderEmail,
  retryOrderDte,
  updateOrderStatus,
  type AdminActor
} from './orderAdmin.service';
import { getOrderDtePdf as fetchOrderDtePdf } from './orderDocuments.service';
import { resolveDateWindow } from './orderDateRange';
import type { AdminOrdersQuery, CheckoutInput, UpdateOrderStatusInput } from './orders.validation';

const { resolveFrontendBaseUrl } = require('../../config/urlUtils') as {
  resolveFrontendBaseUrl: (req: Request) => string;
};

function requireTenantId(req: Request): string {
  if (!req.tenantId) {
    throw AppError.badRequest('No se pudo resolver el tenant de la solicitud.', 'TENANT_REQUIRED');
  }
  return req.tenantId;
}

function buildAdminActor(req: Request): AdminActor {
  if (!req.user) throw AppError.unauthorized();
  return {
    user: req.user,
    tenantId: requireTenantId(req),
    tenantName: req.tenant?.name ?? null,
    enforcedBranchId: req.enforcedBranchId ?? null,
    frontendBaseUrl: resolveFrontendBaseUrl(req)
  };
}

// --- Cliente / invitado ----------------------------------------------------

export const createCheckoutOrder = asyncHandler(async (req: Request, res: Response) => {
  const result = await orderService.createCheckoutOrder(req.body as CheckoutInput, {
    tenantId: requireTenantId(req),
    tenantName: req.tenant?.name ?? null,
    user: req.user,
    storeStatus: req.storeStatus,
    frontendBaseUrl: resolveFrontendBaseUrl(req)
  });
  res.status(201).json(result);
});

export const getMyOrders = asyncHandler(async (req: Request, res: Response) => {
  res.json(await orderService.getMyOrders(req.query, { tenantId: requireTenantId(req), user: req.user }));
});

export const getOrderById = asyncHandler(async (req: Request, res: Response) => {
  res.json(await orderService.getOrderById(req, String(req.params.id)));
});

export const repeatOrder = asyncHandler(async (req: Request, res: Response) => {
  const requestedBranchId = req.body?.branchId || req.query?.branchId || null;
  res.json(await orderService.repeatOrder(req, String(req.params.id), requestedBranchId));
});

export const getOrderDtePdf = asyncHandler(async (req: Request, res: Response) => {
  const { buffer, filename } = await fetchOrderDtePdf(req, String(req.params.id));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(buffer);
});

// --- Operación Kanban / KDS / Admin ---------------------------------------

export const getAdminOrders = asyncHandler(async (req: Request, res: Response) => {
  const actor = buildAdminActor(req);
  const query = req.query as unknown as AdminOrdersQuery;
  res.json(
    await listAdminOrders({
      tenantId: actor.tenantId,
      enforcedBranchId: actor.enforcedBranchId,
      requestedBranchId: query.branchId,
      window: resolveDateWindow(
        { dateFrom: query.dateFrom, dateTo: query.dateTo },
        { timeZone: req.tenant?.timezone }
      ),
      page: query.page,
      limit: query.limit
    })
  );
});

export const updateOrderStatusAdmin = asyncHandler(async (req: Request, res: Response) => {
  res.json(
    await updateOrderStatus(String(req.params.id), req.body as UpdateOrderStatusInput, buildAdminActor(req))
  );
});

export const resendOrderEmailAdmin = asyncHandler(async (req: Request, res: Response) => {
  res.json(
    await resendOrderEmail(String(req.params.id), String(req.body?.type || 'STATUS'), buildAdminActor(req))
  );
});

export const retryOrderDteAdmin = asyncHandler(async (req: Request, res: Response) => {
  res.json(await retryOrderDte(String(req.params.id), buildAdminActor(req)));
});
