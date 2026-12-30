import { useState } from 'react';
import { Link } from 'react-router-dom';
import { priceLine } from '../../../shared/pricing';
import { useCart, type Line } from '../../store/cart';
import { useMenu } from '../../store/menu';
import { money } from '../../utils/money';
import { Confirm, Price, Stepper } from '../ui';

export function LineCard({ line, detailed }: { line: Line; detailed?: boolean }) {
  const menu = useMenu((s) => s.menu)!;
  const { setQty, remove } = useCart();
  const [asking, setAsking] = useState(false);
  const product = menu.products.find((p) => p.id === line.productId);
  const c = menu.restaurant.currency;
  const priced = product ? priceLine(product, line) : null;
  return (
    <article className="card">
      <div className="flex justify-between gap-3">
        <div><h3 className="text-lg">{product?.name ?? 'No longer available'}</h3><p className="muted">{priced?.portionName}</p></div>
        {priced && <Price value={priced.lineTotal} currency={c} />}
      </div>
      {priced && (['side', 'drink', 'sauce'] as const).map((k) => {
        const list = priced.choices.filter((x) => x.kind === k);
        return list.length > 0 && (
          <p key={k} className="muted mt-1"><span className="capitalize text-ink">{k}s: </span>
            {list.map((x) => `${x.qty}× ${x.name}${x.variantName ? ` ${x.variantName}` : ''}${x.charged ? ` (+${money(x.charged, c)})` : ''}`).join(', ')}</p>
        );
      })}
      {detailed && priced && (
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          {[['Plate', priced.basePrice], ['Additional charges', priced.extras], ['Item subtotal', priced.unitPrice]].map(([k, v]) => (
            <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd>{money(v as number, c)}</dd></div>
          ))}
          <div className="flex justify-between font-medium"><dt>Total ({line.quantity}×)</dt><dd>{money(priced.lineTotal, c)}</dd></div>
        </dl>
      )}
      {priced?.errors.map((e) => <p key={e} role="alert" className="mt-2 text-sm font-medium">{e}. Edit or remove this meal.</p>)}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Stepper value={line.quantity} min={1} max={20} label={product?.name ?? 'meals'} onChange={(n) => setQty(line.id, n)} />
        <div className="flex gap-2">
          {product && <Link className="btn-ghost" to={`/meal/${line.productId}/customise?line=${line.id}`}>Edit meal</Link>}
          <button className="btn-ghost" onClick={() => setAsking(true)}>Remove</button>
        </div>
      </div>
      <Confirm open={asking} title="Remove this meal from your bag?" action="Remove" onClose={() => setAsking(false)} onConfirm={() => remove(line.id)} />
    </article>
  );
}
