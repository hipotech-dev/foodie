import { pgTable, serial, integer, text, boolean, timestamp, jsonb, pgEnum, index, uniqueIndex } from 'drizzle-orm/pg-core';

// All money columns are integers in minor units (cents).
export const role = pgEnum('role', ['customer', 'staff', 'admin', 'kitchen']);
export const orderStatus = pgEnum('order_status', ['received', 'confirmed', 'preparing', 'packed', 'out_for_delivery', 'delivered', 'cancelled']);
export const payStatus = pgEnum('payment_status', ['unpaid', 'pending', 'paid', 'failed', 'refunded']);

const id = () => serial('id').primaryKey();
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(), hits: integer('hits').notNull(), resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});
export const users = pgTable('users', {
  id: id(), email: text('email').notNull().unique(), passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(), role: role('role').notNull().default('customer'), phone: text('phone').notNull().default(''), active: boolean('active').notNull().default(true), createdAt: created(),
});
export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
export const passwordResets = pgTable('password_resets', {
  tokenHash: text('token_hash').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
export const customerAddresses = pgTable('customer_addresses', {
  id: id(), userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  address: text('address').notNull(), area: text('area').notNull(), label: text('label').notNull().default('Home'),
  isDefault: boolean('is_default').notNull().default(false), createdAt: created(),
});
export const restaurants = pgTable('restaurants', {
  id: id(), name: text('name').notNull(), tagline: text('tagline').notNull().default(''),
  currency: text('currency').notNull().default('KES'), heroImage: text('hero_image'),
  acceptingOrders: boolean('accepting_orders').notNull().default(true),
  paymentMethods: jsonb('payment_methods').$type<string[]>().notNull().default(['cash', 'mobile_money']),
  mobileMoneyInstructions: text('mobile_money_instructions').notNull().default(''),
  phone: text('phone').notNull().default(''), email: text('email').notNull().default(''), address: text('address').notNull().default(''),
  logo: text('logo'), timezone: text('timezone').notNull().default('Africa/Nairobi'), pickupEnabled: boolean('pickup_enabled').notNull().default(false),
  hours: jsonb('hours').$type<({ open: string; close: string } | null)[]>(),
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
  sort: integer('sort').notNull().default(0), archived: boolean('archived').notNull().default(false),
  dietary: text('dietary').notNull().default(''), allergens: text('allergens').notNull().default(''),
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
  maxQty: integer('max_qty').notNull().default(1), active: boolean('active').notNull().default(true), archived: boolean('archived').notNull().default(false),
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
  quantity: integer('quantity').notNull(), lowAt: integer('low_at').notNull().default(5),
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
  firstOrderOnly: boolean('first_order_only').notNull().default(false), advertise: boolean('advertise').notNull().default(false),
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
  email: text('email').notNull().default(''), fulfilment: text('fulfilment').$type<'delivery' | 'pickup'>().notNull().default('delivery'),
  cancelReason: text('cancel_reason'), riderName: text('rider_name').notNull().default(''), riderPhone: text('rider_phone').notNull().default(''),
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
export const stockMovements = pgTable('stock_movements', {
  id: id(), productId: integer('product_id'), optionId: integer('option_id'), delta: integer('delta').notNull(), balance: integer('balance').notNull(),
  reason: text('reason').$type<'order' | 'cancel' | 'restock' | 'adjust' | 'count' | 'waste'>().notNull(),
  orderId: integer('order_id'), actorId: integer('actor_id'), note: text('note').notNull().default(''), createdAt: created(),
}, (t) => [index('stock_moves_order_idx').on(t.orderId), index('stock_moves_created_idx').on(t.createdAt)]);
export const refunds = pgTable('refunds', {
  id: id(), orderId: integer('order_id').notNull().references(() => orders.id), amount: integer('amount').notNull(),
  reason: text('reason').notNull(), requestKey: text('request_key').notNull().unique(), actorId: integer('actor_id').notNull(), createdAt: created(),
}, (t) => [index('refunds_order_idx').on(t.orderId)]);
export const notifications = pgTable('notifications', {
  id: id(), orderId: integer('order_id'), channel: text('channel').$type<'sms' | 'email'>().notNull(), recipient: text('recipient').notNull(),
  subject: text('subject').notNull(), body: text('body').notNull(),
  status: text('status').$type<'queued' | 'sending' | 'sent' | 'failed' | 'skipped'>().notNull(),
  attempts: integer('attempts').notNull().default(0), error: text('error'), createdAt: created(),
}, (t) => [index('notifications_status_idx').on(t.status), index('notifications_order_idx').on(t.orderId)]);
