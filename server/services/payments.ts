import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema as s } from '../db/index.ts';
import { HttpError } from '../lib/http.ts';

// Payment stays unpaid/pending until staff confirm it or a signed webhook reports success.
export async function initializePayment(orderId: number, key: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'pay:' + key}))`);
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for('update');
    if (!order) throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    const [prior] = await tx.select().from(s.payments).where(eq(s.payments.idempotencyKey, key));
    if (prior && prior.orderId !== orderId) throw new HttpError(409, 'KEY_REUSED', 'Request key already used');
    const [rest] = await tx.select().from(s.restaurants).limit(1);
    const instructions = order.paymentMethod === 'cash' ? 'Pay the rider on delivery.'
      : order.paymentMethod === 'mobile_money' ? `${rest.mobileMoneyInstructions} Use ${order.number} as the reference.`
      : 'Complete payment with your provider.';
    if (order.paymentStatus === 'paid') return { status: 'paid', instructions: 'This order is already paid.' };
    if (order.paymentMethod === 'cash') return { status: order.paymentStatus, instructions };
    if (!prior) {
      await tx.insert(s.payments).values({ orderId, method: order.paymentMethod, amount: order.total, idempotencyKey: key });
      await tx.update(s.orders).set({ paymentStatus: 'pending' }).where(eq(s.orders.id, orderId));
    }
    return { status: 'pending', instructions };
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
    if (order.paymentStatus !== 'paid') await tx.update(s.orders).set({ paymentStatus: event.status }).where(eq(s.orders.id, order.id));
    return { duplicate: false };
  });
}
