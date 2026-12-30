import type { Quote } from '../../../server/services/orders';
import { money } from '../../utils/money';
import { Price } from '../ui';

export function Totals({ q, currency, hasArea }: { q: Quote; currency: string; hasArea: boolean }) {
  return (
    <dl className="card space-y-2">
      <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{money(q.subtotal, currency)}</dd></div>
      {q.discount > 0 && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd>−{money(q.discount, currency)}</dd></div>}
      <div className="flex justify-between"><dt className="text-muted">Delivery</dt><dd>{hasArea ? money(q.deliveryFee, currency) : 'Choose area'}</dd></div>
      <div className="flex justify-between border-t border-line pt-2 text-lg font-medium"><dt>Total</dt><dd><Price value={q.total} currency={currency} /></dd></div>
    </dl>
  );
}
