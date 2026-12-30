import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../services/api';
import { money } from '../../utils/money';
import { RecordList, type Field, type Row } from './RecordList';
import { Orders } from './Orders';
import { Reports } from './Reports';
import { Settings } from './Settings';

interface User { name: string; role: string }

export default function Admin() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => { api<User | null>('/auth/me').then(setUser).catch((e) => { setError(e.message); setUser(null); }); }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try { setUser(await api<User>('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.currentTarget)) })); setError(''); }
    catch (err) { setError((err as Error).message); }
  }
  if (user === undefined) return <p className="p-6">Loading…</p>;
  if (!user || user.role === 'customer') return (
    <form onSubmit={login} className="card mx-auto mt-16 max-w-sm space-y-3">
      <h1 className="text-xl">Restaurant sign in</h1>
      <input name="email" type="email" required className="field" placeholder="Email" aria-label="Email" autoComplete="username" />
      <input name="password" type="password" required className="field" placeholder="Password" aria-label="Password" autoComplete="current-password" />
      {error && <p role="alert">{error}</p>}
      <button className="btn w-full">Sign in</button>
    </form>
  );
  return <Dashboard user={user} signOut={async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setUser(null); }} />;
}

function Dashboard({ user, signOut }: { user: User; signOut: () => void }) {
  const admin = user.role === 'admin';
  const tabs = admin ? ['Orders', 'Meals', 'Add-ons', 'Delivery', 'Reports', 'Settings'] : ['Orders'];
  const [tab, setTab] = useState('Orders');
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    if (admin) api<Row>('/admin/catalog').then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  }, [admin]);
  useEffect(reload, [reload, tab]);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <header className="flex items-center justify-between"><h1 className="text-xl">Admin</h1><button className="btn-ghost" onClick={signOut}>Sign out</button></header>
      <nav className="flex gap-2 overflow-x-auto">{tabs.map((t) => <button key={t} aria-pressed={tab === t} className={`btn-ghost shrink-0 ${tab === t ? '!bg-black text-white' : ''}`} onClick={() => setTab(t)}>{t}</button>)}</nav>
      {error && <p role="alert" className="card">{error}</p>}
      {tab === 'Orders' && <Orders />}
      {data && tab === 'Meals' && <Meals d={data} reload={reload} />}
      {data && tab === 'Add-ons' && <AddOns d={data} reload={reload} />}
      {data && tab === 'Delivery' && <Delivery d={data} reload={reload} />}
      {tab === 'Reports' && data && <Reports currency={data.restaurant.currency} />}
      {data && tab === 'Settings' && <Settings restaurant={data.restaurant} reload={reload} />}
    </div>
  );
}

type P = { d: Row; reload: () => void };
const opts = (rows: Row[]): [number, string][] => rows.map((r) => [r.id, r.name]);
const active: Field = { name: 'active', label: 'Enabled', type: 'bool', def: true };

function Stock({ d, reload, productId, optionId }: P & { productId?: number; optionId?: number }) {
  const row = d.stock.find((s: Row) => (productId ? s.productId === productId : s.optionId === optionId));
  const [error, setError] = useState('');
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = String(new FormData(e.currentTarget).get('q'));
    try { await api('/admin/stock', { method: 'PUT', body: { productId, optionId, quantity: v === '' ? null : Number(v) } }); setError(''); reload(); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <form onSubmit={save} className="my-2 flex flex-wrap items-center gap-2 text-sm">
      <label>Stock (blank = unlimited) <input name="q" type="number" min={0} className="field !w-28" defaultValue={row?.quantity ?? ''} key={row?.quantity ?? 'none'} /></label>
      <button className="btn-ghost">Set stock</button>{error && <span role="alert">{error}</span>}
    </form>
  );
}

function Meals({ d, reload }: P) {
  const [product, setProduct] = useState(0);
  const c = d.restaurant.currency;
  const portions = d.portions.filter((x: Row) => x.productId === product);
  return (
    <div className="space-y-4">
      <RecordList title="Categories" resource="categories" rows={d.categories} reload={reload} summary={(r) => r.name + (r.active ? '' : ' (off)')}
        fields={[{ name: 'name', label: 'Name', type: 'text' }, { name: 'sort', label: 'Order', type: 'number', def: 0 }, active]} />
      <RecordList title="Meals" resource="products" rows={d.products} reload={reload} summary={(r) => r.name + (r.active ? '' : ' (off)')}
        extra={(r) => <Stock d={d} reload={reload} productId={r.id} />}
        fields={[{ name: 'name', label: 'Name', type: 'text' }, { name: 'categoryId', label: 'Category', type: 'select', numeric: true, options: opts(d.categories) },
          { name: 'description', label: 'Description' }, { name: 'prepMinutes', label: 'Prep minutes', type: 'number', optional: true }, { name: 'image', label: 'Photo', type: 'image' },
          { name: 'featured', label: 'Featured', type: 'bool' }, { name: 'popular', label: 'Popular', type: 'bool' }, active]} />
      <label className="card block">Configure sizes and choices for
        <select className="field mt-1" value={product} onChange={(e) => setProduct(Number(e.target.value))}>
          <option value={0}>Choose a meal</option>{d.products.map((p: Row) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {product > 0 && <>
        <RecordList key={`p${product}`} title="Plate sizes" resource="portions" rows={portions} reload={reload} fixed={{ productId: product }} summary={(r) => `${r.name}: ${money(r.price, c)}`}
          fields={[{ name: 'name', label: 'Name', type: 'text' }, { name: 'price', label: 'Price', type: 'money' }, { name: 'description', label: 'Description' }, { name: 'serving', label: 'Serving size' },
            { name: 'fill', label: 'Plate preview size (20 to 100)', type: 'number', def: 60 }, { name: 'sort', label: 'Order', type: 'number', def: 0 }, active]} />
        <RecordList key={`r${product}`} title="Choice rules" resource="rules" rows={d.rules.filter((x: Row) => x.productId === product)} reload={reload} fixed={{ productId: product }}
          summary={(r) => `${d.groups.find((g: Row) => g.id === r.groupId)?.name} on ${portions.find((p: Row) => p.id === r.portionId)?.name ?? 'all sizes'}: min ${r.min}, max ${r.max}, included ${r.included}`}
          fields={[{ name: 'groupId', label: 'Group', type: 'select', numeric: true, options: opts(d.groups) }, { name: 'portionId', label: 'Plate size', type: 'select', numeric: true, optional: true, options: opts(portions) },
            { name: 'min', label: 'Minimum', type: 'number', def: 0 }, { name: 'max', label: 'Maximum', type: 'number', def: 1 }, { name: 'included', label: 'Included free', type: 'number', def: 0 }]} />
      </>}
    </div>
  );
}

function AddOns({ d, reload }: P) {
  const c = d.restaurant.currency;
  return (
    <div className="space-y-4">
      <RecordList title="Groups" resource="groups" rows={d.groups} reload={reload} summary={(r) => `${r.name} (${r.kind})`}
        fields={[{ name: 'name', label: 'Name', type: 'text' }, { name: 'kind', label: 'Type', type: 'select', options: [['side', 'Side'], ['drink', 'Drink'], ['sauce', 'Sauce']] }, { name: 'sort', label: 'Order', type: 'number', def: 0 }]} />
      <RecordList title="Options" resource="options" rows={d.options} reload={reload} summary={(r) => `${r.name}: ${money(r.price, c)}${r.active ? '' : ' (off)'}`}
        extra={(r) => <Stock d={d} reload={reload} optionId={r.id} />}
        fields={[{ name: 'name', label: 'Name', type: 'text' }, { name: 'groupId', label: 'Group', type: 'select', numeric: true, options: opts(d.groups) }, { name: 'price', label: 'Extra price', type: 'money', def: 0 },
          { name: 'maxQty', label: 'Max per meal', type: 'number', def: 1 }, { name: 'image', label: 'Photo', type: 'image' }, active]} />
      <RecordList title="Sizes (for drinks and similar)" resource="variants" rows={d.variants} reload={reload}
        summary={(r) => `${d.options.find((o: Row) => o.id === r.optionId)?.name} ${r.name}: ${money(r.price, c)}`}
        fields={[{ name: 'optionId', label: 'Option', type: 'select', numeric: true, options: opts(d.options) }, { name: 'name', label: 'Size name', type: 'text' }, { name: 'price', label: 'Price', type: 'money' }, active]} />
    </div>
  );
}

function Delivery({ d, reload }: P) {
  const c = d.restaurant.currency;
  return (
    <div className="space-y-4">
      <RecordList title="Delivery areas" resource="delivery" rows={d.delivery} reload={reload} summary={(r) => `${r.area}: ${money(r.fee, c)}`}
        fields={[{ name: 'area', label: 'Area', type: 'text' }, { name: 'fee', label: 'Fee', type: 'money' }, { name: 'etaMinutes', label: 'Travel minutes', type: 'number', optional: true }, active]} />
      <RecordList title="Promo codes" resource="promotions" rows={d.promotions} reload={reload} summary={(r) => `${r.code}: ${r.type === 'percent' ? `${r.value}%` : money(r.value, c)} (used ${r.used})`}
        fields={[{ name: 'code', label: 'Code', type: 'text' }, { name: 'type', label: 'Type', type: 'select', options: [['percent', 'Percent'], ['fixed', 'Fixed amount (in cents)']] },
          { name: 'value', label: 'Value', type: 'number' }, { name: 'minSubtotal', label: 'Minimum order', type: 'money', def: 0 }, { name: 'usageLimit', label: 'Usage limit', type: 'number', optional: true },
          { name: 'expiresAt', label: 'Expires', type: 'date', optional: true }, active]} />
    </div>
  );
}
