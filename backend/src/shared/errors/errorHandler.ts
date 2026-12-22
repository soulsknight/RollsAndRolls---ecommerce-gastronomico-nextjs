import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from './AppError';
import type { ApiErrorPayload } from '../types';

interface HttpLikeError extends Error {
  status?: number;
  statusCode?: number;
  code?: string;
  details?: unknown;
  type?: string;
}

function isMalformedJsonSyntaxError(err: unknown): err is HttpLikeError {
  return (
    err instanceof SyntaxError &&
    typeof (err as HttpLikeError).status === 'number' &&
    (err as HttpLikeError).status === 400 &&
    'body' in err
  );
}

function mapPrismaKnownError(err: Prisma.PrismaClientKnownRequestError): {
  statusCode: number;
  code: string;
  message: string;
} {
  switch (err.code) {
    case 'P2002':
      return {
        statusCode: 409,
        code: 'UNIQUE_CONSTRAINT',
        message: 'Ya existe un registro con ese identificador o valor único.'
      };
    case 'P2025':
      return {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'El registro solicitado no existe.'
      };
    case 'P2003':
      return {
        statusCode: 400,
        code: 'FOREIGN_KEY_CONSTRAINT',
        message: 'Referencia inválida o registro relacionado inexistente.'
      };
    default:
      return {
        statusCode: 400,
        code: 'DATABASE_ERROR',
        message: 'Error al procesar la operación en base de datos.'
      };
  }
}

function sendError(res: Response, statusCode: number, payload: ApiErrorPayload): void {
  res.status(statusCode).json(payload);
}

/**
 * Middleware global único de manejo de errores.
 * Normaliza AppError, ZodError, errores de Prisma y fallos inesperados en un contrato JSON uniforme,
 * evitando exponer stack traces o detalles internos en producción.
 */
export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const isProd = process.env.NODE_ENV === 'production';

  if (err instanceof AppError) {
    const payload: ApiErrorPayload = {
      error: err.message,
      code: err.code,
      ...(err.details !== undefined ? { details: err.details } : {})
    };
    sendError(res, err.statusCode, payload);
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
    const firstMessage = details[0]?.message || 'Datos de entrada inválidos.';
    sendError(res, 400, {
      error: firstMessage,
      code: 'VALIDATION_ERROR',
      details
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = mapPrismaKnownError(err);
    sendError(res, mapped.statusCode, {
      error: mapped.message,
      code: mapped.code
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    sendError(res, 400, {
      error: 'Datos inválidos para la consulta en base de datos.',
      code: 'DB_VALIDATION_ERROR'
    });
    return;
  }

  if (isMalformedJsonSyntaxError(err)) {
    sendError(res, 400, {
      error: 'El cuerpo JSON de la solicitud es inválido.',
      code: 'INVALID_JSON'
    });
    return;
  }

  const httpErr = err as HttpLikeError | null;
  const explicitStatus = httpErr?.statusCode ?? httpErr?.status;
  if (typeof explicitStatus === 'number' && explicitStatus >= 400 && explicitStatus < 600) {
    const message =
      explicitStatus >= 500 && isProd
        ? 'Error interno del servidor.'
        : httpErr?.message || 'Error en la solicitud.';
    if (explicitStatus >= 500) {
      console.error('[ERROR]', httpErr?.message || err);
    }
    sendError(res, explicitStatus, {
      error: message,
      code: httpErr?.code || (explicitStatus >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR'),
      ...(httpErr?.details !== undefined && !isProd ? { details: httpErr.details } : {})
    });
    return;
  }

  const fallbackMessage = err instanceof Error ? err.message : 'Error interno del servidor.';
  console.error('[ERROR] Error no controlado:', fallbackMessage);

  sendError(res, 500, {
    error: isProd ? 'Error interno del servidor.' : fallbackMessage || 'Error interno del servidor.',
    code: 'INTERNAL_SERVER_ERROR'
  });
}
