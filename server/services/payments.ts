import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.js';
import { HttpError } from '../lib/http.js';
import { dispatch, queueOrderNotice } from './notify.js';

// Payment stays unpaid/pending until staff confirm it or a signed webhook reports success.
export async function initializePayment(orderId: number, key: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'pay:' + key}))`);
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for('update');
    if (!order) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    const [prior] = await tx.select().from(s.payments).where(eq(s.payments.idempotencyKey, key));
    if (prior && prior.orderId !== orderId) throw new HttpError(409, 'KEY_REUSED', 'Request key already used');
    const [rest] = await tx.select().from(s.restaurants).limit(1);
    const instructions = order.paymentMethod === 'cash' ? (order.fulfilment === 'pickup' ? 'Pay when you collect.' : 'Pay the rider on delivery.')
      : order.paymentMethod === 'mobile_money' ? `${rest.mobileMoneyInstructions} Use ${order.number} as the reference.`
      : 'Complete payment with your provider.';
    if (order.status === 'cancelled') throw new HttpError(409, 'CANCELLED', 'This order was cancelled. Do not pay for it.');
    if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') return { status: order.paymentStatus, instructions: 'This order is already paid.' };
    if (order.paymentMethod === 'cash') return { status: order.paymentStatus, instructions };
    // One open attempt at a time; a failed attempt may be retried.
    const open = await tx.select().from(s.payments).where(and(eq(s.payments.orderId, orderId), eq(s.payments.status, 'pending')));
    if (!open.length) {
      const attempts = await tx.select().from(s.payments).where(eq(s.payments.orderId, orderId));
      await tx.insert(s.payments).values({ orderId, method: order.paymentMethod, amount: order.total, idempotencyKey: attempts.length ? `${key}:${attempts.length}` : key });
      await tx.update(s.orders).set({ paymentStatus: 'pending' }).where(eq(s.orders.id, orderId));
    }
    return { status: 'pending', instructions };
  });
}

/** Staff confirm money they have actually received. A mobile money code can only ever be used once. */
export async function confirmPayment(orderId: number, reference: string | undefined, actorId: number) {
  await db.transaction(async (tx) => {
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for('update');
    if (!order) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    if (order.status === 'cancelled') throw new HttpError(409, 'CANCELLED', 'This order is cancelled');
    if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') throw new HttpError(409, 'ALREADY_PAID', 'Already recorded as paid');
    const ref = reference?.trim().toUpperCase() || null;
    if (order.paymentMethod !== 'cash' && !ref) throw new HttpError(400, 'REFERENCE', 'Enter the transaction code from your payment message');
    if (ref) {
      const [used] = await tx.select().from(s.payments).where(eq(s.payments.providerRef, ref));
      if (used) throw new HttpError(409, 'REFERENCE_USED', 'That transaction code is already recorded');
    }
    const [open] = await tx.select().from(s.payments).where(and(eq(s.payments.orderId, orderId), eq(s.payments.status, 'pending'))).limit(1);
    if (open) await tx.update(s.payments).set({ status: 'paid', providerRef: ref }).where(eq(s.payments.id, open.id));
    else await tx.insert(s.payments).values({ orderId, method: order.paymentMethod, amount: order.total, status: 'paid', providerRef: ref, idempotencyKey: `manual:${orderId}` });
    await tx.update(s.orders).set({ paymentStatus: 'paid' }).where(eq(s.orders.id, orderId));
    await tx.insert(s.auditLog).values({ userId: actorId, action: 'payment.confirm', detail: { orderId, reference: ref } });
    await queueOrderNotice(tx, orderId, 'paid');
  });
  await dispatch();
}

export async function recordRefund(orderId: number, amount: number, reason: string, requestKey: string, actorId: number) {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for('update');
    if (!order) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    const rows = await tx.select().from(s.refunds).where(eq(s.refunds.orderId, orderId));
    if (rows.some((r) => r.requestKey === requestKey)) return;
    if (order.paymentStatus !== 'paid') throw new HttpError(409, 'NOT_PAID', 'Only paid orders can be refunded');
    const done = rows.reduce((n, r) => n + r.amount, 0);
    if (amount > order.total - done) throw new HttpError(400, 'TOO_MUCH', 'Refund is more than what remains');
    await tx.insert(s.refunds).values({ orderId, amount, reason, requestKey, actorId });
    if (done + amount === order.total) await tx.update(s.orders).set({ paymentStatus: 'refunded' }).where(eq(s.orders.id, orderId));
    await tx.insert(s.auditLog).values({ userId: actorId, action: 'payment.refund', detail: { orderId, amount, reason } });
  });
}

export const webhookSchema = z.object({
  reference: z.string().min(3).max(120), orderNumber: z.string(), amount: z.number().int(),
  status: z.enum(['paid', 'failed']),
});

export async function applyWebhook(event: z.infer<typeof webhookSchema>) {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.number, event.orderNumber)).for('update');
    if (!order) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    const [seen] = await tx.select().from(s.payments).where(eq(s.payments.providerRef, event.reference));
    if (seen) return { duplicate: true };
    if (event.status === 'paid' && event.amount !== order.total)
      throw new HttpError(422, 'AMOUNT_MISMATCH', 'Amount does not match the order');
    await tx.insert(s.payments).values({
      orderId: order.id, method: order.paymentMethod, amount: event.amount, status: event.status,
      idempotencyKey: `hook:${event.reference}`, providerRef: event.reference,
    });
    if (order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded') {
      await tx.update(s.orders).set({ paymentStatus: event.status }).where(eq(s.orders.id, order.id));
      // Close the open attempt this result belongs to.
      await tx.update(s.payments).set({ status: event.status }).where(and(eq(s.payments.orderId, order.id), eq(s.payments.status, 'pending')));
      await queueOrderNotice(tx, order.id, event.status === 'paid' ? 'paid' : 'payment_failed');
    }
    return { duplicate: false };
  }).then(async (r) => { await dispatch(); return r; });
}
