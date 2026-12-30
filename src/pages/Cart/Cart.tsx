import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../../store/cart';
import { useMenu } from '../../store/menu';
import { LineCard } from '../../components/cart/LineCard';
import { Totals } from '../../components/cart/Totals';
import { Empty, Header } from '../../components/ui';
import { useQuote } from './useQuote';

export default function Cart() {
  const menu = useMenu((s) => s.menu)!;
  const { lines, promoCode, area, set } = useCart();
  const [code, setCode] = useState(promoCode);
  const { quote, error, loading, retry } = useQuote();
  if (!lines.length) return <><Header title="Your bag" /><Empty title="Your bag is empty"><Link to="/menu" className="btn">Browse the menu</Link></Empty></>;
  const blocked = !quote || loading || quote.errors.length > 0;
  return (
    <>
      <Header title="Your bag" />
      <div className="grid gap-4 md:grid-cols-[1fr_380px] md:items-start">
        <div className="space-y-3">{lines.map((l) => <LineCard key={l.id} line={l} />)}</div>
        <div className="space-y-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); set({ promoCode: code.trim() }); }}>
            <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Promo code" aria-label="Promo code" />
            <button className="btn-ghost">{promoCode && !code ? 'Clear' : 'Apply'}</button>
          </form>
          {quote?.promoError && <p role="alert" className="text-sm">{quote.promoError}</p>}
          {error && <div role="alert" className="card"><p>{error}</p><button className="btn-ghost mt-2" onClick={retry}>Try again</button></div>}
          {quote && <Totals q={quote} currency={menu.restaurant.currency} hasArea={!!area} />}
          {blocked ? <button className="btn w-full" disabled>{loading ? 'Checking your bag…' : 'Fix your bag to continue'}</button> : <Link to="/checkout" className="btn w-full">Proceed to checkout</Link>}
          <Link to="/menu" className="btn-ghost w-full">Continue shopping</Link>
        </div>
      </div>
    </>
  );
}
