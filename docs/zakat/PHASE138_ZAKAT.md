# Phase 138: Zakat calculator, parts 6 to 9

Page: `/calculators/zakat`. 138A is part 6. 138B is parts 7, 8 and 9.

**Religious rulings (school of thought, jewellery, bank deduction) should be checked by a qualified scholar.**

## What changed (138A)

1. **Year type.** Lunar is 2.5% (default). Solar is 2.577%. The rate shown on the page and in exports follows the choice.
2. **Hawl start date (optional).** The page shows the date in both calendars, and the due date:

   | Year type | Due date |
   |---|---|
   | Lunar | The same Hijri date next year, 354 or 355 days later in most cases. Day 30 becomes day 29 if that month has no day 30 |
   | Solar | The same Gregorian date next year. 29 February becomes 28 February |

3. **Status.**

   | Case | Message |
   |---|---|
   | Wealth below Nisab | No Zakat due |
   | Nisab reached, due date not reached | Zakat will be due on that date, with the estimated amount |
   | Nisab reached, on or after the due date | Zakat is due |
   | Nisab reached, no start date | Zakat is due, as before this phase |

4. **Local Hijri date.** Hijri dates use the browser's Umm al-Qura calendar. If the local date is one day behind or ahead, the whole Hijri calendar shifts, not only the due date.

## What changed (138B)

1. **More assets (part 7).** Shares and investments, foreign currency, crypto and saved rental income are added to the wealth. Nothing is converted.
2. **School of thought (part 8).** Hanafi (default) counts all jewellery. Shafi'i, Maliki and Hanbali leave out jewellery worn regularly, which cannot be more than the gold and silver entered. The school never changes the Nisab.
3. **Bank deduction (part 9).** Remaining zakat to pay = Zakat payable less what the bank took, never below 0. Cash is entered as it was before the bank took Zakat.

With the default inputs (wealth 107,600, Zakat 2,690):

| Change | Result |
|---|---|
| Shares 10,000 | Zakat 2,940.00 |
| Shafi'i, jewellery 12,000 | Zakat 2,390.00 |
| Bank took 500 | Remaining 2,190.00 (solar 2,272.85) |

## Where the code is

- Dates: `frontend/src/lib/hijri.ts`
- Rates, assets, jewellery and bank deduction: `frontend/src/lib/zakat.ts`
- Page: `frontend/src/calculators/ZakatCalculator.tsx`
- Export rows: `zakatReport` in `frontend/src/lib/calculatorReports.ts`
- Tests: `frontend/src/__tests__/zakat/`

## Saved deals

- `hawlStartDate`, `hawlDueDate` and `localHijriDate` are saved only when a start date was entered. `yearType` is saved with a start date or a solar year.
- 138B fields (`shares`, `foreignCurrency`, `crypto`, `rentalIncome`, `school`, `jewellery`, `bankDeduction`) are saved only when used.
- Vault cards and the Dashboard show only the first four results, and the database puts short names first. So the Hawl details are saved with the inputs, and the only new result has a long name: `remainingZakatToPay`.
- An export row appears only if the deal saved that field, so older deals export as before.
- The due date is exported, not the status, which would go out of date.
