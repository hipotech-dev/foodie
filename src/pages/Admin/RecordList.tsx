import { useState, type FormEvent } from 'react';
import { api } from '../../services/api';
import { shrinkImage } from '../../utils/image';
import { Confirm } from '../../components/ui';

export interface Field { name: string; label: string; type?: 'text' | 'number' | 'money' | 'bool' | 'select' | 'image' | 'date'; options?: [string | number, string][]; optional?: boolean; numeric?: boolean; def?: unknown }
export type Row = Record<string, any>;

function toForm(f: Field, v: unknown) {
  if (f.type === 'money') return v == null ? '' : String((v as number) / 100);
  if (f.type === 'date') return v ? String(v).slice(0, 10) : '';
  return v ?? (f.type === 'bool' ? false : '');
}
function fromForm(f: Field, v: any): unknown {
  if (f.type === 'bool') return !!v;
  if (v === '' || v == null) return f.optional || f.type === 'image' ? null : f.type === 'text' || !f.type ? '' : undefined;
  if (f.type === 'money') return Math.round(Number(v) * 100);
  if (f.type === 'number' || f.numeric) return Number(v);
  if (f.type === 'date') return `${v}T23:59:59Z`;
  return v;
}

function Editor({ resource, fields, row, fixed, onSaved, onCancel }: { resource: string; fields: Field[]; row?: Row; fixed?: Row; onSaved: () => void; onCancel: () => void }) {
  const [values, setValues] = useState<Row>(() => Object.fromEntries(fields.map((f) => [f.name, toForm(f, row ? row[f.name] : f.def)])));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));

  async function upload(name: string, file?: File) {
    if (!file) return;
    const form = new FormData();
    form.append('image', await shrinkImage(file), 'photo.jpg');
    setBusy(true);
    try { set(name, (await api<{ url: string }>('/admin/upload', { method: 'POST', body: form })).url); setError(''); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...Object.fromEntries(fields.map((f) => [f.name, fromForm(f, values[f.name])])), ...fixed };
      await api(`/admin/${resource}${row ? `/${row.id}` : ''}`, { method: row ? 'PATCH' : 'POST', body });
      onSaved();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form onSubmit={save} className="grid gap-3 rounded-2xl bg-bg p-3 sm:grid-cols-2">
      {fields.map((f) => (
        <label key={f.name} className="block text-sm">
          {f.label}
          {f.type === 'bool' ? <input type="checkbox" className="ml-2 h-5 w-5 align-middle accent-black" checked={!!values[f.name]} onChange={(e) => set(f.name, e.target.checked)} />
            : f.type === 'select' ? (
              <select className="field mt-1" value={values[f.name] ?? ''} required={!f.optional} onChange={(e) => set(f.name, e.target.value)}>
                <option value="">{f.optional ? 'All' : 'Choose'}</option>
                {f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : f.type === 'image' ? (
              <span className="mt-1 flex items-center gap-2">
                {values[f.name] && <img src={values[f.name]} alt="" className="h-12 w-12 rounded-xl object-cover" />}
                <input type="file" accept="image/*" onChange={(e) => upload(f.name, e.target.files?.[0])} />
              </span>
            ) : <input className="field mt-1" type={f.type === 'date' ? 'date' : f.type === 'number' || f.type === 'money' ? 'number' : 'text'} min={0} step={f.type === 'money' ? '0.01' : 1}
              value={values[f.name] as string} required={!f.optional && f.type !== undefined} onChange={(e) => set(f.name, e.target.value)} />}
        </label>
      ))}
      {error && <p role="alert" className="text-sm font-medium sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2"><button className="btn" disabled={busy}>Save</button><button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

export function RecordList({ title, resource, fields, rows, summary, reload, fixed, extra }: {
  title: string; resource: string; fields: Field[]; rows: Row[]; summary: (r: Row) => string; reload: () => void; fixed?: Row; extra?: (r: Row) => React.ReactNode;
}) {
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const saved = () => { setEditing(null); reload(); };
  async function remove() {
    try {
      const r = await api<{ archived?: boolean }>(`/admin/${resource}/${removing!.id}`, { method: 'DELETE' });
      setError(r.archived ? 'This appears on past orders, so it was hidden rather than deleted.' : ''); reload();
    }
    catch (e) { setError((e as Error).message); }
    setRemoving(null);
  }
  return (
    <section className="card space-y-2">
      <div className="flex items-center justify-between"><h3>{title}</h3><button className="btn-ghost" onClick={() => setEditing('new')}>Add</button></div>
      {error && <p role="alert" className="text-sm">{error}</p>}
      {editing === 'new' && <Editor resource={resource} fields={fields} fixed={fixed} onSaved={saved} onCancel={() => setEditing(null)} />}
      {!rows.length && <p className="muted">Nothing here yet.</p>}
      {rows.map((r) => (
        <div key={r.id} className="border-t border-line pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto">{summary(r)}</span>
            <button className="btn-ghost" onClick={() => setEditing(editing === r.id ? null : r.id)}>Edit</button>
            <button className="btn-ghost" onClick={() => setRemoving(r)}>Delete</button>
          </div>
          {editing === r.id && <><Editor resource={resource} fields={fields} row={r} fixed={fixed} onSaved={saved} onCancel={() => setEditing(null)} />{extra?.(r)}</>}
        </div>
      ))}
      <Confirm open={!!removing} title={`Delete ${removing ? summary(removing) : ''}?`} action="Delete" onConfirm={remove} onClose={() => setRemoving(null)} />
    </section>
  );
}
