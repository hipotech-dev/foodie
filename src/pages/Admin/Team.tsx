import { useState, type FormEvent } from 'react';
import { api } from '../../services/api';
import { useLoad } from './common';

const ROLES = ['customer', 'kitchen', 'staff', 'admin'];

export function Team({ me }: { me: number }) {
  const [q, setQ] = useState('');
  const { data: users, error, load } = useLoad<any[]>(`/admin/users?q=${encodeURIComponent(q)}`);
  const [message, setMessage] = useState('');
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMessage(ok); load(); } catch (e) { setMessage((e as Error).message); } };
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    run(async () => { await api('/admin/users', { method: 'POST', body: Object.fromEntries(new FormData(form)) }); form.reset(); }, 'Account created');
  }
  return (
    <div className="space-y-3">
      {(message || error) && <p role="status" className="card break-all">{message || error}</p>}
      <input className="field" placeholder="Search everyone, including customers" aria-label="Search accounts" value={q} onChange={(e) => setQ(e.target.value)} />
      {users?.map((u) => (
        <article key={u.id} className="card space-y-2">
          <p><span className="font-medium">{u.name}</span> <span className="muted">{u.email}{!u.active && ' · suspended'}</span></p>
          <div className="flex flex-wrap items-center gap-2">
            <select className="field !w-36" aria-label={`Role for ${u.name}`} value={u.role} disabled={u.id === me}
              onChange={(e) => run(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: { role: e.target.value } }), 'Role changed and sessions signed out')}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            {u.id !== me && <button className="btn-ghost" onClick={() => run(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }), u.active ? 'Account suspended' : 'Account restored')}>{u.active ? 'Suspend' : 'Restore'}</button>}
            <button className="btn-ghost" onClick={() => run(() => api(`/admin/users/${u.id}/revoke`, { method: 'POST' }), 'Signed out everywhere')}>Sign out everywhere</button>
            <button className="btn-ghost" onClick={async () => {
              try { const r = await api<{ link: string }>(`/admin/users/${u.id}/reset-link`, { method: 'POST' }); setMessage(`Send this link to ${u.name}. It works once, for one hour: ${r.link}`); }
              catch (e) { setMessage((e as Error).message); }
            }}>Password reset link</button>
          </div>
        </article>
      ))}
      <form onSubmit={add} className="card space-y-3">
        <h3>Add a team account</h3>
        <input name="name" className="field" placeholder="Name" aria-label="Name" required />
        <input name="email" type="email" className="field" placeholder="Email" aria-label="Email" required />
        <input name="password" type="password" autoComplete="new-password" className="field" placeholder="Password (10+ characters)" aria-label="Password" minLength={10} required />
        <select name="role" className="field" aria-label="Role"><option value="staff">Staff (orders and kitchen)</option><option value="kitchen">Kitchen only</option><option value="admin">Admin</option></select>
        <button className="btn">Create account</button>
      </form>
    </div>
  );
}
