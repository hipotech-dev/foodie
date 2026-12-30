import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useCart } from '../../store/cart';
import { Empty, ErrorState, Header, Loading } from '../../components/ui';
import { money, uid } from '../../utils/money';
import type { getOrders } from '../../../server/services/orders';

type Order = Awaited<ReturnType<typeof getOrders>>[number];
const STEPS = ['received', 'preparing', 'packed', 'out_for_delivery', 'delivered'];
export const label = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

export default function OrderTracking() {
  const id = Number(useParams().id);
  const token = useCart((s) => s.orders.find((o) => o.id === id)?.token);
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState('');
  const [instructions, setInstructions] = useState('');
  const load = useCallback(() => {
    if (!token) return;
    api<Order>(`/orders/${id}`, { headers: { 'x-order-token': token } }).then((o) => { setOrder(o); setError(''); }).catch((e) => setError(e.message));
  }, [id, token]);
  useEffect(load, [load]);
  const finished = order && ['delivered', 'cancelled'].includes(order.status);
  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => { if (!document.hidden) load(); }, 15_000);
    return () => clearInterval(t);
  }, [finished, load]);

  async function howToPay() {
    try {
      // Stable key per order so repeat taps do not create duplicate payment records.
      const k = `pay-key-${id}`;
      let key = localStorage.getItem(k);
      if (!key) localStorage.setItem(k, (key = uid()));
      const r = await api<{ instructions: string }>('/payments/initialize', { method: 'POST', body: { orderId: id }, headers: { 'x-order-token': token!, 'idempotency-key': key } });
      setInstructions(r.instructions); load();
    } catch (e) { setInstructions((e as Error).message); }
  }

  if (!token) return <Empty title="Order not found on this device"><Link to="/" className="btn">Home</Link></Empty>;
  if (!order) return error ? <ErrorState message={error} retry={load} /> : <Loading />;
  return (
    <div className="mx-auto max-w-lg">
      <Header title={`Order ${order.number}`} />
      <div className="space-y-3">
        <section className="card" aria-live="polite">
          <p className="muted">Order status</p><h2 className="text-2xl">{label(order.status)}</h2>
          {order.status !== 'cancelled' && <div className="my-3 flex gap-1" aria-hidden>{STEPS.map((s, i) => <span key={s} className={`h-1 flex-1 rounded ${i <= STEPS.indexOf(order.status) ? 'bg-black' : 'bg-line'}`} />)}</div>}
          <p>Payment: <span className="font-medium">{label(order.paymentStatus)}</span> ({order.paymentMethod === 'cash' ? 'cash on delivery' : label(order.paymentMethod).toLowerCase()})</p>
          {order.etaMinutes && !finished && <p className="muted">Estimated about {order.etaMinutes} minutes from when you ordered</p>}
          {order.paymentStatus !== 'paid' && order.status !== 'cancelled' && <button className="btn-ghost mt-3" onClick={howToPay}>How to pay</button>}
          {instructions && <p role="status" className="mt-2">{instructions}</p>}
        </section>
        <section className="card"><h3>Delivery</h3><p>{order.customerName} · {order.phone}</p><p className="muted">{order.address}, {order.area}</p>{order.instructions && <p className="muted">{order.instructions}</p>}</section>
        <section className="card space-y-3"><h3>Summary</h3>
          {order.items.map((i) => (
            <div key={i.id} className="flex justify-between gap-3"><div><p>{i.quantity}× {i.productName}, {i.portionName}</p>
              <p className="muted">{i.choices.map((c) => `${c.qty}× ${c.name}${c.variantName ? ` ${c.variantName}` : ''}`).join(', ')}</p></div><p>{money(i.lineTotal, order.currency)}</p></div>
          ))}
          <dl className="border-t border-line pt-2 text-sm">
            {([['Subtotal', order.subtotal], ['Discount', -order.discount], ['Delivery', order.deliveryFee]] as const).map(([k, v]) => <div key={k} className="flex justify-between"><dt>{k}</dt><dd>{money(v, order.currency)}</dd></div>)}
            <div className="flex justify-between text-lg font-medium"><dt>Total</dt><dd>{money(order.total, order.currency)}</dd></div>
          </dl>
        </section>
        {error && <p role="alert" className="muted">{error}</p>}
        <Link to="/menu" className="btn w-full">Order something else</Link>
      </div>
    </div>
  );
}
