import { useState, type FormEvent } from 'react';
import { api } from '../../services/api';
import { shrinkImage } from '../../utils/image';
import type { Row } from './RecordList';

export function Settings({ restaurant: r, reload }: { restaurant: Row; reload: () => void }) {
  const [message, setMessage] = useState('');
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMessage(ok); reload(); } catch (e) { setMessage((e as Error).message); } };
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => api('/admin/settings', { method: 'PATCH', body: {
      name: f.get('name'), tagline: f.get('tagline'), currency: f.get('currency'), mobileMoneyInstructions: f.get('mm'),
      acceptingOrders: f.has('open'), paymentMethods: f.getAll('pay'),
    } }), 'Saved');
  }
  async function hero(file?: File) {
    if (!file) return;
    run(async () => { const form = new FormData(); form.append('image', await shrinkImage(file), 'photo.jpg'); const { url } = await api<{ url: string }>('/admin/upload', { method: 'POST', body: form }); await api('/admin/settings', { method: 'PATCH', body: { heroImage: url } }); }, 'Home photo updated');
  }
  function addUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    run(async () => { await api('/admin/users', { method: 'POST', body: Object.fromEntries(new FormData(el)) }); el.reset(); }, 'Account created');
  }
  return (
    <div className="space-y-4">
      {message && <p role="status" className="card">{message}</p>}
      <form onSubmit={save} className="card space-y-3">
        <h3>Restaurant</h3>
        <label className="block">Name<input name="name" className="field" defaultValue={r.name} required /></label>
        <label className="block">Tagline<input name="tagline" className="field" defaultValue={r.tagline} /></label>
        <label className="block">Currency code<input name="currency" className="field" defaultValue={r.currency} pattern="[A-Z]{3}" required /></label>
        <label className="block">Mobile money instructions<input name="mm" className="field" defaultValue={r.mobileMoneyInstructions} /></label>
        <label className="flex gap-2"><input type="checkbox" name="open" defaultChecked={r.acceptingOrders} />Accepting orders</label>
        {[['cash', 'Cash on delivery'], ['mobile_money', 'Mobile money']].map(([v, l]) => <label key={v} className="flex gap-2"><input type="checkbox" name="pay" value={v} defaultChecked={r.paymentMethods.includes(v)} />{l}</label>)}
        <button className="btn">Save settings</button>
      </form>
      <label className="card block">Home screen photo<input type="file" accept="image/*" className="mt-2 block" onChange={(e) => hero(e.target.files?.[0])} /></label>
      <form onSubmit={addUser} className="card space-y-3">
        <h3>Add a team account</h3>
        <input name="name" className="field" placeholder="Name" aria-label="Name" required />
        <input name="email" type="email" className="field" placeholder="Email" aria-label="Email" required />
        <input name="password" type="password" className="field" placeholder="Password (10+ characters)" aria-label="Password" minLength={10} required />
        <select name="role" className="field" aria-label="Role"><option value="staff">Staff (orders only)</option><option value="admin">Admin</option></select>
        <button className="btn">Create account</button>
      </form>
    </div>
  );
}
