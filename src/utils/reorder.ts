import type { Menu } from '../../shared/types';
import { priceLine } from '../../shared/pricing';
import { useCart } from '../store/cart';
import type { getOrders } from '../../server/services/orders';

export type Order = Awaited<ReturnType<typeof getOrders>>[number];

/** Rebuilds past meals against today's menu and prices; anything no longer valid is skipped. */
export function reorder(order: Order, menu: Menu) {
  let added = 0;
  for (const item of order.items) {
    const product = menu.products.find((p) => p.id === item.productId);
    const portion = product?.portions.find((p) => p.name === item.portionName);
    if (!product || !portion) continue;
    const selections = item.choices.map((c) => {
      const option = product.groups.flatMap((g) => g.options).find((o) => o.id === c.optionId);
      return { optionId: c.optionId, qty: c.qty, variantId: option?.variants.find((v) => v.name === c.variantName)?.id };
    });
    const line = { productId: product.id, portionId: portion.id, quantity: item.quantity, selections };
    if (priceLine(product, line).errors.length) continue;
    const key = `reorder:${item.id}`;
    useCart.getState().setDraft(key, line);
    useCart.getState().commit(key);
    added++;
  }
  return { added, skipped: order.items.length - added };
}
