import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { and, desc, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.js';
import { handle, HttpError } from '../lib/http.js';
import { currentUser, hmac, orderToken, requireRole, safeEqual, sha256, startSession } from '../lib/auth.js';
import { env } from '../lib/env.js';
import { pgStore } from '../lib/rateStore.js';
import { loadMenu } from '../services/menu.js';
import { cartSchema, createOrder, getOrders, orderSchema, quote, setStatus } from '../services/orders.js';
import { configured, send } from '../services/notify.js';
import { appUrl, resetLink } from '../services/accounts.js';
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
  const { promoId: _p, ...q } = await quote(db, await loadMenu(), body.items, { area: body.area, code: body.promoCode, phone: body.phone, pickup: body.fulfilment === 'pickup' });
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
publicRouter.post('/orders/:id/cancel', limit('cancel', 10, 10), handle(async (req) => {
  const o = await ownedOrder(req.params.id as string, req.get('x-order-token'));
  await setStatus(o.id, 'cancelled', null, { reason: 'Cancelled by customer', customer: true });
  return ownedOrder(req.params.id as string, req.get('x-order-token'));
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
  if (!(await bcrypt.compare(b.password, u?.passwordHash ?? DUMMY)) || !u || !u.active)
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
publicRouter.post('/auth/forgot', limit('forgot', 5, 30), handle(async (req) => {
  const { email } = z.object({ email: z.string().email().toLowerCase() }).parse(req.body);
  const [u] = await db.select().from(s.users).where(eq(s.users.email, email));
  if (u?.active && configured('email') && appUrl()) {
    const link = await resetLink(u.id);
    await send('email', u.email, 'Reset your password', `Use this link within 1 hour: ${link}`, `reset-${sha256(link).slice(0, 32)}`)
      .catch((e) => console.error('reset email failed', e.message));
  }
  // Same answer whether or not the account exists.
  return { emailEnabled: configured('email') && !!appUrl() };
}));
publicRouter.post('/auth/reset', limit('reset', 10, 30), handle(async (req, res) => {
  const b = z.object({ token: z.string().length(64), password: creds.shape.password }).parse(req.body);
  const passwordHash = await bcrypt.hash(b.password, 12);
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(s.passwordResets).where(and(eq(s.passwordResets.tokenHash, sha256(b.token)), gt(s.passwordResets.expiresAt, new Date()))).returning();
    if (!row) throw new HttpError(400, 'BAD_TOKEN', 'This reset link has expired. Request a new one.');
    await tx.update(s.users).set({ passwordHash }).where(eq(s.users.id, row.userId));
    await tx.delete(s.sessions).where(eq(s.sessions.userId, row.userId));
    await tx.delete(s.passwordResets).where(eq(s.passwordResets.userId, row.userId));
  });
  res.clearCookie('sid');
  return { ok: true };
}));

// Everything under /account belongs to the signed-in person; every query is scoped by their id.
const account = Router();
account.use(requireRole('customer', 'staff', 'admin', 'kitchen'));
const uid = (res: { locals: Record<string, any> }) => res.locals.user.id as number;
account.patch('/', handle(async (req, res) => {
  const b = z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).default('') }).parse(req.body);
  await db.update(s.users).set(b).where(eq(s.users.id, uid(res)));
  return { ok: true };
}));
account.post('/password', limit('password', 10, 15), handle(async (req, res) => {
  const b = z.object({ current: z.string().max(100), next: creds.shape.password }).parse(req.body);
  const [u] = await db.select().from(s.users).where(eq(s.users.id, uid(res)));
  if (!(await bcrypt.compare(b.current, u.passwordHash))) throw new HttpError(400, 'BAD_PASSWORD', 'Current password is incorrect');
  await db.update(s.users).set({ passwordHash: await bcrypt.hash(b.next, 12) }).where(eq(s.users.id, u.id));
  await db.delete(s.sessions).where(eq(s.sessions.userId, u.id)); // sign out everywhere else
  await startSession(res, u.id);
  return { ok: true };
}));
const addressSchema = z.object({ label: z.string().trim().min(1).max(30), address: z.string().trim().min(5).max(300), area: z.string().min(1).max(80), isDefault: z.boolean().default(false) });
const own = (id: unknown, user: number) => and(eq(s.customerAddresses.id, Number(id) || 0), eq(s.customerAddresses.userId, user));
account.get('/addresses', handle((_req, res) => db.select().from(s.customerAddresses).where(eq(s.customerAddresses.userId, uid(res))).orderBy(desc(s.customerAddresses.isDefault), s.customerAddresses.id)));
account.post('/addresses', handle(async (req, res) => {
  const b = addressSchema.parse(req.body);
  const mine = await db.select().from(s.customerAddresses).where(eq(s.customerAddresses.userId, uid(res)));
  if (mine.length >= 20) throw new HttpError(409, 'LIMIT', 'Remove an address first');
  if (b.isDefault) await db.update(s.customerAddresses).set({ isDefault: false }).where(eq(s.customerAddresses.userId, uid(res)));
  await db.insert(s.customerAddresses).values({ ...b, isDefault: b.isDefault || !mine.length, userId: uid(res) });
  return { ok: true };
}));
account.post('/addresses/:id/default', handle(async (req, res) => {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(s.customerAddresses).where(own(req.params.id, uid(res)));
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Address not found');
    await tx.update(s.customerAddresses).set({ isDefault: false }).where(eq(s.customerAddresses.userId, uid(res)));
    await tx.update(s.customerAddresses).set({ isDefault: true }).where(eq(s.customerAddresses.id, row.id));
  });
  return { ok: true };
}));
account.delete('/addresses/:id', handle(async (req, res) => {
  await db.delete(s.customerAddresses).where(own(req.params.id, uid(res)));
  return { ok: true };
}));
account.get('/orders', handle(async (req, res) => {
  const page = Math.max(0, Math.floor(Number(req.query.page) || 0));
  const rows = await db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.userId, uid(res))).orderBy(desc(s.orders.id)).limit(10).offset(page * 10);
  return getOrders(rows.map((r) => r.id));
}));
const mineOrder = async (id: unknown, user: number) => {
  const [row] = await db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.id, Number(id) || 0), eq(s.orders.userId, user)));
  if (!row) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
  return (await getOrders([row.id]))[0];
};
account.get('/orders/:id', handle((req, res) => mineOrder(req.params.id, uid(res))));
account.post('/orders/:id/cancel', handle(async (req, res) => {
  const o = await mineOrder(req.params.id, uid(res));
  await setStatus(o.id, 'cancelled', uid(res), { reason: 'Cancelled by customer', customer: true });
  return mineOrder(o.id, uid(res));
}));
publicRouter.use('/account', account);
