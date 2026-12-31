import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { rulesFor } from '../../../shared/pricing';
import { useMenu } from '../../store/menu';
import { useCart } from '../../store/cart';
import { Empty, Header, Price } from '../../components/ui';
import { PlateView } from '../../components/food/PlateView';
import { money } from '../../utils/money';
import { useDraft } from './draft';

export default function PlateSelection() {
  const currency = useMenu((s) => s.menu)!.restaurant.currency;
  const { product, draft, update, query } = useDraft();
  const { favorites, toggleFavorite } = useCart();
  if (!product?.available) return <Empty title="This meal is not available"><Link to="/menu" className="btn">Back to menu</Link></Empty>;
  const chosen = product.portions.find((p) => p.id === draft.portionId);
  const preview = chosen ?? product.portions[0];
  return (
    <>
      <Header title="Pick your plate" />
      <div className="grid gap-6 md:grid-cols-2 md:gap-12">
        <div>
          <PlateView product={product} portionId={preview.id} selections={draft.selections} />
          <h2 className="text-center text-2xl">{product.name}</h2>
          <p className="muted text-center">{product.description}</p>
          {product.dietary && <p className="text-center text-sm font-medium">{product.dietary}</p>}
          <p className="card mt-3 text-sm"><span className="font-medium">Allergens: </span>{product.allergens || 'Information not provided. Ask the restaurant before ordering if you have an allergy.'}</p>
          <div className="mt-2 text-center"><button className="btn-ghost" aria-pressed={favorites.includes(product.id)} onClick={() => toggleFavorite(product.id)}>{favorites.includes(product.id) ? '♥ In favourites' : '♡ Add to favourites'}</button></div>
        </div>
        <div className="space-y-3">
          <fieldset className="space-y-3"><legend className="sr-only">Plate size</legend>
            {product.portions.map((p) => (
              <motion.label key={p.id} whileTap={{ scale: 0.98 }} className={`card flex cursor-pointer items-center gap-3 border-2 focus-within:outline focus-within:outline-2 ${p.id === draft.portionId ? 'border-ink' : 'border-transparent'}`}>
                <input type="radio" name="portion" className="h-5 w-5 accent-black" checked={p.id === draft.portionId} onChange={() => update({ portionId: p.id })} />
                <span className="flex-1"><span className="block font-medium">{p.name}</span><span className="muted">{[p.description, p.serving].filter(Boolean).join(' · ')}</span>
                  {rulesFor(product, p.id).filter((r) => r.included).map((r) => <span key={r.groupId} className="muted block">Includes {r.included} from {product.groups.find((g) => g.id === r.groupId)!.name.toLowerCase()}</span>)}</span>
                <span className="font-medium">{money(p.price, currency)}</span>
              </motion.label>
            ))}
          </fieldset>
          <div className="fixed inset-x-0 bottom-0 bg-bg/95 p-4 md:static md:bg-transparent md:p-0">
            {chosen ? (
              <Link to={`/meal/${product.id}/customise${query}`} className="btn w-full max-w-[440px]">Customise <Price value={chosen.price} currency={currency} /></Link>
            ) : <button className="btn w-full" disabled>Choose a plate size</button>}
          </div>
        </div>
      </div>
    </>
  );
}
