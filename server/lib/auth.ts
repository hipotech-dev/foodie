import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt, lt } from 'drizzle-orm';
import { db, schema as s } from '../db/index.js';
import { env } from './env.js';
import { HttpError } from './http.js';

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const hmac = (secret: string, v: string | Buffer) => createHmac('sha256', secret).update(v).digest('hex');
export const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const orderToken = (orderId: number) => hmac(env.appSecret, `order:${orderId}`);

const TTL = 7 * 24 * 3600 * 1000;
export async function startSession(res: Response, userId: number) {
  const token = randomBytes(32).toString('hex');
  await db.delete(s.sessions).where(lt(s.sessions.expiresAt, new Date()));
  await db.insert(s.sessions).values({ tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + TTL) });
  res.cookie('sid', token, { httpOnly: true, sameSite: 'strict', secure: env.prod, maxAge: TTL });
}
export async function currentUser(req: Request) {
  const token = req.cookies?.sid;
  if (!token) return null;
  const [row] = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role, phone: s.users.phone })
    .from(s.sessions).innerJoin(s.users, eq(s.users.id, s.sessions.userId))
    .where(and(eq(s.sessions.tokenHash, sha256(token)), gt(s.sessions.expiresAt, new Date()), eq(s.users.active, true)));
  return row ?? null;
}
export const requireRole = (...roles: string[]) => (req: Request, res: Response, next: NextFunction) => {
  currentUser(req).then((user) => {
    if (!user) return next(new HttpError(401, 'UNAUTHENTICATED', 'Sign in required'));
    if (!roles.includes(user.role)) return next(new HttpError(403, 'FORBIDDEN', 'You do not have access'));
    res.locals.user = user;
    next();
  }).catch(next);
};
// Custom header forces a CORS preflight, which cross-site forms cannot satisfy.
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path.endsWith('/payments/webhook')) return next();
  if (req.get('x-requested-with') !== 'platepack') return next(new HttpError(403, 'CSRF', 'Request blocked'));
  next();
}
