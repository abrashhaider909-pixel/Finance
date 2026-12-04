# Phase 139: Zakat calculator, business mode

Page: `/calculators/zakat`. **139A (business mode) is built. 139B (live gold and silver prices) is not.**

## What changed (139A)

- **Zakat mode:** Personal (default) or Business. Business keeps every field and adds **Business receivables**: money customers owe the business that is expected to be paid. It is added to the wealth.
- In Personal mode, anything typed in Business receivables is ignored.
- Each amount is entered only once, not in both "Debts owed to you" and "Business receivables".
- Fixed assets such as shop fittings and buildings are not counted. This is a common approach; a qualified scholar should confirm it for each case.

With the default inputs (wealth 107,600, Zakat 2,690):

| Change | Result |
|---|---|
| Business receivables 15,000 | Zakat 3,065.00 (solar 3,159.40) |
| Also debts due of 20,000 | Zakat 2,565.00 |

## Saved deals

- `zakatMode` is saved only in business mode, and `businessReceivables` only when it is more than 0.
- Both are saved with the inputs. There is no new result, so Vault cards and the Dashboard still show Zakat payable.
- An export row appears only if the deal saved that field, so older deals export as before.

Code: `frontend/src/lib/zakat.ts`, `frontend/src/calculators/ZakatCalculator.tsx`. Tests: `frontend/src/__tests__/zakat/`.
