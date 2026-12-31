import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as Record<string, any>[];
export const today = (tz: string, offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(Date.now() + offsetDays * 86_400_000));

/** Order value, money collected, money owed and refunds are reported separately. Days follow the restaurant's time zone. */
export async function report(tz: string, from: string, to: string, group: 'day' | 'week' | 'month' | 'year') {
  const local = sql`(o.created_at at time zone ${tz})`;
  const range = sql`${local}::date between ${from}::date and ${to}::date`;
  const live = sql`${range} and o.status <> 'cancelled'`;
  const paid = sql`o.payment_status in ('paid','refunded')`;
  const n = (expr: ReturnType<typeof sql>) => sql`coalesce(${expr},0)::float8`;
  const [totals] = await rows(sql`select
      count(*) filter (where o.status <> 'cancelled')::int as orders,
      count(*) filter (where o.status = 'cancelled')::int as cancelled,
      count(distinct right(regexp_replace(o.phone,'\\D','','g'),9))::int as customers,
      ${n(sql`sum(o.total) filter (where o.status <> 'cancelled')`)} as gross,
      ${n(sql`sum(o.total) filter (where ${paid})`)} as collected,
      ${n(sql`sum(o.total) filter (where o.status <> 'cancelled' and not ${paid})`)} as outstanding,
      ${n(sql`sum(o.discount) filter (where o.status <> 'cancelled')`)} as discounts,
      ${n(sql`sum(o.delivery_fee) filter (where o.status <> 'cancelled')`)} as delivery,
      ${n(sql`avg(o.total) filter (where o.status <> 'cancelled')`)} as average
    from orders o where ${range}`);
  const [money] = await rows(sql`select
      (select ${n(sql`sum(amount)`)} from refunds where (created_at at time zone ${tz})::date between ${from}::date and ${to}::date) as refunds,
      (select ${n(sql`sum(o.total - coalesce((select sum(amount) from refunds r where r.order_id = o.id),0))`)}
         from orders o where o.status = 'cancelled' and ${paid}) as "toRefund"`);
  const byPeriod = await rows(sql`select to_char(date_trunc(${group}, ${local}),'YYYY-MM-DD') as period, count(*)::int as orders,
      ${n(sql`sum(o.total)`)} as gross, ${n(sql`sum(o.total) filter (where ${paid})`)} as collected
    from orders o where ${live} group by 1 order by 1 desc`);
  const meals = await rows(sql`select i.product_name as name, sum(i.quantity)::int as qty, ${n(sql`sum(i.line_total)`)} as sales
    from order_items i join orders o on o.id = i.order_id where ${live} group by 1 order by 2 desc limit 20`);
  const categories = await rows(sql`select coalesce(c.name,'Removed meals') as name, sum(i.quantity)::int as qty, ${n(sql`sum(i.line_total)`)} as sales
    from order_items i join orders o on o.id = i.order_id left join products p on p.id = i.product_id left join categories c on c.id = p.category_id
    where ${live} group by 1 order by 3 desc`);
  const methods = await rows(sql`select o.payment_method as name, count(*)::int as qty, ${n(sql`sum(o.total)`)} as sales
    from orders o where ${live} group by 1 order by 3 desc`);
  return { totals: { ...totals, ...money } as Record<string, number>, byPeriod, meals, categories, methods };
}

/** Quote every cell and defuse values a spreadsheet would execute as formulas. */
export const csv = (table: unknown[][]) =>
  table.map((r) => r.map((v) => { const t = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`; }).join(',')).join('\r\n');
