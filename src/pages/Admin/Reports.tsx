import { useState } from 'react';
import { money } from '../../utils/money';
import { label } from '../OrderTracking/OrderTracking';
import { dayIn, useLoad } from './common';

export function Reports({ currency, tz }: { currency: string; tz: string }) {
  const [from, setFrom] = useState(() => dayIn(tz, -29));
  const [to, setTo] = useState(() => dayIn(tz));
  const [group, setGroup] = useState('day');
  const query = `from=${from}&to=${to}&group=${group}`;
  const { data, error } = useLoad<any>(`/admin/reports?${query}`);
  const m = (v: number) => money(Math.round(v), currency);
  const t = data?.totals;
  const table = (title: string, rows: [string, string][]) => (
    <section className="card"><h3>{title}</h3>{rows.length ? rows.map(([k, v]) => <p key={k} className="flex justify-between gap-2"><span>{k}</span><span>{v}</span></p>) : <p className="muted">Nothing in this period.</p>}</section>
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3 print:hidden">
        <label className="text-sm">From<input type="date" className="field" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="text-sm">To<input type="date" className="field" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <label className="text-sm">Group by<select className="field" value={group} onChange={(e) => setGroup(e.target.value)}>{['day', 'week', 'month', 'year'].map((g) => <option key={g}>{g}</option>)}</select></label>
      </div>
      <div className="flex gap-2 print:hidden">
        <a className="btn-ghost" href={`/api/v1/admin/reports/export.csv?${query}`} download>Download CSV</a>
        <button className="btn-ghost" onClick={() => window.print()}>Print</button>
      </div>
      {error && <p role="alert" className="card">{error}</p>}
      {t && <>
        <p className="muted">{from} to {to}, {tz} time</p>
        {table('Money', [['Orders', String(t.orders)], ['Order value (gross)', m(t.gross)], ['Collected', m(t.collected)], ['Outstanding', m(t.outstanding)], ['Refunds', m(t.refunds)],
          ['Still to refund', m(t.toRefund)], ['Discounts', m(t.discounts)], ['Delivery fees', m(t.delivery)], ['Average order', m(t.average)], ['Customers', String(t.customers)], ['Cancelled orders', String(t.cancelled)]])}
        {table('By period (orders · value · collected)', data.byPeriod.map((p: any) => [p.period, `${p.orders} · ${m(p.gross)} · ${m(p.collected)}`]))}
        {table('Meals', data.meals.map((x: any) => [`${x.qty}× ${x.name}`, m(x.sales)]))}
        {table('Categories', data.categories.map((x: any) => [`${x.qty}× ${x.name}`, m(x.sales)]))}
        {table('Payment methods', data.methods.map((x: any) => [`${label(x.name)} (${x.qty})`, m(x.sales)]))}
      </>}
    </div>
  );
}
