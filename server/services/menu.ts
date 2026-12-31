import { asc } from 'drizzle-orm';
import { db, schema as s } from '../db/index.js';
import { isOpen } from '../../shared/hours.js';
import type { Menu, Product } from '../../shared/types.js';
import { HttpError } from '../lib/http.js';

type Exec = Pick<typeof db, 'select'>;

export async function loadMenu(x: Exec = db): Promise<Menu> {
  // Sequential on purpose: inside a transaction all queries share one connection.
  const rest = await x.select().from(s.restaurants).limit(1);
  const cats = await x.select().from(s.categories).orderBy(asc(s.categories.sort), asc(s.categories.id));
  const prods = await x.select().from(s.products).orderBy(asc(s.products.sort), asc(s.products.id));
  const portions = await x.select().from(s.portionSizes).orderBy(asc(s.portionSizes.sort), asc(s.portionSizes.id));
  const groups = await x.select().from(s.customizationGroups).orderBy(asc(s.customizationGroups.sort), asc(s.customizationGroups.id));
  const options = await x.select().from(s.customizationOptions).orderBy(asc(s.customizationOptions.id));
  const variants = await x.select().from(s.productVariants).orderBy(asc(s.productVariants.price));
  const rules = await x.select().from(s.productCustomizationRules);
  const stock = await x.select().from(s.inventory);
  const fees = await x.select().from(s.deliveryFees).orderBy(asc(s.deliveryFees.area));
  const promos = await x.select().from(s.promotions);
  const r = rest[0];
  if (!r) throw new HttpError(503, 'NOT_CONFIGURED', 'Restaurant is not set up yet. Run the seed script.');

  const activeCats = cats.filter((c) => c.active);
  const soldOut = (key: 'productId' | 'optionId', id: number) => stock.some((i) => i[key] === id && i.quantity <= 0);

  const products: Product[] = prods
    .filter((p) => p.active && !p.archived && activeCats.some((c) => c.id === p.categoryId))
    .map((p) => {
      const own = portions.filter((z) => z.productId === p.id && z.active);
      const myRules = rules.filter((q) => q.productId === p.id);
      return {
        id: p.id, categoryId: p.categoryId, name: p.name, description: p.description, image: p.image,
        prepMinutes: p.prepMinutes, featured: p.featured, popular: p.popular, dietary: p.dietary, allergens: p.allergens,
        available: own.length > 0 && !soldOut('productId', p.id),
        portions: own.map(({ id, name, description, serving, price, fill }) => ({ id, name, description, serving, price, fill })),
        rules: myRules.map(({ portionId, groupId, min, max, included }) => ({ portionId, groupId, min, max, included })),
        groups: groups.filter((g) => myRules.some((q) => q.groupId === g.id)).map((g) => ({
          id: g.id, name: g.name, kind: g.kind,
          options: options.filter((o) => o.groupId === g.id && o.active && !o.archived).map((o) => ({
            id: o.id, name: o.name, price: o.price, image: o.image, maxQty: o.maxQty, available: !soldOut('optionId', o.id),
            variants: variants.filter((v) => v.optionId === o.id && v.active).map(({ id, name, price }) => ({ id, name, price })),
          })),
        })),
      };
    });

  return {
    restaurant: {
      name: r.name, tagline: r.tagline, currency: r.currency, heroImage: r.heroImage, acceptingOrders: r.acceptingOrders,
      paymentMethods: r.paymentMethods, mobileMoneyInstructions: r.mobileMoneyInstructions,
      open: r.acceptingOrders && isOpen(r.hours, r.timezone), pickupEnabled: r.pickupEnabled,
      phone: r.phone, email: r.email, address: r.address, logo: r.logo,
      promotions: promos.filter((p) => p.active && p.advertise && (!p.expiresAt || p.expiresAt > new Date()) && (p.usageLimit === null || p.used < p.usageLimit))
        .map(({ code, type, value, minSubtotal, firstOrderOnly }) => ({ code, type, value, minSubtotal, firstOrderOnly })),
      areas: fees.filter((f) => f.active).map(({ area, fee, etaMinutes }) => ({ area, fee, etaMinutes })),
    },
    categories: activeCats.map(({ id, name }) => ({ id, name })),
    products,
  };
}
