# Phase 137: Zakat calculator, parts 1 to 4

Page: `/calculators/zakat` (Pro plan, as before). The default result is unchanged: gold Nisab, 85 g, 2.5%.

## What changed

1. **Validation and debts.** A wrong amount shows a message under its field. "Debts you owe" is now "Debts due within the next 12 months".
2. **Nisab.** Gold (default) or silver, in either set of weights:

   | Weights | Gold | Silver |
   |---|---|---|
   | International (default) | 85 g | 595 g |
   | Pakistan / tola | 7.5 tola = 87.48 g | 52.5 tola = 612.36 g |

   Silver is shown as a recommendation. The wrong "Hanafi standard" wording is gone.
3. **Weight.** Gold and silver can be entered by value or by weight (grams or tola). Gold value = weight x karat / 24 x price per gram.
4. **Currency.** PKR (default), USD, SAR, AED or GBP. It changes the symbol only; amounts are never converted.

## Where the code is

- Maths and defaults: `frontend/src/lib/zakat.ts`
- Page: `frontend/src/calculators/ZakatCalculator.tsx`
- PDF, CSV and Excel rows: `zakatReport` in `frontend/src/lib/calculatorReports.ts`
- Tests: `frontend/src/__tests__/zakat/`

## Saved deals

- New deals save `nisabStandard`, `nisabUnits` and `currency`, plus prices and weights when they are used.
- A deal without `nisabStandard` was saved before this phase. It means gold, 85 g, and exports only the rows and labels it was saved with.
- Saved deals can be viewed, compared and exported, not reopened in the calculator.
- "Save Calculation" still writes only the short browser history, in its old format. The Vault buttons save everything.

## Later phases

138: Hawl, more assets, school of thought, bank deduction. 139: live prices, business mode. 140: chart, history, payments.
