import { motion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { FoodImage } from '../components/food/FoodImage';

export interface Flight { key: number; image: string | null; name: string; from: DOMRect; to: DOMRect }

/** Decorative only: selection state is already updated before this renders. */
export function FlyToPlate({ flights, done }: { flights: Flight[]; done: (key: number) => void }) {
  return createPortal(flights.map((f) => (
    <motion.div key={f.key} aria-hidden className="pointer-events-none fixed left-0 top-0 z-50 h-14 w-14"
      initial={{ x: f.from.x + f.from.width / 2 - 28, y: f.from.y + f.from.height / 2 - 28, scale: 0.8, opacity: 1 }}
      animate={{ x: f.to.x + f.to.width / 2 - 28, y: f.to.y + f.to.height / 2 - 28, scale: 1.25, opacity: 0 }}
      transition={{ duration: 0.55, ease: [0.4, 0, 0.2, 1], opacity: { delay: 0.4, duration: 0.15 } }}
      onAnimationComplete={() => done(f.key)}>
      <FoodImage src={f.image} alt={f.name} sizes="56px" eager className="h-14 w-14 rounded-full shadow-soft" />
    </motion.div>
  )), document.body);
}
