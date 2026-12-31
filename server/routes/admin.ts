import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import sharp from 'sharp';
import bcrypt from 'bcryptjs';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.js';
import { handle, HttpError } from '../lib/http.js';
import { requireRole } from '../lib/auth.js';
import { saveImage } from '../lib/storage.js';
import { getOrders, setStatus } from '../services/orders.js';
import { confirmPayment, recordRefund } from '../services/payments.js';
import { configured, dispatch } from '../services/notify.js';
import { appUrl, resetLink } from '../services/accounts.js';
import { csv, report, today } from '../services/reports.js';

export const adminRouter = Router();
adminRouter.use(requireRole('admin', 'staff', 'kitchen'));
const audit = (userId: number, action: string, detail: unknown) => db.insert(s.auditLog).values({ userId, action, detail });
const idOf = (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'NOT_FOUND', 'Not found'); return n; };
const settingsRow = async () => (await db.select().from(s.restaurants).limit(1))[0];
const oneOrder = async (id: number) => {
  const [o] = await getOrders([id]);
  if (!o) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
  return o;
};

// Kitchen screen: what to cook, nothing about money or addresses.
adminRouter.get('/kitchen', handle(async () => {
  const rows = await db.select({ id: s.orders.id }).from(s.orders).where(inArray(s.orders.status, ['received', 'confirmed', 'preparing'])).orderBy(s.orders.id).limit(60);
  const list = (await getOrders(rows.map((r) => r.id))).reverse(); // oldest first
  return list.map((o) => ({ id: o.id, number: o.number, status: o.status, fulfilment: o.fulfilment, createdAt: o.createdAt, etaMinutes: o.etaMinutes, instructions: o.instructions,
    items: o.items.map((i) => ({ id: i.id, quantity: i.quantity, productName: i.productName, portionName: i.portionName,
      choices: i.choices.map((c) => ({ qty: c.qty, name: c.name, variantName: c.variantName })) })) }));
}));
adminRouter.patch('/kitchen/:id', handle(async (req, res) => {
  const { status } = z.object({ status: z.enum(['confirmed', 'preparing', 'packed']) }).parse(req.body);
  await setStatus(idOf(req.params.id), status, res.locals.user.id);
  return { ok: true };
}));

adminRouter.use(requireRole('admin', 'staff'));

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
adminRouter.get('/orders', handle(async (req) => {
  const q = z.object({ q: z.string().max(60).default(''), status: z.string().max(30).default(''), payment: z.string().max(30).default(''),
    from: z.union([day, z.literal('')]).default(''), to: z.union([day, z.literal('')]).default(''), page: z.coerce.number().int().min(0).default(0) }).parse(req.query);
  const tz = (await settingsRow()).timezone;
  const like = `%${q.q.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await db.select({ id: s.orders.id }).from(s.orders).where(and(
    q.q ? or(ilike(s.orders.number, like), ilike(s.orders.customerName, like), ilike(s.orders.phone, like)) : undefined,
    q.status ? sql`${s.orders.status}::text = ${q.status}` : undefined,
    q.payment === 'outstanding' ? sql`${s.orders.paymentStatus} not in ('paid','refunded') and ${s.orders.status} <> 'cancelled'`
      : q.payment ? sql`${s.orders.paymentStatus}::text = ${q.payment}` : undefined,
    q.from ? sql`(${s.orders.createdAt} at time zone ${tz})::date >= ${q.from}::date` : undefined,
    q.to ? sql`(${s.orders.createdAt} at time zone ${tz})::date <= ${q.to}::date` : undefined,
  )).orderBy(desc(s.orders.id)).limit(25).offset(q.page * 25);
  return getOrders(rows.map((r) => r.id));
}));
adminRouter.get('/orders/:id', handle(async (req) => {
  const id = idOf(req.params.id);
  const order = await oneOrder(id);
  const history = await db.select({ id: s.orderStatusHistory.id, status: s.orderStatusHistory.status, createdAt: s.orderStatusHistory.createdAt, by: s.users.name })
    .from(s.orderStatusHistory).leftJoin(s.users, eq(s.users.id, s.orderStatusHistory.actorId)).where(eq(s.orderStatusHistory.orderId, id)).orderBy(s.orderStatusHistory.id);
  return { order, history,
    payments: await db.select().from(s.payments).where(eq(s.payments.orderId, id)).orderBy(s.payments.id),
    refunds: await db.select().from(s.refunds).where(eq(s.refunds.orderId, id)).orderBy(s.refunds.id),
    notifications: await db.select().from(s.notifications).where(eq(s.notifications.orderId, id)).orderBy(s.notifications.id) };
}));
adminRouter.patch('/orders/:id', handle(async (req, res) => {
  const b = z.object({ status: z.string().optional(), reason: z.string().trim().max(200).optional(),
    riderName: z.string().trim().max(80).optional(), riderPhone: z.string().trim().max(20).optional() }).parse(req.body);
  const id = idOf(req.params.id);
  await oneOrder(id);
  if (b.riderName !== undefined || b.riderPhone !== undefined)
    await db.update(s.orders).set({ riderName: b.riderName, riderPhone: b.riderPhone }).where(eq(s.orders.id, id));
  if (b.status) await setStatus(id, b.status, res.locals.user.id, { reason: b.reason });
  await audit(res.locals.user.id, 'order.update', { id, ...b });
  return oneOrder(id);
}));
adminRouter.post('/orders/:id/payment', handle(async (req, res) => {
  const b = z.object({ reference: z.string().trim().max(60).optional() }).parse(req.body);
  await confirmPayment(idOf(req.params.id), b.reference, res.locals.user.id);
  return { ok: true };
}));
adminRouter.post('/notifications/:id/retry', handle(async (req) => {
  const id = idOf(req.params.id);
  const [n] = await db.select().from(s.notifications).where(eq(s.notifications.id, id));
  if (!n) throw new HttpError(404, 'NOT_FOUND', 'Message not found');
  if (n.status === 'sent') throw new HttpError(409, 'SENT', 'Already accepted by the provider');
  if (!configured(n.channel)) throw new HttpError(409, 'NOT_CONFIGURED', `No ${n.channel} provider is configured`);
  await db.update(s.notifications).set({ status: 'queued', attempts: 0 }).where(eq(s.notifications.id, id));
  await dispatch(id);
  return { ok: true };
}));

// Everything below is admin only.
adminRouter.use(requireRole('admin'));

adminRouter.post('/orders/:id/refunds', handle(async (req, res) => {
  const b = z.object({ amount: z.number().int().positive(), reason: z.string().trim().min(3).max(200), key: z.string().min(16).max(80) }).parse(req.body);
  await recordRefund(idOf(req.params.id), b.amount, b.reason, b.key, res.locals.user.id);
  return { ok: true };
}));

adminRouter.get('/overview', handle(async (req) => {
  const tz = (await settingsRow()).timezone;
  const q = z.object({ from: day.default(today(tz)), to: day.default(today(tz)) }).parse(req.query);
  const span = Math.max(1, Math.round((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000) + 1);
  const shift = (d: string) => new Date(Date.parse(d) - span * 86_400_000).toISOString().slice(0, 10);
  const [now, before] = [await report(tz, q.from, q.to, 'day'), await report(tz, shift(q.from), shift(q.to), 'day')];
  const open = await db.execute(sql`select status::text, count(*)::int as n from orders where status not in ('delivered','cancelled') group by 1`);
  const low = await db.execute(sql`select coalesce(p.name, o.name) as name, i.quantity, i.low_at as "lowAt" from inventory i
    left join products p on p.id = i.product_id left join customization_options o on o.id = i.option_id where i.quantity <= i.low_at order by i.quantity limit 30`);
  const activity = await db.select({ id: s.auditLog.id, action: s.auditLog.action, createdAt: s.auditLog.createdAt, by: s.users.name })
    .from(s.auditLog).leftJoin(s.users, eq(s.users.id, s.auditLog.userId)).orderBy(desc(s.auditLog.id)).limit(15);
  return { from: q.from, to: q.to, totals: now.totals, previous: before.totals, meals: now.meals.slice(0, 5), open: open.rows, low: low.rows, activity };
}));

const range = async (query: unknown) => {
  const tz = (await settingsRow()).timezone;
  const q = z.object({ from: day.default(today(tz, -29)), to: day.default(today(tz)), group: z.enum(['day', 'week', 'month', 'year']).default('day') }).parse(query);
  return { ...q, data: await report(tz, q.from, q.to, q.group) };
};
adminRouter.get('/reports', handle(async (req) => { const r = await range(req.query); return { from: r.from, to: r.to, ...r.data }; }));
adminRouter.get('/reports/export.csv', handle(async (req, res) => {
  const r = await range(req.query);
  const major = (v: number) => (v / 100).toFixed(2);
  res.type('text/csv').attachment(`sales-${r.from}-to-${r.to}.csv`).send(csv([
    ['Period', 'Orders', 'Order value', 'Collected'], ...r.data.byPeriod.map((p) => [p.period, p.orders, major(p.gross), major(p.collected)]),
    [], ['Meal', 'Quantity', 'Sales'], ...r.data.meals.map((m) => [m.name, m.qty, major(m.sales)]),
    [], ['Refunds', major(r.data.totals.refunds)], ['Outstanding', major(r.data.totals.outstanding)], ['Discounts', major(r.data.totals.discounts)],
  ]));
}));

// Team and customer accounts.
adminRouter.get('/users', handle(async (req) => {
  const term = String(req.query.q ?? '').slice(0, 60).replace(/[\\%_]/g, '\\$&');
  return db.select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role, active: s.users.active })
    .from(s.users).where(term ? or(ilike(s.users.email, `%${term}%`), ilike(s.users.name, `%${term}%`)) : sql`${s.users.role} <> 'customer'`).orderBy(s.users.id).limit(50);
}));
adminRouter.patch('/users/:id', handle(async (req, res) => {
  const b = z.object({ name: text.optional(), role: z.enum(['customer', 'staff', 'kitchen', 'admin']).optional(), active: z.boolean().optional() }).parse(req.body);
  const id = idOf(req.params.id);
  // Blocking self-changes also guarantees at least one active admin remains.
  if (id === res.locals.user.id && (b.role !== undefined || b.active !== undefined)) throw new HttpError(409, 'SELF', 'Another admin must change your own access');
  await db.update(s.users).set(b).where(eq(s.users.id, id));
  if (b.role !== undefined || b.active === false) await db.delete(s.sessions).where(eq(s.sessions.userId, id));
  await audit(res.locals.user.id, 'user.update', { id, ...b });
  return { ok: true };
}));
adminRouter.post('/users/:id/revoke', handle(async (req, res) => {
  const id = idOf(req.params.id);
  await db.delete(s.sessions).where(eq(s.sessions.userId, id));
  await audit(res.locals.user.id, 'user.revoke', { id });
  return { ok: true };
}));
adminRouter.post('/users/:id/reset-link', handle(async (req, res) => {
  const id = idOf(req.params.id);
  if (!appUrl()) throw new HttpError(409, 'NO_APP_URL', 'Set APP_URL to your site address first');
  const [u] = await db.select().from(s.users).where(eq(s.users.id, id));
  if (!u) throw new HttpError(404, 'NOT_FOUND', 'Account not found');
  await audit(res.locals.user.id, 'user.reset-link', { id });
  return { link: await resetLink(id) };
}));

adminRouter.get('/stock/movements', handle(async () => {
  const r = await db.execute(sql`select m.id, coalesce(p.name, o.name, 'Removed item') as name, m.delta, m.balance, m.reason, m.note, m.created_at as "createdAt", ord.number as "orderNumber", u.name as by
    from stock_movements m left join products p on p.id = m.product_id left join customization_options o on o.id = m.option_id
    left join orders ord on ord.id = m.order_id left join users u on u.id = m.actor_id order by m.id desc limit 100`);
  return r.rows;
}));

const text = z.string().trim().min(1).max(200);
const money = z.number().int().min(0).max(100_000_000);
const count = z.number().int().min(0).max(100);
const ref = z.number().int().positive();
const image = z.string().regex(/^(\/uploads\/|https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/)[\w-]+\.webp$/i).nullable();
const resources = {
  categories: [s.categories, z.object({ name: text, sort: count.default(0), active: z.boolean().default(true) })],
  products: [s.products, z.object({ categoryId: ref, name: text, description: z.string().max(500).default(''), image: image.optional(),
    prepMinutes: count.nullable().optional(), featured: z.boolean().default(false), popular: z.boolean().default(false), active: z.boolean().default(true),
    sort: count.default(0), dietary: z.string().trim().max(120).default(''), allergens: z.string().trim().max(200).default('') })],
  portions: [s.portionSizes, z.object({ productId: ref, name: text, description: z.string().max(200).default(''), serving: z.string().max(60).default(''),
    price: money, fill: z.number().int().min(20).max(100).default(60), sort: count.default(0), active: z.boolean().default(true) })],
  groups: [s.customizationGroups, z.object({ name: text, kind: z.enum(['side', 'drink', 'sauce']), sort: count.default(0) })],
  options: [s.customizationOptions, z.object({ groupId: ref, name: text, price: money.default(0), image: image.optional(),
    maxQty: count.min(1).default(1), active: z.boolean().default(true) })],
  variants: [s.productVariants, z.object({ optionId: ref, name: text, price: money, active: z.boolean().default(true) })],
  rules: [s.productCustomizationRules, z.object({ productId: ref, portionId: ref.nullable().default(null), groupId: ref,
    min: count.default(0), max: count.default(1), included: count.default(0) })],
  delivery: [s.deliveryFees, z.object({ area: text, fee: money, etaMinutes: count.nullable().optional(), active: z.boolean().default(true) })],
  promotions: [s.promotions, z.object({ code: text.transform((v) => v.toUpperCase()), type: z.enum(['percent', 'fixed']), value: money,
    minSubtotal: money.default(0), usageLimit: z.number().int().positive().nullable().optional(), active: z.boolean().default(true),
    expiresAt: z.coerce.date().nullable().optional(), firstOrderOnly: z.boolean().default(false), advertise: z.boolean().default(false) })],
} as const;

function resource(name: string) {
  const r = resources[name as keyof typeof resources];
  if (!r) throw new HttpError(404, 'NOT_FOUND', 'Unknown resource');
  return { table: r[0] as any, schema: r[1] as z.ZodObject<any> };
}
function checkRule(v: { min: number; max: number; included: number }) {
  if (v.min > v.max || v.included > v.max) throw new HttpError(400, 'INVALID_RULE', 'Minimum and included cannot exceed maximum');
}

adminRouter.get('/catalog', handle(async () => {
  const out: Record<string, unknown> = {};
  for (const [name, [table]] of Object.entries(resources)) out[name] = await db.select().from(table as any).orderBy((table as any).id);
  for (const k of ['products', 'options']) out[k] = (out[k] as { archived: boolean }[]).filter((r) => !r.archived);
  out.stock = await db.select().from(s.inventory);
  out.restaurant = (await db.select().from(s.restaurants).limit(1))[0];
  return out;
}));

adminRouter.post('/upload', multer({ limits: { fileSize: 4 * 1024 * 1024, files: 1 } }).single('image'), handle(async (req) => {
  if (!req.file) throw new HttpError(400, 'NO_FILE', 'Choose an image');
  const id = randomUUID();
  const sizes = [400, 1000];
  let files: Buffer[];
  try {
    files = await Promise.all(sizes.map((w) => sharp(req.file!.buffer).rotate().resize(w, w, { fit: 'cover' }).webp({ quality: 82 }).toBuffer()));
  } catch { throw new HttpError(400, 'BAD_IMAGE', 'That file is not a readable image'); }
  const urls = await Promise.all(sizes.map((w, i) => saveImage(`${id}-${w}.webp`, files[i])));
  return { url: urls[1] };
}));

const stockTarget = { productId: ref.optional(), optionId: ref.optional() };
const oneTarget = (v: { productId?: number; optionId?: number }) => !!v.productId !== !!v.optionId;
/** Set a counted quantity, or add and remove stock with a reason. Every change leaves a movement row. */
async function changeStock(b: { productId?: number; optionId?: number; quantity?: number | null; delta?: number; lowAt?: number; reason: 'count' | 'restock' | 'adjust' | 'waste'; note: string }, actorId: number) {
  const col = b.productId ? s.inventory.productId : s.inventory.optionId;
  const target = (b.productId ?? b.optionId)!;
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(s.inventory).where(eq(col, target)).for('update');
    if (b.quantity === null) { await tx.delete(s.inventory).where(eq(col, target)); return; }
    if (b.delta !== undefined && !row) throw new HttpError(409, 'UNTRACKED', 'Set a counted quantity first');
    const next = b.delta !== undefined ? row!.quantity + b.delta : b.quantity ?? row?.quantity;
    if (next === undefined || next < 0) throw new HttpError(400, 'STOCK', 'Stock cannot go below zero');
    const lowAt = b.lowAt ?? row?.lowAt ?? 5;
    if (row) await tx.update(s.inventory).set({ quantity: next, lowAt }).where(eq(s.inventory.id, row.id));
    else await tx.insert(s.inventory).values({ productId: b.productId ?? null, optionId: b.optionId ?? null, quantity: next, lowAt });
    const delta = next - (row?.quantity ?? 0);
    if (delta) await tx.insert(s.stockMovements).values({ productId: b.productId ?? null, optionId: b.optionId ?? null, delta, balance: next, reason: b.reason, note: b.note, actorId });
  });
}
adminRouter.put('/stock', handle(async (req, res) => {
  const b = z.object({ ...stockTarget, quantity: z.number().int().min(0).nullable(), lowAt: count.optional() }).refine(oneTarget, 'Pick a product or an option').parse(req.body);
  await changeStock({ ...b, reason: 'count', note: '' }, res.locals.user.id);
  await audit(res.locals.user.id, 'stock.set', b);
  return { ok: true };
}));
adminRouter.post('/stock/adjust', handle(async (req, res) => {
  const b = z.object({ ...stockTarget, delta: z.number().int().min(-10000).max(10000), reason: z.enum(['restock', 'adjust', 'waste']), note: z.string().trim().max(200).default('') })
    .refine(oneTarget, 'Pick a product or an option').parse(req.body);
  await changeStock(b, res.locals.user.id);
  await audit(res.locals.user.id, 'stock.adjust', b);
  return { ok: true };
}));

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
adminRouter.patch('/settings', handle(async (req, res) => {
  const b = z.object({ name: text, tagline: z.string().max(200), currency: z.string().regex(/^[A-Z]{3}$/), heroImage: image, logo: image,
    acceptingOrders: z.boolean(), pickupEnabled: z.boolean(), phone: z.string().max(30), email: z.string().max(120), address: z.string().max(300),
    timezone: z.string().max(60).refine((tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }, 'Unknown time zone'),
    hours: z.array(z.object({ open: clock, close: clock }).nullable()).length(7).nullable(),
    paymentMethods: z.array(z.enum(['cash', 'mobile_money'])).min(1), mobileMoneyInstructions: z.string().max(300) }).partial().parse(req.body);
  await db.update(s.restaurants).set(b);
  await audit(res.locals.user.id, 'settings.update', b);
  return { ok: true };
}));

adminRouter.post('/users', handle(async (req, res) => {
  const b = z.object({ name: text, email: z.string().email().toLowerCase(), password: z.string().min(10).max(100), role: z.enum(['staff', 'kitchen', 'admin']) }).parse(req.body);
  await db.insert(s.users).values({ name: b.name, email: b.email, role: b.role, passwordHash: await bcrypt.hash(b.password, 12) });
  await audit(res.locals.user.id, 'user.create', { email: b.email, role: b.role });
  return { ok: true };
}));

// Generic CRUD last so named routes above win.
adminRouter.post('/:resource', handle(async (req, res) => {
  const { table, schema } = resource(req.params.resource);
  const v = schema.parse(req.body);
  if (req.params.resource === 'rules') checkRule(v as never);
  const [row] = await db.insert(table).values(v).returning() as any[];
  await audit(res.locals.user.id, `${req.params.resource}.create`, row);
  res.status(201);
  return row;
}));
adminRouter.patch('/:resource/:id', handle(async (req, res) => {
  const { table, schema } = resource(req.params.resource);
  // Only apply keys that were actually sent, so schema defaults never overwrite stored values.
  const parsed = schema.partial().parse(req.body) as Record<string, unknown>;
  const v = Object.fromEntries(Object.keys(req.body).filter((k) => k in parsed).map((k) => [k, parsed[k]]));
  if (!Object.keys(v).length) throw new HttpError(400, 'EMPTY', 'Nothing to change');
  const id = idOf(req.params.id);
  if (req.params.resource === 'rules') {
    const [cur] = await db.select().from(s.productCustomizationRules).where(eq(s.productCustomizationRules.id, id));
    if (cur) checkRule({ ...cur, ...v } as never);
  }
  const [row] = await db.update(table).set(v).where(eq(table.id, id)).returning() as any[];
  if (!row) throw new HttpError(404, 'NOT_FOUND', 'Not found');
  await audit(res.locals.user.id, `${req.params.resource}.update`, { id, ...v });
  return row;
}));
adminRouter.delete('/:resource/:id', handle(async (req, res) => {
  const { table } = resource(req.params.resource as string);
  const id = idOf(req.params.id);
  // Keep anything that appears on a past order: hide it rather than delete it.
  const used = req.params.resource === 'products' ? await db.select({ id: s.orderItems.id }).from(s.orderItems).where(eq(s.orderItems.productId, id)).limit(1)
    : req.params.resource === 'options' ? await db.select({ id: s.orderItemCustomizations.id }).from(s.orderItemCustomizations).where(eq(s.orderItemCustomizations.optionId, id)).limit(1) : [];
  if (used.length) {
    await db.update(table).set({ active: false, archived: true }).where(eq(table.id, id));
    await audit(res.locals.user.id, `${req.params.resource}.archive`, { id });
    return { ok: true, archived: true };
  }
  await db.delete(table).where(eq(table.id, id));
  await audit(res.locals.user.id, `${req.params.resource}.delete`, { id });
  return { ok: true };
}));
