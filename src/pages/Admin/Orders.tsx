import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { money } from '../../utils/money';
import { Confirm } from '../../components/ui';
import { label } from '../OrderTracking/OrderTracking';

const NEXT: Record<string, string> = { received: 'preparing', preparing: 'packed', packed: 'out_for_delivery', out_for_delivery: 'delivered' };

export function Orders() {
  const [orders, setOrders] = useState<any[] | null>(null);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [cancel, setCancel] = useState<any>(null);
  const load = useCallback(() => { api<any[]>(`/admin/orders?page=${page}`).then((o) => { setOrders(o); setError(''); }).catch((e) => setError(e.message)); }, [page]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 20_000); return () => clearInterval(t); }, [load]);
  async function patch(id: number, body: object) {
    try { await api(`/admin/orders/${id}`, { method: 'PATCH', body }); load(); } catch (e) { setError((e as Error).message); }
    setCancel(null);
  }
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="card">{error}</p>}
      {orders?.length === 0 && <p className="card">No orders yet.</p>}
      {orders?.map((o) => (
        <article key={o.id} className="card space-y-2">
          <div className="flex justify-between"><h3>{o.number} · {label(o.status)}</h3><span className="font-medium">{money(o.total, o.currency)}</span></div>
          <p className="muted">{o.customerName} · {o.phone} · {o.address}, {o.area} · {new Date(o.createdAt).toLocaleString()}</p>
          {o.instructions && <p className="muted">Note: {o.instructions}</p>}
          {o.items.map((i: any) => <p key={i.id}>{i.quantity}× {i.productName}, {i.portionName}: <span className="muted">{i.choices.map((c: any) => `${c.qty}× ${c.name} ${c.variantName ?? ''}`).join(', ')}</span></p>)}
          <p>Payment: {label(o.paymentStatus)} ({label(o.paymentMethod)})</p>
          <div className="flex flex-wrap gap-2">
            {NEXT[o.status] && <button className="btn" onClick={() => patch(o.id, { status: NEXT[o.status] })}>Mark {label(NEXT[o.status]).toLowerCase()}</button>}
            {o.paymentStatus !== 'paid' && o.status !== 'cancelled' && <button className="btn-ghost" onClick={() => patch(o.id, { paymentStatus: 'paid' })}>Confirm payment received</button>}
            {NEXT[o.status] && <button className="btn-ghost" onClick={() => setCancel(o)}>Cancel order</button>}
          </div>
        </article>
      ))}
      <div className="flex gap-2"><button className="btn-ghost" disabled={!page} onClick={() => setPage(page - 1)}>Newer</button><button className="btn-ghost" disabled={(orders?.length ?? 0) < 25} onClick={() => setPage(page + 1)}>Older</button></div>
      <Confirm open={!!cancel} title={`Cancel order ${cancel?.number}?`} action="Cancel order" onClose={() => setCancel(null)} onConfirm={() => patch(cancel.id, { status: 'cancelled' })} />
    </div>
  );
}
