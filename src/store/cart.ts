import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LineConfig } from '../../shared/types';
import { uid } from '../utils/money';

export type Line = LineConfig & { id: string };
export interface Customer { customerName: string; phone: string; email?: string; address: string; instructions: string; paymentMethod: string }
interface State {
  lines: Line[];
  drafts: Record<string, LineConfig>;
  area: string; promoCode: string; customer: Customer;
  orders: { id: number; token: string }[];
  fulfilment: 'delivery' | 'pickup';
  favorites: number[];
  toggleFavorite: (id: number) => void;
  pending: { body: string; key: string } | null;
  setDraft: (key: string, c: LineConfig) => void;
  commit: (key: string, lineId?: string) => string;
  setQty: (id: string, quantity: number) => void;
  remove: (id: string) => void;
  set: (p: Partial<Pick<State, 'area' | 'promoCode' | 'customer' | 'pending' | 'fulfilment'>>) => void;
  placed: (o: { id: number; token: string }) => void;
}
export const useCart = create<State>()(persist((set, get) => ({
  lines: [], drafts: {}, area: '', promoCode: '', orders: [], pending: null, fulfilment: 'delivery', favorites: [],
  toggleFavorite: (id) => set((s) => ({ favorites: s.favorites.includes(id) ? s.favorites.filter((x) => x !== id) : [...s.favorites, id] })),
  customer: { customerName: '', phone: '', address: '', instructions: '', paymentMethod: '' },
  setDraft: (key, c) => set((s) => ({ drafts: { ...s.drafts, [key]: c } })),
  commit: (key, lineId) => {
    const { drafts, lines } = get();
    const draft = drafts[key];
    const id = lineId && lines.some((l) => l.id === lineId) ? lineId : uid();
    const line = { ...draft, id };
    const { [key]: _done, ...rest } = drafts;
    set({ drafts: rest, lines: lines.some((l) => l.id === id) ? lines.map((l) => (l.id === id ? line : l)) : [...lines, line] });
    return id;
  },
  setQty: (id, quantity) => set((s) => ({ lines: s.lines.map((l) => (l.id === id ? { ...l, quantity: Math.min(20, Math.max(1, quantity)) } : l)) })),
  remove: (id) => set((s) => ({ lines: s.lines.filter((l) => l.id !== id) })),
  set: (p) => set(p),
  placed: (o) => set((s) => ({ lines: [], drafts: {}, promoCode: '', pending: null, orders: [o, ...s.orders.filter((x) => x.id !== o.id)].slice(0, 20) })),
}), { name: 'platepack-cart', version: 1 }));
