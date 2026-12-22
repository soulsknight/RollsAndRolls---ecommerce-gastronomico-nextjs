import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Envuelve un handler async de Express 4 para delegar cualquier rechazo al errorHandler global. */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
