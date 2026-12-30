import { Link, useNavigate } from 'react-router-dom';
import { useMenu } from '../../store/menu';
import { useCart } from '../../store/cart';
import { FoodImage } from '../../components/food/FoodImage';
import { MealCard } from '../../components/food/MealCard';

export default function Home() {
  const menu = useMenu((s) => s.menu)!;
  const { area, set, orders } = useCart();
  const nav = useNavigate();
  const r = menu.restaurant;
  const zone = r.areas.find((a) => a.area === area);
  const etas = r.areas.flatMap((a) => a.etaMinutes ?? []);
  const featured = menu.products.filter((p) => p.featured && p.available);
  const hero = featured[0] ?? menu.products[0];
  const popular = menu.products.filter((p) => p.popular);
  return (
    <div className="space-y-8 pt-5">
      <header className="flex items-center justify-between md:hidden">
        <div className="flex items-center gap-2"><span aria-hidden className="grid h-10 w-10 place-items-center rounded-full bg-black font-medium text-white">{r.name[0]}</span><span className="text-lg font-medium">{r.name}</span></div>
      </header>
      <div className="grid gap-5 md:grid-cols-2 md:items-center md:gap-12">
        <div className="space-y-4">
          <h1 className="text-3xl leading-tight md:text-5xl">{r.tagline}</h1>
          <label className="block">
            <span className="muted">Deliver to</span>
            <select className="field mt-1" value={area} onChange={(e) => set({ area: e.target.value })}>
              <option value="">Choose your area</option>
              {r.areas.map((a) => <option key={a.area}>{a.area}</option>)}
            </select>
          </label>
          <p className="muted">{zone?.etaMinutes ? `About ${zone.etaMinutes} minutes to ${zone.area}, plus preparation` : etas.length ? `Delivery from ${Math.min(...etas)} minutes, plus preparation` : ''}</p>
          <form role="search" onSubmit={(e) => { e.preventDefault(); nav(`/menu?q=${encodeURIComponent(new FormData(e.currentTarget).get('q') as string)}`); }}>
            <input name="q" type="search" className="field" placeholder="Search meals" aria-label="Search meals" />
          </form>
          {!r.acceptingOrders && <p role="alert" className="card">The kitchen is closed for orders right now.</p>}
        </div>
        {hero && (
          <Link to={`/meal/${hero.id}`} className="card block overflow-hidden !p-0">
            <FoodImage src={r.heroImage ?? hero.image} alt={hero.name} eager className="aspect-[4/3] w-full" />
            <div className="p-4"><p className="muted">Featured</p><h2 className="text-xl">{hero.name}</h2></div>
          </Link>
        )}
      </div>
      <nav aria-label="Categories" className="flex gap-2 overflow-x-auto">
        {menu.categories.map((c) => <Link key={c.id} to={`/menu?c=${c.id}`} className="btn-ghost shrink-0">{c.name}</Link>)}
      </nav>
      {[{ title: 'Featured meals', list: featured }, { title: 'Popular dishes', list: popular }].map((s) => s.list.length > 0 && (
        <section key={s.title}>
          <h2 className="mb-3 text-xl">{s.title}</h2>
          <div className="grid gap-3 md:grid-cols-3">{s.list.map((p) => <MealCard key={p.id} p={p} currency={r.currency} />)}</div>
        </section>
      ))}
      <Link to="/menu" className="btn w-full md:w-auto">See the full menu</Link>
      {orders[0] && <Link to={`/order/${orders[0].id}`} className="btn-ghost w-full md:w-auto">Track your last order</Link>}
    </div>
  );
}
