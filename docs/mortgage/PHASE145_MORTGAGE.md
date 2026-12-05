# Phase 145: Islamic Mortgage total cost of ownership, affordability and comparison report

Phase 145 is built in four stages: 145A costs and total cost of ownership (Single type view), 145B monthly income and the Compare all rows, 145C the PDF comparison report, 145D wording and final checks. Only 145A is built so far.

## What changed (145A): costs and total cost of ownership

A **Costs** toggle on the Islamic Mortgage page, for all three finance types, off by default. It works with fixed and floating rent, Equal unit purchase and Level, early payoff and extra payments.

### Inputs

All four are optional, but at least one must be typed while Costs is on.

- **Takaful per year (% of property price)**, labelled **Takaful (as entered) per year (% of property price)** for Ijara and Diminishing Musharakah.
- **Processing fee** (an amount).
- **Registration and stamp duty**.
- **Other upfront costs**.

| Rule broken | Message |
|---|---|
| All four blank | Enter at least one cost, or turn Costs off. |
| Takaful below 0% or above 100% | Takaful must be from 0% to 100% of the property price a year. |
| A money field below 0 or above 1,000,000,000,000 | Processing fee (or Registration and stamp duty, or Other upfront costs) must be from 0 to 1,000,000,000,000. |

The messages come after the earlier messages, in form order. On the free plan the toggle and the four fields work before the one free calculation and are disabled once the limit is reached.

### The maths (whole cents)

- Every money input is taken to the cent.
- **Upfront costs** = processing fee + registration and stamp duty + other upfront costs.
- **Yearly Takaful** = property price x Takaful % / 100, to the cent.
- **Takaful over the term** = yearly Takaful x months / 12, to the cent. The months are the months the finance runs: the schedule's length (shorter with extra payments). Nothing financed (100% down): 0.
- **Total cost of ownership** = total paid (to the cent) + upfront costs + Takaful over the term. With no costs typed it equals the total paid.
- **Total cost of ownership with payoff** (early payoff on, and the schedule still running at the payoff month) = total paid with payoff + upfront costs + Takaful for the payoff months only.

### What it shows

- A **Total cost of ownership** section in the Single type view, after the rate notes: **Upfront costs**, **Takaful over the term** (or **Takaful (as entered) over the term**, with "1,500.00 a year for 300 months" or "nothing is financed"), **Total cost of ownership** and, with an early payoff, **Total cost of ownership with payoff**. Then the note "For illustration only, not financial advice. Check all costs and terms with your bank."
- While costs are used, the page's last line says "Illustrative estimate, not a bank quote. Only the costs you entered are included; taxes, other fees, residual value, and contract-specific terms are excluded." Otherwise it is unchanged.
- Every other card, the schedule and Compare all are unchanged (the Compare all cost rows are 145B).

### Checked values

Checked with a separate script outside the app and against the app's own functions before the tests were written. Example costs: Takaful 0.5% a year; fees 2,400 + 9,000 + 1,500 = 12,900.

| Inputs | Upfront costs | Takaful | Total paid | Total cost of ownership |
|---|---|---|---|---|
| Defaults (300,000, 20% down, 5%, 25 years), Murabaha | 12,900.00 | 37,500.00 | 600,000.00 | 650,400.00 |
| Defaults, Ijara or Diminishing Musharakah, Equal | 12,900.00 | 37,500.00 | 450,500.00 | 500,900.00 |
| Defaults, Ijara or Diminishing Musharakah, Level | 12,900.00 | 37,500.00 | 480,903.62 | 531,303.62 |
| 0% rate, any type | 12,900.00 | 37,500.00 | 300,000.00 | 350,400.00 |
| 100% down, Level | 12,900.00 | 0.00 | 300,000.00 | 312,900.00 |
| 1-year term, Equal | 12,900.00 | 1,500.00 | 306,500.00 | 320,900.00 |
| 40-year term, Equal | 12,900.00 | 60,000.00 | 540,500.00 | 613,400.00 |
| 40-year term, Takaful 100% only | 0.00 | 12,000,000.00 | 540,500.00 | 12,540,500.00 |
| Floating (KIBOR 3 + margin 2, KIBOR 5 from year 6), Equal | 12,900.00 | 37,500.00 | 489,060.00 | 539,460.00 |
| Extra payment 10,000 at month 12, Reduce term (288 months) | 12,900.00 | 36,000.00 | 438,740.00 | 487,640.00 |
| 1,000,000,000,000, Level, Takaful 0.5%, fee 1,000,000,000 | 1,000,000,000.00 | 125,000,000,000.00 | 1,603,016,099,620.36 | 1,729,016,099,620.36 |

Early payoff at month 120 (Takaful for 120 months: 15,000.00): Diminishing Musharakah, Equal, total paid with payoff 396,200.00, **total cost of ownership with payoff 424,100.00**; Murabaha 600,000.00 and **627,900.00**.

### Saved deals and exports

- Inputs `takafulPercent`, `processingFee`, `registrationFee` and `otherUpfrontCosts` are saved **only when costs are used**, each only when typed (money in whole cents), after every earlier input key.
- Results `upfrontCosts`, `takafulTotal`, `totalCostOfOwnership` and, with an early payoff, `totalCostWithPayoff` (all whole cents) go after every earlier result key, so the Vault card still shows the same four items. The earlier result keys are exactly as saved without costs.
- Deals without costs, old deals and every other calculator save and export exactly as before.
- The PDF, CSV and Excel of a costs deal have the typed cost input rows and the result rows **Upfront costs**, **Takaful over the term**, **Total cost of ownership** and **Total cost of ownership with payoff at month N**. No new table.
- The Vault, its exports, the Compare page and share links work with costs deals.

### For a scholar's review

Noted in the code comments only, not in the app's text:

1. In Ijara the bank, as owner, normally bears the Takaful on the property. Takaful typed by the customer is shown as their cost, labelled "Takaful (as entered)" for Ijara and Diminishing Musharakah.
2. Takaful is taken as a percent of the whole property price, not only the bank's share.
3. The processing fee is a typed amount, never a percent of the amount financed.
4. "Total cost of ownership" is the label for every type, including Ijara, where the customer owns the home only at the end.

Code: `COSTS_MONEY_MAX`, `CostInputs`, `OwnershipCosts`, `ownershipCosts`, `totalCostOfOwnership`, `CostInputText` and `costInputErrors` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), `takafulName` and `MORTGAGE_COSTS_SCREEN` in `frontend/src/lib/glossary.ts`, `frontend/src/components/MortgageCosts.tsx`, the cost rows in `islamicMortgageReport` (`frontend/src/lib/calculatorReports.ts`), the toggle, fields and results in `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-costs-*` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgageCosts.test.tsx`, `frontend/src/__tests__/account/mortgageCostsFreePlan.test.tsx` and `frontend/src/__tests__/shareLinks/sharedCostsMortgage.test.tsx`.
