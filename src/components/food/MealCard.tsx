import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { Product } from '../../../shared/types';
import { money } from '../../utils/money';
import { FoodImage } from './FoodImage';

export function MealCard({ p, currency }: { p: Product; currency: string }) {
  const from = p.portions.length ? Math.min(...p.portions.map((x) => x.price)) : 0;
  const body = (
    <motion.article className="card flex h-full gap-4 md:flex-col" initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
      <FoodImage src={p.image} alt={p.name} className="h-24 w-24 shrink-0 rounded-2xl md:aspect-[4/3] md:h-auto md:w-full" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h3>{p.name}</h3>
        <p className="muted line-clamp-2">{p.description}</p>
        <div className="mt-auto flex items-end justify-between pt-2">
          <p><span className="font-medium">From {money(from, currency)}</span>{p.prepMinutes ? <span className="muted"> · {p.prepMinutes} min</span> : null}</p>
          <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-black text-white">+</span>
        </div>
        <p className="muted">{[p.portions.length > 1 ? `${p.portions.length} plate sizes` : '', p.dietary].filter(Boolean).join(' · ')}</p>
        {!p.available && <p className="muted">Sold out</p>}
      </div>
    </motion.article>
  );
  return p.available ? <Link to={`/meal/${p.id}`} aria-label={`Customise ${p.name}`}>{body}</Link> : <div aria-disabled className="opacity-50">{body}</div>;
}
