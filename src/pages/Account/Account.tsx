import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuth } from '../../store/auth';
import { useMenu } from '../../store/menu';
import { Confirm, Empty, Header, Loading } from '../../components/ui';
import { money } from '../../utils/money';
import { reorder, type Order } from '../../utils/reorder';

const form = (e: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
const label = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

export default function Account() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  return user ? <SignedIn /> : <SignIn />;
}

function SignIn() {
  const load = useAuth((s) => s.load);
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setMessage('');
    try {
      if (mode === 'forgot') {
        const r = await api<{ emailEnabled: boolean }>('/auth/forgot', { method: 'POST', body: form(e) });
        setMessage(r.emailEnabled ? 'If that email has an account, a reset link is on its way.' : 'Email is not set up yet. Please call the restaurant for a reset link.');
      } else { await api(`/auth/${mode}`, { method: 'POST', body: form(e) }); await load(); }
    } catch (err) { setMessage((err as Error).message); }
    setBusy(false);
  }
  return (
    <div className="mx-auto max-w-md">
      <Header title={mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Reset password'} />
      <form key={mode} onSubmit={submit} className="card space-y-3">
        {mode === 'register' && <label className="block">Name<input name="name" className="field mt-1" required minLength={2} autoComplete="name" /></label>}
        <label className="block">Email<input name="email" type="email" className="field mt-1" required autoComplete="email" /></label>
        {mode !== 'forgot' && <label className="block">Password<input name="password" type="password" className="field mt-1" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>}
        {message && <p role="alert">{message}</p>}
        <button className="btn w-full" disabled={busy}>{mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset link'}</button>
      </form>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {mode !== 'login' && <button className="btn-ghost" onClick={() => { setMode('login'); setMessage(''); }}>Sign in</button>}
        {mode !== 'register' && <button className="btn-ghost" onClick={() => { setMode('register'); setMessage(''); }}>Create account</button>}
        {mode === 'login' && <button className="btn-ghost" onClick={() => { setMode('forgot'); setMessage(''); }}>Forgot password</button>}
      </div>
      <p className="muted mt-4 text-center">You don't need an account to order. <Link to="/menu" className="underline">Browse the menu</Link></p>
    </div>
  );
}

function SignedIn() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState('Orders');
  return (
    <div className="mx-auto max-w-2xl">
      <Header title={`Hello, ${user!.name.split(' ')[0]}`} right={<button className="btn-ghost" onClick={logout}>Sign out</button>} />
      <div className="mb-4 flex gap-2">{['Orders', 'Addresses', 'Profile'].map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)} className={`btn-ghost ${tab === t ? '!bg-black text-white' : ''}`}>{t}</button>)}</div>
      {tab === 'Orders' ? <History /> : tab === 'Addresses' ? <Addresses /> : <Profile />}
    </div>
  );
}

function History() {
  const menu = useMenu((s) => s.menu)!;
  const nav = useNavigate();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [page, setPage] = useState(0);
  const [message, setMessage] = useState('');
  useEffect(() => { api<Order[]>(`/account/orders?page=${page}`).then(setOrders).catch((e) => setMessage(e.message)); }, [page]);
  if (!orders) return message ? <p role="alert" className="card">{message}</p> : <Loading />;
  if (!orders.length && !page) return <Empty title="No orders yet"><Link to="/menu" className="btn">Browse the menu</Link></Empty>;
  return (
    <div className="space-y-3">
      {message && <p role="status" className="card">{message}</p>}
      {orders.map((o) => (
        <article key={o.id} className="card">
          <div className="flex justify-between"><h3>{o.number}</h3><span className="font-medium">{money(o.total, o.currency)}</span></div>
          <p className="muted">{new Date(o.createdAt).toLocaleDateString()} · {label(o.status)}</p>
          <p className="muted">{o.items.map((i) => `${i.quantity}× ${i.productName}`).join(', ')}</p>
          <div className="mt-2 flex gap-2">
            <Link to={`/order/${o.id}`} className="btn-ghost">Details</Link>
            <button className="btn-ghost" onClick={() => { const r = reorder(o, menu); if (r.added) nav('/bag'); else setMessage('Those meals are not available right now.'); }}>Order again</button>
          </div>
        </article>
      ))}
      <div className="flex gap-2"><button className="btn-ghost" disabled={!page} onClick={() => setPage(page - 1)}>Newer</button><button className="btn-ghost" disabled={orders.length < 10} onClick={() => setPage(page + 1)}>Older</button></div>
    </div>
  );
}

function Addresses() {
  const areas = useMenu((s) => s.menu)!.restaurant.areas;
  const [list, setList] = useState<any[] | null>(null);
  const [remove, setRemove] = useState<number | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api<any[]>('/account/addresses').then(setList).catch((e) => setError(e.message)); }, []);
  useEffect(load, [load]);
  const run = async (p: Promise<unknown>) => { try { await p; setError(''); load(); } catch (e) { setError((e as Error).message); } };
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="card">{error}</p>}
      {list?.map((a) => (
        <article key={a.id} className="card">
          <h3>{a.label}{a.isDefault && <span className="muted"> · default</span>}</h3><p className="muted">{a.address}, {a.area}</p>
          <div className="mt-2 flex gap-2">
            {!a.isDefault && <button className="btn-ghost" onClick={() => run(api(`/account/addresses/${a.id}/default`, { method: 'POST' }))}>Make default</button>}
            <button className="btn-ghost" onClick={() => setRemove(a.id)}>Remove</button>
          </div>
        </article>
      ))}
      <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); const el = e.currentTarget; run(api('/account/addresses', { method: 'POST', body: form(e) }).then(() => el.reset())); }}>
        <h3>Add an address</h3>
        <input name="label" className="field" placeholder="Label, such as Home or Office" aria-label="Label" required />
        <input name="address" className="field" placeholder="Street, building, house number" aria-label="Address" required minLength={5} />
        <select name="area" className="field" aria-label="Delivery area" required><option value="">Choose area</option>{areas.map((a) => <option key={a.area}>{a.area}</option>)}</select>
        <button className="btn">Save address</button>
      </form>
      <Confirm open={remove !== null} title="Remove this address?" action="Remove" onClose={() => setRemove(null)} onConfirm={() => { run(api(`/account/addresses/${remove}`, { method: 'DELETE' })); setRemove(null); }} />
    </div>
  );
}

function Profile() {
  const { user, load } = useAuth();
  const [message, setMessage] = useState('');
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; setMessage(ok); await load(); } catch (e) { setMessage((e as Error).message); } };
  return (
    <div className="space-y-3">
      {message && <p role="status" className="card">{message}</p>}
      <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); run(api('/account', { method: 'PATCH', body: form(e) }), 'Profile saved'); }}>
        <p className="muted">{user!.email}</p>
        <label className="block">Name<input name="name" className="field mt-1" defaultValue={user!.name} required /></label>
        <label className="block">Phone<input name="phone" type="tel" className="field mt-1" defaultValue={user!.phone} /></label>
        <button className="btn">Save</button>
      </form>
      <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); const el = e.currentTarget; run(api('/account/password', { method: 'POST', body: form(e) }).then(() => el.reset()), 'Password changed. Other devices were signed out.'); }}>
        <h3>Change password</h3>
        <input name="current" type="password" className="field" placeholder="Current password" aria-label="Current password" required autoComplete="current-password" />
        <input name="next" type="password" className="field" placeholder="New password (8+ characters)" aria-label="New password" required minLength={8} autoComplete="new-password" />
        <button className="btn">Change password</button>
      </form>
    </div>
  );
}
