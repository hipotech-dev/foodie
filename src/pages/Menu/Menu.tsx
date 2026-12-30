import { useSearchParams } from 'react-router-dom';
import { useMenu } from '../../store/menu';
import { Empty, Header } from '../../components/ui';
import { MealCard } from '../../components/food/MealCard';

export default function MenuPage() {
  const menu = useMenu((s) => s.menu)!;
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const c = Number(params.get('c')) || 0;
  const list = menu.products.filter((p) => (!c || p.categoryId === c) && `${p.name} ${p.description}`.toLowerCase().includes(q.trim().toLowerCase()));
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
      {list.length ? <div className="grid gap-3 md:grid-cols-3">{list.map((p) => <MealCard key={p.id} p={p} currency={menu.restaurant.currency} />)}</div>
        : <Empty title="No meals found"><button className="btn-ghost" onClick={() => setParams({})}>Clear search</button></Empty>}
    </>
  );
}
