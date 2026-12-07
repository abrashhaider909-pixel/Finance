# FD-1: Faraid, Fitrana and Sadaqah

**Not a religious ruling.** Every rule below must be checked by a qualified scholar of the Hanafi
school before release. The list to show a scholar is at the end of this file.

## Where they are

- **Calculators page:** a **Family and giving** block under the existing grid, with two cards.
  - It uses no `<article>` and no `<h2>`, and it is not in the page's list, so the 9 existing cards
    and "Showing 9 of 9 calculators" are exactly as before.
  - It shows under the **All** and **Social** filters and follows the search box.
- **`/calculators/faraid`:** Faraid, on the **Pro** plan (the existing `PlanGate`).
- **`/calculators/fitrana-sadaqah`:** Fitrana and Sadaqah, on the **Basic** plan. A free user gets
  the one free calculation; after it, the inputs and the Sadaqah planner lock.
- **Deal types:** "Faraid", "Fitrana" and "Sadaqah Plan", each with its own builder in `BUILDERS`.
  - Their PDF, CSV, Excel, Vault and share page all work through those builders.
  - A builder reads only saved values and never recalculates, so old deals never change.
  - Missing values print "-".
- **Vault filter:** `VaultPage` was not edited, so these deal types appear under the Vault's
  **Debt** filter.

## Faraid (Hanafi only)

**Order:** estate − funeral costs − debts = net estate. Then a bequest (wasiyyah) of up to one third
of the net estate, only to someone who is not an heir. Then the heirs share the rest.

**Heirs in version 1:**
- husband, or 1 to 4 wives (shared equally);
- sons and daughters;
- father and mother;
- full brothers and full sisters.

**Rules:**

| Heir | Share |
|---|---|
| Husband | 1/2; 1/4 with children |
| Wife or wives | 1/4; 1/8 with children; shared equally |
| Daughters (no son) | 1/2 for one, 2/3 for two or more |
| Sons, and daughters with a son | What is left, a son getting twice a daughter |
| Father | 1/6 with a son; 1/6 plus what is left with daughters only; what is left with no children |
| Mother | 1/6 with children or with 2 or more brothers/sisters, even blocked ones. Spouse + father + mother only: 1/3 of what is left after the spouse. Otherwise 1/3. |
| Full brothers | Blocked by a son or the father. Otherwise what is left, 2:1 with sisters. |
| Full sisters | Blocked by a son or the father. With a brother: 2:1. With daughters and no brother: what is left. Otherwise 1/2 for one, 2/3 for two or more. |

- **Awl:** if the fixed shares add up to more than 1, every share is reduced in the same proportion.
- **Radd:** if the fixed shares add up to less than 1 and no one takes the rest, the rest goes back
  to the fixed-share heirs, **not the spouse**, in proportion to their shares.
- **Exact maths:** the fractions are exact (BigInt). Amounts are whole cents by largest remainder,
  so they always add up to exactly the amount shared.

**Other relatives (the blocking table).** Each question is shown only when that group could change
the result. A **yes** to a shown question refuses the case. A hidden question is never counted.

| Question | Shown when | Hidden because |
|---|---|---|
| Is any child of a son alive? | no son is listed | a son blocks a son's children |
| Is any grandparent alive? | the father or the mother is not listed | the father blocks the grandfather and the father's mother; the mother blocks every grandmother |
| Is any of these alive: a half-brother or half-sister, a nephew, an uncle or a cousin? | no son and no father is listed | a son or the father blocks all of them |
| Does any special case apply (unborn child, missing heir, simultaneous deaths, an heir who caused the death, an heir of another religion)? | always | never hidden |

The table is in `frontend/src/lib/faraid.ts` (`RELATIVE_QUESTIONS`), marked SCHOLAR REVIEW. It errs
on the safe side: it may ask about a group that would in fact be blocked, but it never hides a group
that could inherit.

**Refused.** The page shows "This case is not supported here. Please ask a qualified scholar." and
the reason, and **never a share**, when:
- the user answers yes to a shown question;
- only a spouse is listed;
- no heir is listed;
- a bequest is entered without ticking "The bequest is to someone who is not an heir".

**Other outcomes:**
- A bequest above one third is capped at one third, with a note.
- If funeral costs and debts use up the estate, the page says there is nothing to share.

**Known answers.** These were produced by a second, independent implementation written outside the
repository (Python, exact fractions) and checked against the classic textbook cases. The same tool
produced 24 seeded random families that the tests compare group by group.

| Family (net estate) | Shares |
|---|---|
| wife, 2 sons, 1 daughter (1,200,000) | wife 1/8 = 150,000; each son 7/20 = 420,000; daughter 7/40 = 210,000 |
| husband, mother, 2 full sisters (800,000), awl | husband 3/8 = 300,000; mother 1/8 = 100,000; each sister 1/4 = 200,000 |
| wife, 2 daughters, father, mother (2,700,000), awl | wife 1/9; each daughter 8/27; father 4/27; mother 4/27 |
| husband, 2 daughters, mother (1,300,000), awl | husband 3/13; each daughter 4/13; mother 2/13 |
| mother, 1 daughter (400,000), radd | daughter 3/4 = 300,000; mother 1/4 = 100,000 |
| wife, mother, 1 daughter (3,200,000), radd | wife 1/8 = 400,000; mother 7/32 = 700,000; daughter 21/32 = 2,100,000 |
| father, mother, son, 2 full brothers, 1 full sister (600,000) | father 1/6; mother 1/6; son 2/3; brothers and sister blocked |
| husband, father, mother (600,000) | husband 1/2; mother 1/6; father 1/3 |
| wife, father, mother (600,000) | wife 1/4; mother 1/4; father 1/2 |
| 1 daughter, mother, 2 full sisters (600,000) | daughter 1/2; mother 1/6; each sister 1/6 |
| husband, son; net 900,000; bequest 400,000 | bequest capped to 300,000; husband 150,000; son 450,000 |

## Fitrana

- **Inputs:** number of people (1 to 50) and a currency (PKR first, then USD, SAR, AED, GBP).
- **Kg per person:** wheat or wheat flour **2 kg**; barley, dates and raisins **4 kg**. These are
  rounded-up common figures, editable, and marked SCHOLAR REVIEW. They are not a ruling.
- **Prices:** typed by the user, blank by default. The app never fills in a price.
- **Results:** per person = kg × price, and for the household = per person × people, both in whole
  cents. A "Pay by" choice gives the final total.

## Sadaqah planner

- **Storage:** a monthly target and a list of gifts (date, amount, optional note), saved **in this
  browser only** (`localStorage` key `noorfinance-sadaqah-v1`). Every storage call is wrapped in
  try/catch.
- **Limits:** at most 500 gifts; each note at most 80 characters.
- **Month tally:** given this month, number of gifts, left to reach the target, and the share of the
  target.
- **Saving:** **Save to Vault** saves only the month summary, never the gifts or their notes.

## Kill switch and rollback

- **Kill switch:** set `FAMILY_TOOLS_ON = false` in `frontend/src/lib/familyToolsSwitch.ts`. The
  block is hidden and both pages go to `/calculators`. Saved deals still open, export and share.
- **Rollback:** revert the FD-1 commits. Saved deals of the new types would then show as having no
  report, like Bond deals do today.

## Scholar-review list

1. The mother gets 1/6, not 1/3, when 2 or more brothers or sisters are alive but blocked by the
   father.
2. Spouse + father + mother only: the mother gets 1/3 of what is left after the spouse.
3. Radd never goes to the spouse. When only a spouse is alive, the page says "not supported".
4. Full sisters with daughters (and no son, father or brother) take what is left.
5. Full brothers and sisters are blocked by a son or the father.
6. The blocking table above: when each question is asked.
7. The bequest cap at one third, and a bequest to an heir being refused.
8. The Fitrana kg figures: wheat or wheat flour 2 kg; barley, dates and raisins 4 kg.
9. The wording of every "Why" line, the refusal messages and the advice notes.

## Tests

| File | Covers |
|---|---|
| `frontend/src/__tests__/faraid/faraidEngine.test.ts` | Known answers, the 24 outside families, the blocking table row by row (shown, hidden, a yes refused, a hidden yes ignored), refusals, the bequest, rounding, and 500 seeded families |
| `frontend/src/__tests__/faraid/faraidPage.test.tsx` | The page |
| `frontend/src/__tests__/faraid/familyReports.test.ts` | The three builders |
| `frontend/src/__tests__/giving/givingLib.test.ts` | Fitrana and the planner logic |
| `frontend/src/__tests__/giving/givingPage.test.tsx` | Both tabs; own key only, no network request, summary-only saving |
| `frontend/src/__tests__/familyTools/calculatorsSection.test.tsx` | The block, the unchanged 9 cards, both routes in the real App |
| `frontend/src/__tests__/account/familyFreePlan.test.tsx` | Plan rules (run isolated, because it mocks modules) |
| `frontend/src/__tests__/account/familyKillSwitch.test.tsx` | The kill switch (run isolated, because it mocks modules) |
