# PK-1: Pakistan rates card (policy rate and KIBOR)

## What it is

A card titled **Pakistan rates (for reference)** shows the policy rate and KIBOR for 3, 6 and 12
months (offer and bid), each with its **as-of date** and **source**. The numbers are typed by hand
into one file. Nothing is fetched, saved with a deal or put in an export.

Where it appears:

- **Islamic Mortgage page**, only when the Rent basis is **Floating (KIBOR + margin)** (Ijara and
  Diminishing Musharakah), right after the floating fields.
- **Risk Lab, Floating rent tab**, after the inputs. Here it also says the tab's starting values
  are examples, not today's rates.

Not on the Ijara page, the Murabaha page or the Risk Lab Sukuk tab.

Each KIBOR row has a **Use this rate** button. It copies the **offer** rate into **Starting KIBOR**.
It never fills the margin. The policy rate is for reference only and has no button. Until the user
presses the button nothing changes: the mortgage page's Starting KIBOR stays blank, and the Risk
Lab defaults stay 3 / 3 / 2 with seed 12345. On the Risk Lab, Long-run KIBOR follows Starting KIBOR
until it is changed by hand, exactly as when typing. On the free plan the buttons are disabled
once the free calculation is used, like every other input.

Files:

| File | What |
|---|---|
| `frontend/src/lib/pkRatesData.ts` | **The numbers. The only file to edit by hand.** |
| `frontend/src/lib/pkRates.ts` | Rules (old date, bad date, bid above offer) and all the card's words. |
| `frontend/src/components/PkRatesCard.tsx`, `PkRatesCard.css` | The card. |
| `frontend/src/__tests__/pkRates/*`, `frontend/src/__tests__/account/pkRatesFreePlan.test.tsx` | Tests. |

The two pages each got one import line and one line that places the card. Nothing else in them
changed.

## Updating the rates by hand

1. **Find the numbers on sbp.org.pk.** Menu names can change, so look for these pages:
   - **KIBOR:** the daily KIBOR sheet (under Economic Data, then Interest rates, then KIBOR). Use the
     sheet for the day you want. Copy the **Bid** and **Offer** for **3 months**, **6 months** and
     **1 year (12 months)**.
   - **Policy rate:** the current policy rate, for example in the **Structure of Interest Rates**
     sheet or the latest Monetary Policy Statement. Note the date it took effect.
2. **Open `frontend/src/lib/pkRatesData.ts`** and change only the values:
   - `percent`, `bid`, `offer`: the number as published, % a year, **no % sign, no rounding**
     (for example `12.29`). Use `null` for a number you don't have.
   - `asOf`: the date the rate applies to, written `"YYYY-MM-DD"` in quotes (for example
     `"2026-12-04"`). For KIBOR this is the sheet's date. For the policy rate it is the date the rate
     took effect.
   - `source`: short text in quotes, shown under the rate (for example
     `"SBP KIBOR sheet, 4 Dec 2026"`).
   - The bid must not be above the offer. A date must not be after today.
3. **Run the PK rates tests only**, from the `frontend` folder:

   ```
   npm.cmd exec -- vitest run src/__tests__/pkRates src/__tests__/account/pkRatesFreePlan.test.tsx
   ```

   They check the file's shape and rules (numbers from 0 to 100, bid not above offer, real dates not
   after today, a source for every rate that is set). They never check the numbers themselves, so
   they don't need changing when the rates change.
4. If they all pass, commit.

## The old-rate rule

- A **KIBOR** row older than **14 days** shows: "This rate is more than 14 days old. Look for a
  newer rate before you use it."
- The **policy rate** row shows the same warning after **90 days**.
- An old rate **keeps** its Use this rate button.
- Change the limits in `staleAfterDays` (`policy` and `kibor`) in `pkRatesData.ts`.
- "Today" is the user's own date. Exactly 14 (or 90) days is not old yet.
- A row is shown without a button and with a short message when:
  - its date is not a real date or is after today;
  - its bid is above its offer;
  - its number is missing (shown as "Not set yet").

## Kill switch

Set `showCard: false` in `pkRatesData.ts`. The card disappears from both pages and nothing else
changes.

## Rollback

- Quick: the kill switch above.
- Full: revert the PK-1 commits. No saved deal, export or share link ever contains anything from
  the card, so removing it changes no existing data.
