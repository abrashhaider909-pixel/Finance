# Phase 145: Islamic Mortgage total cost of ownership, affordability and comparison report

Phase 145 is built in four stages: 145A costs and total cost of ownership (Single type view), 145B monthly income and the Compare all rows, 145C the PDF comparison report, 145D wording and final checks. 145A and 145B are built so far.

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

## What changed (145B): monthly income and the Compare all rows

An optional **Monthly income (optional)** field on the Islamic Mortgage page, for all three finance types. Blank means the feature is off and the page is exactly as before.

### The rule and the messages

| Rule broken | Message |
|---|---|
| 0, a negative number or not a number | The monthly income must be above 0, or leave it blank. |
| Above 1,000,000,000,000 | The monthly income must be at most 1,000,000,000,000. |

The message comes last, after the cost messages, and the results are hidden until it is fixed. On the free plan the field works before the one free calculation and is disabled once the limit is reached.

### The maths

- **Payment as % of income** = the highest regular monthly payment / the income. Both are taken to the cent, and the percent is rounded to 2 decimals. The highest payment leaves out extra payments and Takaful; with floating rent it can be a later year's payment, not the first.
- The warning "Your monthly payment is above 40% of your income. Check affordability with your bank." shows when that percent, **to 2 decimals**, is above 40.00. Exactly 40.00% gives no warning, so the screen and the exports always agree (an income of 4,499.99 with a 1,800.00 payment is 40.00% to 2 decimals and gives no warning; 4,499 gives 40.01% and the warning).

### What it shows

- Single type view: a **Payment as % of income** card ("highest monthly payment 1,800.00 of 6,000.00 income"), the warning above 40%, and the not-financial-advice note (once, also when costs are used).
- Compare all: when costs or an income are used, new rows after the earlier ones: **Upfront costs**, **Takaful over the term** ("(as entered)" for Ijara and Diminishing Musharakah) and **Total cost of ownership** when costs are used; **Payment as % of income** (with "Above 40%") when an income is used; a note that they use each type's full term, and the warning when any type is above 40%. Compare all still leaves out early payoff and extra payments, so Takaful runs the full term for every type. The earlier rows, the totals, the lowest-cost tag, the charts and the line "Early payoff and extra payments are not included here." are unchanged.

### Checked values

Checked with a separate script outside the app and against the app's own functions before the tests were written.

| Inputs (defaults: 300,000, 20% down, 5%, 25 years) | Highest payment | Income 6,000 | Income 4,000 |
|---|---|---|---|
| Murabaha | 1,800.00 | 30.00% | 45.00%, warning |
| Ijara or Diminishing Musharakah, Equal | 1,800.00 | 30.00% | 45.00%, warning |
| Ijara or Diminishing Musharakah, Level | 1,403.02 | 23.38% | 35.08% |

| Edge case | Result |
|---|---|
| Murabaha, income 4,500 | exactly 40.00%, no warning |
| Murabaha, income 4,499 | 40.01%, warning |
| Income 0 | the message, results hidden |
| 0% rate, income 6,000 | 13.33% |
| 100% down, income 6,000 | 0.00% |
| Floating (KIBOR 3 + margin 2, KIBOR 5 from year 6), Equal | highest payment 1,920.00 at month 61; income 4,800 exactly 40.00%, no warning; 4,799 40.01% |
| Extra payment 10,000 at month 12, income 6,000 | 30.00% (the extra is left out) |

Compare all with Takaful 0.5% and fees 2,400 + 9,000 + 1,500 (upfront 12,900.00 and Takaful 37,500.00 for every type):

| Inputs | Murabaha | Ijara | Diminishing Musharakah |
|---|---|---|---|
| Equal, total cost of ownership / income 6,000 | 650,400.00 / 30.00% | 500,900.00 / 30.00% | 500,900.00 / 30.00% |
| Level | 650,400.00 / 30.00% | 531,303.62 / 23.38% | 531,303.62 / 23.38% |
| Floating as above, income 4,800 | 650,400.00 / 37.50% | 539,460.00 / 40.00% | 539,460.00 / 40.00% |
| 100% down | 312,900.00 (Takaful 0.00) / 0.00% | the same | the same |

### Saved deals and exports

- The input `monthlyIncome` (whole cents) is saved **only when an income is typed**, after every earlier input key (including the 145A keys). The result `paymentToIncomePercent` (2 decimals) goes after every earlier result key, so the Vault card still shows the same four items. Deals without an income are saved exactly as before.
- The PDF, CSV and Excel of an income deal have one more input row, **Monthly income**, and one more result row, **Payment as % of income**, plus a **Note** row with the warning when it is above 40.00%. No new table. Other deals export exactly as before.
- The Vault, its exports, the Compare page and share links work with income deals.

Code: `INCOME_MAX`, `INCOME_WARNING_PERCENT`, `IncomeShare`, `highestPayment`, `paymentToIncome`, `incomeInputErrors`, `CompareCostEntry` and `compareCosts` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed, including `compareAll`, `compareAllFor` and `compareAllFloating`), `MORTGAGE_INCOME_SCREEN` in `frontend/src/lib/glossary.ts`, the optional `costRows` of `frontend/src/components/MortgageCompare.tsx` (not given: the table is exactly as before), the income rows in `islamicMortgageReport` (`frontend/src/lib/calculatorReports.ts`), the field, card and warning in `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-income-*` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgageIncome.test.tsx`, `frontend/src/__tests__/account/mortgageIncomeFreePlan.test.tsx` and `frontend/src/__tests__/shareLinks/sharedIncomeMortgage.test.tsx`.
