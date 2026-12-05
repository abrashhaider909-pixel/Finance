# Phase 140: Zakat calculator, reports

Page: `/calculators/zakat`. **140A (asset shares) and 140B (yearly history) are built. 140C (payments) is not.**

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

## How it fits

- `lib/pdfReport.ts` has one optional field, `pdfOnlyTables`. Only Zakat uses it, so other calculators' PDFs do not change.
- Deals saved earlier have no `assetBreakdown`, so their PDF has no table.
- The shares are saved with the inputs, not the results, so Vault cards and the Dashboard still show Zakat payable.

Code: `frontend/src/lib/zakat.ts` (`assetBreakdown`), `frontend/src/calculators/ZakatCalculator.tsx`, `zakatReport` in `frontend/src/lib/calculatorReports.ts`. Tests: `frontend/src/__tests__/zakat/`.
