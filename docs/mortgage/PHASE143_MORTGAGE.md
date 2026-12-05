# Phase 143: Islamic Mortgage input checks, cards and payment method

Page: `/calculators/islamic-mortgage`. **143A (input checks, cards, button name), 143B (Level monthly payment) and 143C (Level saved results in whole cents) are built.**

## What changed (143A)

Screen only: nothing new is saved, and the PDF, CSV and Excel exports, Vault, Compare page, Dashboard and share links are unchanged. Every existing card, the 142A rate cards and ownership section, the 142B Compare all view, the schedule, its notes, and every row and result key stay as they were. The Ijara page is unchanged.

### Input checks

One message for each broken rule, listed together in form order (before, one sentence covered every rule):

| Rule | Message |
|---|---|
| Property price above 0 (blank is an error) | Enter a property price above 0. |
| Down payment left blank | Enter a down payment (0 for none). |
| Down payment from 0% to 100% (100% stays valid: nothing is financed, results show 0.00 and "-") | The down payment must be between 0% and 100%. |
| Profit rate left blank | Enter a profit rate (0 for none). |
| Profit rate 0% or more | The profit rate must be 0% or more. |
| Tenure a whole number of years from 1 to 40 (blank is an error) | The tenure must be a whole number of years, from 1 to 40. |

The only rule change: a blank down payment or a blank profit rate used to count as 0 and was accepted; it is now an error. While any rule is broken, no results are shown and Save and Export stay off, as before. On the free plan, before the free calculation, the page still shows "Calculate once to use your free calculation."

### Two new cards

- **Financed amount** (every finance type): property price - down payment. 240,000.00 with the defaults.
- **Ownership after 5 / 10 / 15 years** (Diminishing Musharakah only): the customer's share of the home at months 60, 120 and 180, from the same ownership path as the "Your ownership" section. A year after the end of the term shows "100.00% (term ended)". A year that is exactly the end of the term shows 100.00%.

### The form button

"Calculate Schedule" is now **Save Calculation**, with exactly the same behaviour (class `go`, `type="submit"`):

- Results were already live and still are: they update on every change, with no click.
- On the free plan the button uses the one free calculation and shows the results; the inputs then lock, as before.
- On any plan it shows the Save to Vault and Share bar, as before. Save to Dashboard and the exports work as before.

### Checked values

Checked outside the app with exact fractions (Diminishing Musharakah):

| Inputs | Financed amount | Ownership after 5 / 10 / 15 years |
|---|---|---|
| Defaults: 300,000, 20% down, 5%, 25 years | 240,000.00 | 36.00% / 52.00% / 68.00% |
| 15 years | 240,000.00 | 46.67% / 73.33% / 100.00% |
| 900,000, 12.5% down, 4.85%, 30 years | 787,500.00 | 27.08% / 41.67% / 56.25% |
| 0% rate | 240,000.00 | 36.00% / 52.00% / 68.00% |
| 100% down payment | 0.00 | 100.00% / 100.00% / 100.00% |
| 50,000, 10% down, 3%, 1 year | 45,000.00 | 100.00% (term ended) for all three |
| 7 years | 240,000.00 | 77.14% / 100.00% (term ended) / 100.00% (term ended) |

Code: `mortgageInputErrors` and `ownershipAtMonths` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), `MORTGAGE_LIVE_SCREEN` in `frontend/src/lib/glossary.ts`, `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-validation-list` and `home-finance-ownership-years` classes in `frontend/src/site.css` (the Financed amount card carries `home-finance-financed`). Tests: `frontend/src/__tests__/homeFinance/mortgageLiveCards.test.tsx`; the button's new name is in the test helper's submit pattern and in one mortgageCompare test line, with no expected values changed.

## What changed (143B)

A **Payment method** toggle for Ijara and Diminishing Musharakah on the Islamic Mortgage page: two buttons with `aria-pressed`, **Equal unit purchase** (the default, the method used so far) and **Level monthly payment**. The Ijara page is unchanged (Equal unit purchase).

- **Murabaha** has no payment method: the toggle is hidden, the choice is ignored and nothing is saved for it. The choice is kept, so it comes back when switching back to Ijara or Diminishing Musharakah.
- On the free plan the toggle works before the one free calculation and is disabled once the limit is reached, like every other input.
- With Equal unit purchase the page, its saved deals and its exports are exactly as before.

### The Level maths (the cent rule)

- r = rate / 12 / 100, n = years x 12. Payment = financed x r / (1 - (1 + r)^-n), or financed / n at 0%, **rounded to the cent**.
- Each month: rent = the bank's remaining share x r, **rounded to the cent**; unit purchase = payment - rent.
- In the **last month** the customer buys the whole remaining share, so the rounding lands in the last payment and the final balance is exactly **0.00**.
- The schedule is worked in whole cents (the financed amount is taken to the nearest cent), so every row adds up exactly: payments = total paid - down payment, and the unit purchases add up to the financed amount.

### What Level shows

- The same schedule columns and row keys; the First and Last monthly payment cards; Total rent and Total paid from the schedule.
- The rate cards do not change (to two decimals): rent is still charged on the falling balance.
- Ownership (Diminishing Musharakah) grows more slowly, because the early unit purchases are small: the "Your ownership" section and the 143A Ownership after 5 / 10 / 15 years card use the Level schedule.
- A note under the schedule: "Level monthly payment: you pay the same amount every month (the last payment takes the rounding). Early payments are mostly rent, so you buy the bank's share more slowly and pay more rent in total than with Equal unit purchase at the same rate."
- **Compare all**: Ijara and Diminishing Musharakah follow the chosen method, with the line "Ijara and Diminishing Musharakah use the Level monthly payment here. Murabaha is unchanged." Murabaha is unchanged, and the Lowest total cost tag is worked out again.

### Saved deals and exports

- A Level deal saves one new input, `paymentMethod: "level"`, only when Level is chosen and the type is Ijara or Diminishing Musharakah. A deal without it is Equal unit purchase, so every old deal opens and exports exactly as before. Equal and Murabaha deals save exactly the same inputs as before. Level Ijara deals still save `rentOnRemaining: true`, so they never get the 141A earlier-method note; that note's logic is unchanged.
- The result keys and schedule row keys are unchanged (`monthlyPayment` is the first payment, `totalProfit` the total rent).
- The PDF, CSV and Excel of a Level deal have one extra input row, **Payment method: Level monthly payment**. No subtitle change. Equal, Murabaha and old deals have no such row.

### Checked values

Checked outside the app two ways (exact fractions in Python, floating point in JavaScript), and the app's code gives the same numbers:

| Inputs (Level) | First payment | Last payment | Total rent | Total paid | Rates | DM ownership after 5 / 10 / 15 years |
|---|---|---|---|---|---|---|
| Defaults: 300,000, 20% down, 5%, 25 years | 1,403.02 | 1,400.64 | 180,903.62 | 480,903.62 | 5.00% / 5.12% | 29.14% / 40.86% / 55.91% |
| 15 years | 1,897.90 | 1,899.16 | 101,623.26 | 401,623.26 | 5.00% / 5.12% | 40.35% / 66.48% / 100.00% |
| 0% rate | 800.00 | 800.00 | 0.00 | 300,000.00 | 0.00% / 0.00% | 36.00% / 52.00% / 68.00% |
| 100% down payment | 0.00 | 0.00 | 0.00 | 300,000.00 | - / - | 100.00% / 100.00% / 100.00% |
| 900,000, 12.5% down, 4.85%, 30 years | 4,155.57 | 4,158.25 | 708,507.88 | 1,608,507.88 | 4.85% / 4.96% | 19.82% / 29.15% / 41.03% |
| 50,000, 10% down, 3%, 1 year | 3,811.22 | 3,811.15 | 734.57 | 50,734.57 | 3.00% / 3.04% | 100.00% (term ended) x 3 |
| 1,000,000,000,000, 0% down, 50%, 1 year | 107,585,118,538.98 | 107,585,118,538.99 | 291,021,422,467.77 | 1,291,021,422,467.77 | 50.00% / 63.21% | 100.00% (term ended) x 3 |
| 100,000, 0% down, 0%, 1 year | 8,333.33 | 8,333.37 | 0.00 | 100,000.00 | 0.00% / 0.00% | 100.00% (term ended) x 3 |

(The unrounded annuity would give total rent 180,904.83 with the defaults; with the payment fixed at 1,403.02 and the rounding in the last payment it is 180,903.62.)

Defaults, schedule: month 1 is 1,403.02 = 403.02 unit + 1,000.00 rent, balance 239,596.98; month 300 is 1,400.64 = 1,394.83 + 5.81, balance 0.00. Ownership with the defaults: start 60,000.00 (20.00%), month 1 60,403.02 (20.13%), year 1 64,948.63 (21.65%), year 5 87,407.84 (29.14%), month 150 143,746.45 (47.92%), end 300,000.00 (100.00%).

Code: `PaymentMethod`, `levelMonthlyPayment`, `homeFinanceLevelSchedule`, `homeFinanceScheduleFor` and `compareAllFor` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), `MORTGAGE_LEVEL_SCREEN` in `frontend/src/lib/glossary.ts`, the one input row in `islamicMortgageReport` (`frontend/src/lib/calculatorReports.ts`), the optional `methodNote` prop of `frontend/src/components/MortgageCompare.tsx` (not given: it renders as before), the toggle in `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-method-toggle*`, `home-finance-level-note` and `mortgage-compare-method-note` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgageLevel.test.tsx` and `frontend/src/__tests__/account/mortgageLevelFreePlan.test.tsx`.

## What changed (143C)

A Level deal's saved results are rounded to whole cents before saving, so the Vault card shows `totalPaid` 480903.62 and `totalProfit` 180903.62 with the defaults (before: 480903.6199999999 and 180903.6199999999, floating-point noise from adding up the rent). Every saved result key is rounded the same way (`monthlyPayment`, `totalProfit`, `totalPaid`, `totalProfitOrRent` and the schedule rows, which were already whole cents). Key names, saved inputs, the page and the exports' text are unchanged. Equal unit purchase, Murabaha and deals saved earlier are unchanged (Equal and Murabaha deals can still save values such as 90499.99999999956 with 15 years). Code: `frontend/src/calculators/IslamicMortgageCalculator.tsx`. Tests: `frontend/src/__tests__/homeFinance/mortgageLevelRounding.test.tsx`.
