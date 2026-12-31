import { and, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.js';
import { discountFor, orderTotal, priceLine } from '../../shared/pricing.js';
import type { LineConfig, Menu, PricedLine } from '../../shared/types.js';
import { HttpError } from '../lib/http.js';
import { sha256 } from '../lib/auth.js';
import { loadMenu } from './menu.js';
import { dispatch, queueOrderNotice } from './notify.js';

const int = z.number().int().positive();
export const lineSchema = z.object({
  productId: int, portionId: int, quantity: int.max(20),
  selections: z.array(z.object({ optionId: int, variantId: int.optional(), qty: int.max(20) })).max(60),
});
export const cartSchema = z.object({
  items: z.array(lineSchema).min(1).max(30),
  area: z.string().max(80).optional(), promoCode: z.string().trim().max(40).optional(),
  fulfilment: z.enum(['delivery', 'pickup']).default('delivery'), phone: z.string().max(20).optional(),
});
export const orderSchema = cartSchema.extend({
  area: z.string().max(80).default(''),
  customerName: z.string().trim().min(2).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number'),
  email: z.union([z.string().trim().email().max(120), z.literal('')]).default(''),
  address: z.string().trim().max(300).default(''),
  instructions: z.string().trim().max(500).default(''),
  paymentMethod: z.string().min(1).max(40),
  expectedTotal: z.number().int().nonnegative(),
}).superRefine((v, ctx) => {
  if (v.fulfilment !== 'delivery') return;
  if (!v.area) ctx.addIssue({ code: 'custom', path: ['area'], message: 'Choose a delivery area' });
  if (v.address.length < 5) ctx.addIssue({ code: 'custom', path: ['address'], message: 'Enter the delivery address' });
});
export type OrderInput = z.infer<typeof orderSchema>;

export interface Quote {
  lines: PricedLine[]; subtotal: number; discount: number; deliveryFee: number; total: number;
  etaMinutes: number | null; errors: string[]; promoError: string | null; promoId: number | null;
}

type Exec = Pick<typeof db, 'select'>;
// Compare the last nine digits so 07…, +2547… and 2547… are recognised as the same number.
const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-9);
async function hasOrdered(x: Exec, phone: string) {
  const rows = await x.select({ id: s.orders.id }).from(s.orders)
    .where(and(sql`right(regexp_replace(${s.orders.phone}, '\\D', '', 'g'), 9) = ${phoneKey(phone)}`, sql`${s.orders.status} <> 'cancelled'`)).limit(1);
  return rows.length > 0;
}
export async function quote(x: Exec, menu: Menu, items: LineConfig[], opts: { area?: string; code?: string; phone?: string; pickup?: boolean } = {}): Promise<Quote> {
  const { code, phone, pickup } = opts;
  const area = pickup ? undefined : opts.area;
  const errors: string[] = [];
  if (pickup && !menu.restaurant.pickupEnabled) errors.push('Collection is not available');
  const lines = items.map((item) => {
    const product = menu.products.find((p) => p.id === item.productId);
    if (!product) {
      const gone: PricedLine = { productId: item.productId, productName: 'Unavailable meal', portionName: '', basePrice: 0, extras: 0,
        unitPrice: 0, quantity: item.quantity, lineTotal: 0, choices: [], errors: ['This meal is no longer on the menu'] };
      return gone;
    }
    return priceLine(product, item);
  });
  lines.forEach((l) => errors.push(...l.errors.map((e) => `${l.productName}: ${e}`)));
  const subtotal = lines.reduce((n, l) => n + l.lineTotal, 0);

  const zone = menu.restaurant.areas.find((a) => a.area === area);
  if (area && !zone) errors.push('We do not deliver to that area');

  let discount = 0, promoId: number | null = null, promoError: string | null = null;
  if (code) {
    const [p] = await x.select().from(s.promotions).where(eq(s.promotions.code, code.toUpperCase()));
    if (!p || !p.active || (p.expiresAt && p.expiresAt < new Date()) || (p.usageLimit !== null && p.used >= p.usageLimit))
      promoError = 'That code is not valid';
    else if (subtotal < p.minSubtotal) promoError = 'Your order is below the minimum for this code';
    else if (p.firstOrderOnly && phone && await hasOrdered(x, phone)) promoError = 'That code is for first orders only';
    else { discount = discountFor(subtotal, p); promoId = p.id; }
  }
  const deliveryFee = zone?.fee ?? 0;
  const prep = Math.max(0, ...items.map((i) => menu.products.find((p) => p.id === i.productId)?.prepMinutes ?? 0));
  const etaMinutes = pickup ? prep || null : zone?.etaMinutes != null ? prep + zone.etaMinutes : null;
  return { lines, subtotal, discount, deliveryFee, total: orderTotal(subtotal, discount, deliveryFee), etaMinutes, errors, promoError, promoId };
}

export async function createOrder(input: OrderInput, key: string, userId: number | null) {
  const requestHash = sha256(JSON.stringify(input));
  return db.transaction(async (tx) => {
    // Serialises retries that share a key, so a double tap cannot create two orders.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
    const [prior] = await tx.select().from(s.orders).where(eq(s.orders.idempotencyKey, key));
    if (prior) {
      if (prior.requestHash !== requestHash) throw new HttpError(409, 'KEY_REUSED', 'This request key was used for a different order');
      return { id: prior.id, replayed: true };
    }
    const menu = await loadMenu(tx);
    if (!menu.restaurant.open) throw new HttpError(409, 'CLOSED', 'The kitchen is not taking orders right now');
    const pickup = input.fulfilment === 'pickup';
    // Serialise first-order checks for one phone number.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'phone:' + phoneKey(input.phone)}))`);
    if (!menu.restaurant.paymentMethods.includes(input.paymentMethod))
      throw new HttpError(400, 'PAYMENT_METHOD', 'That payment method is not available');
    const q = await quote(tx, menu, input.items, { area: input.area, code: input.promoCode, phone: input.phone, pickup });
    if (q.errors.length) throw new HttpError(422, 'INVALID_CART', q.errors[0], q.errors);
    if (q.promoError) throw new HttpError(422, 'PROMO', q.promoError);
    if (q.total !== input.expectedTotal)
      throw new HttpError(409, 'PRICE_CHANGED', 'Prices have changed. Please review your total.', { total: q.total });

    // Reserve stock. Sorted so concurrent orders lock rows in the same order.
    const need = new Map<string, number>();
    const add = (k: string, n: number) => need.set(k, (need.get(k) ?? 0) + n);
    q.lines.forEach((l) => {
      add(`p:${l.productId}`, l.quantity);
      l.choices.forEach((c) => add(`o:${c.optionId}`, c.qty * l.quantity));
    });
    const reserved: { productId: number | null; optionId: number | null; delta: number; balance: number }[] = [];
    for (const [k, n] of [...need].sort()) {
      const [type, id] = k.split(':');
      const col = type === 'p' ? s.inventory.productId : s.inventory.optionId;
      const [row] = await tx.select().from(s.inventory).where(eq(col, Number(id)));
      if (!row) continue; // untracked
      const [done] = await tx.update(s.inventory).set({ quantity: sql`${s.inventory.quantity} - ${n}` })
        .where(and(eq(s.inventory.id, row.id), gte(s.inventory.quantity, n))).returning();
      if (!done) throw new HttpError(409, 'OUT_OF_STOCK', 'Something in your bag just sold out');
      reserved.push({ productId: row.productId, optionId: row.optionId, delta: -n, balance: done.quantity });
    }
    if (q.promoId) {
      const done = await tx.update(s.promotions).set({ used: sql`${s.promotions.used} + 1` })
        .where(and(eq(s.promotions.id, q.promoId), or(isNull(s.promotions.usageLimit), lt(s.promotions.used, s.promotions.usageLimit))))
        .returning();
      if (!done.length) throw new HttpError(422, 'PROMO', 'That code has been fully used');
    }

    const [order] = await tx.insert(s.orders).values({
      number: `tmp-${key}`, userId, idempotencyKey: key, requestHash,
      customerName: input.customerName, phone: input.phone, email: input.email, fulfilment: input.fulfilment,
      address: pickup ? '' : input.address, area: pickup ? '' : input.area,
      instructions: input.instructions, paymentMethod: input.paymentMethod,
      subtotal: q.subtotal, deliveryFee: q.deliveryFee, discount: q.discount, total: q.total,
      promoCode: q.promoId ? input.promoCode!.toUpperCase() : null, currency: menu.restaurant.currency, etaMinutes: q.etaMinutes,
    }).returning();
    const day = new Date().toISOString().slice(2, 10).replaceAll('-', '');
    await tx.update(s.orders).set({ number: `PP-${day}-${String(order.id).padStart(4, '0')}` }).where(eq(s.orders.id, order.id));

    for (const l of q.lines) {
      const [item] = await tx.insert(s.orderItems).values({
        orderId: order.id, productId: l.productId, productName: l.productName, portionName: l.portionName,
        basePrice: l.basePrice, unitPrice: l.unitPrice, quantity: l.quantity, lineTotal: l.lineTotal,
      }).returning();
      if (l.choices.length)
        await tx.insert(s.orderItemCustomizations).values(l.choices.map((c) => ({ ...c, orderItemId: item.id })));
    }
    await tx.insert(s.orderStatusHistory).values({ orderId: order.id, status: 'received' });
    if (reserved.length) await tx.insert(s.stockMovements).values(reserved.map((r) => ({ ...r, reason: 'order' as const, orderId: order.id })));
    if (userId && !pickup) {
      const mine = await tx.select().from(s.customerAddresses).where(eq(s.customerAddresses.userId, userId));
      if (!mine.some((a) => a.address === input.address && a.area === input.area))
        await tx.insert(s.customerAddresses).values({ userId, address: input.address, area: input.area, isDefault: !mine.length });
    }
    await queueOrderNotice(tx, order.id, 'received');
    return { id: order.id, replayed: false };
  }).then(async (r) => { if (!r.replayed) await dispatch(); return r; });
}

export async function getOrders(ids: number[]) {
  if (!ids.length) return [];
  const orders = await db.select().from(s.orders).where(inArray(s.orders.id, ids));
  const items = await db.select().from(s.orderItems).where(inArray(s.orderItems.orderId, ids));
  const custom = items.length
    ? await db.select().from(s.orderItemCustomizations).where(inArray(s.orderItemCustomizations.orderItemId, items.map((i) => i.id)))
    : [];
  return orders.sort((a, b) => b.id - a.id).map(({ idempotencyKey: _k, requestHash: _h, userId: _u, ...o }) => ({
    ...o,
    items: items.filter((i) => i.orderId === o.id).map((i) => ({ ...i, choices: custom.filter((c) => c.orderItemId === i.id) })),
  }));
}

export const NEXT: Record<string, string[]> = {
  received: ['confirmed', 'preparing', 'cancelled'], confirmed: ['preparing', 'cancelled'], preparing: ['packed', 'cancelled'],
  packed: ['out_for_delivery', 'delivered', 'cancelled'], out_for_delivery: ['delivered', 'cancelled'], delivered: [], cancelled: [],
};
export const allowedNext = (status: string, fulfilment: string) =>
  NEXT[status].filter((n) => status !== 'packed' || (fulfilment === 'pickup' ? n !== 'out_for_delivery' : n !== 'delivered'));

export async function setStatus(orderId: number, status: string, actorId: number | null, opts: { reason?: string; customer?: boolean } = {}) {
  await db.transaction(async (tx) => {
    const [o] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for('update');
    if (!o) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    if (!allowedNext(o.status, o.fulfilment).includes(status)) throw new HttpError(409, 'BAD_TRANSITION', `Cannot move from ${o.status} to ${status}`);
    if (opts.customer && (o.status !== 'received' || o.paymentStatus === 'paid'))
      throw new HttpError(409, 'TOO_LATE', 'This order can no longer be cancelled online. Please call the restaurant.');
    const next = status as typeof o.status;
    if (next === 'cancelled' && !opts.reason?.trim()) throw new HttpError(400, 'REASON', 'Give a reason for cancelling');
    await tx.update(s.orders).set({ status: next, cancelReason: next === 'cancelled' ? opts.reason!.trim() : null }).where(eq(s.orders.id, orderId));
    await tx.insert(s.orderStatusHistory).values({ orderId, status: next, actorId });
    await queueOrderNotice(tx, orderId, next);
    if (next !== 'cancelled') return;
    // Return exactly what this order reserved. The status guard above makes a second cancel impossible.
    const moves = await tx.select().from(s.stockMovements).where(and(eq(s.stockMovements.orderId, orderId), eq(s.stockMovements.reason, 'order')));
    for (const m of moves) {
      const col = m.productId ? s.inventory.productId : s.inventory.optionId;
      const [row] = await tx.update(s.inventory).set({ quantity: sql`${s.inventory.quantity} - ${m.delta}` }).where(eq(col, (m.productId ?? m.optionId)!)).returning();
      if (row) await tx.insert(s.stockMovements).values({ productId: m.productId, optionId: m.optionId, delta: -m.delta, balance: row.quantity, reason: 'cancel', orderId, actorId });
    }
    if (o.promoCode) await tx.update(s.promotions).set({ used: sql`greatest(${s.promotions.used} - 1, 0)` }).where(eq(s.promotions.code, o.promoCode));
  });
  await dispatch();
}
