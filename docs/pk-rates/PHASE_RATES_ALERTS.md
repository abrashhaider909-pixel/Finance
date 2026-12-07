# RATES-ALERTS: "what changed" in the Pakistan rates (browser only)

## What it is

A card at the top of the **Dashboard**, under "Your Dashboard", titled **Pakistan rates: what
changed**.

- **Who sees it:** every signed-in user on any plan. The Dashboard already needs a sign-in; the card
  adds no plan gate.
- **What it does:** shows what changed in the hand-typed policy rate and KIBOR (in
  `frontend/src/lib/pkRatesData.ts`) since this browser last looked.
- **What it never does:** fetch, send, email or notify anything, or save anything with a deal.
- **What it leaves alone:** the existing rates card on the Islamic Mortgage page and the Risk Lab
  Floating rent tab, its old-rate warnings and its tests.

## How it works

| Situation | What the card shows |
|---|---|
| First visit (nothing remembered) | "These are the latest rates in NoorFinance. When they are updated, the changes will show here." plus the latest policy rate and KIBOR offers. It saves this as the starting point, once, only when nothing is stored. |
| A value changed by 0.01 or more | "Since you last looked:" then one line per change, for example "KIBOR 6 months offer: 12.51% → 12.30% a year (down 0.21), as of 4 Dec 2026". KIBOR bid and offer changes are listed separately. |
| Only the as-of date moved | "No change. Rates confirmed as of {date}." |
| Nothing new | "No change since you last looked. Latest rates as of {date}." |

**Got it** saves the current rates as seen in this browser and shows "Marked as seen."

**Other lines on the card:**
- **Up / Down / Unchanged:** on the first-visit list, when a row has an optional `previous` value in
  `pkRatesData.ts`. For KIBOR the offer decides. With no `previous` value, no direction is shown.
- **Old rates:** "Some of these rates may be out of date. NoorFinance updates them by hand." This
  uses the same limits as the rates card: KIBOR after 14 days, the policy rate after 90 days.
- **Saved floating-rent deals:** "Your N saved floating-rent deals started with KIBOR from a% to b% a
  year. Today's KIBOR offer rates are c% to d% a year."
  - It is read from what the deals already store: Islamic Mortgage floating deals' `kiborByYear[0]`,
    and Floating Rent Risk deals' `startingKiborPercent`.
  - The saved-deal format is unchanged.
  - It does not match tenors, because deals don't store one.
- **Notes:** the rates are typed in by hand and are not live; what you have seen is remembered in
  this browser only; for information only, not financial advice.

**Storage:**
- One key: `noorfinance-rates-seen-v1`.
- Every read and write is wrapped in try/catch. Blocked storage just means the card can't remember.
- It is per browser, not per person.

## Your update steps (after each SBP release)

1. Open `frontend/src/lib/pkRatesData.ts`.
2. For each row (policy rate, KIBOR 3, 6 and 12 months), copy today's numbers and `asOf` into that
   row's `previous`:
   - policy rate: `previous: { percent, asOf }`;
   - each KIBOR row: `previous: { bid, offer, asOf }`.
3. Type the new numbers, `asOf` and `source`, exactly as published, with no rounding.
4. From the `frontend` folder, run only the rates tests, then commit:
   `npm.cmd exec -- vitest run src/__tests__/pkRates src/__tests__/rateAlerts src/__tests__/account/pkRatesFreePlan.test.tsx`

**If you forget:**
- The rates card's old-rate warnings keep working exactly as before.
- The Dashboard card shows "No change since you last looked" and its own old-rates line.
- Nothing breaks and no number is guessed.

**Left empty for now:** the shipped file has no `previous` values, so no direction is shown until
you add them. The tests check only the rules for `previous` (0 to 100, bid not above offer, a real
date not after the current one) and never a real number.

## Kill switch and rollback

- **Kill switch:** set `RATE_ALERTS_ON = false` in `frontend/src/lib/rateAlertsSwitch.ts`. The card
  renders nothing and writes nothing.
- **Rollback:** revert the RATES-ALERTS commits. The leftover browser key is simply ignored.

## Left out on purpose

These all need a server, a paid service or would break easily:
- push notifications;
- email, SMS or WhatsApp alerts;
- fetching SBP pages automatically;
- alerts while the site is closed;
- remembering what was seen across devices;
- storing a rate's tenor or date inside deals.

## Tests

| File | Covers |
|---|---|
| `frontend/src/__tests__/rateAlerts/rateAlertsLib.test.ts` | Rules, snapshot, directions, the floating-deals line, the shipped `previous` rules, wording |
| `frontend/src/__tests__/rateAlerts/rateAlertsCard.test.tsx` | The card with SAMPLE values: first visit, a change, Got it, date only, old-rates line, deals line, blocked storage, its own key only, no network request |
| `frontend/src/__tests__/rateAlerts/rateAlertsDashboard.test.tsx` | The real Dashboard: the card under the heading; the rest of the page unchanged |
| `frontend/src/__tests__/account/rateAlertsKillSwitch.test.tsx` | The kill switch (run isolated, because it mocks the switch) |
