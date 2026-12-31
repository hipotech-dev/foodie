import { useEffect, useState } from 'react';
import { useCart } from '../../store/cart';
import { useMenu } from '../../store/menu';
import { api } from '../../services/api';
import type { Quote } from '../../../server/services/orders';

/** Server-authoritative totals for the current bag, debounced. */
export function useQuote() {
  const { lines, area, promoCode, fulfilment, customer } = useCart();
  const pickup = fulfilment === 'pickup' && !!useMenu.getState().menu?.restaurant.pickupEnabled;
  const phone = customer.phone.replace(/\D/g, '').length >= 9 ? customer.phone : undefined;
  const menu = useMenu((s) => s.menu);
  const [state, setState] = useState<{ quote: Quote | null; error: string | null; loading: boolean }>({ quote: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!lines.length) return;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    const t = setTimeout(() => {
      api<Quote>('/cart/validate', { method: 'POST', body: { items: lines.map(({ id: _i, ...l }) => l), area: area || undefined, promoCode: promoCode || undefined, fulfilment: pickup ? 'pickup' : 'delivery', phone } })
        .then((quote) => live && setState({ quote, error: null, loading: false }))
        .catch((e) => live && setState({ quote: null, error: e.message, loading: false }));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [lines, area, promoCode, pickup, phone, menu, tick]);
  return { ...state, retry: () => setTick((n) => n + 1) };
}
