import { forwardRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Product, Selection } from '../../../shared/types';
import { FoodImage } from './FoodImage';

/** Draws exactly what is selected: one element per unit of each side or sauce; drinks sit beside the plate. */
export const PlateView = forwardRef<HTMLDivElement, { product: Product; portionId: number; selections: Selection[] }>(
  function PlateView({ product, portionId, selections }, ref) {
    const portion = product.portions.find((p) => p.id === portionId);
    const units = selections.flatMap((s) => {
      for (const g of product.groups) {
        const o = g.options.find((x) => x.id === s.optionId);
        if (o) return Array.from({ length: s.qty }, (_, i) => ({ key: `${o.id}-${s.variantId ?? 0}-${i}`, kind: g.kind, name: o.name, image: o.image }));
      }
      return [];
    });
    const onPlate = units.filter((u) => u.kind !== 'drink');
    const drinks = units.filter((u) => u.kind === 'drink');
    const size = portion?.fill ?? 60;
    const label = [`${product.name}, ${portion?.name ?? ''}`, ...units.map((u) => u.name)].join(', ');

    return (
      <div className="relative mx-auto w-full max-w-[340px]" aria-label={`Your plate: ${label}`} role="group">
        <div ref={ref} className="relative aspect-square rounded-full bg-white shadow-[0_18px_40px_rgba(0,0,0,0.12)]">
          <div className="absolute inset-[7%] rounded-full border border-line" />
          <motion.div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" initial={false} animate={{ width: `${size * 0.72}%`, height: `${size * 0.72}%` }}>
            <FoodImage src={product.image} alt={product.name} eager className="h-full w-full rounded-full" />
          </motion.div>
          <AnimatePresence>
            {onPlate.map((u, i) => {
              const angle = (i / Math.max(onPlate.length, 6)) * Math.PI * 2 - Math.PI / 2;
              const d = u.kind === 'sauce' ? 17 : 27;
              return (
                <motion.div key={u.key} className="absolute" style={{ width: `${d}%`, height: `${d}%` }}
                  initial={{ opacity: 0, scale: 0.5, left: `${50 - d / 2}%`, top: `${50 - d / 2}%` }}
                  animate={{ opacity: 1, scale: 1, left: `${50 + Math.cos(angle) * 34 - d / 2}%`, top: `${50 + Math.sin(angle) * 34 - d / 2}%` }}
                  exit={{ opacity: 0, scale: 0.4 }} transition={{ type: 'spring', stiffness: 240, damping: 24, delay: 0.25 }}>
                  <FoodImage src={u.image} alt={u.name} sizes="96px" eager className="h-full w-full rounded-full ring-2 ring-white shadow-soft" />
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
        <div className="mt-2 flex min-h-11 justify-center gap-2">
          <AnimatePresence>
            {drinks.map((u) => (
              <motion.div key={u.key} initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: 0.25 }}>
                <FoodImage src={u.image} alt={u.name} sizes="48px" eager className="h-11 w-11 rounded-full ring-2 ring-white" />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    );
  });
