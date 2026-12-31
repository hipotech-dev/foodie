import { useState } from 'react';
import { money } from '../../utils/money';
import { label } from '../OrderTracking/OrderTracking';
import { dayIn, useLoad } from './common';

export function Overview({ currency, tz }: { currency: string; tz: string }) {
  const [days, setDays] = useState(1);
  const { data, error } = useLoad<any>(`/admin/overview?from=${dayIn(tz, 1 - days)}&to=${dayIn(tz)}`, 30_000);
  const picker = (
    <select className="field max-w-xs" aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>
      <option value={1}>Today</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option>
    </select>
  );
  if (!data) return <div className="space-y-3">{picker}<p className="card">{error || 'Loading…'}</p></div>;
  const t = data.totals, p = data.previous;
  const m = (v: number) => money(Math.round(v), currency);
  const cards: [string, string, string][] = [
    ['Orders', String(t.orders), String(p.orders)], ['Order value', m(t.gross), m(p.gross)], ['Collected', m(t.collected), m(p.collected)],
    ['Outstanding', m(t.outstanding), m(p.outstanding)], ['Average order', m(t.average), m(p.average)], ['Cancelled', String(t.cancelled), String(p.cancelled)],
  ];
  return (
    <div className="space-y-3">
      {picker}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cards.map(([k, v, before]) => <div key={k} className="card"><p className="muted">{k}</p><p className="text-xl font-medium">{v}</p><p className="muted">Before: {before}</p></div>)}
      </div>
      {t.toRefund > 0 && <p className="card">{m(t.toRefund)} was paid on cancelled orders and is not yet refunded.</p>}
      <section className="card"><h3>Open orders</h3>{data.open.length ? data.open.map((o: any) => <p key={o.status} className="flex justify-between"><span>{label(o.status)}</span><span>{o.n}</span></p>) : <p className="muted">None.</p>}</section>
      <section className="card"><h3>Best sellers</h3>{data.meals.length ? data.meals.map((x: any) => <p key={x.name} className="flex justify-between"><span>{x.qty}× {x.name}</span><span>{m(x.sales)}</span></p>) : <p className="muted">No sales in this period.</p>}</section>
      <section className="card"><h3>Low stock</h3>{data.low.length ? data.low.map((x: any) => <p key={x.name} className="flex justify-between"><span>{x.name}</span><span>{x.quantity} left</span></p>) : <p className="muted">Nothing is running low.</p>}</section>
      <section className="card"><h3>Recent staff activity</h3>{data.activity.map((a: any) => <p key={a.id} className="muted">{new Date(a.createdAt).toLocaleString()} · {a.by ?? 'Unknown'} · {a.action}</p>)}</section>
    </div>
  );
}
