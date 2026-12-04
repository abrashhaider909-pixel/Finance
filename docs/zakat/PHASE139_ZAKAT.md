# Phase 139: Zakat calculator, business mode and live prices

Page: `/calculators/zakat`. 139A is business mode. 139B is live gold and silver prices.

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

## What changed (139B)

- **Use live prices** is off by default, and nothing is requested until it is turned on. It fills in the gold and silver prices per gram.
- The visitor's browser asks the sources directly. There is no key, account, server function or database change.

| Step | Prices come from |
|---|---|
| 1 | gold-api.com, converted from US dollars with Frankfurter's rates |
| 2 | If gold-api.com fails: Frankfurter's own gold and silver |
| 3 | If both fail: the last prices saved in this browser, up to 7 days old, with their date |
| 4 | Otherwise: a message asks the user to type the price |

- Price per gram = US dollars per ounce / 31.1035 x exchange rate. Gold is rounded to 2 decimals, silver to 4.
- Prices are kept in the browser for 4 hours. Each request stops after 8 seconds, and gold-api.com gets at most one a second.
- Only positive prices from the last 3 days are accepted. Gold and silver always come from the same source.
- Typing a price turns live prices off.
- World prices can differ from a local jeweller's price.

## Saved deals

- `zakatMode` is saved only in business mode, and `businessReceivables` only when it is more than 0.
- `metalRateSource` and `metalRateDate` are saved only when live prices were on.
- All of these are saved with the inputs. There is no new result, so Vault cards and the Dashboard still show Zakat payable.
- An export row appears only if the deal saved that field, so older deals export as before.

Code: `frontend/src/lib/zakat.ts`, `frontend/src/lib/metalPrices.ts`, `frontend/src/calculators/ZakatCalculator.tsx`. Tests: `frontend/src/__tests__/zakat/`.
