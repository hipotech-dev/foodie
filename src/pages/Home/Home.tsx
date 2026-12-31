import { Link, useNavigate } from 'react-router-dom';
import { money } from '../../utils/money';
import { useMenu } from '../../store/menu';
import { useCart } from '../../store/cart';
import { FoodImage } from '../../components/food/FoodImage';
import { MealCard } from '../../components/food/MealCard';

export default function Home() {
  const menu = useMenu((s) => s.menu)!;
  const { area, set, orders, favorites } = useCart();
  const liked = menu.products.filter((p) => favorites.includes(p.id));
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
        <div className="flex items-center gap-2">{r.logo ? <img src={r.logo} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span aria-hidden className="grid h-10 w-10 place-items-center rounded-full bg-black font-medium text-white">{r.name[0]}</span>}<span className="text-lg font-medium">{r.name}</span></div>
        <Link to="/account" className="btn-ghost">Account</Link>
      </header>
      <div className="grid gap-5 md:grid-cols-2 md:items-center md:gap-12">
        <div className="space-y-4">
          <p className="flex items-center gap-2 text-sm font-medium"><span aria-hidden className={`h-2 w-2 rounded-full ${r.open ? 'bg-black' : 'bg-off'}`} />{r.open ? 'Open for orders' : 'Closed right now'}{r.pickupEnabled ? ' · Delivery and collection' : ''}</p>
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
      {r.promotions.length > 0 && (
        <section aria-label="Offers" className="grid gap-3 md:grid-cols-3">
          {r.promotions.map((p) => <div key={p.code} className="rounded-3xl bg-black p-4 text-white"><p className="text-xl font-medium">{p.type === 'percent' ? `${p.value}% off` : `${money(p.value, r.currency)} off`}</p>
            <p className="text-sm">Use {p.code}{p.firstOrderOnly ? ' on your first order' : ''}{p.minSubtotal ? ` over ${money(p.minSubtotal, r.currency)}` : ''}</p></div>)}
        </section>
      )}
      {[{ title: 'Your favourites', list: liked }, { title: 'Featured meals', list: featured }, { title: 'Popular dishes', list: popular }].map((s) => s.list.length > 0 && (
        <section key={s.title}>
          <h2 className="mb-3 text-xl">{s.title}</h2>
          <div className="grid gap-3 md:grid-cols-3">{s.list.map((p) => <MealCard key={p.id} p={p} currency={r.currency} />)}</div>
        </section>
      ))}
      <Link to="/menu" className="btn w-full md:w-auto">See the full menu</Link>
      {(r.address || r.phone) && <footer className="muted">{[r.address, r.phone, r.email].filter(Boolean).join(' · ')}</footer>}
      {orders[0] && <Link to={`/order/${orders[0].id}`} className="btn-ghost w-full md:w-auto">Track your last order</Link>}
    </div>
  );
}
