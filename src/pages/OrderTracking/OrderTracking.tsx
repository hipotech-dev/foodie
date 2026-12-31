import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useCart } from '../../store/cart';
import { useAuth } from '../../store/auth';
import { useMenu } from '../../store/menu';
import { Confirm, Empty, ErrorState, Header, Loading } from '../../components/ui';
import { money, uid } from '../../utils/money';
import { reorder, type Order } from '../../utils/reorder';

export const label = (s: string) => (s === 'packed' ? 'Ready' : s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()));

export default function OrderTracking() {
  const id = Number(useParams().id);
  const token = useCart((s) => s.orders.find((o) => o.id === id)?.token);
  const { user, ready } = useAuth();
  const menu = useMenu((s) => s.menu)!;
  const nav = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState('');
  const [instructions, setInstructions] = useState('');
  const [asking, setAsking] = useState(false);
  // Guests prove ownership with the order token; signed-in customers with their session.
  const base = token ? `/orders/${id}` : `/account/orders/${id}`;
  const headers = token ? { 'x-order-token': token } : undefined;
  const allowed = !!token || !!user;
  const load = useCallback(() => {
    if (!allowed) return;
    api<Order>(base, { headers: token ? { 'x-order-token': token } : undefined }).then((o) => { setOrder(o); setError(''); }).catch((e) => setError(e.message));
  }, [allowed, base, token]);
  useEffect(load, [load]);
  const finished = order && ['delivered', 'cancelled'].includes(order.status);
  useEffect(() => {
    if (finished) return;
    const refresh = () => { if (!document.hidden) load(); };
    const t = setInterval(refresh, 10_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', refresh); };
  }, [finished, load]);

  async function howToPay() {
    try {
      const k = `pay-key-${id}`;
      let key = localStorage.getItem(k);
      if (!key) localStorage.setItem(k, (key = uid()));
      const r = await api<{ instructions: string }>('/payments/initialize', { method: 'POST', body: { orderId: id }, headers: { 'x-order-token': token!, 'idempotency-key': key } });
      setInstructions(r.instructions); load();
    } catch (e) { setInstructions((e as Error).message); }
  }
  async function cancel() {
    setAsking(false);
    try { setOrder(await api<Order>(`${base}/cancel`, { method: 'POST', headers })); setError(''); } catch (e) { setError((e as Error).message); }
  }

  if (!allowed) return ready ? <Empty title="Order not found on this device"><Link to="/account" className="btn">Sign in</Link></Empty> : <Loading />;
  if (!order) return error ? <ErrorState message={error} retry={load} /> : <Loading />;
  const pickup = order.fulfilment === 'pickup';
  const steps = ['received', 'confirmed', 'preparing', 'packed', ...(pickup ? [] : ['out_for_delivery']), 'delivered'];
  const reached = steps.indexOf(order.status);
  const stepName = (s: string) => (pickup && s === 'delivered' ? 'Collected' : label(s));
  return (
    <div className="mx-auto max-w-lg">
      <Header title={`Order ${order.number}`} />
      <div className="space-y-3">
        <section className="card" aria-live="polite">
          <p className="muted">Order status</p><h2 className="text-2xl">{stepName(order.status)}</h2>
          {order.status === 'cancelled' ? <p className="muted">{order.cancelReason}</p> : (
            <ol className="my-3 space-y-2">{steps.map((s, i) => (
              <li key={s} className={`flex items-center gap-3 ${i <= reached ? '' : 'text-muted'}`} aria-current={i === reached ? 'step' : undefined}>
                <span aria-hidden className={`h-3 w-3 rounded-full ${i <= reached ? 'bg-black' : 'bg-off'}`} />{stepName(s)}
              </li>))}</ol>
          )}
          <p>Payment: <span className="font-medium">{label(order.paymentStatus)}</span> ({order.paymentMethod === 'cash' ? 'cash' : 'mobile money'})</p>
          {order.etaMinutes && !finished && <p className="muted">About {order.etaMinutes} minutes from when you ordered</p>}
          {order.riderName && !finished && <p>Rider: {order.riderName} {order.riderPhone && <a className="underline" href={`tel:${order.riderPhone}`}>{order.riderPhone}</a>}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {token && ['unpaid', 'pending', 'failed'].includes(order.paymentStatus) && order.status !== 'cancelled' && <button className="btn-ghost" onClick={howToPay}>How to pay</button>}
            {order.status === 'received' && order.paymentStatus !== 'paid' && <button className="btn-ghost" onClick={() => setAsking(true)}>Cancel order</button>}
          </div>
          {instructions && <p role="status" className="mt-2">{instructions}</p>}
        </section>
        <section className="card"><h3>{pickup ? 'Collection' : 'Delivery'}</h3><p>{order.customerName} · {order.phone}</p>
          <p className="muted">{pickup ? menu.restaurant.address || 'Collect from the restaurant' : `${order.address}, ${order.area}`}</p>{order.instructions && <p className="muted">{order.instructions}</p>}
          {menu.restaurant.phone && <p><a className="underline" href={`tel:${menu.restaurant.phone}`}>Call the restaurant</a></p>}
        </section>
        <section className="card space-y-3"><h3>Summary</h3>
          {order.items.map((i) => (
            <div key={i.id} className="flex justify-between gap-3"><div><p>{i.quantity}× {i.productName}, {i.portionName}</p>
              <p className="muted">{i.choices.map((c) => `${c.qty}× ${c.name}${c.variantName ? ` ${c.variantName}` : ''}`).join(', ')}</p></div><p>{money(i.lineTotal, order.currency)}</p></div>
          ))}
          <dl className="border-t border-line pt-2 text-sm">
            {([['Subtotal', order.subtotal], ['Discount', -order.discount], ['Delivery', order.deliveryFee]] as const).filter(([k, v]) => k !== 'Discount' || v).map(([k, v]) => <div key={k} className="flex justify-between"><dt>{k}</dt><dd>{money(v, order.currency)}</dd></div>)}
            <div className="flex justify-between text-lg font-medium"><dt>Total</dt><dd>{money(order.total, order.currency)}</dd></div>
          </dl>
        </section>
        {error && <p role="alert" className="card">{error}</p>}
        <button className="btn w-full" onClick={() => { if (reorder(order, menu).added) nav('/bag'); else setError('Those meals are not available right now.'); }}>Order these again</button>
        <Link to="/menu" className="btn-ghost w-full">Back to the menu</Link>
      </div>
      <Confirm open={asking} title="Cancel this order?" action="Cancel order" onClose={() => setAsking(false)} onConfirm={cancel} />
    </div>
  );
}
