import { useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { priceLine, rulesFor } from '../../../shared/pricing';
import type { Kind, Option, Selection } from '../../../shared/types';
import { useMenu } from '../../store/menu';
import { useCart } from '../../store/cart';
import { Empty, Header, Price, Stepper } from '../../components/ui';
import { PlateView } from '../../components/food/PlateView';
import { FoodImage } from '../../components/food/FoodImage';
import { FlyToPlate, type Flight } from '../../animations/FlyToPlate';
import { money } from '../../utils/money';
import { useDraft } from '../PlateSelection/draft';

const TABS: { kind: Kind; label: string }[] = [{ kind: 'side', label: 'Sides' }, { kind: 'drink', label: 'Drinks' }, { kind: 'sauce', label: 'Sauces' }];

export default function Customization() {
  const currency = useMenu((s) => s.menu)!.restaurant.currency;
  const { product, draft, update, key, lineId, query } = useDraft();
  const commit = useCart((s) => s.commit);
  const nav = useNavigate();
  const [tab, setTab] = useState<Kind>('side');
  const [flights, setFlights] = useState<Flight[]>([]);
  const [sizes, setSizes] = useState<Record<number, number>>({});
  const plate = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const saved = useRef(false);

  if (!product?.available) return <Empty title="This meal is not available"><Link to="/menu" className="btn">Back to menu</Link></Empty>;
  // `saved` stops the redirect firing while we navigate away after the draft is cleared.
  if (!product.portions.some((p) => p.id === draft.portionId)) return saved.current ? null : <Navigate to={`/meal/${product.id}${query}`} replace />;

  const priced = priceLine(product, draft);
  const rules = rulesFor(product, draft.portionId);
  const tabs = TABS.filter((t) => product.groups.some((g) => g.kind === t.kind && rules.some((r) => r.groupId === g.id)));
  const active = tabs.some((t) => t.kind === tab) ? tab : tabs[0]?.kind;

  function change(option: Option, variantId: number | undefined, qty: number, el: HTMLElement | null) {
    const same = (s: Selection) => s.optionId === option.id && s.variantId === variantId;
    const before = draft.selections.find(same)?.qty ?? 0;
    const next = draft.selections.filter((s) => !same(s));
    if (qty > 0) next.push({ optionId: option.id, variantId, qty });
    update({ selections: next });
    if (qty > before && el && plate.current && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setFlights((f) => [...f, { key: ++seq.current, image: option.image, name: option.name, from: el.getBoundingClientRect(), to: plate.current!.getBoundingClientRect() }]);
      navigator.vibrate?.(10);
    }
  }
  function pack() {
    saved.current = true;
    const id = commit(key, lineId);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    nav(calm ? `/added/${id}` : `/packing/${id}`, { replace: true });
  }

  return (
    <>
      <Header title="Customise your meal" />
      <div className="md:grid md:grid-cols-2 md:items-start md:gap-12">
        <div className="sticky top-0 z-10 -mx-5 bg-bg px-5 pb-2 md:top-6 md:mx-0 md:px-0">
          <div className="mx-auto w-[230px] md:w-full"><PlateView ref={plate} product={product} portionId={draft.portionId} selections={draft.selections} /></div>
        </div>
        <div>
          <div role="tablist" className="mb-4 flex rounded-full bg-card p-1">
            {tabs.map((t) => <button key={t.kind} role="tab" aria-selected={active === t.kind} onClick={() => setTab(t.kind)} className={`min-h-11 flex-1 rounded-full font-medium ${active === t.kind ? 'bg-black text-white' : ''}`}>{t.label}</button>)}
          </div>
          {product.groups.filter((g) => g.kind === active).map((g) => {
            const rule = rules.find((r) => r.groupId === g.id);
            if (!rule) return null;
            const total = draft.selections.filter((s) => g.options.some((o) => o.id === s.optionId)).reduce((n, s) => n + s.qty, 0);
            return (
              <section key={g.id} role="tabpanel" className="mb-4">
                <p className="muted mb-2">{rule.min ? `Required: at least ${rule.min}` : 'Optional'} · up to {rule.max}{rule.included ? ` · ${rule.included} included` : ''} · {total} selected</p>
                <ul className="space-y-2">
                  {g.options.map((o) => {
                    const variantId = o.variants.length ? (sizes[o.id] ?? draft.selections.find((s) => s.optionId === o.id)?.variantId ?? o.variants[0].id) : undefined;
                    const qty = draft.selections.find((s) => s.optionId === o.id && s.variantId === variantId)?.qty ?? 0;
                    const optionTotal = draft.selections.filter((s) => s.optionId === o.id).reduce((n, s) => n + s.qty, 0);
                    const max = qty + Math.max(0, Math.min(rule.max - total, o.maxQty - optionTotal));
                    const price = o.variants.find((v) => v.id === variantId)?.price ?? o.price;
                    return (
                      <li key={o.id} className={`card flex items-center gap-3 !p-3 border-2 ${optionTotal ? 'border-ink' : 'border-transparent'} ${o.available ? '' : 'opacity-50'}`}>
                        <FoodImage src={o.image} alt={o.name} sizes="56px" className="h-14 w-14 shrink-0 rounded-full" />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{o.name}</p>
                          <p className="muted">{!o.available ? 'Sold out' : price === 0 ? 'No extra cost' : rule.included > 0 ? `Included or +${money(price, currency)}` : `+${money(price, currency)}`}</p>
                          {o.variants.length > 0 && (
                            <select className="mt-1 rounded-full border border-line bg-card px-3 py-1 text-sm" aria-label={`${o.name} size`} value={variantId} onChange={(e) => setSizes({ ...sizes, [o.id]: Number(e.target.value) })}>
                              {o.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                            </select>
                          )}
                        </div>
                        <Stepper value={qty} max={o.available ? max : qty} label={o.name} onChange={(n, el) => change(o, variantId, n, el)} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto max-w-[440px]">
          {priced.errors[0] && <p className="muted mb-2 text-center" role="status">{priced.errors[0]}</p>}
          <div className="flex items-center gap-3">
            <Stepper value={draft.quantity} min={1} max={20} label="meals" onChange={(quantity) => update({ quantity })} />
            <button className="btn flex-1 !px-3" disabled={priced.errors.length > 0} onClick={pack}>{lineId ? 'Save' : 'Pack it'} <Price value={priced.lineTotal} currency={currency} /></button>
          </div>
        </div>
      </div>
      <FlyToPlate flights={flights} done={(k) => setFlights((f) => f.filter((x) => x.key !== k))} />
    </>
  );
}
