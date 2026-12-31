// Replaceable message providers behind one outbox. "sent" means the provider accepted it, not that it was delivered.
import { and, eq, inArray, lt, or } from 'drizzle-orm';
import { db, schema as s } from '../db/index.js';

type Channel = 'sms' | 'email';
export const configured = (c: Channel) =>
  c === 'sms' ? !!(process.env.AT_API_KEY && process.env.AT_USERNAME) : !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

const international = (p: string) => {
  const d = p.replace(/[^\d+]/g, '');
  return d.startsWith('+') ? d : d.startsWith('0') ? `+254${d.slice(1)}` : `+${d}`;
};

export async function send(channel: Channel, to: string, subject: string, body: string, key: string) {
  const signal = AbortSignal.timeout(5000);
  if (channel === 'email') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal,
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text: body }),
    });
    if (!res.ok) throw new Error(`Email provider returned ${res.status}`);
    return;
  }
  const host = process.env.AT_USERNAME === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
  const res = await fetch(`https://${host}/version1/messaging`, {
    method: 'POST', signal,
    headers: { apiKey: process.env.AT_API_KEY!, accept: 'application/json' },
    body: new URLSearchParams({ username: process.env.AT_USERNAME!, to: international(to), message: body }),
  });
  const json = (await res.json().catch(() => null)) as { SMSMessageData?: { Recipients?: { status: string }[] } } | null;
  if (!res.ok || json?.SMSMessageData?.Recipients?.[0]?.status !== 'Success') throw new Error('SMS provider did not accept the message');
}

const TEXT: Record<string, string> = {
  received: 'We have your order', confirmed: 'Your order is confirmed', preparing: 'Your order is being prepared',
  packed: 'Your order is packed and ready', out_for_delivery: 'Your order is on the way', delivered: 'Your order is complete. Enjoy!',
  cancelled: 'Your order was cancelled', paid: 'We received your payment', payment_failed: 'Your payment did not go through. You can try again',
};
/** Only these events are worth the cost of a text message. */
const SMS_EVENTS = ['received', 'packed', 'out_for_delivery', 'cancelled', 'payment_failed'];

export async function queueOrderNotice(tx: Pick<typeof db, 'select' | 'insert'>, orderId: number, event: string) {
  const [o] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId));
  const [r] = await tx.select().from(s.restaurants).limit(1);
  const body = `${r.name}: ${TEXT[event]} (${o.number}).`;
  const targets: [Channel, string][] = [];
  if (SMS_EVENTS.includes(event)) targets.push(['sms', o.phone]);
  if (o.email) targets.push(['email', o.email]);
  if (targets.length) await tx.insert(s.notifications).values(targets.map(([channel, recipient]) => ({
    orderId, channel, recipient, subject: `${TEXT[event]} (${o.number})`, body, status: configured(channel) ? 'queued' as const : 'skipped' as const,
  })));
}

/** Claims each row before sending so two instances cannot send it twice. Never throws. */
export async function dispatch(onlyId?: number) {
  try {
    const due = await db.select().from(s.notifications).where(and(
      or(eq(s.notifications.status, 'queued'), and(eq(s.notifications.status, 'failed'), lt(s.notifications.attempts, 3))),
      onlyId ? eq(s.notifications.id, onlyId) : undefined)).limit(5);
    await Promise.all(due.map(async (n) => {
      const [mine] = await db.update(s.notifications).set({ status: 'sending', attempts: n.attempts + 1 })
        .where(and(eq(s.notifications.id, n.id), inArray(s.notifications.status, ['queued', 'failed']), eq(s.notifications.attempts, n.attempts))).returning();
      if (!mine) return;
      try {
        await send(n.channel, n.recipient, n.subject, n.body, `notice-${n.id}`);
        await db.update(s.notifications).set({ status: 'sent', error: null }).where(eq(s.notifications.id, n.id));
      } catch (e) {
        await db.update(s.notifications).set({ status: 'failed', error: (e as Error).message.slice(0, 200) }).where(eq(s.notifications.id, n.id));
      }
    }));
  } catch (e) { console.error('notification dispatch failed', (e as Error).message); }
}
