# Phase 142: Islamic Mortgage rates and ownership

Page: `/calculators/islamic-mortgage`. **142A (rates and ownership) is built. 142B (the Compare all view) is not.**

## What changed (142A)

Screen only: nothing new is saved, and the PDF, CSV and Excel exports, Vault, Compare page, Dashboard and share links are unchanged. Every existing card, the schedule, its notes and every row and result key stay as they were.

- **Two rate cards** for every finance type, after the existing cards:
  - **Annual rate (monthly compounding)**: the monthly rate at which the monthly payments are worth exactly the financed amount (the monthly IRR), times 12.
  - **True effective annual rate**: (1 + monthly IRR)^12 - 1.
  - Under them: "A flat rate and a rate on the falling balance are not the same. Compare using the true effective annual rate."
- **Your ownership** (Diminishing Musharakah only), under the schedule: a line chart of the customer's share of the home from the start (the down payment) to the end, and a short table at the start, month 1, year 1, year 5, half-term and the end. It is a separate section, not a schedule column.
- With invalid inputs, or on the free plan before the free calculation, nothing new is shown. A rate that cannot be worked out (for example with a 100% down payment, when nothing is financed) shows "-".

### How the rate is worked out

Bisection on the monthly rate, with no package: the payments' value only falls as the rate rises, so it always converges. The range starts at 0 to 100% a month and doubles if needed (up to a cap); it stops when the range is narrower than 1e-15 or after 200 steps. A 0% rate gives exactly 0.00%. For Ijara and Diminishing Musharakah (rent on the bank's remaining share) the annual rate with monthly compounding equals the profit rate entered.

### Checked values

Checked outside the app two ways (bisection and Newton's method):

| Inputs | Murabaha | Ijara and Diminishing Musharakah |
|---|---|---|
| Defaults: 300,000, 20% down, 5%, 25 years | 7.67% / 7.94% | 5.00% / 5.12% |
| 15 years | 8.29% / 8.61% | 5.00% / 5.12% |
| 0% rate | 0.00% / 0.00% | 0.00% / 0.00% |
| 100% down payment | - / - | - / - |
| 900,000, 12.5% down, 4.85%, 30 years | 7.25% / 7.49% | 4.85% / 4.96% |
| 1,000,000,000,000, 0% down, 50%, 1 year | 82.38% / 121.84% | 50.00% / 63.21% |

(annual rate with monthly compounding / true effective annual rate)

Ownership with the defaults: start 60,000.00 (20.00%), month 1 60,800.00 (20.27%), year 1 69,600.00 (23.20%), year 5 108,000.00 (36.00%), month 150 180,000.00 (60.00%), end 300,000.00 (100.00%).

Code: `monthlyIrr`, `rateSummary` and `ownershipPath` in `frontend/src/lib/homeFinance.ts` (added; the 141A functions are unchanged), `MORTGAGE_RATES_SCREEN` in `frontend/src/lib/glossary.ts`, `frontend/src/components/MortgageOwnership.tsx`, `frontend/src/calculators/IslamicMortgageCalculator.tsx`. Tests: `frontend/src/__tests__/homeFinance/mortgageRates.test.tsx` and `frontend/src/__tests__/account/mortgageRatesFreePlan.test.tsx`.
