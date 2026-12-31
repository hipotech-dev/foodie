// Sample menu so the app can be tried. Everything here is editable in /admin.
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { db, pool, schema: s } = await import('./index.js');

export async function seed(adminPassword: string, adminEmail = 'admin@example.com') {
  if ((await db.select().from(s.restaurants)).length) return false;
  const [r] = await db.insert(s.restaurants).values({ name: 'Maison Plate', tagline: 'Your plate, packed your way.',
    currency: 'KES', mobileMoneyInstructions: 'Send payment to our till (set your number in Admin, Settings).' }).returning();
  await db.insert(s.restaurantLocations).values({ restaurantId: r.id, name: 'Main kitchen', address: 'Set your address' });
  await db.insert(s.users).values({ email: adminEmail, name: 'Owner', role: 'admin', passwordHash: await bcrypt.hash(adminPassword, 12) });
  await db.insert(s.deliveryFees).values([{ area: 'Central', fee: 15000, etaMinutes: 20 }, { area: 'Westlands', fee: 20000, etaMinutes: 30 }, { area: 'Kilimani', fee: 25000, etaMinutes: 35 }]);
  await db.insert(s.promotions).values({ code: 'WELCOME10', type: 'percent', value: 10, minSubtotal: 50000, active: false });
  const [mains, grills] = await db.insert(s.categories).values([{ name: 'Mains', sort: 1 }, { name: 'From the grill', sort: 2 }]).returning();
  const [sides, drinks, sauces] = await db.insert(s.customizationGroups).values([
    { name: 'Sides', kind: 'side' as const, sort: 1 }, { name: 'Drinks', kind: 'drink' as const, sort: 2 }, { name: 'Sauces', kind: 'sauce' as const, sort: 3 }]).returning();
  await db.insert(s.customizationOptions).values([
    ...['Rice', 'Chips', 'Salad', 'Vegetables'].map((name) => ({ groupId: sides.id, name, price: 12000, maxQty: 2 })),
    ...['Tomato', 'Chilli', 'Garlic mayo'].map((name) => ({ groupId: sauces.id, name, price: 4000, maxQty: 3 }))]);
  const bev = await db.insert(s.customizationOptions).values(['Fresh passion juice', 'Soda', 'Water'].map((name) => ({ groupId: drinks.id, name, price: 0, maxQty: 4 }))).returning();
  await db.insert(s.productVariants).values(bev.flatMap((o, i) => {
    const base = [15000, 8000, 6000][i];
    return [{ optionId: o.id, name: '300 ml', price: base }, { optionId: o.id, name: '500 ml', price: base + 5000 }];
  }));
  const meals = [
    { categoryId: grills.id, name: 'Charcoal Chicken', description: 'Marinated overnight, grilled over charcoal.', prepMinutes: 20, featured: true, popular: true, base: 35000 },
    { categoryId: grills.id, name: 'Beef Nyama Choma', description: 'Slow roasted beef with sea salt.', prepMinutes: 30, featured: false, popular: true, base: 45000 },
    { categoryId: mains.id, name: 'Coconut Fish', description: 'Tilapia simmered in coconut and lime.', prepMinutes: 25, featured: true, popular: false, base: 48000 },
    { categoryId: mains.id, name: 'Beef Pilau', description: 'Spiced rice cooked with tender beef.', prepMinutes: 15, featured: false, popular: true, base: 30000 },
  ];
  for (const { base, ...m } of meals) {
    const [p] = await db.insert(s.products).values(m).returning();
    const z = await db.insert(s.portionSizes).values([
      { productId: p.id, name: 'Quarter Plate', description: 'A light meal', serving: 'Serves 1', price: base, fill: 45, sort: 1 },
      { productId: p.id, name: 'Half Plate', description: 'A generous serving', serving: 'Serves 1 to 2', price: Math.round(base * 1.6), fill: 65, sort: 2 },
      { productId: p.id, name: 'Whole Plate', description: 'Made for sharing', serving: 'Serves 2 to 3', price: base * 3, fill: 88, sort: 3 }]).returning();
    await db.insert(s.productCustomizationRules).values(z.flatMap((portion, i) => [
      { productId: p.id, portionId: portion.id, groupId: sides.id, min: 1, max: 4, included: i + 1 },
      { productId: p.id, portionId: portion.id, groupId: drinks.id, min: 0, max: 4, included: 0 },
      { productId: p.id, portionId: portion.id, groupId: sauces.id, min: 0, max: 5, included: i === 2 ? 2 : 1 }]));
  }
  return true;
}

if (process.argv[1]?.endsWith('seed.ts')) {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production' && !process.env.ALLOW_PREVIEW_MIGRATE) process.exit(0);
  const given = process.env.ADMIN_PASSWORD;
  // Hosted builds keep logs, so never generate or print a password there.
  if (process.env.VERCEL && (!given || given.length < 10)) {
    if (!(await db.select().from(s.restaurants)).length) {
      console.error('Set ADMIN_PASSWORD (10+ characters) in the Vercel environment variables, then redeploy.');
      process.exitCode = 1;
    }
  } else {
    const password = given || randomBytes(9).toString('base64url');
    const email = (process.env.ADMIN_EMAIL || 'admin@example.com').toLowerCase();
    const done = await seed(password, email);
    console.log(!done ? 'Already seeded, nothing changed.' : given ? `Seeded. Admin: ${email}` : `Seeded. Admin: ${email}  Password: ${password}`);
  }
  await pool.end();
}
