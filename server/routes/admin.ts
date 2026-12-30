import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import sharp from 'sharp';
import bcrypt from 'bcryptjs';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.js';
import { handle, HttpError } from '../lib/http.js';
import { requireRole } from '../lib/auth.js';
import { saveImage } from '../lib/storage.js';
import { getOrders, setStatus } from '../services/orders.js';

export const adminRouter = Router();
adminRouter.use(requireRole('admin', 'staff'));
const audit = (userId: number, action: string, detail: unknown) => db.insert(s.auditLog).values({ userId, action, detail });

// Staff and admins: orders.
adminRouter.get('/orders', handle(async (req) => {
  const page = Math.max(0, Number(req.query.page) || 0);
  const rows = await db.select({ id: s.orders.id }).from(s.orders).orderBy(desc(s.orders.id)).limit(25).offset(page * 25);
  return getOrders(rows.map((r) => r.id));
}));
adminRouter.patch('/orders/:id', handle(async (req, res) => {
  const b = z.object({ status: z.string().optional(), paymentStatus: z.literal('paid').optional() }).parse(req.body);
  const id = Number(req.params.id);
  if (b.status) await setStatus(id, b.status, res.locals.user.id);
  if (b.paymentStatus) {
    await db.update(s.orders).set({ paymentStatus: 'paid' }).where(eq(s.orders.id, id));
    await db.update(s.payments).set({ status: 'paid' }).where(eq(s.payments.orderId, id));
  }
  await audit(res.locals.user.id, 'order.update', { id, ...b });
  return (await getOrders([id]))[0];
}));

// Everything below is admin only.
adminRouter.use(requireRole('admin'));

const text = z.string().trim().min(1).max(200);
const money = z.number().int().min(0).max(100_000_000);
const count = z.number().int().min(0).max(100);
const ref = z.number().int().positive();
const image = z.string().regex(/^(\/uploads\/|https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/)[\w-]+\.webp$/i).nullable();
const resources = {
  categories: [s.categories, z.object({ name: text, sort: count.default(0), active: z.boolean().default(true) })],
  products: [s.products, z.object({ categoryId: ref, name: text, description: z.string().max(500).default(''), image: image.optional(),
    prepMinutes: count.nullable().optional(), featured: z.boolean().default(false), popular: z.boolean().default(false), active: z.boolean().default(true) })],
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
    expiresAt: z.coerce.date().nullable().optional() })],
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

adminRouter.put('/stock', handle(async (req, res) => {
  const b = z.object({ productId: ref.optional(), optionId: ref.optional(), quantity: z.number().int().min(0).nullable() })
    .refine((v) => !!v.productId !== !!v.optionId, 'Pick a product or an option').parse(req.body);
  const col = b.productId ? s.inventory.productId : s.inventory.optionId;
  const target = (b.productId ?? b.optionId)!;
  if (b.quantity === null) await db.delete(s.inventory).where(eq(col, target));
  else await db.insert(s.inventory).values({ productId: b.productId ?? null, optionId: b.optionId ?? null, quantity: b.quantity })
    .onConflictDoUpdate({ target: col, set: { quantity: b.quantity } });
  await audit(res.locals.user.id, 'stock.set', b);
  return { ok: true };
}));

adminRouter.patch('/settings', handle(async (req, res) => {
  const b = z.object({ name: text, tagline: z.string().max(200), currency: z.string().regex(/^[A-Z]{3}$/), heroImage: image,
    acceptingOrders: z.boolean(), paymentMethods: z.array(z.enum(['cash', 'mobile_money'])).min(1),
    mobileMoneyInstructions: z.string().max(300) }).partial().parse(req.body);
  await db.update(s.restaurants).set(b);
  await audit(res.locals.user.id, 'settings.update', b);
  return { ok: true };
}));

adminRouter.post('/users', handle(async (req, res) => {
  const b = z.object({ name: text, email: z.string().email().toLowerCase(), password: z.string().min(10).max(100), role: z.enum(['staff', 'admin']) }).parse(req.body);
  await db.insert(s.users).values({ name: b.name, email: b.email, role: b.role, passwordHash: await bcrypt.hash(b.password, 12) });
  await audit(res.locals.user.id, 'user.create', { email: b.email, role: b.role });
  return { ok: true };
}));

adminRouter.get('/reports', handle(async (req) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  const since = sql`created_at > now() - make_interval(days => ${days}) and status <> 'cancelled'`;
  const totals = await db.execute(sql`select count(*)::int as orders, coalesce(sum(total),0)::int as sales,
    coalesce(sum(total) filter (where payment_status='paid'),0)::int as paid from orders where ${since}`);
  const byDay = await db.execute(sql`select to_char(created_at,'YYYY-MM-DD') as day, count(*)::int as orders, sum(total)::int as sales
    from orders where ${since} group by 1 order by 1 desc`);
  const top = await db.execute(sql`select i.product_name as name, sum(i.quantity)::int as qty, sum(i.line_total)::int as sales
    from order_items i join orders o on o.id=i.order_id
    where o.created_at > now() - make_interval(days => ${days}) and o.status <> 'cancelled' group by 1 order by 2 desc limit 10`);
  return { totals: totals.rows[0], byDay: byDay.rows, top: top.rows };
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
  const id = Number(req.params.id);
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
  const { table } = resource(req.params.resource);
  const id = Number(req.params.id);
  await db.delete(table).where(eq(table.id, id));
  await audit(res.locals.user.id, `${req.params.resource}.delete`, { id });
  return { ok: true };
}));
