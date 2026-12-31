import { useState, type FormEvent } from 'react';
import { api } from '../../services/api';
import { useLoad } from './common';
import type { Row } from './RecordList';

export function Stock({ d, reload }: { d: Row; reload: () => void }) {
  const { data: moves, load } = useLoad<any[]>('/admin/stock/movements');
  const [message, setMessage] = useState('');
  const items = [...d.products.map((p: Row) => ({ name: p.name, productId: p.id as number })), ...d.options.map((o: Row) => ({ name: o.name, optionId: o.id as number }))] as { name: string; productId?: number; optionId?: number }[];
  async function send(path: string, method: string, body: object) {
    try { await api(path, { method, body }); setMessage('Stock updated'); reload(); load(); }
    catch (e) { setMessage((e as Error).message); }
  }
  return (
    <div className="space-y-3">
      {message && <p role="status" className="card">{message}</p>}
      <p className="muted">Leave the count blank for unlimited stock. Orders reduce tracked stock automatically.</p>
      {items.map((i) => {
        const target = { productId: i.productId, optionId: i.optionId };
        const row = d.stock.find((s: Row) => (i.productId ? s.productId === i.productId : s.optionId === i.optionId));
        const count = (e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget), q = String(f.get('q'));
          send('/admin/stock', 'PUT', { ...target, quantity: q === '' ? null : Number(q), lowAt: Number(f.get('low')) });
        };
        const adjust = (e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          const form = e.currentTarget, f = new FormData(form), reason = String(f.get('reason'));
          const qty = Number(f.get('delta'));
          send('/admin/stock/adjust', 'POST', { ...target, delta: reason === 'waste' ? -Math.abs(qty) : qty, reason, note: f.get('note') });
          form.reset();
        };
        return (
          <details key={i.productId ? `p${i.productId}` : `o${i.optionId}`} className="card">
            <summary className="flex cursor-pointer justify-between gap-2"><span>{i.name}</span><span className="muted">{!row ? 'Unlimited' : `${row.quantity} left${row.quantity <= row.lowAt ? ' · low' : ''}`}</span></summary>
            <form onSubmit={count} key={`${row?.quantity}-${row?.lowAt}`} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
              <label>Counted quantity<input name="q" type="number" min={0} className="field !w-32" defaultValue={row?.quantity ?? ''} /></label>
              <label>Warn at<input name="low" type="number" min={0} max={100} required className="field !w-24" defaultValue={row?.lowAt ?? 5} /></label>
              <button className="btn-ghost">Save count</button>
            </form>
            {row && (
              <form onSubmit={adjust} className="mt-2 flex flex-wrap items-end gap-2 text-sm">
                <select name="reason" className="field !w-36" aria-label="Reason"><option value="restock">Restock</option><option value="waste">Waste</option><option value="adjust">Correction</option></select>
                <input name="delta" type="number" required className="field !w-24" placeholder="Qty" aria-label="Quantity change" />
                <input name="note" maxLength={200} className="field !w-44" placeholder="Note" aria-label="Note" />
                <button className="btn-ghost">Apply</button>
              </form>
            )}
          </details>
        );
      })}
      <section className="card">
        <h3>Recent movements</h3>
        {moves?.length === 0 && <p className="muted">No movements yet.</p>}
        {moves?.map((m) => <p key={m.id} className="muted">{new Date(m.createdAt).toLocaleString()} · {m.name} {m.delta > 0 ? '+' : ''}{m.delta} → {m.balance} · {m.reason}{m.orderNumber && ` ${m.orderNumber}`}{m.by && ` · ${m.by}`}{m.note && ` · ${m.note}`}</p>)}
      </section>
    </div>
  );
}
