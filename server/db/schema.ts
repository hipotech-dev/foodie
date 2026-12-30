import { pgTable, serial, integer, text, boolean, timestamp, jsonb, pgEnum, index, uniqueIndex } from 'drizzle-orm/pg-core';

// All money columns are integers in minor units (cents).
export const role = pgEnum('role', ['customer', 'staff', 'admin']);
export const orderStatus = pgEnum('order_status', ['received', 'preparing', 'packed', 'out_for_delivery', 'delivered', 'cancelled']);
export const payStatus = pgEnum('payment_status', ['unpaid', 'pending', 'paid', 'failed']);

const id = () => serial('id').primaryKey();
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(), hits: integer('hits').notNull(), resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});
export const users = pgTable('users', {
  id: id(), email: text('email').notNull().unique(), passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(), role: role('role').notNull().default('customer'), createdAt: created(),
});
export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
export const customerAddresses = pgTable('customer_addresses', {
  id: id(), userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  address: text('address').notNull(), area: text('area').notNull(), createdAt: created(),
});
export const restaurants = pgTable('restaurants', {
  id: id(), name: text('name').notNull(), tagline: text('tagline').notNull().default(''),
  currency: text('currency').notNull().default('KES'), heroImage: text('hero_image'),
  acceptingOrders: boolean('accepting_orders').notNull().default(true),
  paymentMethods: jsonb('payment_methods').$type<string[]>().notNull().default(['cash', 'mobile_money']),
  mobileMoneyInstructions: text('mobile_money_instructions').notNull().default(''),
});
export const restaurantLocations = pgTable('restaurant_locations', {
  id: id(), restaurantId: integer('restaurant_id').notNull().references(() => restaurants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(), address: text('address').notNull(), phone: text('phone').notNull().default(''),
});
export const categories = pgTable('categories', {
  id: id(), name: text('name').notNull(), sort: integer('sort').notNull().default(0), active: boolean('active').notNull().default(true),
});
export const products = pgTable('products', {
  id: id(), categoryId: integer('category_id').notNull().references(() => categories.id),
  name: text('name').notNull(), description: text('description').notNull().default(''),
  image: text('image'), prepMinutes: integer('prep_minutes'), featured: boolean('featured').notNull().default(false),
  popular: boolean('popular').notNull().default(false), active: boolean('active').notNull().default(true),
}, (t) => [index('products_category_idx').on(t.categoryId)]);
export const portionSizes = pgTable('portion_sizes', {
  id: id(), productId: integer('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(), description: text('description').notNull().default(''), serving: text('serving').notNull().default(''),
  price: integer('price').notNull(), fill: integer('fill').notNull().default(60), sort: integer('sort').notNull().default(0),
  active: boolean('active').notNull().default(true),
});
export const customizationGroups = pgTable('customization_groups', {
  id: id(), name: text('name').notNull(), kind: text('kind').$type<'side' | 'drink' | 'sauce'>().notNull(), sort: integer('sort').notNull().default(0),
});
export const customizationOptions = pgTable('customization_options', {
  id: id(), groupId: integer('group_id').notNull().references(() => customizationGroups.id, { onDelete: 'cascade' }),
  name: text('name').notNull(), price: integer('price').notNull().default(0), image: text('image'),
  maxQty: integer('max_qty').notNull().default(1), active: boolean('active').notNull().default(true),
});
export const productVariants = pgTable('product_variants', {
  id: id(), optionId: integer('option_id').notNull().references(() => customizationOptions.id, { onDelete: 'cascade' }),
  name: text('name').notNull(), price: integer('price').notNull(), active: boolean('active').notNull().default(true),
});
export const productCustomizationRules = pgTable('product_customization_rules', {
  id: id(), productId: integer('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  portionId: integer('portion_id').references(() => portionSizes.id, { onDelete: 'cascade' }),
  groupId: integer('group_id').notNull().references(() => customizationGroups.id, { onDelete: 'cascade' }),
  min: integer('min').notNull().default(0), max: integer('max').notNull().default(1), included: integer('included').notNull().default(0),
});
export const inventory = pgTable('inventory', {
  id: id(), productId: integer('product_id').references(() => products.id, { onDelete: 'cascade' }),
  optionId: integer('option_id').references(() => customizationOptions.id, { onDelete: 'cascade' }),
  quantity: integer('quantity').notNull(),
}, (t) => [uniqueIndex('inv_product').on(t.productId), uniqueIndex('inv_option').on(t.optionId)]);
export const deliveryFees = pgTable('delivery_fees', {
  id: id(), area: text('area').notNull().unique(), fee: integer('fee').notNull(), etaMinutes: integer('eta_minutes'),
  active: boolean('active').notNull().default(true),
});
export const promotions = pgTable('promotions', {
  id: id(), code: text('code').notNull().unique(), type: text('type').$type<'percent' | 'fixed'>().notNull(),
  value: integer('value').notNull(), minSubtotal: integer('min_subtotal').notNull().default(0),
  usageLimit: integer('usage_limit'), used: integer('used').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }), active: boolean('active').notNull().default(true),
});
export const orders = pgTable('orders', {
  id: id(), number: text('number').notNull().unique(), userId: integer('user_id').references(() => users.id),
  idempotencyKey: text('idempotency_key').notNull().unique(), requestHash: text('request_hash').notNull(),
  customerName: text('customer_name').notNull(), phone: text('phone').notNull(), address: text('address').notNull(),
  area: text('area').notNull(), instructions: text('instructions').notNull().default(''),
  paymentMethod: text('payment_method').notNull(), paymentStatus: payStatus('payment_status').notNull().default('unpaid'),
  status: orderStatus('status').notNull().default('received'),
  subtotal: integer('subtotal').notNull(), deliveryFee: integer('delivery_fee').notNull(), discount: integer('discount').notNull(),
  total: integer('total').notNull(), promoCode: text('promo_code'), currency: text('currency').notNull(),
  etaMinutes: integer('eta_minutes'), createdAt: created(),
}, (t) => [index('orders_created_idx').on(t.createdAt), index('orders_user_idx').on(t.userId)]);
// Snapshots: names and prices are copied so history survives menu edits.
export const orderItems = pgTable('order_items', {
  id: id(), orderId: integer('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  productId: integer('product_id').notNull(), productName: text('product_name').notNull(), portionName: text('portion_name').notNull(),
  basePrice: integer('base_price').notNull(), unitPrice: integer('unit_price').notNull(), quantity: integer('quantity').notNull(),
  lineTotal: integer('line_total').notNull(),
}, (t) => [index('order_items_order_idx').on(t.orderId)]);
export const orderItemCustomizations = pgTable('order_item_customizations', {
  id: id(), orderItemId: integer('order_item_id').notNull().references(() => orderItems.id, { onDelete: 'cascade' }),
  optionId: integer('option_id').notNull(), kind: text('kind').notNull(), name: text('name').notNull(),
  variantName: text('variant_name'), qty: integer('qty').notNull(), unitPrice: integer('unit_price').notNull(), charged: integer('charged').notNull(),
}, (t) => [index('oic_item_idx').on(t.orderItemId)]);
export const payments = pgTable('payments', {
  id: id(), orderId: integer('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  method: text('method').notNull(), amount: integer('amount').notNull(), status: payStatus('status').notNull().default('pending'),
  idempotencyKey: text('idempotency_key').notNull().unique(), providerRef: text('provider_ref').unique(), createdAt: created(),
});
export const orderStatusHistory = pgTable('order_status_history', {
  id: id(), orderId: integer('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  status: orderStatus('status').notNull(), actorId: integer('actor_id'), createdAt: created(),
});
export const auditLog = pgTable('audit_log', {
  id: id(), userId: integer('user_id').notNull(), action: text('action').notNull(), detail: jsonb('detail'), createdAt: created(),
});
