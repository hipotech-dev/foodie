import { and, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.js';
import { discountFor, orderTotal, priceLine } from '../../shared/pricing.js';
import type { LineConfig, Menu, PricedLine } from '../../shared/types.js';
import { HttpError } from '../lib/http.js';
import { sha256 } from '../lib/auth.js';
import { loadMenu } from './menu.js';

const int = z.number().int().positive();
export const lineSchema = z.object({
  productId: int, portionId: int, quantity: int.max(20),
  selections: z.array(z.object({ optionId: int, variantId: int.optional(), qty: int.max(20) })).max(60),
});
export const cartSchema = z.object({
  items: z.array(lineSchema).min(1).max(30),
  area: z.string().max(80).optional(), promoCode: z.string().trim().max(40).optional(),
});
export const orderSchema = cartSchema.extend({
  area: z.string().min(1).max(80),
  customerName: z.string().trim().min(2).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number'),
  address: z.string().trim().min(5).max(300),
  instructions: z.string().trim().max(500).default(''),
  paymentMethod: z.string().min(1).max(40),
  expectedTotal: z.number().int().nonnegative(),
});
export type OrderInput = z.infer<typeof orderSchema>;

export interface Quote {
  lines: PricedLine[]; subtotal: number; discount: number; deliveryFee: number; total: number;
  etaMinutes: number | null; errors: string[]; promoError: string | null; promoId: number | null;
}

type Exec = Pick<typeof db, 'select'>;
export async function quote(x: Exec, menu: Menu, items: LineConfig[], area?: string, code?: string): Promise<Quote> {
  const errors: string[] = [];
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
    else { discount = discountFor(subtotal, p); promoId = p.id; }
  }
  const deliveryFee = zone?.fee ?? 0;
  const prep = Math.max(0, ...items.map((i) => menu.products.find((p) => p.id === i.productId)?.prepMinutes ?? 0));
  const etaMinutes = zone?.etaMinutes != null ? prep + zone.etaMinutes : null;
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
    if (!menu.restaurant.acceptingOrders) throw new HttpError(409, 'CLOSED', 'The kitchen is not taking orders right now');
    if (!menu.restaurant.paymentMethods.includes(input.paymentMethod))
      throw new HttpError(400, 'PAYMENT_METHOD', 'That payment method is not available');
    const q = await quote(tx, menu, input.items, input.area, input.promoCode);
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
    for (const [k, n] of [...need].sort()) {
      const [type, id] = k.split(':');
      const col = type === 'p' ? s.inventory.productId : s.inventory.optionId;
      const [row] = await tx.select().from(s.inventory).where(eq(col, Number(id)));
      if (!row) continue; // untracked
      const done = await tx.update(s.inventory).set({ quantity: sql`${s.inventory.quantity} - ${n}` })
        .where(and(eq(s.inventory.id, row.id), gte(s.inventory.quantity, n))).returning();
      if (!done.length) throw new HttpError(409, 'OUT_OF_STOCK', 'Something in your bag just sold out');
    }
    if (q.promoId) {
      const done = await tx.update(s.promotions).set({ used: sql`${s.promotions.used} + 1` })
        .where(and(eq(s.promotions.id, q.promoId), or(isNull(s.promotions.usageLimit), lt(s.promotions.used, s.promotions.usageLimit))))
        .returning();
      if (!done.length) throw new HttpError(422, 'PROMO', 'That code has been fully used');
    }

    const [order] = await tx.insert(s.orders).values({
      number: `tmp-${key}`, userId, idempotencyKey: key, requestHash,
      customerName: input.customerName, phone: input.phone, address: input.address, area: input.area,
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
    if (userId) await tx.insert(s.customerAddresses).values({ userId, address: input.address, area: input.area });
    return { id: order.id, replayed: false };
  });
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
  received: ['preparing', 'cancelled'], preparing: ['packed', 'cancelled'], packed: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'], delivered: [], cancelled: [],
};

export async function setStatus(orderId: number, status: string, actorId: number) {
  await db.transaction(async (tx) => {
    const [o] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for('update');
    if (!o) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    if (!NEXT[o.status].includes(status)) throw new HttpError(409, 'BAD_TRANSITION', `Cannot move from ${o.status} to ${status}`);
    const next = status as typeof o.status;
    await tx.update(s.orders).set({ status: next }).where(eq(s.orders.id, orderId));
    await tx.insert(s.orderStatusHistory).values({ orderId, status: next, actorId });
    if (next !== 'cancelled') return;
    const items = await tx.select().from(s.orderItems).where(eq(s.orderItems.orderId, orderId));
    for (const i of items) {
      await tx.update(s.inventory).set({ quantity: sql`${s.inventory.quantity} + ${i.quantity}` }).where(eq(s.inventory.productId, i.productId));
      const cs = await tx.select().from(s.orderItemCustomizations).where(eq(s.orderItemCustomizations.orderItemId, i.id));
      for (const c of cs)
        await tx.update(s.inventory).set({ quantity: sql`${s.inventory.quantity} + ${c.qty * i.quantity}` }).where(eq(s.inventory.optionId, c.optionId));
    }
  });
}
