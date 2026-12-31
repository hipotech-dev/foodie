import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useCart } from '../../store/cart';
import { useMenu } from '../../store/menu';
import { useAuth } from '../../store/auth';
import { api, ApiError } from '../../services/api';
import { Header } from '../../components/ui';
import { Totals } from '../../components/cart/Totals';
import { money, uid } from '../../utils/money';
import { useQuote } from '../Cart/useQuote';

const METHODS: Record<string, string> = { cash: 'Cash on delivery', mobile_money: 'Mobile money' };

export default function Checkout() {
  const { menu, load } = useMenu();
  const { lines, area, promoCode, customer, pending, fulfilment, set, placed } = useCart();
  const user = useAuth((s) => s.user);
  const [saved, setSaved] = useState<{ id: number; label: string; address: string; area: string; isDefault: boolean }[]>([]);
  useEffect(() => {
    if (!user) return;
    const fill = (patch: object) => { const c = useCart.getState().customer; set({ customer: { ...c, ...patch } }); };
    const c = useCart.getState().customer;
    fill({ customerName: c.customerName || user.name, phone: c.phone || user.phone, email: c.email || user.email });
    api<typeof saved>('/account/addresses').then((list) => {
      setSaved(list);
      const d = list.find((a) => a.isDefault);
      if (d && !useCart.getState().customer.address) { fill({ address: d.address }); set({ area: d.area }); }
    }).catch(() => {});
  }, [user, set]);
  const { quote, error: quoteError, loading, retry } = useQuote();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A ref, not state: clearing the bag re-renders synchronously and must not trigger the empty-bag redirect.
  const done = useRef(false);
  const nav = useNavigate();
  const r = menu!.restaurant;
  if (!lines.length && !done.current) return <Navigate to="/bag" replace />;
  const method = r.paymentMethods.includes(customer.paymentMethod) ? customer.paymentMethod : r.paymentMethods[0];
  const pickup = fulfilment === 'pickup' && r.pickupEnabled;
  const field = (name: 'customerName' | 'phone' | 'address') => ({
    name, required: true, className: 'field mt-1', value: customer[name],
    onChange: (e: { target: { value: string } }) => set({ customer: { ...customer, [name]: e.target.value } }),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!quote || busy) return;
    setBusy(true); setError('');
    const body = { ...customer, email: customer.email ?? '', paymentMethod: method, fulfilment: pickup ? 'pickup' : 'delivery', area: pickup ? '' : area, address: pickup ? '' : customer.address, promoCode: promoCode || undefined, items: lines.map(({ id: _i, ...l }) => l), expectedTotal: quote.total };
    // The same order keeps the same key, so a retry after a dropped connection cannot duplicate it.
    const serial = JSON.stringify(body);
    const key = pending?.body === serial ? pending.key : uid();
    set({ pending: { body: serial, key } });
    try {
      const res = await api<{ order: { id: number }; token: string }>('/orders', { method: 'POST', body, headers: { 'idempotency-key': key } });
      done.current = true;
      placed({ id: res.order.id, token: res.token });
      nav(`/order/${res.order.id}`, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) { await load(); retry(); }
      setBusy(false);
    }
  }

  return (
    <>
      <Header title="Checkout" />
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-[1fr_380px] md:items-start">
        <div className="card space-y-4">
          <label className="block">Name<input {...field('customerName')} autoComplete="name" minLength={2} /></label>
          <label className="block">Phone number<input {...field('phone')} type="tel" autoComplete="tel" pattern="\+?[0-9 ()\-]{7,20}" /></label>
          <label className="block">Email for updates (optional)<input type="email" className="field mt-1" autoComplete="email" value={customer.email ?? ''} onChange={(e) => set({ customer: { ...customer, email: e.target.value } })} /></label>
          {r.pickupEnabled && (
            <div role="group" aria-label="Delivery or collection" className="flex gap-2">
              {(['delivery', 'pickup'] as const).map((v) => <button type="button" key={v} aria-pressed={pickup === (v === 'pickup')} onClick={() => set({ fulfilment: v })} className={`btn-ghost flex-1 ${pickup === (v === 'pickup') ? '!bg-black text-white' : ''}`}>{v === 'pickup' ? 'I will collect' : 'Deliver to me'}</button>)}
            </div>
          )}
          {!pickup && <>
            {saved.length > 0 && (
              <label className="block">Saved address
                <select className="field mt-1" value="" onChange={(e) => { const a = saved.find((x) => x.id === Number(e.target.value)); if (a) set({ area: a.area, customer: { ...customer, address: a.address } }); }}>
                  <option value="">Choose a saved address</option>{saved.map((a) => <option key={a.id} value={a.id}>{a.label}: {a.address}</option>)}
                </select>
              </label>
            )}
            <label className="block">Delivery area
              <select className="field mt-1" required value={area} onChange={(e) => set({ area: e.target.value })}>
                <option value="">Choose your area</option>
                {r.areas.map((a) => <option key={a.area} value={a.area}>{a.area} (+{money(a.fee, r.currency)})</option>)}
              </select>
            </label>
            <label className="block">Delivery address<input {...field('address')} autoComplete="street-address" minLength={5} /></label>
          </>}
          <label className="block">Delivery instructions (optional)<textarea className="field mt-1" maxLength={500} value={customer.instructions} onChange={(e) => set({ customer: { ...customer, instructions: e.target.value } })} /></label>
          <fieldset><legend className="mb-1">Payment method</legend>
            {r.paymentMethods.map((m) => (
              <label key={m} className="flex min-h-11 items-center gap-3"><input type="radio" className="h-5 w-5 accent-black" checked={method === m} onChange={() => set({ customer: { ...customer, paymentMethod: m } })} />{m === 'cash' && pickup ? 'Cash on collection' : METHODS[m] ?? m}</label>
            ))}
          </fieldset>
        </div>
        <div className="space-y-3">
          {quote && <Totals q={quote} currency={r.currency} hasArea={!!area || pickup} />}
          {quote?.etaMinutes ? <p className="muted">{pickup ? 'Ready' : 'Delivered'} in about {quote.etaMinutes} minutes</p> : null}
          {!r.open && <p role="alert" className="card font-medium">We are closed right now. Your bag will be saved.</p>}
          {[quoteError, quote?.errors[0], quote?.promoError, error].filter(Boolean).map((m) => <p key={m} role="alert" className="card font-medium">{m}</p>)}
          {quoteError && <button type="button" className="btn-ghost w-full" onClick={retry}>Try again</button>}
          <button className="btn w-full" disabled={busy || loading || !quote || !!quote.errors.length || !!quote.promoError || !r.open}>
            {busy ? 'Placing your order…' : 'Place order'}
          </button>
        </div>
      </form>
    </>
  );
}
