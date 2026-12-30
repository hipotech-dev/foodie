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

## API (/api/v1)
GET restaurants, menu, categories, products/:id, products/:id/customizations
POST cart/validate, orders (Idempotency-Key), payments/initialize, payments/webhook
GET orders/:id, orders/:id/status (x-order-token)
POST auth/register, auth/login, auth/logout; GET auth/me, customer/orders
/admin/*: orders (staff or admin); catalogue, stock, upload, settings, users, reports (admin)
Writes need the header `x-requested-with: platepack` (except the webhook).

## Payments
Cash and manual mobile money work: staff confirm receipt in Admin. No payment gateway is connected.
A gateway adapter must call payments/webhook with an `x-signature` header
(HMAC-SHA256 of the raw body using PAYMENT_WEBHOOK_SECRET) and body
`{ "reference", "orderNumber", "amount" (cents), "status": "paid" | "failed" }`.

## Not done yet
- Food photography: upload in Admin (Meals, Add-ons, Settings).
- Live payment provider (for example M-Pesa STK push).
- Customer sign-in screens and server-side cart sync (the account API exists).
- Without a Blob store (Docker, local), images are on local disk. Redis is not used.
- Hosting, HTTPS and off-site backups.
- Single restaurant and kitchen.
- Testing on real iPhone, Android, Firefox, Safari and tablets.
- Order numbers and daily reports use UTC dates.
