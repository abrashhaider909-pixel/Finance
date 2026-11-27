# NoorFinance – Non-Destructive Audit Report

Scope: `backend/main.py`, `api/index.py`, `frontend/src/*`, `requirements.txt`
(root and `backend/`), deployment configs. No existing file was modified by this audit.
The only addition is the golden-test suite `verify.py` (15 tests, all passing against
the unchanged V1 code).

## 1. Architecture map

| Layer | Files | Notes |
|---|---|---|
| API | `backend/main.py` | Single FastAPI app, V1 pricing, ~300 lines |
| Vercel entry | `api/index.py` | Re-exports `backend.main.app` via `sys.path` append |
| Render | `backend/render.yaml` | `uvicorn main:app` |
| Licensing | `frontend/api/license/*.py`, `frontend/license_service.py`, `license_service.py`, Lemon Squeezy webhooks (JS) | Supabase-backed; out of scope for pricing |
| Frontend | Vite + React 18 + React Router 7, jsPDF, Plotly, Supabase | `.app-shell` / `.stage` live in `App.css` |
| Offline engine | `frontend/src/lib/pricingEngine.ts` | TypeScript mirror of the backend math |
| Tests | none before this audit | `verify.py` added |

## 2. Existing API endpoints (frozen contract)

| Method | Path | Behaviour |
|---|---|---|
| GET | `/`, `/health` | `{"status":"ok","service":"NoorFinance API"}` |
| GET | `/api/health` | `{"status":"ok"}` (must remain a superset) |
| POST | `/api/price/bond` | `value_instrument(kind="conventional_bond")` |
| POST | `/api/price/sukuk` | Same plus `structure` block (Ijara) |
| POST | `/api/analytics/duration` | Duration, convexity, analytic and numerical DV01 (±1bp) |
| GET | `/api/yield-curve` | Static illustrative USD curve (10 points) |

Request body: `{face, coupon, yield, years, freq}`; `instrument` is accepted but unused.

## 3. Pricing logic and formulas (locked by golden tests)

- Periods `n = round(years × freq)`; periodic rate `i = yield / freq`.
- Payment `C = face × coupon / freq`; principal added in period `n`.
- Price `P = Σ CF_t · (1+i)^-t`; closed form `C·a⌐n + F·vⁿ` with `a⌐n = (1−vⁿ)/i`, `s⌐n = ((1+i)ⁿ−1)/i`; `i≈0` → `n`.
- Macaulay `D = Σ (t/freq)·PV_t / P`; modified `D/(1+i)`.
- Convexity `Σ t(t+1)·CF_t/(1+i)^(t+2) / (P·freq²)`.
- DV01 `= ModD · P / 10 000`.
- Price–yield curve: 81 points, 0%–20% in 25bp steps.
- Coupon and yield above 1.5 are divided by 100.

Reference values: 1000 face, 6% coupon, 5% yield, 10y, semi-annual → price ≈ 1077.94554.

## 4. What works
- Closed form and cash-flow price agree to < 1e-5 across tested cases.
- Zero-yield, single-period and zero-coupon edge cases behave correctly.
- Numerical DV01 agrees with analytic DV01 within 1%.
- Frontend degrades to the offline engine when the API is unreachable.

## 5. What is fragile

| # | Issue | Severity | Planned handling |
|---|---|---|---|
| 1 | Percent-vs-decimal heuristic (`> 1.5` ⇒ percent) is ambiguous | Medium | V1 untouched (locked by test); V2 uses explicit decimals, 0–30% |
| 2 | Tenor silently rounded to whole periods (2.3y @ semi-annual → 5) | Medium | Locked by test; V2 reports `tenor_adjusted` and rejects non-multiples in strict mode |
| 3 | No upper bounds on `years`, `face`, `yield` (cash-flow list is unbounded → DoS) | High | V2 caps; V1 left as-is for compatibility |
| 4 | No day-count conventions | Medium | V2 adds 30/360 and Actual/365 |
| 5 | `price_yield_curve` rebuilds cash flows 81 times in Python loops | Medium | V2 numpy vectorisation |
| 6 | Frontend sums rounded PVs; backend sums unrounded (~1e-7 drift) | Low | Parity tolerance documented |
| 7 | Frontend allows `freq > 12`; backend rejects | Low | Documented |
| 8 | CORS list contains `"*"`, making explicit origins redundant | Medium | Configurable via env in Phase 3 |
| 9 | Only the tenor error is friendly; others are default 422 | Low | V2 friendly error envelope |
| 10 | "Sukuk" endpoint is a coupon-bond calculation relabelled Ijara; no structure screening | Medium (credibility) | V2 compliance layer |
| 11 | Yield curve is a hard-coded, dated constant | Low | V2 bootstrap builder |
| 12 | Duplicate `requirements.txt`; `api/index.py` uses a `sys.path` hack | Low | Keep both in sync |
| 13 | No tests, request logging, rate limiting or auth on pricing endpoints | High | `verify.py` added; rest in Phase 3 |

## 6. Compatibility rules for later phases
1. No V1 function, route or response key is renamed or removed.
2. New features live under `/api/v2/*` and in new modules and components.
3. `GET /api/health` may only gain keys.
4. Every new feature adds a test to `verify.py`; the 15 golden tests must keep passing.
