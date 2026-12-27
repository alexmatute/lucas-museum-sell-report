# Ventas por producto (Mashgin)

Dashboard for viewing **weekly sales by product** and the **month-end close** (product × week + totals), pulling data from the Mashgin Graph API (`graph.mashgin.com/v1`).

## What it shows

- **Day view:** the same detail for a single day, next to the other days of its week. Use the arrows, the date picker, or click a day in the chart.
- **Week view:** net sales, total collected, transactions, units, average ticket and discounts; top 10 products; sales by day; table by product (units, gross, discounts, net, % of total).
- **Bi-weekly view:** the selected week plus the one before it, by day. The arrows move 14 days; to shift the pair by one week, move one week in the Week view and switch back.
- **Month-end close:** table of each product by week of the month (in $ or units), monthly totals and a grand total row; sales by week.
- Configurable week start (Thursday by default, or Monday/Sunday).
- **Category tabs** by Mashgin tag: beverage, tacos, the-grill, salad-bar, pizza, soft-serve and oodles-noodles. A tab filters the whole dashboard, the printout and the CSV. Each product counts in one category; anything without those tags goes to "Other". Edit `CATEGORIES` in `public/index.html` to change the list.
- Search by product or category (also applies to the printout and CSV), sortable columns, **Export CSV** (opens in Excel with accents).
- **Print / PDF:** clean print layout (day, week and bi-weekly in portrait, month in landscape); choose "Save as PDF" in the print dialog.

## How the numbers are calculated

| Metric | Source in Mashgin |
|---|---|
| Units | `items[].count` |
| Gross sales | `items[].total_price` + `items[].discount_total` (before discount and tax) |
| Discounts | `items[].discount_total` |
| Net sales | `items[].total_price` (already discounted, no tax) |
| Total collected | `transaction.total` (with tax) − refunds |
| Transactions | transactions with `status = complete` |

- A refunded sale arrives **twice** with the same `id`: the original (`complete`) and a `refunded` copy, where returned items have a negative `count` and the money returned is a negative tender. Only the returned items and amount are **subtracted**, on the day of the refund (which can be later than the sale).
- Each sale is assigned to the day of its `payment_time` in the `TIMEZONE` time zone. Since the API only accepts 1 day (UTC) per call, the server downloads one extra day on each side and filters. That way, sales after 4 pm in LA (which are already "tomorrow" in UTC) don't land on the wrong day.
- Calls respect the 5 requests/second limit and are paginated (`has_more`).

## Run locally

```bash
cp .env.example .env      # and fill in MASHGIN_TOKEN + MASHGIN_GROUP_ID or MASHGIN_LOCATION_ID
npm run dev               # http://localhost:3000
npm run mock              # same thing, with simulated data (no token needed)
```

No dependencies to install (Node 18+).

## Deploy to Vercel

1. Push this folder to a GitHub repo (the `.env` is excluded by `.gitignore`).
2. On Vercel, **Add New → Project** and import the repo (Framework: *Other*).
3. Under **Settings → Environment Variables** add `MASHGIN_TOKEN`, `MASHGIN_GROUP_ID` (or `MASHGIN_LOCATION_ID`), `TIMEZONE` and **`DASHBOARD_PASSWORD`**, so the café's sales aren't public.
4. Deploy. The token stays only on the server; it never reaches the browser.

## Check the fields

`/api/sample?day=2026-12-12` returns a raw transaction from that day (cards masked). If a product shows up with `$0`, check there that `items[].total_price` and `items[].count` exist.

## Files

```
api/sales.js     endpoint /api/sales?start=&end=  (aggregates by day and product)
api/sample.js    endpoint /api/sample?day=        (one raw transaction)
lib/mashgin.js   connection, pagination, rate limiting, aggregation
lib/mock.js      simulated data in Mashgin's format
lib/auth.js      optional password (header x-dashboard-key)
public/index.html  the dashboard
server.js        local server with no dependencies
```
