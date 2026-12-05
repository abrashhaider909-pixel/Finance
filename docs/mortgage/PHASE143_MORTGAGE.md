# Phase 143: Islamic Mortgage input checks, cards and payment method

Page: `/calculators/islamic-mortgage`. **143A (input checks, cards, button name) is built. 143B (Level monthly payment) is not built yet.**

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
