# NoorFinance status check (Phase 103, 2026-11-27, branch `pdf-perfect`)

Read-only survey. Evidence is file paths in this repo.

## Feature table

| Area | Status | Evidence / notes |
|---|---|---|
| Database & migrations | Partly | `supabase/migrations/2026100*_*.sql` (10 files: profiles, licenses, `noorfinance_licenses`, webhook idempotency, tier entitlements, RLS on 5 tables). `supabase/migrations/phase18.sql` (`deals`, `shared_links`) has no timestamp prefix, no RLS, and the app never uses these tables. The signed-in Vault (personal and organization) is saved in the database (`supabase/migrations/20261128160000_phase117_vault.sql`), and share links are server-side snapshots (`supabase/migrations/20261128170000_phase118_share_links.sql`). |
| Backend API | Done | FastAPI `backend/main.py` (V1: `/api/price/bond`, `/api/price/sukuk`, `/api/analytics/duration`, `/api/yield-curve`) + `backend/v2/*` (`/calculate/advanced`, `/sensitivity`, `/compare`, `/scenarios`, `/batch`, `/yield-curve/bootstrap`, `/compliance/check`, `/audit/*`). Vercel entry `api/index.py`. Covers Bond/Sukuk only; the other 7 calculators run in the browser. |
| Login / JWT | Partly | User login uses Supabase Auth (`frontend/src/context/AuthContext.tsx`, `pages/Login.tsx`, `pages/Signup.tsx`). Phase 109a added `/forgot-password`, `/reset-password`, `/auth/confirmed`, a resend-confirmation button on Signup and a Change email card on the Dashboard. The backend JWT (`backend/v2/security.py` `/auth/token`) is a demo token: any username can get an `analyst` token, and `admin` is protected by one shared `DEMO_ADMIN_PASSWORD`. The two systems aren't linked. |
| Organizations / roles | Not started | No org/team tables or code anywhere. Only `ROLES = ("admin","analyst")` in `backend/v2/security.py:28` and `hooks/useAdmin.ts`. |
| All 8 calculators | Done | `frontend/src/calculators/*Calculator.tsx` (Bond/Sukuk, Ijara, Islamic Mortgage, Mudaraba, Murabaha, Musharaka, Takaful, Zakat), all routed in `App.tsx:84-175`. |
| CSV / Excel export | Partly | Bond/Sukuk has its own cash-flow CSV (`BondSukukCalculator.tsx:206`, no BOM). The Vault page exports deals as CSV (`lib/excelGenerator.ts`, `features/phase18/pages/VaultPage.tsx`). The other 7 calculators have no CSV, and there is no real Excel (.xlsx) export. |
| PDF export | Partly | The shared builder `lib/pdfReport.ts` is used only by Bond/Sukuk (`getReportData()`). The other 7 have two older PDF paths: `ActionBar` → `features/phase18/utils/pdfGenerator.ts`, and `components/SaveCalculationButton.tsx` → `window.print()` + `.print-export-content` + `@media print` (`App.css:485`, `site.css:2463/2483`). |
| Vault | Done (Phase 117) | `features/phase18/hooks/useVault.ts`, `hooks/useCloudVault.tsx` and `pages/VaultPage.tsx`, `ComparePage.tsx`. Signed in, the Vault is saved in the **database**, for personal deals and for organization deals. Signed out, it stays **browser-only** (localStorage), so it isn't synced and is lost if the browser is cleared. |
| Share links | Done (Phase 118) | Signed-in people share a cloud Vault deal from the Share Link button (`ActionBar.tsx`) or a deal card (`VaultPage.tsx`) through `ShareDialog.tsx` and `lib/shareLinks.ts`. A link is a read-only **snapshot**, `/shared#t=<token>` (`SharedLinkPage.tsx`), that opens for anyone, signed in or not, for 1, 7 or 30 days, and can be revoked. Only the token's hash is stored (`public.vault_share_links`, `supabase/migrations/20261128170000_phase118_share_links.sql`). Personal deals: their owner; organization deals: owners and admins. Old `/share/:token` links show a static "no longer works" page. |
| Plans & entitlements | Catalogue only (Phase 119) | Phase 119 added plans and entitlements tables (read-only catalogue, nothing enforces them yet). `supabase/migrations/20261129100000_phase119_plans.sql`, checks in `supabase/phase119/`, seed test `frontend/src/__tests__/plans/planSeed.test.ts`. |
| Subscriptions | Records only (Phase 120) | Phase 120 added subscriptions (a person or an organization holds a plan, with a status and period) and a provider-price-to-plan map (empty), plus internal `user_plan` / `org_plan` helpers. Nothing reads them yet; licences, the webhook and the pricing page are unchanged. `supabase/migrations/20261129110000_phase120_subscriptions.sql`, checks in `supabase/phase120/`, isolation test `frontend/src/__tests__/plans/subscriptionsIsolation.test.ts`. |
| API keys | Not started | `features/phase18/pages/ApiKeysPage.tsx` only shows the license key from localStorage and an iframe snippet. Nothing is generated, stored, hashed or checked on the server. |
| Lemon Squeezy billing | Partly | Webhook with HMAC check and idempotency: `api/webhooks/lemonsqueezy.js` (a different copy sits in `frontend/api/webhooks/lemonsqueezy.js`). License activate/verify: `frontend/api/license/*.py`, `license_service.py` (duplicated in `frontend/`). **`api/webhook/simple.js` is an unsigned webhook** (see gap 1). |
| Plan gating | Partly | Client-side only: `hooks/useLicense.ts` (tier read from `localStorage` keys `noorfinance_tier` / `isPro`, then refreshed), `App.tsx:57`, free-calculation counter in localStorage. Backend pricing endpoints don't check the plan. |
| Audit logs | Partly | `backend/v2/audit.py` is an **in-memory LRU of 1000 records**, lost on every restart or serverless cold start. Audit IDs printed on PDFs can't be verified later. No user-action audit log. |
| Rate limiting | Partly | `backend/v2/security.py:71-97` (slowapi, `RATE_LIMIT*` env). Uses `memory://` storage, so each serverless instance has its own counter. The Vercel JS/Python functions (`api/webhook*`, `frontend/api/license/*`) have no rate limit. |
| Input validation | Partly | Backend: Pydantic with bounds (`backend/main.py:35-38`, `backend/v2/schemas.py`, `extra="forbid"`). Frontend calculators: ad-hoc `valid` / `isFinite` checks per file. The license and webhook JS endpoints validate little. |
| Email sending | Partly | **Updated Phase 109a (2026-11-28).** License email: `frontend/api/webhook/simple.js` `sendLicenseEmail()` sends to the customer through Resend, sender from `RESEND_FROM_EMAIL` (the webhook is due to be removed). New shared helper `frontend/api/_lib/email.js` (sender only from `RESEND_FROM_EMAIL`, links from optional `APP_BASE_URL`, values escaped, no logging); nothing uses it yet. Auth emails (sign-up confirmation, password reset, email change) come from Supabase Auth. Templates to paste are in `supabase/templates/`. No domain yet, so `onboarding@resend.dev` only reaches the Resend account owner and Supabase uses its built-in, rate-limited sender. Phase 109b adds the domain and custom SMTP. |
| Tests | Partly | `verify.py` holds the backend golden tests (189 assert/def lines). It **doesn't run in the local venv** (`backend/.venv` is missing PyJWT, and `main.py` needs `backend/` on the path). There are no frontend tests and no test runner in `frontend/package.json`. |
| CI | Not started | No `.github/workflows` or other CI config. |
| Arabic / multi-currency | Not started | No i18n library, RTL support or Arabic strings. Currency is hardcoded (`pages/Pricing.tsx:125` "PKR"; calculators use plain number formats). |

## 10 biggest gaps (most serious first)

1. **Anyone can mint licenses for free.** `api/webhook/simple.js` has no signature check, inserts an `active` license into `licenses`, and returns the key in the HTTP response. On Vercel, a function file is normally served before the `/api/:path*` rewrite, so this is likely live at `/api/webhook/simple`. It also logs license keys and sends them to a hardcoded personal inbox.
2. **Plan gating is client-side only.** The tier and free-use counter live in localStorage, and the backend doesn't check the plan, so paid features can be unlocked from the browser console.
3. **Fixed (Phases 117-118): Vault and share links are no longer browser-local.** The signed-in Vault is saved in the database (personal and organization); signed out, it stays browser-only. Share links are server-side snapshots with an expiry and a revoke, and `open_share_link` is the only function anonymous visitors can call.
4. **Audit trail isn't persisted.** It's held in memory, so audit IDs and QR codes on PDFs can't be verified after a restart or cold start.
5. **There are no frontend tests or CI,** and the backend golden tests don't run locally.
6. **No organizations or roles,** so there are no team accounts, which enterprise plans need.
7. **There is no real API-key system** (the API Keys page just shows the license key).
8. **PDF/CSV is inconsistent.** Only 1 of 8 calculators uses the shared PDF builder (the other 7 have two old paths each), 7 of 8 have no CSV, and known label errors remain (Takaful, Zakat, Musharaka). Phases 104-107 cover this.
9. **Duplicated or legacy code makes it unclear what is deployed:** two Lemon Squeezy webhooks that differ, `api/webhook/simple.js` + `frontend/api/webhook/simple.js`, `license_service.py` ×2, three `vercel.json` files, and `frontend/subscription_service.py`.
10. **No Arabic, RTL or multi-currency support.** The rate limiter is also per-instance only.

## npm vulnerabilities (5) - not fixed

| Package | Severity | Reaches | Live app or dev only? |
|---|---|---|---|
| `plotly.js` 2.35.3 → `maplibre-gl` 4.7.1 | critical ×2 | XSS sanitizer bypass in MapLibre | **Ships in the live bundle** (full `plotly.js` is in the 5.3 MB `index-*.js` chunk). The app uses no map charts, so it's hard to exploit, but it's there. Fix: plotly.js 4.x (breaking) or switch to `plotly.js-basic-dist`/`-cartesian-dist`, which also shrinks the bundle a lot. |
| `vite` 6.4.3 (via `launch-editor`) | high | Command execution in the dev server's "open in editor" on Windows | **Dev only** (`npm run dev`). Not in the built app. Non-breaking fix available. |
| `fast-uri` (plotly.js → css-loader → webpack → ajv) | moderate | URI parsing issues | **Not in the browser bundle.** It's a build-tool dependency that plotly.js wrongly declares as a runtime dependency. Non-breaking fix available. |
| `dompurify` 3.4.16 (via jspdf) | low | Sanitizer bypasses in edge configs | In the live bundle, but only used by jsPDF's `html()` method, which this app doesn't call. Non-breaking fix available. |

## Secret scan (2026-11-27)

I scanned the working tree, every blob in git history, and every file inside every historical `config.zip`, skipping `.env` files. I found **no hardcoded secrets**. There was one false positive: `config.zip!input-element-container.d.ts:5`, where `PASSWORD` is an html2canvas constant naming the HTML input type. No real `.env` file was ever committed.
