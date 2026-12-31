import { useSearchParams } from 'react-router-dom';
import { useMenu } from '../../store/menu';
import { Empty, Header } from '../../components/ui';
import { MealCard } from '../../components/food/MealCard';

export default function MenuPage() {
  const menu = useMenu((s) => s.menu)!;
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const c = Number(params.get('c')) || 0;
  const sort = params.get('sort') ?? '';
  const diet = params.get('diet') ?? '';
  const tags = [...new Set(menu.products.flatMap((p) => (p.dietary ?? '').split(',').map((t) => t.trim()).filter(Boolean)))];
  const low = (p: (typeof menu.products)[number]) => Math.min(...p.portions.map((x) => x.price));
  const list = menu.products.filter((p) => (!c || p.categoryId === c) && `${p.name} ${p.description}`.toLowerCase().includes(q.trim().toLowerCase())
    && (!diet || (p.dietary ?? '').split(',').map((t) => t.trim()).includes(diet)));
  if (sort) list.sort((a, b) => sort === 'price' ? low(a) - low(b) : sort === 'price-desc' ? low(b) - low(a) : sort === 'time' ? (a.prepMinutes ?? 999) - (b.prepMinutes ?? 999) : a.name.localeCompare(b.name));
  const update = (k: string, v: string) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); setParams(n, { replace: true }); };
  return (
    <>
      <Header title="Menu" />
      <input type="search" className="field md:max-w-sm" value={q} onChange={(e) => update('q', e.target.value)} placeholder="Search meals" aria-label="Search meals" />
      <div className="my-4 flex gap-2 overflow-x-auto" role="group" aria-label="Filter by category">
        {[{ id: 0, name: 'All' }, ...menu.categories].map((x) => (
          <button key={x.id} aria-pressed={c === x.id} onClick={() => update('c', x.id ? String(x.id) : '')} className={`btn-ghost shrink-0 ${c === x.id ? '!bg-black text-white' : ''}`}>{x.name}</button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <select className="btn-ghost" aria-label="Sort meals" value={sort} onChange={(e) => update('sort', e.target.value)}>
          <option value="">Recommended</option><option value="price">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="time">Quickest</option><option value="name">Name</option>
        </select>
        {tags.map((t) => <button key={t} aria-pressed={diet === t} onClick={() => update('diet', diet === t ? '' : t)} className={`btn-ghost ${diet === t ? '!bg-black text-white' : ''}`}>{t}</button>)}
      </div>
      {list.length ? <div className="grid gap-3 md:grid-cols-3">{list.map((p) => <MealCard key={p.id} p={p} currency={menu.restaurant.currency} />)}</div>
        : <Empty title="No meals found"><button className="btn-ghost" onClick={() => setParams({})}>Clear search</button></Empty>}
    </>
  );
}
