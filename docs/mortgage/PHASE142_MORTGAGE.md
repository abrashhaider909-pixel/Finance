# Phase 142: Islamic Mortgage rates and ownership

Page: `/calculators/islamic-mortgage`. **142A (rates and ownership) and 142B (the Compare all view) are built.**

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

## What changed (142B)

Screen only: the Compare all view is never saved or exported. Save, the PDF, CSV and Excel exports, the Vault, the Compare page, the Dashboard and share links always use the finance type selected in the form, with the toggle on or off.

- **A two-button toggle** above the results: "Single type" (the default) and "Compare all", with `aria-pressed`. It is plain page state: not saved, and it goes back to Single type on reload. It appears only with valid inputs, after the calculation (on the free plan, after the free calculation).
- **Single type** is the page exactly as before: the cards, the rate cards, the schedule, the ownership section and the notes.
- **Compare all** replaces those sections with one section:
  - "Save and Export use the selected finance type."
  - A table with a column for each type (Murabaha, Ijara, Diminishing Musharakah) and the rows First monthly payment, Last monthly payment, Total profit or rent, Total paid, Annual rate (monthly compounding), True effective annual rate and Ownership. It is not a schedule table. On a phone it scrolls sideways with the label column fixed.
  - The lowest Total paid is marked "Lowest total cost". When types tie (to the cent), every tied type is marked.
  - The ownership row, one line per type:
    - Murabaha: You own the home from the start and pay the bank an agreed price in instalments.
    - Ijara: The bank owns the home and leases it to you; you buy it in units and own it at the end.
    - Diminishing Musharakah: You and the bank own the home together; your share grows each month.
  - The 142A rate note.
  - A monthly payment line chart for the three types. Ijara is drawn dashed on top of Diminishing Musharakah, with the note "Ijara and Diminishing Musharakah match here".
  - A total paid bar chart that prints each value as text.
- A value that cannot be worked out shows "-", never NaN or Infinity. With invalid inputs, or on the free plan before the free calculation, nothing new is shown.

### Checked values

Checked outside the app with exact fractions:

| Inputs | Murabaha | Ijara and Diminishing Musharakah | Lowest total cost |
|---|---|---|---|
| Defaults: 300,000, 20% down, 5%, 25 years | 1,800.00 / 1,800.00 / 300,000.00 / 600,000.00 / 7.67% / 7.94% | 1,800.00 / 803.33 / 150,500.00 / 450,500.00 / 5.00% / 5.12% | Ijara and Diminishing Musharakah |
| 15 years | 2,333.33 / 2,333.33 / 180,000.00 / 480,000.00 / 8.29% / 8.61% | 2,333.33 / 1,338.89 / 90,500.00 / 390,500.00 / 5.00% / 5.12% | Ijara and Diminishing Musharakah |
| 100% down payment | 0.00 / 0.00 / 0.00 / 300,000.00 / - / - | the same | all three |
| 0% rate | 800.00 / 800.00 / 0.00 / 300,000.00 / 0.00% / 0.00% | the same | all three |

(first payment / last payment / total profit or rent / total paid / annual rate with monthly compounding / true effective annual rate)

Code: `compareAll` and `COMPARE_TYPES` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), `MORTGAGE_COMPARE_SCREEN` in `frontend/src/lib/glossary.ts`, `frontend/src/components/MortgageCompare.tsx`, the toggle in `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-view-toggle` and `mortgage-compare-*` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgageCompare.test.tsx` and `frontend/src/__tests__/account/mortgageCompareFreePlan.test.tsx`.
