import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { money } from '../../utils/money';

export function Reports({ currency }: { currency: string }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/admin/reports?days=${days}`).then(setData).catch((e) => setError(e.message)); }, [days]);
  if (!data) return <p className="card">{error || 'Loading…'}</p>;
  return (
    <div className="space-y-3">
      <select className="field max-w-xs" aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select>
      <div className="grid grid-cols-3 gap-3">
        {[['Orders', data.totals.orders], ['Order value', money(data.totals.sales, currency)], ['Paid', money(data.totals.paid, currency)]].map(([k, v]) => <div key={k} className="card"><p className="muted">{k}</p><p className="text-xl font-medium">{v}</p></div>)}
      </div>
      <section className="card"><h3>Top meals</h3>{data.top.map((t: any) => <p key={t.name} className="flex justify-between"><span>{t.qty}× {t.name}</span><span>{money(t.sales, currency)}</span></p>)}</section>
      <section className="card"><h3>By day</h3>{data.byDay.map((t: any) => <p key={t.day} className="flex justify-between"><span>{t.day} ({t.orders})</span><span>{money(t.sales, currency)}</span></p>)}</section>
    </div>
  );
}
