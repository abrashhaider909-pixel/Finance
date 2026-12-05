# Phase 144: Islamic Mortgage floating rent, early payoff and extra payments

Page: `/calculators/islamic-mortgage`. **144A (floating rent) is built.** 144B (early payoff) and 144C (extra payments) are not built yet.

## What changed (144A): floating rent

A **Rent basis** toggle for Ijara and Diminishing Musharakah: **Fixed rate** (the default, as before) or **Floating (KIBOR + margin)**. It is hidden for Murabaha, whose price is fixed at the start; the choice is kept and comes back when switching back. The Ijara page is unchanged.

Every KIBOR value is typed by the user. There is no live data feed and nothing is fetched.

### Inputs

- **Starting KIBOR (%)**: KIBOR for year 1.
- **Margin over KIBOR (%)**.
- **Cap (%, optional)** and **Floor (%, optional)**: left blank, they are not used.
- **KIBOR by year**: one field for each year from year 2 to the end of the term ("KIBOR year N (%)"). A year left blank uses the year before; its placeholder shows the value used. A 1-year term has no table.
- The **Profit rate** field is disabled while floating rent is on and shows the year-1 rate (KIBOR + margin, within the cap and floor). Switching back to Fixed rate brings back the rate that was typed.
- On the free plan the toggle and every floating input work before the one free calculation and are disabled once the limit is reached.

### Input checks

They join the existing list: while any rule is broken, no results are shown and Save and Export stay off.

| Rule | Message |
|---|---|
| Starting KIBOR left blank | Enter the starting KIBOR (0 or more). |
| Starting KIBOR below 0 | The starting KIBOR must be 0% or more. |
| Margin left blank | Enter a margin (0 for none). |
| Margin below 0 | The margin must be 0% or more. |
| Cap below 0 | The cap must be 0% or more. |
| Floor below 0 | The floor must be 0% or more. |
| Floor above the cap (the same as a cap below the floor) | The floor must not be above the cap. |
| A later year below 0 | KIBOR must be 0% or more in year 3, 7. (the years listed) |

A cap equal to the floor is allowed: the rent is then fixed at that rate.

### The maths

- Each year's rate = KIBOR + margin, rounded to 8 decimals (so 2.1 + 2.9 is exactly 5), then held at or under the cap and at or above the floor.
- A new rate starts in **month 12k + 1**, on the bank's remaining share after month 12k's payment. Rent = remaining share x that year's rate / 12.
- **Equal unit purchase**: the unit purchase stays financed / months; only the rent follows the yearly rate.
- **Level monthly payment**: the same cent rule as 143B. At the start of a year whose rate **differs** from the year before, the payment is worked out again: the annuity of the remaining share at the new rate over the months left, rounded to the cent. The last month buys the whole remaining share, so the final balance is 0.00. Working the payment out again in a year whose rate has not changed would move it by a cent or so; checked outside the app, 18 of 24 fixed-5% cases would then differ from today's numbers, so it is only done when the rate changes.
- **With KIBOR + margin = 5% every year, the schedule is exactly the fixed 5% schedule, row by row, for both methods** (24 of 24 combinations checked: 6 KIBOR and margin pairs x 4 deals).

### What it shows

- Every existing card, from the floating schedule. The two rate cards stay; with floating rent they are an average over the whole term for the KIBOR values typed, with a note saying so.
- A screen-only **Rent rate range** card (for example "4.50% to 16.50%", or one value when every year is the same).
- A **Rent rate by year** section (own class, not a schedule table): year, KIBOR, margin, the rate used (marked "(cap)" or "(floor)" when a limit changed it), and the first payment of that year.
- A note under the schedule: "Floating rent: the rate for each year is KIBOR plus the margin, kept within the cap and floor if you set them. A new rate starts in month 13, 25 and so on, on the bank's remaining share."
- The schedule columns and row keys are unchanged. Ownership (Diminishing Musharakah) follows the floating schedule; with Equal unit purchase it does not change with the rate.
- **Compare all**: Ijara and Diminishing Musharakah use the floating rates (and the payment method); Murabaha uses the year-1 rate, with the line "Ijara and Diminishing Musharakah use the floating rent here. Murabaha's price is fixed at the start, so it uses the year-1 rate (4.50%)." The Lowest total cost tag is worked out again.

### Checked values

Checked outside the app two ways (floating point in JavaScript, exact fractions in Python; every value the same to the cent), and the app's code gives the same numbers.

| Inputs | Equal unit purchase | Level monthly payment |
|---|---|---|
| Defaults (300,000, 20% down, 25 years), KIBOR 3.5 + margin 1.5 = 5% every year | 1,800.00 / 803.33 / 150,500.00 / 450,500.00 (the fixed 5% results) | 1,403.02 / 1,400.64 / 180,903.62 / 480,903.62 (the fixed 5% results) |
| Rising KIBOR 3.0, 3.5, ... (+0.5 a year), margin 1.5 (4.50% to 16.50%) | 1,700.00 / 811.00 / 253,650.00 / 553,650.00; rates 7.33% / 7.58% | 1,334.00 / 2,432.53 / 360,145.56 / 660,145.56; rates 7.75% / 8.03%; payment 1,334.00, 1,400.82, 1,467.10, ... |
| KIBOR 1 (years 1-5), 4 (6-10), 9 (11-25), margin 1.5, floor 4, cap 9: 4.00% (floor), 5.50%, 9.00% (cap) | 1,600.00 / 806.00 / 187,330.00 / 487,330.00; rates 5.62% / 5.77% | 1,266.81 / 1,783.70 / 243,602.23 / 543,602.23; payment 1,266.81, 1,438.04, 1,785.07; rates 5.88% / 6.04% |
| KIBOR 0, margin 0 | 800.00 / 800.00 / 0.00 / 300,000.00 | the same |
| 100% down payment, rising KIBOR | 0.00 / 0.00 / 0.00 / 300,000.00; rates "-" | the same |
| 50,000, 10% down, 1 year, KIBOR 2 + 1 | 3,862.50 / 3,759.38 / 731.25 / 50,731.25 | 3,811.22 / 3,811.15 / 734.57 / 50,734.57 |
| 900,000, 12.5% down, 15 years, KIBOR 11 (years 1-3) then 9, margin 1.5 | 12,578.13 / 4,413.28 / 666,257.81 / 1,566,257.81 | 9,706.11 / 8,841.53 / 835,088.84 / 1,735,088.84; payment 8,841.45 from year 4 |
| 1,000,000,000,000, 0% down, 2 years, KIBOR 40 then 50, margin 5, cap 50 (cap hit in year 2) | 79,166,666,666.67 / 43,402,777,777.78 / 482,291,666,666.67 / 1,482,291,666,666.67 | 63,918,903,343.61 / 65,484,926,327.29 / 552,845,956,050.69 / 1,552,845,956,050.69 |

(first payment / last payment / total rent / total paid incl. the down payment)

### Saved deals and exports

- A floating deal saves new inputs **only when Floating is chosen and the type is Ijara or Diminishing Musharakah**, after the existing keys: `rentBasis: "floating"`, `kiborByYear` (one number per year, blanks filled in), `marginPercent`, and `capPercent` / `floorPercent` only when typed. `profitRatePercent` is the year-1 rate. Fixed-rate, Level, Murabaha and older deals save exactly what they saved before.
- A floating deal's saved results are rounded to whole cents (as 143C does for Level). The result keys and schedule row keys are unchanged.
- The PDF, CSV and Excel of a floating deal have extra input rows: **Rent basis**, **Margin over KIBOR**, **Cap** and **Floor** (when saved) and one text row **KIBOR by year** ("1: 3.00%, 2: 3.50%, ..."). The PDF also has a **Rent rate by year** table (year, KIBOR, margin, rate used, limit, first payment that year), through the PDF-only table route, so the CSV and Excel keep one data table. Other deals export exactly as before.
- The Vault, its exports, the Compare page (which leaves out the KIBOR list, as it does any list) and share links work with floating deals.

Code: `RentBasis`, `yearlyRentRates`, `kiborByYear`, `floatingInputErrors`, `homeFinanceFloatingSchedule`, `compareAllFloating` and `rentRateRows` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), `MORTGAGE_FLOATING_SCREEN` in `frontend/src/lib/glossary.ts`, `frontend/src/components/MortgageRateByYear.tsx`, the floating rows and PDF-only table in `islamicMortgageReport` (`frontend/src/lib/calculatorReports.ts`), the toggle and inputs in `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-floating-*` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgageFloating.test.tsx`, `frontend/src/__tests__/account/mortgageFloatingFreePlan.test.tsx` and `frontend/src/__tests__/shareLinks/sharedFloatingMortgage.test.tsx`.
