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
