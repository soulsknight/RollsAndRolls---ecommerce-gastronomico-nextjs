import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';

export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Middleware genérico de validación con Zod.
 * Sanea/reemplaza req.body/query/params con la salida tipada del esquema (previniendo Mass Assignment)
 * y delega cualquier ZodError al middleware global errorHandler.
 */
export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (schemas.params) {
      const parsedParams = schemas.params.safeParse(req.params);
      if (!parsedParams.success) {
        next(parsedParams.error);
        return;
      }
      req.params = parsedParams.data as Request['params'];
    }

    if (schemas.query) {
      const parsedQuery = schemas.query.safeParse(req.query);
      if (!parsedQuery.success) {
        next(parsedQuery.error);
        return;
      }
      req.query = parsedQuery.data as Request['query'];
    }

    if (schemas.body) {
      const parsedBody = schemas.body.safeParse(req.body ?? {});
      if (!parsedBody.success) {
        next(parsedBody.error);
        return;
      }
      req.body = parsedBody.data;
    }

    next();
  };
}
