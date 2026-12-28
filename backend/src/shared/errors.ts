import type { ErrorRequestHandler } from 'express';
import { ZodError, z } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (m: string, code = 'bad_request') => new AppError(400, code, m);
export const unauthorized = (m = 'Authentication required') => new AppError(401, 'unauthorized', m);
export const forbidden = (m = 'You do not have access to this resource') => new AppError(403, 'forbidden', m);
export const notFound = (m = 'Not found') => new AppError(404, 'not_found', m);

// Standard error body: { error: { code, message, details? } }
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: 'validation_error', message: 'Invalid request', details: z.flattenError(err).fieldErrors },
    });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  // Request bodies Express itself refuses: too large, or not readable.
  const status = (err as { status?: number; expose?: boolean }).status;
  if ((err as { expose?: boolean }).expose && status && status >= 400 && status < 500) {
    res.status(status).json({ error: { code: status === 413 ? 'too_large' : 'bad_request', message: status === 413 ? 'That is too large to upload' : 'The request could not be read' } });
    return;
  }
  req.log?.error({ err }, 'Unhandled error');
  res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong' } });
};
