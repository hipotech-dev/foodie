import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const handle = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).then((data) => { if (!res.headersSent) res.json({ data }); }).catch(next); };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const send = (status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details } });
  if (err instanceof HttpError) return send(err.status, err.code, err.message, err.details);
  if (err instanceof ZodError)
    return send(400, 'INVALID_INPUT', err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const e = err as { code?: string; cause?: { code?: string }; type?: string; name?: string; message?: string };
  const pgCode = e.cause?.code ?? e.code;
  if (pgCode === '23505') return send(409, 'CONFLICT', 'That already exists');
  if (pgCode === '23503') return send(409, 'IN_USE', 'This item is linked to other records');
  if (e.type === 'entity.parse.failed') return send(400, 'INVALID_JSON', 'Malformed request body');
  if (e.name === 'MulterError') return send(400, 'UPLOAD', e.message ?? 'Upload failed');
  console.error(err);
  return send(500, 'SERVER_ERROR', 'Something went wrong');
}
