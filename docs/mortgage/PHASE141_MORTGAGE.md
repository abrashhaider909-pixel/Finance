# Phase 141: Islamic Mortgage correctness

Pages: `/calculators/islamic-mortgage` and `/calculators/ijara`. **141A (numbers) and 141B (labels and wording) are built.**

## What changed (141A)

- **Ijara now charges rent on the bank's remaining share**, like Diminishing Musharakah: each month the customer buys an equal unit of the bank's share and pays rent on what the bank still owns (remaining share x rate / 12). Before, Ijara charged rent on the original financed amount every month. This applies to the Ijara page and to the "Ijara" type on the Islamic Mortgage page.
- **One shared calculation**, `frontend/src/lib/homeFinance.ts`, used by both pages. Murabaha (flat profit on the financed amount) and Diminishing Musharakah give exactly the same numbers as before.
- The note under the mortgage page's schedule no longer describes Ijara as flat rent.

With the default inputs (property 300,000, down payment 20% = 60,000, 5%, 25 years, financed 240,000):

| | First payment | Month 2 | Last payment | Total rent or profit | Total paid (incl. 60,000 down payment) |
|---|---|---|---|---|---|
| Diminishing Musharakah | 1,800.00 (800.00 + rent 1,000.00) | 1,796.67 | 803.33 | 150,500.00 | 450,500.00 |
| Ijara (before 141A) | 1,800.00 | 1,800.00 | 1,800.00 | 300,000.00 | 600,000.00 |
| Ijara (now) | 1,800.00 | 1,796.67 | 803.33 | 150,500.00 | 450,500.00 |
| Murabaha (unchanged) | 1,800.00 | 1,800.00 | 1,800.00 | 300,000.00 | 600,000.00 |

Other Ijara checks: 15 years: 2,333.33 first, 1,338.89 last, rent 90,500.00, paid 390,500.00. At 0%: 8,333.33 every month for 100,000 over 1 year, no rent.

## Saved deals

- Saved numbers are never changed or recomputed.
- New Ijara deals (Ijara page, and mortgage type Ijara) save one extra input, `rentOnRemaining: true`. No result key was added or renamed, so Vault and Dashboard cards show the same items.
- An Ijara deal without that input and with a rate above 0 was saved with the earlier method. Its exports show its saved numbers with this note: "Saved with the earlier Ijara method (rent on the original amount). These totals are as saved and are higher than the calculator now gives for the same inputs." The note is added to the PDF and Excel subtitle, and as one "Note" row in the key results (the CSV prints only inputs and results, so the row also appears in the PDF and Excel key results).
- Diminishing Musharakah and Murabaha deals, old and new, export exactly as before, with no note. The Vault page and cards are unchanged.

## What changed (141B), wording and display only

No number, row key, result key, saved-deal format or export number changed.

- **Ijara page:** the card "Monthly Ijara payment" is now **First monthly payment** (also in the exports, as "First monthly payment (rent + equity)"). New card **Last monthly payment** (803.33 with the defaults). Under Total paid, a line such as "390,500.00 in monthly payments + 60,000.00 down payment", worked out from the schedule rows and the down payment.
- **Islamic Mortgage page:** the same Last monthly payment card (Ijara and Diminishing Musharakah 803.33, Murabaha 1,800.00 with the defaults) and the same line under Total paid (Murabaha: 540,000.00 + 60,000.00).
- The new card and line are on screen only: they are not saved and not in the PDF, CSV, Excel, Vault cards, Compare, Dashboard or share links.
- **Column headings for each type** (on screen and in the exports, which show the same headings as the page): Murabaha "Cost portion" and "Profit portion"; Ijara "Unit purchase" and "Rent"; Diminishing Musharakah "Unit purchase" and "Rent on bank's share". A saved mortgage deal without a type keeps the general headings. Total profit (Murabaha) and Total rent (Ijara, Diminishing Musharakah) were already right.
- **One short note under the schedule** for the selected type, in plain words. The Ijara page's sentence about interest is replaced by: "In this illustration the bank charges rent on the share of the property it still owns, so the payment falls as you buy more of the home. This is an educational illustration, not a financing offer."
- **Ijara chart:** starts at 0 at the bottom left ("Start") and its top is the total of the monthly payments, so it reaches the top at the last month (before, the top included the down payment). Legend: "Rent" and "Unit purchases".
- The note on old Ijara deals' exports (141A) is unchanged.

Code: `frontend/src/lib/homeFinance.ts`, `frontend/src/calculators/IjaraCalculator.tsx`, `frontend/src/calculators/IslamicMortgageCalculator.tsx`, `ijaraReport` and `islamicMortgageReport` in `frontend/src/lib/calculatorReports.ts`, `OLD_IJARA_METHOD_NOTE`, `mortgageScheduleColumns` and `HOME_FINANCE_SCREEN` in `frontend/src/lib/glossary.ts`. Tests: `frontend/src/__tests__/homeFinance/homeFinance.test.tsx` and `homeFinanceLabels.test.tsx`.
