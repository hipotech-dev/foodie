import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../services/api';
import { money, uid } from '../../utils/money';
import { label } from '../OrderTracking/OrderTracking';
import { useLoad } from './common';

const next = (o: any): string | undefined =>
  ({ received: 'confirmed', confirmed: 'preparing', preparing: 'packed', packed: o.fulfilment === 'pickup' ? 'delivered' : 'out_for_delivery', out_for_delivery: 'delivered' } as Record<string, string>)[o.status];
const STATUSES = ['received', 'confirmed', 'preparing', 'packed', 'out_for_delivery', 'delivered', 'cancelled'];
const when = (d: string) => new Date(d).toLocaleString();

const Items = ({ o }: { o: any }) => <>{o.items.map((i: any) => (
  <p key={i.id}>{i.quantity}× {i.productName}, {i.portionName}: <span className="muted">{i.choices.map((c: any) => `${c.qty}× ${c.name} ${c.variantName ?? ''}`).join(', ')}</span></p>
))}</>;

export function Orders({ admin }: { admin: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const [f, setF] = useState({ q: '', status: '', payment: '', from: '', to: '' });
  const [page, setPage] = useState(0);
  const { data: orders, error, load } = useLoad<any[]>(`/admin/orders?${new URLSearchParams({ ...f, page: String(page) })}`, 15_000);
  const set = (k: string, v: string) => { setF({ ...f, [k]: v }); setPage(0); };
  if (open) return <Detail id={open} admin={admin} back={() => { setOpen(null); load(); }} />;
  return (
    <div className="space-y-3">
      <div className="card grid gap-2 sm:grid-cols-5">
        <input className="field sm:col-span-5" placeholder="Search number, name or phone" aria-label="Search orders" value={f.q} onChange={(e) => set('q', e.target.value)} />
        <select className="field sm:col-span-2" aria-label="Status" value={f.status} onChange={(e) => set('status', e.target.value)}>
          <option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        <select className="field" aria-label="Payment" value={f.payment} onChange={(e) => set('payment', e.target.value)}>
          <option value="">Any payment</option><option value="outstanding">Outstanding</option><option value="paid">Paid</option><option value="refunded">Refunded</option><option value="failed">Failed</option>
        </select>
        <input type="date" className="field" aria-label="From date" value={f.from} onChange={(e) => set('from', e.target.value)} />
        <input type="date" className="field" aria-label="To date" value={f.to} onChange={(e) => set('to', e.target.value)} />
      </div>
      {error && <p role="alert" className="card">{error}</p>}
      {orders?.length === 0 && <p className="card">No orders match.</p>}
      {orders?.map((o) => (
        <article key={o.id} className="card space-y-1">
          <div className="flex justify-between gap-2"><h3>{o.number} · {label(o.status)}</h3><span className="font-medium">{money(o.total, o.currency)}</span></div>
          <p className="muted">{o.customerName} · {o.phone} · {o.fulfilment === 'pickup' ? 'Pickup' : `${o.address}, ${o.area}`} · {when(o.createdAt)}</p>
          <Items o={o} />
          <div className="flex items-center justify-between"><span className="muted">{label(o.paymentStatus)} · {label(o.paymentMethod)}</span><button className="btn-ghost" onClick={() => setOpen(o.id)}>Manage</button></div>
        </article>
      ))}
      <div className="flex gap-2"><button className="btn-ghost" disabled={!page} onClick={() => setPage(page - 1)}>Newer</button><button className="btn-ghost" disabled={(orders?.length ?? 0) < 25} onClick={() => setPage(page + 1)}>Older</button></div>
    </div>
  );
}

function Detail({ id, admin, back }: { id: number; admin: boolean; back: () => void }) {
  const { data, error, load } = useLoad<any>(`/admin/orders/${id}`, 15_000);
  const [problem, setProblem] = useState('');
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [refundKey, setRefundKey] = useState(uid);
  const [busy, setBusy] = useState(false);
  useEffect(() => setProblem(''), [id]);
  async function run(path: string, body: object = {}, method = 'POST') {
    setBusy(true);
    try { await api(path, { method, body }); setProblem(''); await load(); return true; }
    catch (e) { setProblem((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  const submit = (fn: (v: Record<string, string>, form: HTMLFormElement) => void) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    fn(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>, e.currentTarget);
  };
  if (!data) return <div className="space-y-2"><button className="btn-ghost" onClick={back}>Back to orders</button><p className="card">{error || 'Loading…'}</p></div>;
  const { order: o, history, payments, refunds, notifications } = data;
  const n = next(o);
  const m = (v: number) => money(v, o.currency);
  const refunded = refunds.reduce((a: number, r: any) => a + r.amount, 0);
  const settled = ['paid', 'refunded'].includes(o.paymentStatus);
  return (
    <div className="space-y-3">
      <button className="btn-ghost print:hidden" onClick={back}>Back to orders</button>
      {(problem || error) && <p role="alert" className="card print:hidden">{problem || error}</p>}
      <section className="card space-y-1" aria-label="Receipt">
        <h2 className="text-lg">{o.number} · {label(o.status)}</h2>
        <p className="muted">{when(o.createdAt)} · {o.customerName} · {o.phone}{o.email && ` · ${o.email}`}</p>
        <p className="muted">{o.fulfilment === 'pickup' ? 'Pickup' : `Deliver to ${o.address}, ${o.area}`}</p>
        {o.instructions && <p>Note: {o.instructions}</p>}
        <Items o={o} />
        <div className="border-t border-line pt-2">
          {[['Subtotal', o.subtotal], ['Delivery', o.deliveryFee], ['Discount', -o.discount]].filter(([k, v]) => k !== 'Discount' || v).map(([k, v]) => <p key={k} className="flex justify-between"><span>{k}</span><span>{m(v as number)}</span></p>)}
          <p className="flex justify-between font-medium"><span>Total</span><span>{m(o.total)}</span></p>
          <p className="muted">{label(o.paymentStatus)} · {label(o.paymentMethod)}{refunded > 0 && ` · refunded ${m(refunded)}`}</p>
        </div>
        {o.cancelReason && <p>Cancelled: {o.cancelReason}</p>}
      </section>
      <div className="flex flex-wrap gap-2 print:hidden">
        {n && <button className="btn" disabled={busy} onClick={() => run(`/admin/orders/${id}`, { status: n }, 'PATCH')}>Mark {label(n).toLowerCase()}</button>}
        {n && <button className="btn-ghost" onClick={() => setAsking(true)}>Cancel order</button>}
        <button className="btn-ghost" onClick={() => window.print()}>Print receipt</button>
      </div>
      {asking && n && (
        <form className="card space-y-2 print:hidden" onSubmit={submit(async () => { if (await run(`/admin/orders/${id}`, { status: 'cancelled', reason }, 'PATCH')) setAsking(false); })}>
          <label className="block">Why is this order being cancelled?<input className="field" required maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="flex gap-2"><button type="button" className="btn-ghost" onClick={() => setAsking(false)}>Keep order</button><button className="btn" disabled={busy}>Confirm cancellation</button></div>
        </form>
      )}
      {!settled && o.status !== 'cancelled' && (
        <form className="card space-y-2 print:hidden" onSubmit={submit((v) => run(`/admin/orders/${id}/payment`, { reference: v.reference }))}>
          <label className="block">Payment reference{o.paymentMethod === 'cash' && ' (optional)'}<input name="reference" className="field" maxLength={60} required={o.paymentMethod !== 'cash'} /></label>
          <p className="muted">Only confirm once you have checked the money has arrived.</p>
          <button className="btn-ghost" disabled={busy}>Confirm payment received</button>
        </form>
      )}
      {admin && settled && refunded < o.total && (
        <form className="card space-y-2 print:hidden" onSubmit={submit(async (v, form) => {
          if (await run(`/admin/orders/${id}/refunds`, { amount: Math.round(Number(v.amount) * 100), reason: v.why, key: refundKey })) { setRefundKey(uid()); form.reset(); }
        })}>
          <h3>Record a refund</h3>
          <p className="muted">This records money you have already sent back. It does not move money.</p>
          <input name="amount" type="number" step="0.01" min="0.01" max={(o.total - refunded) / 100} required className="field" placeholder="Amount" aria-label="Refund amount" />
          <input name="why" required minLength={3} maxLength={200} className="field" placeholder="Reason" aria-label="Refund reason" />
          <button className="btn-ghost" disabled={busy}>Record refund</button>
        </form>
      )}
      {o.fulfilment === 'delivery' && !['delivered', 'cancelled'].includes(o.status) && (
        <form className="card space-y-2 print:hidden" onSubmit={submit((v) => run(`/admin/orders/${id}`, { riderName: v.riderName, riderPhone: v.riderPhone }, 'PATCH'))}>
          <h3>Rider</h3>
          <input name="riderName" className="field" placeholder="Rider name" aria-label="Rider name" defaultValue={o.riderName} maxLength={80} />
          <input name="riderPhone" type="tel" className="field" placeholder="Rider phone" aria-label="Rider phone" defaultValue={o.riderPhone} maxLength={20} />
          <button className="btn-ghost" disabled={busy}>Save rider</button>
        </form>
      )}
      <section className="card print:hidden">
        <h3>History</h3>
        {history.map((h: any) => <p key={h.id} className="muted">{when(h.createdAt)} · {label(h.status)}{h.by && ` · ${h.by}`}</p>)}
        {payments.map((p: any) => <p key={`p${p.id}`} className="muted">{when(p.createdAt)} · Payment {label(p.status).toLowerCase()} {m(p.amount)} {p.providerRef}</p>)}
        {refunds.map((r: any) => <p key={`r${r.id}`} className="muted">{when(r.createdAt)} · Refund {m(r.amount)}: {r.reason}</p>)}
      </section>
      {notifications.length > 0 && (
        <section className="card space-y-1 print:hidden">
          <h3>Customer messages</h3>
          {notifications.map((x: any) => (
            <div key={x.id} className="flex items-center justify-between gap-2">
              <p className="muted">{x.channel.toUpperCase()} · {x.subject} · {x.status === 'sent' ? 'accepted by provider' : x.status === 'skipped' ? 'not sent: no provider set up' : x.status}</p>
              {x.status !== 'sent' && <button className="btn-ghost" disabled={busy} onClick={() => run(`/admin/notifications/${x.id}/retry`)}>Retry</button>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
