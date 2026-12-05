# Phase 145: Islamic Mortgage total cost of ownership, affordability and comparison report

Phase 145 is built in four stages: 145A costs and total cost of ownership (Single type view), 145B monthly income and the Compare all rows, 145C the PDF comparison report, 145D wording and final checks. All four stages are built.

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

## What changed (145C): the PDF comparison report and Save comparison

Two new buttons in the **Compare all** view only (both `type="button"`, never the calculate button's class): **Download PDF report** and **Save comparison**. They follow the same free-plan rule as the exports: nothing before the one free calculation, then both work. The normal **Save to Dashboard**, **Save to Vault** and the existing **Export PDF**, **CSV** and **Excel** are exactly as before in both views.

### Download PDF report

A PDF only (no CSV or Excel), "Islamic Mortgage Comparison Report":

1. The inputs and key results of the selected finance type (as in its normal PDF).
2. **All three finance types**: first and last monthly payment, total profit or rent, total paid ("(lowest total cost)" on the lowest), the two annual rates, and, when used, upfront costs, Takaful over the term ("(as entered)" for Ijara and Diminishing Musharakah), total cost of ownership and payment as % of income ("(above 40%)"). Under it: the Level, floating-rent and early payoff lines when they apply, and "For illustration only, not financial advice. Check all costs and terms with your bank."
3. Two charts drawn with jsPDF lines and boxes (no new package): **Monthly payment by year** (the first monthly payment of each year, at most 40 points; Ijara dashed) and **Total paid** (one bar per type, the lowest in bold).
4. The selected type's **first 12 months** and a **yearly summary** (year, paid, unit purchase or cost portion, rent or profit, balance at year end) instead of the full schedule.

### Save comparison

Saves the same deal as **Save to Dashboard** (same Vault save, sign-in handling and plan rule) plus one more result key, `comparison`, after every earlier key (including the 145A and 145B keys). Messages: "Comparison saved." (or "Comparison saved to your vault (...)." in cloud mode) and "Unable to save this comparison."; signed out it is a "Login to Save comparison" link. **Only this button** saves `comparison`.

`comparison` is one entry per finance type: `type`, `first`, `last`, `totalRent`, `totalPaid` (whole cents), `annualMonthlyPercent` and `trueEffectivePercent` (percent to 2 decimals, or null when there is none, as with 100% down), `lowest`, `yearlyFirstPayments` (whole cents, at most 40), and `upfrontCosts`, `takafulTotal`, `totalCostOfOwnership`, `paymentToIncomePercent` only when costs or an income were used.

- The **Vault PDF** of a deal with `comparison` adds the comparison table, the two charts and the yearly summary (PDF only). Its CSV and Excel are exactly those of the same deal without it; the 145A and 145B rows stay as they are. The Vault card shows the plain figures only.
- The **live Export PDF** never includes the comparison.
- The **share link** page shows the report's inputs, results and main table only (it has no PDF button), so it shows the deal as before and never the comparison raw. The share code is unchanged.
- Old deals, and deals with a damaged `comparison`, export exactly as before. The PDFs of the Ijara, Murabaha, Musharaka, Takaful, Zakat and Bond reports are byte-identical to before (checked by hash).

### Checked values

Checked with a separate script outside the app and against the app's own functions before the tests were written (defaults: 300,000, 20% down, 5%, 25 years).

| Yearly summary | Paid | Unit purchase | Rent | Balance at year end |
|---|---|---|---|---|
| Diminishing Musharakah, Equal, year 1 | 21,380.00 | 9,600.00 | 11,780.00 | 230,400.00 |
| Diminishing Musharakah, Equal, year 25 | 9,860.00 | 9,600.00 | 260.00 | 0.00 |
| Level, year 1 | 16,836.24 | 4,948.63 | 11,887.61 | 235,051.37 |
| Level, year 25 | 16,833.86 | 16,386.73 | 447.13 | 0.00 |
| Murabaha, every year | 21,600.00 | 9,600.00 | 12,000.00 | |
| 1 year, year 1 | 246,500.00 | 240,000.00 | 6,500.00 | 0.00 |
| 40 years, year 1 / year 40 | 17,862.50 / 6,162.50 | 6,000.00 | 11,862.50 / 162.50 | 234,000.00 / 0.00 |

| Comparison | Murabaha | Ijara and Diminishing Musharakah |
|---|---|---|
| Equal: first / last | 1,800.00 / 1,800.00 | 1,800.00 / 803.33 |
| Equal: total paid | 600,000.00 | 450,500.00 (lowest) |
| Equal: rates | 7.67% / 7.94% | 5.00% / 5.12% |
| Equal: payment chart | 1,800.00 every year | 1,800.00 falling by 40.00 a year to 840.00 (25 points) |
| Level: first / last / total paid | unchanged | 1,403.02 / 1,400.64 / 480,903.62 |
| 1 year: total paid | 312,000.00 (9.10% / 9.49%) | 306,500.00 (1 point) |
| 40 years: total paid | 780,000.00 (7.05% / 7.28%) | 540,500.00 (40 points) |
| 0% rate | 300,000.00, 0.00% | 300,000.00, 0.00% |
| 100% down | 300,000.00, rates "-" | the same |

Code: `YearSummaryRow`, `yearlySummary`, `CHART_MAX_POINTS`, `yearlyFirstPayments`, `ComparisonSummaryEntry` and `comparisonSummary` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), the optional `charts` field of `ReportData` in `frontend/src/lib/pdfReport.ts` (without it the PDF is exactly as before), `MORTGAGE_REPORT_SCREEN` in `frontend/src/lib/glossary.ts`, `mortgageComparisonReport` and the comparison sections of `islamicMortgageReport` in `frontend/src/lib/calculatorReports.ts`, `frontend/src/components/MortgageReportActions.tsx` (new), the Compare all view of `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-report-*` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgageReport.test.tsx`, `frontend/src/__tests__/pdf/pdfReportUnchanged.test.ts`, `frontend/src/__tests__/account/mortgageReportFreePlan.test.tsx`, `frontend/src/__tests__/account/mortgageReportSignedOut.test.tsx` and `frontend/src/__tests__/shareLinks/sharedComparisonMortgage.test.tsx`.

## What changed (145D): wording and final checks

- **Page description** (the line under the page title, `/calculators/islamic-mortgage`): now "Compare Murabaha, Ijara and Diminishing Musharakah home finance side by side, with effective rates, ownership and total cost." It lives in one place, the route's `description` in `frontend/src/App.tsx` (only that text changed). The Calculators list card text is unchanged. No test checked the old text.
- **Wording check** of the 145A to 145C texts: the not-financial-advice line ("For illustration only, not financial advice. Check all costs and terms with your bank.") is the same in the costs, income and report blocks; the warning ("Your monthly payment is above 40% of your income. Check affordability with your bank.") and "Takaful (as entered)" are used the same way everywhere; no standard is named. Nothing needed changing.
- **Final regression tests** (`frontend/src/__tests__/homeFinance/mortgageFinalRegression.test.tsx`, 11 tests):
  - An old deal's PDF is byte-identical to the hash taken before 145C. An old deal from Save to Dashboard (each type) has only the old keys, and its Vault PDF, CSV and Excel are byte-identical to the page's. Damaged new keys add nothing.
  - A deal with every new key at once (floating rent, early payoff, a one-time extra, costs, income 6,000 and Save comparison): every key in its place, whole cents, `comparison` only from Save comparison; the Vault card and exports (the PDF adds the rent rate table, the comparison, the charts and the yearly summary; CSV and Excel equal the page's); the share link as a signed-out visitor (no raw key, no broken value).
  - Old deals open through a share link too. Every feature on together: both views, Download PDF report; turning everything off again saves exactly the old deal.

## The whole mortgage group (143C, 144A-144C, 145A-145D) end to end

Page: `/calculators/islamic-mortgage`. Every new key is saved **only when its feature is used**, after every earlier key, so a deal that uses nothing new saves, opens and exports exactly as before, and the Vault card keeps its items.

| Stage | Inputs saved (only when used) | Results saved (only when used) | Screen only | In the PDF, CSV and Excel |
|---|---|---|---|---|
| 143C Level rounding | (143B `paymentMethod: "level"`) | Level deals: every result in whole cents | | same rows as before |
| 144A Floating rent | `rentBasis`, `kiborByYear`, `marginPercent`, `capPercent`, `floorPercent` | whole cents | Rent rate range card | input rows; PDF-only Rent rate by year table |
| 144B Early payoff | `payoffMonth` | `payoffAmount`, `payoffSaving` (Murabaha: amount only) | | input row and two result rows |
| 144C Extra payments | `extraOnce`, `extraOnceMonth`, `extraYearly`, `extraMode` | `extraSaving`; whole cents | Extra payment column | input rows and one result row |
| 145A Costs | `takafulPercent`, `processingFee`, `registrationFee`, `otherUpfrontCosts` | `upfrontCosts`, `takafulTotal`, `totalCostOfOwnership`, `totalCostWithPayoff` | | input rows and result rows |
| 145B Income | `monthlyIncome` | `paymentToIncomePercent` | Compare all cost and income rows | input row, result row, warning Note row above 40% |
| 145C Comparison | | `comparison` (only by Save comparison) | the Compare all view itself | Vault and share-link report data: PDF-only comparison table, two charts, yearly summary. Live Export PDF, CSV and Excel: never. Download PDF report: PDF only |
| 145D | none | none | page description | none |

Always screen only: the Compare all view and its toggle (142B), the ownership-after-years card (143A) and the charts on the page. Money is saved in whole cents and percentages to 2 decimals for every new key. The share page shows a deal's inputs, results and main table (no PDF button). Other calculators' PDFs are byte-identical to before (checked by hash).
