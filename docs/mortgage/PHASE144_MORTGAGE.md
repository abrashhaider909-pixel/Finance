# Phase 144: Islamic Mortgage floating rent, early payoff and extra payments

Page: `/calculators/islamic-mortgage`. **144A (floating rent), 144B (early payoff) and 144C (extra payments) are built.**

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

## What changed (144B): early payoff

An **Early payoff** toggle (off by default) for all three finance types, with the field **Early payoff month**. Off, the page, its saved deals and its exports are exactly as before. The schedule, the cards, the rate cards and every other section stay unchanged with payoff on: the payoff is shown in its own section.

### The rule and the messages

The payoff month is a whole number from 1 to the term's last month - 1 (1 to 299 for 25 years, 1 to 11 for 1 year). The message joins the existing list: while it shows, no results are shown and Save and Export stay off.

| Case | Message |
|---|---|
| Blank | Enter the month you would pay off (1 to 299). |
| Not a whole number, below 1, or after month n - 1 (also when the tenure is shortened past it) | The payoff month must be a whole number from 1 to 299. |

On the free plan the toggle and the field work before the one free calculation and are disabled once the limit is reached.

### The maths

The customer pays month X's normal payment, then pays off at the end of month X. It reads the finished schedule's rows, so it works the same with fixed or floating rent and with Equal unit purchase or Level (and, later, with a schedule that has extra payments).

- **Ijara and Diminishing Musharakah**: payoff amount = the bank's remaining share after month X. **Rent saved** = the rent the schedule would charge in months X+1 to the end, compared with the same deal (same rent basis and method) kept to the end; it equals the full-term total paid minus the total paid with payoff. Total paid with payoff = down payment + payments of months 1 to X + payoff amount.
- **Murabaha**: remaining amount = every instalment still to come = cost portion (the cost still owed) + profit portion. There is no saving figure; the note says: "In Murabaha the sale price is fixed. Any discount (ibra) for paying early is at the bank's choice and is not included here."
- A 100% down payment shows 0.00 with "Nothing is financed."

### What it shows

- An **Early payoff** section: "Paying off at the end of month X, after that month's payment, compared with keeping the same deal to the end." Then, for Ijara and Diminishing Musharakah: **Payoff amount at month X**, **Rent saved**, **Paid up to month X** and **Total paid with payoff** (incl. down payment). For Murabaha: **Remaining amount at month X**, **Cost portion**, **Profit portion** and the note.
- Diminishing Musharakah's ownership section gets the line "With early payoff at month X you own 100% of the home from month X."
- **Compare all** gets the line "Early payoff and extra payments are not included here."; its table is unchanged.

### Checked values

Checked outside the app two ways (floating point in JavaScript, exact fractions in Python; every value the same to the cent), and the app's code gives the same numbers. In every Ijara and Diminishing Musharakah case, rent saved = full-term total paid - total paid with payoff.

| Inputs | Payoff amount | Rent saved | Paid up to month X | Total paid with payoff | Kept to the end |
|---|---|---|---|---|---|
| Defaults (300,000, 20% down, 5%, 25 years), Equal, month 60 | 192,000.00 | 96,400.00 | 102,100.00 | 354,100.00 | 450,500.00 |
| Defaults, Equal, month 120 | 144,000.00 | 54,300.00 | 192,200.00 | 396,200.00 | 450,500.00 |
| Defaults, Equal, month 299 | 800.00 | 3.33 | 389,696.67 | 450,496.67 | 450,500.00 |
| Defaults, Level, month 60 | 212,592.16 | 124,130.26 | 84,181.20 | 356,773.36 | 480,903.62 |
| Defaults, rising KIBOR (3.0 + 0.5 a year, margin 1.5), Equal, month 120 | 144,000.00 | 127,740.00 | 221,910.00 | 425,910.00 | 553,650.00 |
| Defaults, rising KIBOR, Level, month 120 | 187,569.07 | 217,597.49 | 194,979.00 | 442,548.07 | 660,145.56 |
| 0% rate, Equal, month 60 | 192,000.00 | 0.00 | 48,000.00 | 300,000.00 | 300,000.00 |
| 100% down payment, month 60 | 0.00 | 0.00 | 0.00 | 300,000.00 | 300,000.00 |
| 50,000, 10% down, 3%, 1 year, Level, month 6 | 22,668.50 | 198.75 | 22,867.32 | 50,535.82 | 50,734.57 |
| 1,000,000,000,000, 0% down, 50%, 1 year, Level, month 6 | 560,928,694,733.41 | 84,582,016,500.48 | 645,510,711,233.88 | 1,206,439,405,967.29 | 1,291,021,422,467.77 |

| Murabaha | Remaining amount | Cost portion | Profit portion | Total paid |
|---|---|---|---|---|
| Defaults, month 60 | 432,000.00 | 192,000.00 | 240,000.00 | 600,000.00 (unchanged) |
| 50,000, 10% down, 3%, 1 year, month 6 | 23,175.00 | 22,500.00 | 675.00 | 51,350.00 (unchanged) |

### Saved deals and exports

- A deal saves the input `payoffMonth` **only when early payoff is used**, after every earlier key (including the 144A keys), and the results `payoffAmount` and `payoffSaving` (Murabaha: `payoffAmount` only), in whole cents, after every earlier result key, so the Vault card still shows the same four items. Deals without payoff, old deals and every other deal save exactly what they saved before.
- The PDF, CSV and Excel of a payoff deal have one more input row, **Early payoff after month**, and two more result rows: **Payoff amount at month X** and **Rent saved by paying off early** (Murabaha: **Remaining amount at month X** and a **Note** row with the ibra text). Other deals export exactly as before.
- The Vault, its exports, the Compare page and share links work with payoff deals.

Code: `PayoffRow`, `EarlyPayoff`, `earlyPayoff` and `payoffInputErrors` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), `MORTGAGE_PAYOFF_SCREEN` in `frontend/src/lib/glossary.ts`, `frontend/src/components/MortgagePayoff.tsx`, the payoff rows in `islamicMortgageReport` (`frontend/src/lib/calculatorReports.ts`), the toggle, field and results in `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-payoff-*` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgagePayoff.test.tsx`, `frontend/src/__tests__/account/mortgagePayoffFreePlan.test.tsx` and `frontend/src/__tests__/shareLinks/sharedPayoffMortgage.test.tsx`.

## What changed (144C): extra payments

An **Extra payments** toggle for Ijara and Diminishing Musharakah, off by default. It is hidden for Murabaha, whose price is fixed at the start; the choice is kept and comes back when switching back. It works with fixed and floating rent and with Equal unit purchase and Level, and together with early payoff.

### Inputs

- **One-time extra payment** and **Month of one-time extra payment** (1 to the term's last month - 1).
- **Yearly extra payment**, paid at the end of months 12, 24 and so on, never in the last month.
- **After an extra payment**: **Reduce term** (the default) or **Reduce payment**.

| Rule broken | Message |
|---|---|
| Both amounts blank | Enter a one-time or yearly extra payment. |
| An amount of 0 or less | An extra payment must be above 0. |
| A one-time amount with no month | Enter the month of the one-time extra payment. |
| A month that is not a whole number from 1 to n - 1 | The month of the one-time extra payment must be from 1 to 299. |

An extra payment larger than what is still owed is **not an error**: it is cut to the whole remaining share, the schedule ends that month, later yearly extras are dropped, and a note says so ("The extra payment in month 60 was cut to 212,592.16, the whole remaining share; the home is fully yours at month 60.").

On the free plan the toggle, the fields and the two buttons work before the one free calculation and are disabled once the limit is reached.

### The maths

An extra payment is made at the end of its month, after that month's payment, and buys more of the bank's share. It is inside that row's payment and unit purchase, so every row still adds up and the unit purchases still total the financed amount.

| Method | Reduce term | Reduce payment |
|---|---|---|
| Equal unit purchase | The unit stays the same, so the schedule ends earlier | The unit becomes the remaining share / the months left |
| Level (whole cents) | The payment stays the same; the planned end moves to the fewest months that still pay off the share (a later rate change works the payment out over the months to that end) | The payment is worked out again over the months left |

With no extra payments the schedule is exactly the one before 144C (tested). **Rent saved by extra payments** is measured against the same deal (same rent basis and method) without extra payments. Early payoff is worked out on the schedule with extras; if that schedule ends at or before the payoff month the page says "The home is already fully yours by month E."

### What it shows

- An **Extra payments** section: **Extra payments made**, **Rent saved by extra payments**, and **Term** ("288 months (12 fewer)") for Reduce term or **Monthly payment after the extra payment** for Reduce payment; plus the cut note when an extra payment was cut.
- The schedule gets a screen-only **Extra payment** column, and its heading's "N monthly payments" follows the new length.
- The **First** and **Last monthly payment** cards show the regular payment, without the extra. At a fixed rent the two rate cards stay 5.00% / 5.12%. Diminishing Musharakah ownership reaches 100% at the new end.
- **Compare all** is unchanged and gets the line "Early payoff and extra payments are not included here."

### Checked values

Checked outside the app two ways (floating point in JavaScript, exact fractions in Python; every value the same to the cent), and the app's code gives the same numbers. In every case the unit purchases add up exactly to the financed amount and the final balance is 0.00.

| Inputs | Months | Payment after the extra | Last payment | Extras paid | Total rent | Rent saved | Total paid |
|---|---|---|---|---|---|---|---|
| Defaults (300,000, 20% down, 5%, 25 years), Equal, once 10,000 at month 12, Reduce term | 288 | 1,718.33 | 401.67 | 10,000.00 | 138,740.00 | 11,760.00 | 438,740.00 |
| Same, Reduce payment | 300 | 1,683.61 | 768.47 | 10,000.00 | 144,479.17 | 6,020.83 | 444,479.17 |
| Defaults, Level, once 10,000 at month 12, Reduce term | 278 | 1,403.02 | 612.94 | 10,000.00 | 159,249.48 | 21,654.14 | 459,249.48 |
| Same, Reduce payment | 300 | 1,343.33 | 1,341.11 | 10,000.00 | 173,713.06 | 7,190.56 | 473,713.06 |
| Defaults, Equal, yearly 5,000, Reduce term | 200 | 1,739.17 | 803.33 | 80,000.00 | 101,000.00 | 49,500.00 | 401,000.00 |
| Defaults, Level, yearly 5,000, Reduce term | 194 | 1,403.02 | 1,018.90 | 80,000.00 | 111,801.76 | 69,101.86 | 411,801.76 |
| Defaults, Level, yearly 5,000, Reduce payment (the year-23 extra is cut to 4,516.51) | 276 | 1,373.17 | 198.15 | 114,516.51 | 138,297.63 | 42,605.99 | 438,297.63 |
| Defaults, Level, once 1,000,000 at month 60 (cut to 212,592.16) | 60 | - | 1,403.02 | 212,592.16 | 56,773.36 | 124,130.26 | 356,773.36 |
| 0% rate, Equal, once 10,000 at month 12, Reduce term | 288 | 800.00 | 400.00 | 10,000.00 | 0.00 | 0.00 | 300,000.00 |
| 50,000, 10% down, 3%, 1 year, Level, once 5,000 at month 6, Reduce payment | 12 | 2,970.57 | 2,970.58 | 5,000.00 | 690.75 | 43.82 | 50,690.75 |
| Defaults, rising KIBOR (3.0 + 0.5 a year, margin 1.5), Level, yearly 5,000, Reduce term | 197 | 1,396.62 | 1,459.96 | 80,000.00 | 167,602.24 | 192,543.32 | 467,602.24 |
| 1,000,000,000,000, 0% down, 50%, 1 year, Level, once 100,000,000,000 at month 6, Reduce term | 11 | 107,585,118,538.98 | 88,223,530,329.42 | 100,000,000,000.00 | 264,074,715,719.22 | 26,946,706,748.55 | 1,264,074,715,719.22 |

"Payment after the extra" is the regular payment of the month after the (first) extra payment.

### Saved deals and exports

- A deal saves the inputs `extraOnce` and `extraOnceMonth` (when a one-time extra is typed), `extraYearly` (when a yearly extra is typed) and `extraMode` (`"term"` or `"payment"`) **only when extra payments are used**, after every earlier key (including the 144A and 144B keys). The result `extraSaving` (whole cents) goes after every earlier result key, so the Vault card still shows the same four items. Deals with extras save every result in whole cents. The schedule rows get no new key. Deals without extras, old deals and every other deal save exactly what they saved before.
- The PDF, CSV and Excel of an extras deal have more input rows, **One-time extra payment** ("10,000.00 in month 12"), **Yearly extra payment** and **After an extra payment** (Reduce term / Reduce payment), and one more result row, **Rent saved by extra payments**. The Extra payment column is screen-only. Other deals export exactly as before.
- The Vault, its exports, the Compare page and share links work with extras deals.

Code: `ExtraMode`, `ExtraPayments`, `ExtrasRow`, `extraRequestedAt`, `extraInputErrors` and `homeFinanceExtrasSchedule` in `frontend/src/lib/homeFinance.ts` (added; no existing function changed), `MORTGAGE_EXTRA_SCREEN` in `frontend/src/lib/glossary.ts`, `frontend/src/components/MortgageExtra.tsx`, the extra rows in `islamicMortgageReport` (`frontend/src/lib/calculatorReports.ts`), the toggle, fields, column and results in `frontend/src/calculators/IslamicMortgageCalculator.tsx`, and the `mortgage-extra-*` classes in `frontend/src/site.css`. Tests: `frontend/src/__tests__/homeFinance/mortgageExtra.test.tsx`, `frontend/src/__tests__/account/mortgageExtraFreePlan.test.tsx` and `frontend/src/__tests__/shareLinks/sharedExtraMortgage.test.tsx`.
