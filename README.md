# PlatePack (sample brand: Maison Plate)

Mobile-first food ordering app: React, TypeScript, Vite, Tailwind, Framer Motion, Zustand, Express, PostgreSQL, Drizzle.

## Run locally (Node 22, PostgreSQL 16)
    npm install
    cp .env.example .env       # set DATABASE_URL and ADMIN_PASSWORD
    npm run db:migrate
    npm run db:seed            # sample menu; prints the admin login
    npm run dev                # app on http://localhost:5173, admin at /admin

## Deploy with Docker
    export DB_PASSWORD=... APP_SECRET=$(openssl rand -hex 32) ADMIN_PASSWORD=...
    docker compose up -d --build
    docker compose exec app npm run db:seed
Put an HTTPS reverse proxy in front of port 4000. Sign-in cookies require HTTPS in production.

## Deploy on Vercel
1. Import this repository at vercel.com/new (commercial use needs the Pro plan).
2. In the project's Storage section add a Postgres database (Neon, Frankfurt region) and a **public** Blob store.
3. Add environment variables: `APP_SECRET` (32+ random characters), `ADMIN_EMAIL`, `ADMIN_PASSWORD` (10+ characters).
   `DATABASE_URL` and the Blob variables are added by the storage connections.
4. Redeploy. The build runs migrations and, on an empty database, adds the sample menu.
5. Sign in at `/admin`. Turn off "Accepting orders" until your real menu is in.

Functions run in Frankfurt (`fra1` in vercel.json); keep the database in the same region.
Preview deployments use whatever database their environment variables point to.

## Tests
    npm test                   # unit + integration. WIPES the database in TEST_DATABASE_URL
    npm run build && ADMIN_PASSWORD=<yours> npm run test:e2e
The e2e test expects a freshly seeded database (it asserts sample prices and places an order).
Run `npx playwright install chromium` once first.

## Layout
    shared/     pricing rules and types used by both sides (server is authoritative)
    server/     routes, services, database schema and seed
    src/        pages, components, animations, stores
    drizzle/    SQL migrations

## Roles
- **admin**: everything.
- **staff**: orders, payment confirmation and the kitchen. No refunds, reports, menu or settings.
- **kitchen**: the kitchen screen only. No prices, phone numbers or addresses.

## API (/api/v1)
Public: GET restaurants, menu, categories, products/:id, products/:id/customizations.
Ordering: POST cart/validate, orders (Idempotency-Key), orders/:id/cancel, payments/initialize, payments/webhook;
GET orders/:id, orders/:id/status (x-order-token).
Auth: POST auth/register, auth/login, auth/logout, auth/forgot, auth/reset; GET auth/me.
Account: PATCH account; POST account/password; GET/POST/DELETE account/addresses; GET account/orders; POST account/orders/:id/cancel.
Admin: /admin/kitchen; /admin/orders and payment confirmation (staff); overview, reports, CSV export, refunds, stock, users, catalogue and settings (admin).
Writes need the header `x-requested-with: platepack` (except the webhook).

## Payments
Cash and manual mobile money work: staff confirm receipt in Admin (a reference is required for mobile money).
Refunds are records of money already returned; the app does not move money. No payment gateway is connected.
A gateway adapter must call payments/webhook with an `x-signature` header
(HMAC-SHA256 of the raw body using PAYMENT_WEBHOOK_SECRET) and body
`{ "reference", "orderNumber", "amount" (cents), "status": "paid" | "failed" }`.

## Messages (optional)
Without these, order messages are recorded as "not sent" and password reset email is unavailable
(an admin can create a reset link under Team).
- Email (Resend): `RESEND_API_KEY`, `EMAIL_FROM`
- SMS (Africa's Talking): `AT_API_KEY`, `AT_USERNAME`
- `APP_URL`: your site address, used in reset links (Vercel fills this in for production).

Both providers are untested against live accounts. Phone numbers starting with 0 are treated as Kenyan (+254).
"Sent" means the provider accepted the message, not that it was delivered.

## Upgrading
Migrations are additive. Vercel preview builds skip migrations unless `ALLOW_PREVIEW_MIGRATE` is set, so give
previews their own database before testing this version there. Back up the database before upgrading production.
Orders placed before stock movements were recorded return no stock when cancelled; adjust those counts by hand.

## Not done yet
- Live payment provider (for example M-Pesa STK push) and automatic payment expiry.
- Push updates: order screens poll every 8 to 15 seconds instead.
- Assigning orders to staff, a "delivery failed" status, customer-specific promotions, loyalty, reviews, multiple branches.
- Food photography: upload in Admin.
- Testing on real iPhone, Android, Firefox, Safari and tablets.
