# Phase 127b: recording the Polar sandbox (test) products

Design and files only. Nothing was run against the real database and Polar was not called.
Builds on [PHASE126_POLAR_PRODUCTS.md](PHASE126_POLAR_PRODUCTS.md) (section 3, "Sandbox vs production").

## 1. The mapping

| Polar product (sandbox.polar.sh) | `provider` | Our plan | `billing_interval` | Price (information only) |
|---|---|---|---|---|
| `62b21d7d-19aa-4660-8ef1-28c9767558c9` | `polar_sandbox` | `basic` | `month` | 2,499 PKR = `249900` minor units |
| `c31919a0-0c12-47ae-8cae-224dfe20bf33` | `polar_sandbox` | `pro` | `month` | 5,499 PKR = `549900` minor units |

Both are private TEST products made by the owner in the Polar sandbox. They are not real money.
The two production rows of Phase 126 (`provider = 'polar'`) are not changed.

## 2. How the environment is chosen

Unchanged from Phase 126: the server setting `POLAR_SERVER`.

| `POLAR_SERVER` | Provider | Products the helper knows | Checkout API |
|---|---|---|---|
| `production` | `polar` | the 2 Phase 126 products | `https://api.polar.sh/v1` |
| `sandbox` | `polar_sandbox` | the 2 Phase 127b products | `https://sandbox-api.polar.sh/v1` |
| missing / anything else | none | none: **no plan**, checkout answers 503 | not called |

- A production id while `POLAR_SERVER=sandbox` gives no plan, and the reverse.
- Before this phase a sandbox checkout answered 503 (no products). Now it answers with a
  checkout link for the sandbox product. Production behaviour is the same as before.

## 3. Safety

- The migration never overwrites: `on conflict do nothing`, then it checks both rows map to
  exactly the right plan and interval; otherwise it raises an error and the transaction rolls
  back. It also stops before inserting if either sandbox id is already stored under another
  provider (for example `polar`).
- `private.user_plan` does not look at `provider` (Phase 126, section 3). So a sandbox
  subscription written into the **live** database would still grant a plan. The sandbox rows
  only map ids; they grant nothing by themselves. But once the webhook exists, only point a
  database at the sandbox server if you are fine with test grants in it.
- The table stays server-only (RLS on, no policy, no browser grant).

## 4. Files

- `supabase/migrations/20261201130000_phase127b_polar_sandbox_products.sql`: inserts the 2 rows, safe twice.
- `supabase/phase127b/undo.sql`: deletes only those 2 rows (refuses if a subscription uses either product).
- `supabase/phase127b/verify.sql`: read-only checks (14 checks + 10 info rows; the
  fingerprint code is copied word for word from `supabase/phase126/verify.sql`).
- `frontend/api/_lib/polarProducts.js` (+ `.d.ts`): sandbox products added.
- Tests: `frontend/src/__tests__/plans/polarProducts.test.ts` (the helper must equal the rows of
  **both** migrations) and `polarCheckout.test.ts` (a sandbox checkout sends the sandbox product).

Expected side effect: `supabase/phase126/verify.sql` now shows 2 "not ok" rows ("every row
whose provider starts with polar" and "rows in public.plan_provider_prices": 4 instead of 2).
Phase 120 `verify.sql` row 10 and Phase 124 `COUNTS.sql` row 18 show 4 instead of 0. That is
this phase, not a bug.
