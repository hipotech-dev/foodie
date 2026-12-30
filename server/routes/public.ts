import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.js';
import { handle, HttpError } from '../lib/http.js';
import { currentUser, hmac, orderToken, requireRole, safeEqual, sha256, startSession } from '../lib/auth.js';
import { env } from '../lib/env.js';
import { pgStore } from '../lib/rateStore.js';
import { loadMenu } from '../services/menu.js';
import { cartSchema, createOrder, getOrders, orderSchema, quote } from '../services/orders.js';
import { applyWebhook, initializePayment, webhookSchema } from '../services/payments.js';

export const publicRouter = Router();
const limit = (name: string, max: number, mins: number) => rateLimit({
  store: pgStore(`${name}:`),
  windowMs: mins * 60_000, limit: env.test ? 10_000 : max,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again shortly.' } },
});
const keyOf = (v: string | undefined) => {
  if (!v || !/^[A-Za-z0-9-]{16,80}$/.test(v)) throw new HttpError(400, 'IDEMPOTENCY_KEY', 'Idempotency-Key header is required');
  return v;
};
const productOf = async (id: string) => {
  const p = (await loadMenu()).products.find((x) => x.id === Number(id));
  if (!p) throw new HttpError(404, 'NOT_FOUND', 'Meal not found');
  return p;
};
async function ownedOrder(id: string, token: unknown) {
  const n = Number(id);
  // Same 404 for a bad token and a missing order, so ids cannot be probed.
  if (!Number.isInteger(n) || typeof token !== 'string' || !safeEqual(token, orderToken(n)))
    throw new HttpError(404, 'NOT_FOUND', 'Order not found');
  const [order] = await getOrders([n]);
  if (!order) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
  return order;
}

publicRouter.get('/menu', handle(() => loadMenu()));
publicRouter.get('/restaurants', handle(async () => [(await loadMenu()).restaurant]));
publicRouter.get('/categories', handle(async () => (await loadMenu()).categories));
publicRouter.get('/products/:id', handle((req) => productOf(req.params.id)));
publicRouter.get('/products/:id/customizations', handle(async (req) => {
  const p = await productOf(req.params.id);
  return { rules: p.rules, groups: p.groups };
}));

publicRouter.post('/cart/validate', handle(async (req) => {
  const body = cartSchema.parse(req.body);
  const { promoId: _p, ...q } = await quote(db, await loadMenu(), body.items, body.area, body.promoCode);
  return q;
}));

publicRouter.post('/orders', limit('orders', 20, 10), handle(async (req, res) => {
  const key = keyOf(req.get('idempotency-key'));
  const input = orderSchema.parse(req.body);
  const user = await currentUser(req);
  const { id, replayed } = await createOrder(input, key, user?.id ?? null);
  const [order] = await getOrders([id]);
  res.status(replayed ? 200 : 201);
  return { order, token: orderToken(id) };
}));
publicRouter.get('/orders/:id', handle((req) => ownedOrder(req.params.id, req.get('x-order-token'))));
publicRouter.get('/orders/:id/status', handle(async (req) => {
  const o = await ownedOrder(req.params.id, req.get('x-order-token'));
  return { status: o.status, paymentStatus: o.paymentStatus };
}));

publicRouter.post('/payments/initialize', limit('payments', 20, 10), handle(async (req) => {
  const key = keyOf(req.get('idempotency-key'));
  const { orderId } = z.object({ orderId: z.number().int() }).parse(req.body);
  await ownedOrder(String(orderId), req.get('x-order-token'));
  return initializePayment(orderId, key);
}));
publicRouter.post('/payments/webhook', handle(async (req) => {
  const raw: Buffer | undefined = (req as { rawBody?: Buffer }).rawBody;
  if (!env.webhookSecret || !raw || !safeEqual(req.get('x-signature') ?? '', hmac(env.webhookSecret, raw)))
    throw new HttpError(401, 'BAD_SIGNATURE', 'Invalid signature');
  return applyWebhook(webhookSchema.parse(req.body));
}));

const creds = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8).max(100) });
publicRouter.post('/auth/register', limit('register', 10, 15), handle(async (req, res) => {
  const b = creds.extend({ name: z.string().trim().min(2).max(80) }).parse(req.body);
  const [u] = await db.insert(s.users).values({ email: b.email, name: b.name, passwordHash: await bcrypt.hash(b.password, 12) }).returning();
  await startSession(res, u.id);
  res.status(201);
  return { id: u.id, name: u.name, role: u.role };
}));
const DUMMY = bcrypt.hashSync('timing-equaliser', 12);
publicRouter.post('/auth/login', limit('login', 10, 15), handle(async (req, res) => {
  const b = creds.parse(req.body);
  const [u] = await db.select().from(s.users).where(eq(s.users.email, b.email));
  if (!(await bcrypt.compare(b.password, u?.passwordHash ?? DUMMY)) || !u)
    throw new HttpError(401, 'BAD_LOGIN', 'Email or password is incorrect');
  await startSession(res, u.id);
  return { id: u.id, name: u.name, role: u.role };
}));
publicRouter.post('/auth/logout', handle(async (req, res) => {
  if (req.cookies?.sid) await db.delete(s.sessions).where(eq(s.sessions.tokenHash, sha256(req.cookies.sid)));
  res.clearCookie('sid');
  return { ok: true };
}));
publicRouter.get('/auth/me', handle((req) => currentUser(req)));
publicRouter.get('/customer/orders', requireRole('customer', 'staff', 'admin'), handle(async (_req, res) => {
  const rows = await db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.userId, res.locals.user.id));
  return getOrders(rows.map((r) => r.id));
}));
