# Phase 126: recording the Polar products

Design and files only. Nothing was run against the real database.
Builds on [PHASE125_PROVIDER_DECISION.md](PHASE125_PROVIDER_DECISION.md) (section 6, "How it fits our database").

## 1. What we already have

`public.plan_provider_prices` (Phase 120, `supabase/migrations/20261129110000_phase120_subscriptions.sql`):

| Column | Type | Rule |
|---|---|---|
| `provider` | text, not null | lower-case name, `^[a-z][a-z0-9_]{1,31}$` |
| `provider_price_id` | text, not null | trimmed, 1 to 255 characters |
| `plan_id` | text, not null | must be a row in `public.plans` (foreign key) |
| `billing_interval` | text, null | `month`, `year` or `once` |
| `is_active` | boolean, default true | `false` retires a row |
| `created_at`, `updated_at` | timestamptz | `updated_at` set by a trigger |

- Primary key `(provider, provider_price_id)`: one provider id gives **at most one plan**.
- RLS is on and there is **no policy**. anon and authenticated have **no privilege at all**.
  Only `service_role` may SELECT, INSERT, UPDATE (no DELETE, no TRUNCATE).
- It was seeded **empty**. Nothing reads it yet.

What is missing: the two Polar rows, a clear rule for sandbox vs production, and one
server helper that turns a Polar product id into a plan.

The old way (Lemon Squeezy): `frontend/api/webhook/simple.js` (`PLAN_VARIANT_ENV`,
`planForVariant`) compared the variant id with three environment variables
(`LEMONSQUEEZY_BASIC/PRO/ENTERPRISE_VARIANT_ID`). `license_service.py` (twice) did the same with
`LEMONSQUEEZY_*_PRODUCT_ID`. Nothing ever read `plan_provider_prices`. Lemon code is left untouched.

## 2. The mapping

| Polar product (production) | Our plan | `billing_interval` | Price (information only) |
|---|---|---|---|
| `91975944-394a-4261-b617-ff04996532ee` | `basic` | `month` | 2,499 PKR = `249900` minor units |
| `fcd758c4-4c64-4197-9de2-db35404aa72f` | `pro` | `month` | 5,499 PKR = `549900` minor units |

Enterprise (99,999 PKR, once) is **not** a Polar product: it is granted by hand (`manual`
subscription, like the Phase 124 licence move). Free and team are not sold. Neither has a row.

**Product id, not price id.** Phase 125 said "Polar price id". We use the **product id**
instead, stored in the same `provider_price_id` column (Phase 120 already describes it as "a
provider's price or variant id"). Why: a Polar product is the plan; if you edit the price in
Polar, it makes a new price id, but the product id stays. Every Polar subscription and order
names its `product_id`. Phase 127+ must store the same product id in
`subscriptions.provider_price_id`.

**Currency and amount are not stored in the database.** The table has no such columns, and
adding columns would change the Phase 120 table fingerprint that older verify scripts compare.
Polar is the truth for the price. The amounts are written in the helper only as
information (for logs), never used to decide a plan.

**Assumption (UNCONFIRMED):** Polar gives amounts in the currency's smallest unit (like
Stripe: "cents"). PKR has 2 decimals in ISO 4217 (paisa), so 2,499 PKR = `249900`. Check this
once in a real `subscription.active` payload (field `amount` / `price_amount`). If Polar shows
`2499` instead, only the information constant changes; the mapping does not.

## 3. Sandbox vs production

The sandbox (sandbox.polar.sh) has different product ids. Simplest safe rule:
**a different `provider` name per environment.**

| Environment | `provider` value | Rows today |
|---|---|---|
| Production (polar.sh) | `polar` | Basic, Pro (this phase) |
| Sandbox (sandbox.polar.sh) | `polar_sandbox` | none yet (add when you make sandbox products) |

- No schema change: `polar_sandbox` already fits the provider rule.
- The primary key includes `provider`, so a sandbox id can only ever match a `polar_sandbox`
  row, and a sandbox subscription can only be written with `provider = 'polar_sandbox'`.
- The server picks the provider name from one setting, `POLAR_SERVER` (`production` or
  `sandbox`). Missing or any other value: **no plan** (fail closed), never "guess production".
- `private.user_plan` does not look at `provider`, so before go-live the webhook in production
  must only ever use `polar`. A test grant in the live database is still a grant: only point
  the production database at the production Polar server.

## 4. Safety rules

1. One Polar product maps to exactly one plan (primary key). A plan may later have more than
   one product (for example a USD price as a separate product).
2. Unknown product id, empty id, non-text id, id with spaces, wrong environment, or a row with
   `is_active = false` → **no plan**. The webhook logs it and refuses; it never grants anything.
3. The migration never overwrites. If a row with the same id already exists with a
   **different** plan or interval, it stops with an error and changes nothing.
4. The webhook reads the plan from the database row, not from anything in the payload's
   product name or the browser.

## 5. Public or server-only

| Thing | Where it may live |
|---|---|
| Polar product ids | Not secret (they appear in checkout links). Still read **only on the server**: the table stays closed to the browser, as Phase 120 designed. |
| Prices (2,499 / 5,499 PKR) | Public (Pricing page). |
| `plan_provider_prices` table | Server only (`service_role`). No browser grant, no policy. |
| `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET` | **Secret.** Server settings only (Vercel/Render). Never a `VITE_` or `NEXT_PUBLIC_` name, never in logs, never in git. |
| `POLAR_SERVER` (`production` / `sandbox`) | Not secret, server setting. |
| Helper `frontend/api/_lib/polarProducts.js` | Server code (under `api/_lib`, not a route, not imported by the app). |

## 6. Files

- `supabase/migrations/20261201100000_phase126_polar_products.sql`: inserts the 2 rows, safe twice.
- `supabase/phase126/undo.sql`: deletes only those 2 rows (refuses if a subscription uses them).
- `supabase/phase126/verify.sql`: read-only checks.
- `frontend/api/_lib/polarProducts.js` (+ `.d.ts`) and
  `frontend/src/__tests__/plans/polarProducts.test.ts`.

Expected side effect: Phase 124 `COUNTS.sql` row 18 ("`plan_provider_prices` has 0 rows") now shows
the real count. That is not a bug. Phase 120 `verify.sql` expects the rows since Phase 133.
