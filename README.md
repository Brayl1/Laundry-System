## Laundry System

A web-based operations, inventory and order tracking system for **Triple V Laundry Hub**, Camaman-an, Cagayan de Oro
City. Made in partial fulfillment of the requirements for Fundamentals of Database Systems, Department of Computer
Science, University of Science and Technology of Southern Philippines (USTP).

A point-of-sale and shop-management web app for a laundry shop. Cashiers take orders and run the washers from a
live dashboard. Admins manage staff, prices, stock and reports from a separate admin panel.

Built with React, TypeScript, Vite and Tailwind CSS. Supabase provides the database, sign-in and live updates.

## Team

| Role | Member | GitHub |
|---|---|---|
| Project lead | Stefe Kira R. Albarece | |
| Developer | Brylle C. Palao | [@Brayl1](https://github.com/Brayl1) |
| Interview and requirements | Antonette Hian Serato | |
| Documentation and testing | Pepito Sia III | |
| Database designer | Trisha Mae Poligrates | |

Other contributor accounts on the repository: [@KvassAndVodka](https://github.com/KvassAndVodka).

Every change goes through an issue and a pull request. See `.github/pull_request_template.md`.

## Features

**Cashier side**
- Live dashboard: today's orders, washers (free, reserved, in use) and an order queue that updates by itself
- New transaction wizard: customer, service, weight, add-ons, washer, payment, receipt
- Pay in full, pay part now or pay later (returning customers); at pickup the cashier either takes payment or adds
  the balance to the customer's credit, which then shows in the Credit Ledger
- Cash or QR payments: choosing QR shows the shop's QR code (GCash, Maya…) for the customer to scan
- Washer assignment: a washer is reserved when the order is created and switches to *In use* only when the cashier confirms the clothes are loaded
- Touch POS screen for tablets, drag-and-drop order queue, printable receipts
- Shelf map: store finished bags in a bin, with one active order per bin
- Optional SMS when an order is ready

**Admin panel** (`/admin`)
- Overview, orders, customers, credit ledger (utang), reports with CSV export
- Credit Ledger: unpaid order balances and old-account credit per customer, updated live; one payment settles the
  oldest unpaid orders first, then the credit
- Payment QR: add the shop's QR codes with a name and picture, rename, replace the picture, turn off or remove
- Staff accounts: add, change role, deactivate, reset password
- Pricing and add-ons, machines, inventory with low-stock alerts, shelves, shop info
- Branding: change the web name (default "Laundry System"), tagline, main color and PNG logo from the admin panel
- Audit log of changes

**Public**
- Order tracking page at `/track/<order code>` for customers

## Tech stack

| Part | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS 4, React Router 7, Motion, Recharts |
| Backend | Supabase (Postgres, Auth, Realtime, Edge Functions) |
| Tests | Vitest |
| Hosting | Vercel (frontend), Supabase cloud (backend) |

## Getting started

You need Node.js 20 or newer and a Supabase project (a free one is enough).

```bash
npm install
cp .env.example .env.local      # on Windows: copy .env.example .env.local
```

Fill in `.env.local`:

```
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_SMS_ENABLED=false
```

Find both values in the Supabase dashboard under **Project Settings > API**. Use the **anon** key only, never the
`service_role` key.

Set up the database (see [Database](#database)), then:

```bash
npm run dev
```

Open http://localhost:5173. Staff sign in at `/login`, admins at `/admin/login`.

### Demo accounts

The seed file (`supabase/seed.sql`) creates two users. Both use the password `pass123`. Change or remove them before
real use.

| Username | Role | Lands in |
|---|---|---|
| `cashier1` | admin | Admin panel |
| `cashier2` | cashier | Cashier dashboard |

A username maps to the sign-in email `username@laundry.local`.

### Before going live (handing the shop over)

1. **Change every demo password.** The seed creates `cashier1` (an **admin**) and `cashier2`, both with `pass123`.
   Sign in as an admin, open **Admin → Staff**, and use **Password** on each account, or deactivate/delete the ones
   the shop will not use. The login page only shows demo credentials when running locally (`npm run dev`).
2. **Set the shop up** in the admin panel: **Branding** (name, tagline, color, PNG logo), **Shop Info** (receipt),
   **Pricing & Add-ons**, **Machines**, **Payment QR**, **Shelves**, and the **Credit Ledger** daily interest (0% = off).
3. In the Supabase dashboard, turn on **Authentication → Leaked password protection**.
4. Daily ledger interest runs at 00:05 Philippine time through `pg_cron` (enabled by
   `20261216300000_ledger_interest.sql`); opening the Credit Ledger page also adds any interest that is due.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check and build to `dist` |
| `npm run preview` | Preview the production build |
| `npm test` | Run the unit tests |
| `npm run db:start` / `db:stop` | Start or stop a local Supabase (needs Docker) |
| `npm run db:reset` | Rebuild the local database from the migrations and seed |
| `npm run db:types` | Regenerate `src/lib/database.types.ts` from the local database |

## Database

The schema lives in `supabase/migrations`, applied in filename order:

| File | Adds |
|---|---|
| `20261028000000_schema.sql` | Tables, security rules and `create_order` |
| `20261030000000_admin_panel.sql` | Staff management functions, account deactivation, customer stats |
| `20261030100000_machine_reserved.sql` | The `reserved` washer status |
| `20261030100100_assign_machines.sql` | Washer assignment and `start_order` |
| `20261101000000_advanced_features.sql` | Ledger, inventory, audit log, SMS log, machine service, tracking |
| `20261102000000_shelf_map.sql` | Shelves and bins |
| `20261104000000_drying_status.sql` | The Drying order status |
| `20261104100000_paper_alignment.sql` | Storage charge, order payments, machine uses (washer and dryer), stock movements |
| `20261105000000_issue_fixes.sql` | Fixes for issues #3 to #16: unpaid and part-paid orders, customer balances, stock only through movements, sign-up and read-policy fixes, wider and append-only audit log, report function, soft deletes and ledger reversals |
| `20261106000000_ledger_shows_orders.sql` | One payment in the Credit Ledger settles a customer's unpaid orders (oldest first), then their credit |
| `20261107000000_payment_qr.sql` | Payment QR codes set up by the admin (name, picture, on or off); each QR payment records which code it went to |
| `20261216000000_branding.sql` | Web name, tagline and brand color in settings; `get_branding()` lets the login page read them before sign-in |
| `20261216100000_branding_logo.sql` | PNG logo for branding: public `branding` bucket (PNG only, 1 MB), admin-only upload and remove |
| `20261216200000_admin_crud.sql` | Admin edits and deletes customers (only ones with no history), renames and deletes staff (only accounts with no history) |
| `20261216300000_ledger_interest.sql` | Daily interest on the Credit Ledger: admin-set rate, one interest charge per customer per day (pg_cron at 00:05 Manila), reversible |
| `20261216400000_daily_collected.sql` | Reports: money received per day, so the Overview shows income on the day it was paid |
| `20261216500000_hardening.sql` | Signed-out visitors can only read branding and track orders; fixed search_path; indexes on foreign keys |

**Hosted project:** link it once, then push the migrations.

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase db push
```

Alternatively, paste each file into the Supabase SQL Editor as its own query, in the order above. Do not mix the two
methods on the same project. Afterwards, refresh the API cache:

```sql
notify pgrst, 'reload schema';
```

`db push` does not run `seed.sql`. Add your first admin yourself, for example by running the seed once on a fresh
project or by creating a user and setting its role to `admin` in `public.profiles`.

**Local database (Docker):** `npm run db:start`, copy the printed URL and anon key into `.env.local`, then
`npm run db:reset`. This applies every migration and the seed.

**Main tables:** `profiles`, `customers`, `settings`, `addons`, `machines`, `orders`, `order_addons`,
`order_payments`, `order_machine_uses`, `ledger_entries`, `supplies`, `stock_movements`, `audit_log`, `sms_log`,
`shelves`, `shelf_bins`. Orders are read through the `order_details` view; what an order still owes is in
`order_balances`, and what a customer owes (unpaid orders plus credit ledger) is in `customer_balances`.

### After upgrading an existing project to `20261105000000_issue_fixes.sql`

1. Turn off **Allow new users to sign up** under Authentication in the Supabase dashboard (#10). The local
   `config.toml` already has it off.
2. Open **Admin > Staff** and deactivate any account nobody on the team created. The migration cannot tell a
   self-signed-up account from real staff, so it leaves existing accounts alone.
3. If you use SMS, redeploy the function (`npx supabase functions deploy send-sms`) and set the `APP_URL` secret
   to the app's address so drop-off texts carry the right tracking link.

### Business rules the database now enforces

- **Payments (BR18 to BR20):** an order can be saved paid in full, part paid or unpaid (returning customers only).
  The balance is the price plus any storage charge minus the payments. Later payments go through `record_payment`,
  which refuses more than the balance. Payments are never edited or deleted.
- **Balances (BR22, BR31):** an unpaid order stays an order with a balance; it is never copied into the credit
  ledger. The ledger is only for old accounts and credit that is not an order. `customer_balances` adds the two up
  once.
- **Stock (BR25):** `supplies.stock` cannot be written by anyone; it changes only when a stock movement is saved, so
  it always equals the sum of the movements. A wash that needs more than what is left records only what was left
  (the shop ran out). A restock or adjustment that would make the stock negative is refused.
- **Deleting (option a of #16):** machines, add-ons and supplies are deactivated (`deleted_at`) instead of deleted,
  so old orders keep their machine and add-on. Customers and orders cannot be deleted. A wrong ledger entry is fixed
  with a reversing entry, and both stay in the ledger.
- **Audit log (BR30):** every table that holds business records has an audit trigger. The audit log, payments,
  stock movements and ledger entries are append-only.

### SMS (optional)

```bash
npx supabase functions deploy send-sms
npx supabase secrets set SEMAPHORE_API_KEY=your-key
```

Then set `VITE_SMS_ENABLED=true`. The key stays in the edge function; the browser never sees it. More detail is in
[ADVANCED_FEATURES.md](ADVANCED_FEATURES.md).

## Deployment

The frontend is a static build hosted on Vercel. The database, sign-in and API run on a Supabase cloud project.

1. Apply the migrations to the Supabase project (see [Database](#database)) and create the first admin.
2. Push the code to GitHub.
3. In Vercel, import the repository. It detects Vite: build command `npm run build`, output directory `dist`.
4. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (and `VITE_SMS_ENABLED`).
   They are read while building, so redeploy after changing them.
5. Keep a `vercel.json` in the project root so refreshing a page such as `/admin` does not return a 404:

   ```json
   { "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }
   ```

6. In Supabase, under **Authentication > URL Configuration**, set the Site URL to your Vercel address.

With the Git repository connected, every push to `main` redeploys to production, and other branches get preview
links.

### Alignment with the paper

Checked against the final paper (December 2026). Order tracking, payments and balances, storage charge,
machines, stock movements, reports, audit log and credit ledger follow the business rules. Still open:

| Area | Paper | System now | To do |
|---|---|---|---|
| Pricing (BR3, BR6 to BR15) | Service catalog and order line items: 8 kg minimum, dry cycle and extra-dry blocks, drop-off package, specialty items | Weight times one price per kg, plus add-ons | Build SERVICE_CATALOG and ORDER_LINE_ITEM billing, or revise the paper |
| Live prices | ₱10 per kg, Fabric Softener ₱30 | ₱70 per kg, Fabric Softener ₱20 | Fix in Admin > Pricing |
| Trusted staff (BR29) | Owner, Trusted Staff, Cashier | Admin and Cashier; `can_edit_records` is stored but not used | Add the Trusted Staff permission |
| Balance warning (BR22) | Warning when a customer who owes starts a new order | Shown only in the Credit Ledger | Add the warning to the new-order screen and touch POS |
| Supplies (BR25) | Detergent and fabric softener deducted per kg | No supplies on the live database | Add them in Admin > Inventory |
| ERD and data dictionary | SERIAL keys, APP_USER, first and last name, CASH/GCASH | UUID keys, `profiles`, one `name`, `cash`/`qr`, plus shelves, add-ons, settings, SMS log and QR codes | Update the paper's figures from the real schema |
| Screenshots (Figures 5 to 9) | Earlier layout | New queue, order details panel, QR payments, ledger | Retake before submitting |

## Branches

- `main` is the system. It includes the `revision` branch (merged through a pull request, issue #2), and the
  deployed app is built from it.
- `revision` was the working branch for the paper's revised design. It is merged and can be deleted.
- `master` and `liquid-glass` are old snapshots from before the current layout. Nothing uses them; they can be
  deleted.

## Project structure

```
src/
  app/        Router, route guards, cashier shell
  admin/      Admin shell, sidebar, overview and route table
  features/   One folder per feature, each with its own pages, api.ts and logic
              (dashboard, transaction, pos, orders, shelf, ledger, inventory,
               reports, customers, staff, settings, audit, notifications, receipt, track, auth)
  shared/     UI components, layout and hooks used everywhere
  lib/        Supabase client, generated types, formatting helpers
supabase/
  migrations/ Database schema, in order
  functions/  Edge functions (send-sms)
  seed.sql    Demo shop data and the two demo users
```

Features import from `shared/` and `lib/`, not from each other. The exceptions are `auth`, `receipt` and the
dashboard, which composes other features.

## Security

- Every table has row-level security. Staff can read and take orders; only admins can change prices, machines,
  shelves and staff.
- Staff accounts are managed through admin-only database functions. The browser never touches the `auth` schema.
- Deactivated accounts are blocked at sign-in, for order writes and for every read policy.
- Self-signup is off (`supabase/config.toml` locally; on the hosted project switch off **Allow new users to sign up** under Authentication). A sign-up never chooses its own role: only `admin_create_staff` and `seed.sql` create active staff.
- SMS goes only through the `send-sms` function. It checks the caller is active staff, builds the text itself (drop-off or ready for an existing order, to that order's customer; or a balance reminder), and limits sends per account, per order, per customer and per day. Only the function writes `sms_log`.
- The anon key is public by design. The `service_role` key must never be placed in the app or in Vercel's
  `VITE_` variables.
- `.env.local` is ignored by git. Do not commit it.
