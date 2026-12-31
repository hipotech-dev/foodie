import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createHmac, randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://pp:pp@localhost:5432/platepack_test';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-secret';
process.env.APP_SECRET = 'test-app-secret';
process.env.UPLOAD_DIR = '/tmp/platepack-test-uploads';

let app: import('express').Express, pool: import('pg').Pool, menu: any, meal: any;
const H = { 'x-requested-with': 'platepack' };
const post = (url: string, body: object, extra: Record<string, string> = {}) => request(app).post(`/api/v1${url}`).set({ ...H, ...extra }).send(body);
const cart = (qty = 1) => {
  const q = meal.portions[0];
  const side = meal.groups.find((g: any) => g.kind === 'side').options[0];
  return { items: [{ productId: meal.id, portionId: q.id, quantity: qty, selections: [{ optionId: side.id, qty: 1 }] }], area: 'Central' };
};
const order = (total: number, extra = {}) => ({ ...cart(), customerName: 'Test Person', phone: '+254700000000', address: '1 Test Road', paymentMethod: 'mobile_money', expectedTotal: total, ...extra });

beforeAll(async () => {
  const db = await import('../../server/db/index');
  pool = db.pool;
  await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public');
  const { migrate } = await import('drizzle-orm/node-postgres/migrator');
  await migrate(db.db, { migrationsFolder: './drizzle' });
  await (await import('../../server/db/seed')).seed('test-password-123');
  app = (await import('../../server/app')).app;
  menu = (await request(app).get('/api/v1/menu')).body.data;
  meal = menu.products[0];
});
afterAll(() => pool.end());

describe('menu and cart', () => {
  it('returns menu and customisations', async () => {
    expect(menu.products).toHaveLength(4);
    const res = await request(app).get(`/api/v1/products/${meal.id}/customizations`);
    expect(res.body.data.groups.map((g: any) => g.kind)).toEqual(['side', 'drink', 'sauce']);
  });
  it('validates a cart with server prices', async () => {
    const res = await post('/cart/validate', cart(2));
    expect(res.body.data.errors).toEqual([]);
    expect(res.body.data.total).toBe(meal.portions[0].price * 2 + 15000);
  });
  it('blocks requests without the CSRF header', async () => {
    expect((await request(app).post('/api/v1/cart/validate').send(cart())).status).toBe(403);
  });
});

describe('orders and payments', () => {
  let placed: any, token: string;
  const key = randomUUID();
  const total = () => meal.portions[0].price + 15000;
  it('rejects a total that does not match server pricing', async () => {
    const res = await post('/orders', order(1), { 'idempotency-key': randomUUID() });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PRICE_CHANGED');
  });
  it('creates one order for concurrent retries, unpaid', async () => {
    const [a, b] = await Promise.all([0, 1].map(() => post('/orders', order(total()), { 'idempotency-key': key })));
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.data.order.id).toBe(b.body.data.order.id);
    placed = a.body.data.order; token = a.body.data.token;
    expect(placed.paymentStatus).toBe('unpaid');
    expect(placed.items[0].choices).toHaveLength(1);
    expect(Number((await pool.query('select count(*) from orders')).rows[0].count)).toBe(1);
  });
  it('hides orders without the access token', async () => {
    expect((await request(app).get(`/api/v1/orders/${placed.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/orders/${placed.id}`).set('x-order-token', token)).status).toBe(200);
  });
  it('initialises payment as pending, not paid', async () => {
    const res = await post('/payments/initialize', { orderId: placed.id }, { 'x-order-token': token, 'idempotency-key': randomUUID() });
    expect(res.body.data.status).toBe('pending');
  });
  it('verifies webhook signature and amount, and ignores repeats', async () => {
    const send = (amount: number, secret = 'test-secret', reference = 'TX-1') => {
      const raw = JSON.stringify({ reference, orderNumber: placed.number, amount, status: 'paid' });
      return request(app).post('/api/v1/payments/webhook').set('content-type', 'application/json')
        .set('x-signature', createHmac('sha256', secret).update(raw).digest('hex')).send(raw);
    };
    expect((await send(placed.total, 'wrong')).status).toBe(401);
    expect((await send(1)).status).toBe(422);
    expect((await send(placed.total)).body.data.duplicate).toBe(false);
    expect((await send(placed.total)).body.data.duplicate).toBe(true);
    const status = await request(app).get(`/api/v1/orders/${placed.id}/status`).set('x-order-token', token);
    expect(status.body.data.paymentStatus).toBe('paid');
  });
  it('never oversells tracked stock and keeps history after price edits', async () => {
    await pool.query('insert into inventory (product_id, quantity) values ($1, 1)', [meal.id]);
    const results = await Promise.all([0, 1].map(() => post('/orders', order(total()), { 'idempotency-key': randomUUID() })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    await pool.query('update portion_sizes set price = price + 5000');
    const old = await request(app).get(`/api/v1/orders/${placed.id}`).set('x-order-token', token);
    expect(old.body.data.total).toBe(placed.total);
  });
});

describe('admin', () => {
  it('requires a role, and edits reach the menu without overwriting other fields', async () => {
    expect((await request(app).get('/api/v1/admin/orders')).status).toBe(401);
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').set(H).send({ email: 'admin@example.com', password: 'test-password-123' }).expect(200);
    await agent.patch(`/api/v1/admin/products/${meal.id}`).set(H).send({ name: 'Renamed' }).expect(200);
    const fresh = (await request(app).get('/api/v1/menu')).body.data.products.find((p: any) => p.id === meal.id);
    expect([fresh.name, fresh.featured, fresh.description]).toEqual(['Renamed', meal.featured, meal.description]);
    await agent.post('/api/v1/admin/users').set(H).send({ name: 'Staff One', email: 's@example.com', password: 'staff-password-1', role: 'staff' }).expect(200);
    const staff = request.agent(app);
    await staff.post('/api/v1/auth/login').set(H).send({ email: 's@example.com', password: 'staff-password-1' }).expect(200);
    await staff.get('/api/v1/admin/orders').expect(200);
    await staff.get('/api/v1/admin/catalog').expect(403);
    await agent.get('/api/v1/admin/reports').expect(200);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const up = await agent.post('/api/v1/admin/upload').set(H).attach('image', png, 'a.png').expect(200);
    await request(app).get(up.body.data.url).expect(200);
  });
});

describe('shared rate limit store', () => {
  it('counts across instances and resets after the window', async () => {
    const { pgStore } = await import('../../server/lib/rateStore');
    const a = pgStore('t:'), b = pgStore('t:');
    for (const s of [a, b]) s.init!({ windowMs: 300 } as never);
    expect((await a.increment('ip')).totalHits).toBe(1);
    expect((await b.increment('ip')).totalHits).toBe(2);
    await new Promise((r) => setTimeout(r, 350));
    expect((await a.increment('ip')).totalHits).toBe(1);
  });
});

describe('integrity and accounts', () => {
  const login = async (email: string, password: string) => {
    const a = request.agent(app);
    await a.post('/api/v1/auth/login').set(H).send({ email, password }).expect(200);
    return a;
  };
  const place = async (extra: object = {}, agent: any = null) => {
    const q = await post('/cart/validate', cart());
    const body = order(q.body.data.total, extra);
    const req = (agent ?? request(app)).post('/api/v1/orders').set({ ...H, 'idempotency-key': randomUUID() }).send(body);
    return (await req.expect(201)).body.data;
  };
  const stock = async () => (await pool.query('select quantity from inventory where product_id=$1', [meal.id])).rows[0]?.quantity;
  let admin: any;
  beforeAll(async () => { admin = await login('admin@example.com', 'test-password-123'); await pool.query('delete from inventory'); });

  it('restores only what an order reserved, and only once', async () => {
    const untracked = await place();
    await pool.query('insert into inventory (product_id, quantity) values ($1, 5)', [meal.id]);
    const tracked = await place();
    expect(await stock()).toBe(4);
    const cancel = (id: number, reason?: string) => admin.patch(`/api/v1/admin/orders/${id}`).set(H).send({ status: 'cancelled', reason });
    await cancel(tracked.order.id).expect(400); // reason required
    await cancel(untracked.order.id, 'test').expect(200);
    expect(await stock()).toBe(4);
    await cancel(tracked.order.id, 'test').expect(200);
    await cancel(tracked.order.id, 'again').expect(409);
    expect(await stock()).toBe(5);
    await admin.post('/api/v1/admin/stock/adjust').set(H).send({ productId: meal.id, delta: -99, reason: 'waste' }).expect(400);
    const moves = (await admin.get('/api/v1/admin/stock/movements')).body.data;
    expect(moves.slice(0, 2).map((m: any) => m.reason)).toEqual(['cancel', 'order']);
  });

  it('records payments once, refunds within limits and reports them apart', async () => {
    const a = await place(), b = await place();
    const pay = (id: number, reference?: string) => admin.post(`/api/v1/admin/orders/${id}/payment`).set(H).send({ reference });
    await pay(a.order.id).expect(400);
    await pay(a.order.id, 'QAB123').expect(200);
    await pay(a.order.id, 'QAB999').expect(409);
    await pay(b.order.id, 'qab123').expect(409); // code reuse
    const refund = (amount: number, key = randomUUID()) => admin.post(`/api/v1/admin/orders/${a.order.id}/refunds`).set(H).send({ amount, reason: 'spilled', key });
    const key = randomUUID();
    await refund(1000, key).expect(200);
    await refund(1000, key).expect(200); // replay, not a second refund
    await refund(a.order.total).expect(400);
    const r = (await admin.get('/api/v1/admin/reports')).body.data.totals;
    expect(r.refunds).toBe(1000);
    expect(r.outstanding).toBeGreaterThanOrEqual(b.order.total);
    const csvRes = await admin.get('/api/v1/admin/reports/export.csv').expect(200);
    expect(csvRes.text).toContain('Order value');
  });

  it('lets a failed payment be retried', async () => {
    const o = await place();
    const init = () => post('/payments/initialize', { orderId: o.order.id }, { 'x-order-token': o.token, 'idempotency-key': 'stable-key-1234567890' }).expect(200);
    await init();
    const raw = JSON.stringify({ reference: 'FAIL-1', orderNumber: o.order.number, amount: o.order.total, status: 'failed' });
    await request(app).post('/api/v1/payments/webhook').set('content-type', 'application/json').set('x-signature', createHmac('sha256', 'test-secret').update(raw).digest('hex')).send(raw).expect(200);
    await init();
    const rows = (await pool.query('select status from payments where order_id=$1 order by id', [o.order.id])).rows.map((x) => x.status);
    expect(rows).toEqual(['failed', 'failed', 'pending']);
  });

  it('keeps customers to their own data and ends sessions properly', async () => {
    const reg = async (email: string) => { const a = request.agent(app); await a.post('/api/v1/auth/register').set(H).send({ name: 'Cust One', email, password: 'password-123' }).expect(201); return a; };
    const one = await reg('one@example.com'), two = await reg('two@example.com');
    const placed = await place({}, one);
    expect((await one.get('/api/v1/account/orders')).body.data).toHaveLength(1);
    expect((await one.get('/api/v1/account/addresses')).body.data[0].isDefault).toBe(true);
    await two.get(`/api/v1/account/orders/${placed.order.id}`).expect(404);
    await two.post(`/api/v1/account/orders/${placed.order.id}/cancel`).set(H).expect(404);
    await one.get('/api/v1/admin/orders').expect(403);
    const addr = (await one.get('/api/v1/account/addresses')).body.data[0];
    await two.delete(`/api/v1/account/addresses/${addr.id}`).set(H).expect(200);
    expect((await one.get('/api/v1/account/addresses')).body.data).toHaveLength(1);
    await one.post(`/api/v1/account/orders/${placed.order.id}/cancel`).set(H).expect(200);

    const other = await login('one@example.com', 'password-123');
    await one.post('/api/v1/account/password').set(H).send({ current: 'password-123', next: 'password-456' }).expect(200);
    expect((await other.get('/api/v1/account/orders')).status).toBe(401);

    process.env.APP_URL = 'https://example.test';
    const uid = (await admin.get('/api/v1/admin/users?q=one@')).body.data[0].id;
    const link = (await admin.post(`/api/v1/admin/users/${uid}/reset-link`).set(H)).body.data.link;
    const token = link.split('#')[1];
    await post('/auth/reset', { token, password: 'password-789' }).expect(200);
    await post('/auth/reset', { token, password: 'password-000' }).expect(400);
    await admin.patch(`/api/v1/admin/users/${uid}`).set(H).send({ active: false }).expect(200);
    await post('/auth/login', { email: 'one@example.com', password: 'password-789' }).expect(401);
    const me = (await admin.get('/api/v1/auth/me')).body.data.id;
    await admin.patch(`/api/v1/admin/users/${me}`).set(H).send({ role: 'staff' }).expect(409);
  });

  it('gives the kitchen no financial access', async () => {
    await admin.post('/api/v1/admin/users').set(H).send({ name: 'Cook', email: 'k@example.com', password: 'kitchen-pass-1', role: 'kitchen' }).expect(200);
    const k = await login('k@example.com', 'kitchen-pass-1');
    const queue = (await k.get('/api/v1/admin/kitchen').expect(200)).body.data;
    expect(JSON.stringify(queue)).not.toMatch(/total|phone|address|Price/);
    await k.get('/api/v1/admin/orders').expect(403);
    await k.get('/api/v1/admin/reports').expect(403);
    await k.patch(`/api/v1/admin/kitchen/${queue[0].id}`).set(H).send({ status: 'preparing' }).expect(200);
  });

  it('enforces opening hours, collection and first-order codes, and logs unsent messages honestly', async () => {
    const set = (body: object) => admin.patch('/api/v1/admin/settings').set(H).send(body).expect(200);
    await set({ hours: Array(7).fill(null) });
    expect((await post('/orders', order(1), { 'idempotency-key': randomUUID() })).body.error.code).toBe('CLOSED');
    await set({ hours: null, pickupEnabled: true });
    const quote = (await post('/cart/validate', { ...cart(), fulfilment: 'pickup', area: undefined })).body.data;
    expect(quote.deliveryFee).toBe(0);
    const p = await place({ fulfilment: 'pickup', area: '', address: '', expectedTotal: quote.total, phone: '0711 222 333' });
    expect(p.order.fulfilment).toBe('pickup');
    await pool.query("insert into promotions (code,type,value,first_order_only) values ('FIRST','percent',10,true)");
    const again = await post('/cart/validate', { ...cart(), promoCode: 'FIRST', phone: '+254711222333' });
    expect(again.body.data.promoError).toMatch(/first orders/);
    const notes = (await pool.query('select distinct status from notifications')).rows.map((x) => x.status);
    expect(notes).toEqual(['skipped']);
  });

  it('hides a sold meal instead of deleting it', async () => {
    expect((await admin.delete(`/api/v1/admin/products/${meal.id}`).set(H)).body.data.archived).toBe(true);
    expect((await request(app).get('/api/v1/menu')).body.data.products.some((x: any) => x.id === meal.id)).toBe(false);
  });
});

describe('opening hours', () => {
  it('handles overnight service in the restaurant time zone', async () => {
    const { isOpen } = await import('../../shared/hours');
    const h = Array(7).fill(null); h[5] = { open: '18:00', close: '02:00' }; // Friday
    const at = (iso: string) => isOpen(h, 'Africa/Nairobi', new Date(iso));
    expect([at('2027-01-01T16:00:00Z'), at('2027-01-01T22:30:00Z'), at('2027-01-01T23:30:00Z'), at('2027-01-01T12:00:00Z')]).toEqual([true, true, false, false]);
  });
});
