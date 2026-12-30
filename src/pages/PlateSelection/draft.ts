import { useParams, useSearchParams } from 'react-router-dom';
import { useMenu } from '../../store/menu';
import { useCart } from '../../store/cart';
import type { LineConfig } from '../../../shared/types';

/** Draft configuration that survives navigation and refresh; editing starts from the saved line. */
export function useDraft() {
  const id = Number(useParams().id);
  const lineId = useSearchParams()[0].get('line') ?? undefined;
  const product = useMenu((s) => s.menu)!.products.find((p) => p.id === id);
  const key = lineId ? `line:${lineId}` : `product:${id}`;
  const stored = useCart((s) => s.drafts[key]);
  const line = useCart((s) => s.lines.find((l) => l.id === lineId));
  const setDraft = useCart((s) => s.setDraft);
  const base: LineConfig = stored ?? (line ? { productId: line.productId, portionId: line.portionId, selections: line.selections, quantity: line.quantity }
    : { productId: id, portionId: 0, selections: [], quantity: 1 });
  return { product, key, lineId, draft: base, update: (p: Partial<LineConfig>) => setDraft(key, { ...base, ...p }), query: lineId ? `?line=${lineId}` : '' };
}
