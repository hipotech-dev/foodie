import { describe, expect, it } from 'vitest';
import { discountFor, orderTotal, priceLine } from '../../shared/pricing';
import type { Product } from '../../shared/types';

const opt = (id: number, price: number, extra = {}) => ({ id, name: `O${id}`, price, image: null, maxQty: 2, available: true, variants: [], ...extra });
const product: Product = {
  id: 1, categoryId: 1, name: 'Chicken', description: '', image: null, prepMinutes: 10, featured: false, popular: false, available: true,
  portions: [{ id: 1, name: 'Quarter', description: '', serving: '', price: 300, fill: 40 }, { id: 2, name: 'Half', description: '', serving: '', price: 500, fill: 60 }],
  rules: [{ portionId: 1, groupId: 1, min: 1, max: 3, included: 1 }, { portionId: 2, groupId: 1, min: 1, max: 4, included: 2 }, { portionId: null, groupId: 2, min: 0, max: 2, included: 0 }],
  groups: [
    { id: 1, name: 'Sides', kind: 'side', options: [opt(10, 100), opt(11, 150), opt(12, 100, { available: false })] },
    { id: 2, name: 'Drinks', kind: 'drink', options: [opt(20, 0, { variants: [{ id: 5, name: 'S', price: 80 }, { id: 6, name: 'L', price: 120 }] })] },
  ],
};
const line = (portionId: number, selections: { optionId: number; qty: number; variantId?: number }[], quantity = 1) =>
  priceLine(product, { productId: 1, portionId, selections, quantity });

describe('portion and customisation pricing', () => {
  it('prices each portion', () => {
    expect(line(1, [{ optionId: 10, qty: 1 }]).unitPrice).toBe(300);
    expect(line(2, [{ optionId: 10, qty: 1 }]).unitPrice).toBe(500);
  });
  it('gives the included allowance to the dearest items, regardless of tap order', () => {
    const a = line(1, [{ optionId: 10, qty: 1 }, { optionId: 11, qty: 1 }]);
    const b = line(1, [{ optionId: 11, qty: 1 }, { optionId: 10, qty: 1 }]);
    expect([a.unitPrice, b.unitPrice]).toEqual([400, 400]);
  });
  it('uses the drink size price and multiplies by quantity', () => {
    const r = line(1, [{ optionId: 10, qty: 1 }, { optionId: 20, variantId: 6, qty: 2 }], 3);
    expect(r.lineTotal).toBe((300 + 240) * 3);
    expect(r.errors).toEqual([]);
  });
});
describe('selection limits', () => {
  const bad = (p: number, s: Parameters<typeof line>[1], q = 1) => expect(line(p, s, q).errors.length).toBeGreaterThan(0);
  it('rejects invalid combinations', () => {
    bad(1, []); // required side
    bad(1, [{ optionId: 10, qty: 2 }, { optionId: 11, qty: 2 }]); // group max
    bad(2, [{ optionId: 10, qty: 3 }]); // option max
    bad(1, [{ optionId: 12, qty: 1 }]); // sold out
    bad(1, [{ optionId: 10, qty: 1 }, { optionId: 99, qty: 1 }]); // unknown
    bad(1, [{ optionId: 10, qty: 1 }, { optionId: 20, qty: 1 }]); // missing size
    bad(1, [{ optionId: 10, qty: 1 }, { optionId: 10, qty: 1 }]); // duplicate
    bad(1, [{ optionId: 10, qty: 1 }], 21);
    bad(9, []);
  });
});
describe('cart, discount and delivery maths', () => {
  it('applies discounts safely', () => {
    expect(discountFor(1000, { type: 'percent', value: 10, minSubtotal: 0 })).toBe(100);
    expect(discountFor(1000, { type: 'fixed', value: 5000, minSubtotal: 0 })).toBe(1000);
    expect(discountFor(1000, { type: 'percent', value: 10, minSubtotal: 2000 })).toBe(0);
  });
  it('adds delivery after discount', () => expect(orderTotal(1000, 100, 150)).toBe(1050));
});
