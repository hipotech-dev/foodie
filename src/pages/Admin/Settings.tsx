import { useState, type FormEvent } from 'react';
import { api } from '../../services/api';
import { shrinkImage } from '../../utils/image';
import type { Row } from './RecordList';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function Settings({ restaurant: r, reload }: { restaurant: Row; reload: () => void }) {
  const [message, setMessage] = useState('');
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMessage(ok); reload(); } catch (e) { setMessage((e as Error).message); } };
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => api('/admin/settings', { method: 'PATCH', body: {
      name: f.get('name'), tagline: f.get('tagline'), currency: f.get('currency'), mobileMoneyInstructions: f.get('mm'),
      acceptingOrders: f.has('open'), paymentMethods: f.getAll('pay'), pickupEnabled: f.has('pickup'),
      phone: f.get('phone'), email: f.get('email'), address: f.get('address'), timezone: f.get('timezone'),
      hours: f.has('useHours') ? DAYS.map((_, i) => (f.get(`o${i}`) && f.get(`c${i}`) ? { open: f.get(`o${i}`), close: f.get(`c${i}`) } : null)) : null,
    } }), 'Saved');
  }
  async function photo(key: 'heroImage' | 'logo', file?: File) {
    if (!file) return;
    run(async () => { const form = new FormData(); form.append('image', await shrinkImage(file), 'photo.jpg'); const { url } = await api<{ url: string }>('/admin/upload', { method: 'POST', body: form }); await api('/admin/settings', { method: 'PATCH', body: { [key]: url } }); }, 'Photo updated');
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
        <label className="flex gap-2"><input type="checkbox" name="pickup" defaultChecked={r.pickupEnabled} />Offer pickup</label>
        <label className="block">Phone<input name="phone" type="tel" className="field" defaultValue={r.phone} maxLength={30} /></label>
        <label className="block">Email<input name="email" type="email" className="field" defaultValue={r.email} maxLength={120} /></label>
        <label className="block">Address<input name="address" className="field" defaultValue={r.address} maxLength={300} /></label>
        <label className="block">Time zone<input name="timezone" className="field" defaultValue={r.timezone} required /></label>
        <fieldset className="space-y-2">
          <legend className="font-medium">Opening hours</legend>
          <label className="flex gap-2"><input type="checkbox" name="useHours" defaultChecked={!!r.hours} />Only take orders during these hours</label>
          <p className="muted">Leave a day blank to stay closed. A closing time earlier than the opening time runs past midnight.</p>
          {DAYS.map((day, i) => (
            <div key={day} className="flex items-center gap-2 text-sm"><span className="w-10">{day}</span>
              <input type="time" name={`o${i}`} aria-label={`${day} opens`} className="field" defaultValue={r.hours?.[i]?.open ?? ''} />
              <input type="time" name={`c${i}`} aria-label={`${day} closes`} className="field" defaultValue={r.hours?.[i]?.close ?? ''} />
            </div>
          ))}
        </fieldset>
        <button className="btn">Save settings</button>
      </form>
      <label className="card block">Home screen photo<input type="file" accept="image/*" className="mt-2 block" onChange={(e) => photo('heroImage', e.target.files?.[0])} /></label>
      <label className="card block">Logo<input type="file" accept="image/*" className="mt-2 block" onChange={(e) => photo('logo', e.target.files?.[0])} /></label>
    </div>
  );
}
