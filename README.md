# Warehouse OS

A single source of truth for accounting and product tracking, for consignment sellers.

A supplier sends stock to a partner who sells it on live-selling sites, and the
two split the sales. Warehouse OS keeps one shared record of it, so both sides
see the same numbers:

- **Stock.** Deliveries are received into warehouses from their manifests. Every
  unit is a movement (received, processed, sold), and stock is always worked out
  from those movements, never typed in. Models roll up under a master SKU.
- **Sales.** The seller's daily sales report (a PDF) is pushed or uploaded and
  read line by line. Each listing name is linked to a product once, bundles
  included, and matches by itself from then on. The selling site is detected per
  order, and an order already counted is never counted twice. Every report is
  checked against its own printed totals before it can count.
- **Money.** The balance is the supplier's share of sales, less refunds,
  payments and other charges, worked out from the entries every time. Every
  payment is stored with its proof.

Nothing is overwritten: a correction is added beside the original, with an
activity log of who did what.

## Stack

Next.js (App Router), TypeScript, Tailwind, Postgres (Supabase), file storage on
Supabase Storage, deployed on Vercel.

## Running it locally

```
npm install
npm run local
```

`npm run local` starts a test copy with its own database (PGlite) in
`local-test/`, so nothing needs installing and no real data is touched.

## Configuration

Set in the hosting environment, never in the code: `DATABASE_URL`,
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` (email),
`SELLER_PUSH_KEY` (the seller's software pushing reports) and `CRON_SECRET`
(the nightly backup).
