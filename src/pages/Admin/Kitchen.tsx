import { useState } from 'react';
import { api } from '../../services/api';
import { label } from '../OrderTracking/OrderTracking';
import { useLoad } from './common';

const ACTION: Record<string, [string, string]> = { received: ['confirmed', 'Accept'], confirmed: ['preparing', 'Start cooking'], preparing: ['packed', 'Ready'] };

export function Kitchen() {
  const { data, error, load } = useLoad<any[]>('/admin/kitchen', 8_000);
  const [problem, setProblem] = useState('');
  async function move(id: number, status: string) {
    try { await api(`/admin/kitchen/${id}`, { method: 'PATCH', body: { status } }); setProblem(''); }
    catch (e) { setProblem((e as Error).message); }
    load();
  }
  return (
    <div className="space-y-3">
      {(problem || error) && <p role="alert" className="card">{problem || error}</p>}
      {data?.length === 0 && <p className="card">Nothing to cook right now.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {data?.map((o) => (
          <article key={o.id} className="card space-y-2">
            <div className="flex justify-between gap-2"><h3 className="text-lg">{o.number}</h3><span className="muted">{label(o.status)} · {Math.max(0, Math.round((Date.now() - Date.parse(o.createdAt)) / 60_000))} min ago</span></div>
            <p className="muted">{o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}</p>
            {o.items.map((i: any) => (
              <div key={i.id}><p className="font-medium">{i.quantity}× {i.productName}, {i.portionName}</p>
                <p className="muted">{i.choices.map((c: any) => `${c.qty}× ${c.name} ${c.variantName ?? ''}`).join(', ')}</p></div>
            ))}
            {o.instructions && <p className="font-medium">Note: {o.instructions}</p>}
            <button className="btn w-full" onClick={() => move(o.id, ACTION[o.status][0])}>{ACTION[o.status][1]}</button>
          </article>
        ))}
      </div>
    </div>
  );
}
