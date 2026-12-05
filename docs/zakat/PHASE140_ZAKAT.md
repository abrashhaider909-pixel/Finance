# Phase 140: Zakat calculator, reports

Page: `/calculators/zakat`. **140A (asset shares), 140B (yearly history) and 140C (payments) are built.**

## What changed (140A)

- **Bars.** Under the result, "Your assets" shows one bar for each asset above 0, with its share as text, for example "Gold 30.6%". The share is of all the assets entered, before jewellery and debts are taken off. Nothing is shown when every asset is 0. No chart library is used.
- **PDF.** New deals save their shares (`assetBreakdown`, with the inputs). Their PDF gets a "Your assets" table with the asset, amount and share. CSV and Excel do not get it.
- **Page description:** "Calculate zakat with gold or silver Nisab, live prices, Hijri Hawl tracking, and personal or business modes."

With the default inputs (wealth 107,600):

| Asset | Share |
|---|---|
| Gold | 30.6% |
| Silver | 8.7% |
| Cash savings | 30.6% |
| Business inventory | 30.1% |

## What changed (140B)

- **Your Zakat by year**, at the bottom of the Zakat page, lists the newest saved Zakat deal for each year, newest year first, with its Zakat payable and date.
- The year comes from the deal's Hawl due date ("Due 18 Feb 2026"), or, without one, from the day it was saved ("Saved 1 Feb 2026").
- The currency symbol is shown only if the deal saved a currency. A deal with no usable Zakat payable shows "-".
- It only reads the deals the page already loads from the Vault: no extra request, and it never saves, changes or deletes a deal. While the Vault is loading, or if it cannot be read, nothing is shown. With no saved Zakat it says so.
- Code: `frontend/src/components/ZakatHistory.tsx`. Tests: `frontend/src/__tests__/zakat/zakatHistory.test.tsx`.

## What changed (140C)

- **Payments.** Each row of "Your Zakat by year" has a Payments button. It opens the payments of that saved calculation: payments belong to one saved deal, not to the year. The panel says: "Record a payment. This is only your own record. It does not send or pay money to anyone."
- **Add and Delete only** (no Edit). Delete asks "Delete this payment?" first.
- A payment keeps only a date, an amount and one of the 8 categories (the poor, the needy, zakat workers, those whose hearts are to be reconciled, freeing captives, debtors, in the cause of Allah, travellers), plus an id. Never names or free text.
- **Checks:** the amount is rounded to 2 decimals (100.006 is saved as 100.01) and must be above 0 and at most 1,000,000,000,000. The date cannot be in the future or before 1900. At most 200 payments per deal. Damaged saved payments are ignored, so no NaN is shown.
- **Paid so far** is the total of the payments. **Remaining after payments** is the Zakat after the bank's deduction (or the Zakat payable) minus that total, never below 0. Example: Zakat 2,690, paid 1,000 and 500: paid 1,500.00, remaining 1,190.00; with 500 deducted by the bank, remaining 690.00.
- **Who can change them:** whoever may edit the deal in the Vault. An organization viewer sees the payments but cannot add or delete. A deal without Zakat payable (or with 0) cannot get payments.
- **Exports:** a deal with payments gets two more result rows, Paid so far and Remaining after payments, and its PDF gets a Payments table (date, amount, category). CSV and Excel get the two rows but not the table. A deal without payments exports as before.

### How payments are saved

- They are kept in the deal's inputs as `zakatPayments`, through the Vault's existing update (`update_vault_deal` when signed in, this browser's storage when not). No database change.
- Before each add or delete the page reads the latest copy of that deal again (`getVaultDeal` in `lib/vault.ts` when signed in, this browser's storage when not), adds or removes one payment by its id, and sends the deal's full inputs back. So a payment added in another tab is not lost, and no other input is changed. The results are never sent, so Zakat payable and every other saved result stay the same.
- The yearly list picks the newest deal of a year by when it was saved, not when it was last changed, so adding a payment to an older deal does not move it.
- Share links made before a payment keep showing what they showed when they were made.
- Vault changes for this, and nothing more: `updateDeal` in `useVault.ts` and `localVault.ts` may now include `inputs` (types only), and `lib/vault.ts` has one new read, `getVaultDeal`.
- Code: `frontend/src/lib/zakatPayments.ts`, `frontend/src/components/ZakatPayments.tsx`, `frontend/src/components/ZakatHistory.tsx`. Tests: `frontend/src/__tests__/zakat/zakatPayments.test.tsx`, `frontend/src/__tests__/cloudVault/getVaultDeal.test.tsx`.

## How it fits

- `lib/pdfReport.ts` has one optional field, `pdfOnlyTables`. Only Zakat uses it, so other calculators' PDFs do not change.
- Deals saved earlier have no `assetBreakdown`, so their PDF has no table.
- The shares are saved with the inputs, not the results, so Vault cards and the Dashboard still show Zakat payable.

Code: `frontend/src/lib/zakat.ts` (`assetBreakdown`), `frontend/src/calculators/ZakatCalculator.tsx`, `zakatReport` in `frontend/src/lib/calculatorReports.ts`. Tests: `frontend/src/__tests__/zakat/`.
