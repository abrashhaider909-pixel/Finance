# Phase 138: Zakat calculator, Hawl and year type

Page: `/calculators/zakat`. **138A (part 6) is built. 138B (parts 7, 8 and 9) is not.**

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

## Where the code is

- Dates: `frontend/src/lib/hijri.ts`
- Rates: `zakatRate` in `frontend/src/lib/zakat.ts`
- Page: `frontend/src/calculators/ZakatCalculator.tsx`
- Export rows: `zakatReport` in `frontend/src/lib/calculatorReports.ts`
- Tests: `frontend/src/__tests__/zakat/`

## Saved deals

- `hawlStartDate`, `hawlDueDate` and `localHijriDate` are saved only when a start date was entered. `yearType` is saved with a start date or a solar year.
- They are saved with the inputs. The results are unchanged, because Vault cards and the Dashboard show only the first four.
- An export row appears only if the deal saved that field, so older deals export as before.
- The due date is exported, not the status, which would go out of date.
