# Bond & Sukuk Pricing Engine (Mithaq)

## Run

Terminal 1 — Node API:

```bash
npm install
npm run dev
```

Terminal 2 — Vite frontend:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` and `/health` to the Node API
on port 3000. NoorGuide reads `GEMINI_API_KEY` from the repository-root `.env`
file; it is used only by the server.

## How to run the tests

```bash
cd frontend
npm install
npm test            # one run, about 45-55 s
npm run test:watch  # re-runs on save
```

The tests render the real calculator components in jsdom (Vitest + Testing
Library, dev dependencies only) and prove, for all 8 calculators, that the
numbers on screen match the PDF report data and text, the CSV files and the
Excel cells. They also cover hand-checked known answers, empty/zero/huge and
NaN/Infinity/null values, CSV/ZIP/Excel file structure, 30- and 40-year
schedules, and Vault exports (including old saved deals). No backend, network
or Supabase is needed: the license, auth, Vault store and API are mocked in
`frontend/src/__tests__/setup.ts`. Test files live in `frontend/src/__tests__/`.

## Endpoints

- `POST /api/price/bond`
- `POST /api/price/sukuk` (Ijara: rentals + face at maturity)
- `POST /api/analytics/duration`
- `GET /api/yield-curve`

Body for POSTs:

```json
{ "face": 1000, "coupon": 0.06, "yield": 0.05, "years": 10, "freq": 2 }
```

Percents like `6` are accepted and converted to decimals.

## Lemon Squeezy payment and license provisioning

Payment entitlements are granted only after the server receives a signed Lemon
Squeezy webhook. The browser never receives a license key from a redirect query
parameter. The signed webhook's purchaser email must match a Supabase Auth
profile before that profile is updated.

1. Apply the Supabase migrations in timestamp order, including
   `20261009210000_profiles_signup_and_payment_orders.sql`,
   `20261010110000_license_key_activation.sql`, and
   `20261010120000_license_user_binding.sql`,
   `20261010130000_license_activation_timestamp.sql`, and
   `20261010140000_license_tier_entitlements.sql`, and
   `20261010150000_fix_saas_tiers.sql`. These migrations provision
   tiered license claiming and profile entitlements. RLS stays enabled;
   `service_role` is granted server-side access, while authenticated users may
   only read their own profile.
2. Set these server-side Vercel environment variables for every deployed
   environment:
   - `GEMINI_API_KEY` (server-side Gemini API key for NoorGuide; never use a
     `VITE_` prefix)
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (required for license lookup and update;
     server-side only; never use a `VITE_` prefix)
   - `PAYMENT_WEBHOOK_SECRET` (the webhook signing secret; the old name
     `LEMONSQUEEZY_WEBHOOK_SECRET` still works and is used only when
     `PAYMENT_WEBHOOK_SECRET` is unset)
   - `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (server-side Resend credentials;
     the sender address must be verified for production)
   - `LEMONSQUEEZY_BASIC_VARIANT_ID`, `LEMONSQUEEZY_PRO_VARIANT_ID`, and
     `LEMONSQUEEZY_ENTERPRISE_VARIANT_ID` (map signed webhook `variant_id` values
     to the persisted subscription tier)
   - `LICENSE_BRUTE_FORCE_FALLBACK=false` (leave disabled in production; enabling
     it deliberately grants Pro to any syntactically valid NF-/NOOR- key that
     is absent from the database)
   - `NEXT_PUBLIC_LEMON_BASIC_URL`, `NEXT_PUBLIC_LEMON_PRO_URL`, and
     `NEXT_PUBLIC_LEMON_ENTERPRISE_URL` (public checkout URLs bundled by Vite)
   - Optionally set `LEMONSQUEEZY_ALLOW_TEST_MODE=true` only on a non-production
     deployment to accept test-mode license events. Production ignores them.
   Redeploy after changing environment variables.
3. In Vercel, set the project **Root Directory** to `frontend`. The Vite build
   outputs `dist/`; Vercel discovers the Python functions under `frontend/api/`
   and the shared `frontend/license_service.py` module.
4. In Lemon Squeezy, create a webhook pointing to
   `https://noorfinance.vercel.app/api/webhook/simple`, using the same signing
   secret as `PAYMENT_WEBHOOK_SECRET`. Subscribe to `order_created`,
   `order_refunded`, and `subscription_expired`. This is the only webhook
   route; `/api/webhook/lemonsqueezy` and `/api/webhooks/lemonsqueezy` return 404.
5. Set the successful checkout redirect to
   `https://noorfinance.vercel.app/activate` without license or email query
   parameters. The checkout requires a signed-in account; the webhook stores
   the variant-mapped plan and issues a license key to the purchaser email.

Licence keys are retired (Phase 124): `/api/license/activate` and
`/api/license/verify` answer 410, and the app reads the signed-in person's plan
from their account (`public.my_plan`). The webhook rejects requests without a valid `X-Signature` (HTTP 401).
For a paid `order_created` event it creates one license per order ID (repeated
events are ignored), emails the key to the purchaser's email from the order,
and never returns the key in the HTTP response. `order_refunded` and
`subscription_expired` mark the license inactive. Local development of these
Vercel functions requires the Vercel CLI (`vercel dev`).

The handler lives in `frontend/api/webhook/simple.js`; the repository-root
`api/webhook/simple.js` re-exports it. Provider-specific parsing is isolated in
`readEvent()` and `SIGNATURE_HEADER` in that file.

This repository is a Vite app with Vercel Python functions, not a Next.js
App Router project. Frontend variables use `VITE_` or explicitly public
`NEXT_PUBLIC_` checkout URL prefixes; `SUPABASE_SERVICE_ROLE_KEY` and
`PAYMENT_WEBHOOK_SECRET` are server-only.
