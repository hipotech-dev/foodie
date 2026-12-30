// Single source of pricing truth: the server is authoritative, the client uses it for instant preview.
import type { LineConfig, PricedChoice, PricedLine, Product, Rule } from './types.js';

export const MAX_LINE_QTY = 20;

export function rulesFor(product: Product, portionId: number): Rule[] {
  return product.groups.flatMap((g) => {
    const own = product.rules.find((r) => r.groupId === g.id && r.portionId === portionId);
    const any = product.rules.find((r) => r.groupId === g.id && r.portionId === null);
    return own ?? any ?? [];
  });
}

export function priceLine(product: Product, config: LineConfig): PricedLine {
  const errors: string[] = [];
  const portion = product.portions.find((p) => p.id === config.portionId);
  if (!product.available) errors.push(`${product.name} is currently unavailable`);
  if (!portion) errors.push('Choose a plate size');
  if (!Number.isInteger(config.quantity) || config.quantity < 1 || config.quantity > MAX_LINE_QTY)
    errors.push(`Quantity must be between 1 and ${MAX_LINE_QTY}`);

  const rules = portion ? rulesFor(product, portion.id) : [];
  const choices: PricedChoice[] = [];
  const seen = new Set<string>();
  const used = new Set<number>();

  for (const rule of rules) {
    const group = product.groups.find((g) => g.id === rule.groupId)!;
    const units: number[] = []; // index into choices, one entry per selected unit
    for (const sel of config.selections) {
      const option = group.options.find((o) => o.id === sel.optionId);
      if (!option) continue;
      used.add(sel.optionId);
      const key = `${sel.optionId}:${sel.variantId ?? ''}`;
      if (seen.has(key)) { errors.push(`${option.name} is listed twice`); continue; }
      seen.add(key);
      if (!option.available) errors.push(`${option.name} is sold out`);
      const variant = option.variants.find((v) => v.id === sel.variantId);
      if (option.variants.length ? !variant : sel.variantId !== undefined) errors.push(`Choose a size for ${option.name}`);
      const total = config.selections.filter((s) => s.optionId === option.id).reduce((n, s) => n + s.qty, 0);
      if (!Number.isInteger(sel.qty) || sel.qty < 1 || total > option.maxQty) {
        errors.push(`${option.name}: maximum ${option.maxQty}`); continue;
      }
      const index = choices.push({
        optionId: option.id, kind: group.kind, name: option.name, variantName: variant?.name ?? null,
        qty: sel.qty, unitPrice: variant?.price ?? option.price, charged: 0,
      }) - 1;
      for (let i = 0; i < sel.qty; i++) units.push(index);
    }
    if (units.length < rule.min) errors.push(`Choose at least ${rule.min} from ${group.name}`);
    if (units.length > rule.max) errors.push(`Choose at most ${rule.max} from ${group.name}`);
    // The included allowance covers the most expensive units, so tap order never changes the price.
    units.sort((a, b) => choices[b].unitPrice - choices[a].unitPrice);
    units.slice(rule.included).forEach((i) => { choices[i].charged += choices[i].unitPrice; });
  }
  if (portion && config.selections.some((s) => !used.has(s.optionId))) errors.push('A selected item is no longer offered');

  const basePrice = portion?.price ?? 0;
  const extras = choices.reduce((n, c) => n + c.charged, 0);
  const unitPrice = basePrice + extras;
  return {
    productId: product.id, productName: product.name, portionName: portion?.name ?? '', basePrice, extras,
    unitPrice, quantity: config.quantity, lineTotal: unitPrice * config.quantity, choices, errors,
  };
}

export interface Promo { type: 'percent' | 'fixed'; value: number; minSubtotal: number }
export function discountFor(subtotal: number, promo: Promo | null): number {
  if (!promo || subtotal < promo.minSubtotal) return 0;
  const raw = promo.type === 'percent' ? Math.floor((subtotal * Math.min(promo.value, 100)) / 100) : promo.value;
  return Math.min(raw, subtotal);
}
export const orderTotal = (subtotal: number, discount: number, deliveryFee: number) => subtotal - discount + deliveryFee;
