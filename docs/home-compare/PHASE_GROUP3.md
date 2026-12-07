# GROUP-3: home finance comparison, WhatsApp link, Privacy lines

Built in the order 3, 2, 1. Each stage is its own set of new files; each feature stage has its own
kill switch.

## Stage 3: two Privacy lines

**What changed** in `frontend/src/pages/Privacy.tsx` (additions only):
- **After "Deals you save to your Vault":** "Client names you add: if you use the Clients page, the
  client names you type are saved as tags on your deals, so anyone who can see a deal (for example
  in your organization) can see its client name; please type names only, never ID numbers or other
  private details."
- **After the WhatsApp support item:** "WhatsApp (Meta) also handles any message you choose to send
  with "Send a share link by WhatsApp"; NoorFinance only opens WhatsApp with the message typed."

**The one non-addition change** in this group: `LEGAL.lastUpdated` in `frontend/src/lib/legal.ts`
moved from "4 December 2026" to "7 December 2026". The legal test reads the value itself, so no test
changed.

**Lawyer review:** the Privacy, Terms and Refunds pages are AI-written drafts that a lawyer has **not
reviewed yet**. A lawyer should review them before selling.

There is no kill switch for legal text. Reverting the two lines is the rollback.

## Stage 2: send a share link by WhatsApp

**Where:** a Dashboard card, **Send a share link by WhatsApp**, after the Clients card. The Dashboard
order is now: rates card, …, PDF branding, Clients, WhatsApp.

**How it works:**
1. The user pastes a share link they copied from the existing Share Link window.
2. The card accepts only this site's `/shared#t=` followed by 64 hex characters, using the existing
   token helpers, imported read-only.
3. It shows **Open WhatsApp**: `https://wa.me/?text=…`, opening in a new tab with
   `rel="noopener noreferrer"`.

**What it never does:**
- ask for a phone number;
- edit ShareDialog or `shareLinks.ts`;
- store anything;
- make a request.

**Wording:**
- **Privacy note:** "Anyone who has this link can open the shared deal until it expires or you
  cancel it. WhatsApp (Meta) handles the message you send. NoorFinance only opens WhatsApp with the
  message typed; it does not send anything."
- **Message typed into WhatsApp:** "Here is a NoorFinance calculation I want to share with you:
  {link}"

**Kill switch:** `WHATSAPP_ON` in `frontend/src/lib/whatsappSwitch.ts`.

**Why paste:** the full share link is shown only once, right after it is made (only a scrambled form
of the token is stored). So the app can't show a WhatsApp button for older links on its own.

## Stage 1: Islamic and conventional home finance, side by side

**Where:** `/calculators/home-finance-compare`, on the **Basic** plan with the one free calculation
(the same rule as Islamic Mortgage). It is reached from a new **Compare** block on the Calculators
page.
- The block uses no `<article>` and no `<h2>`, so the 9 cards and "Showing 9 of 9 calculators" are
  unchanged.
- It shows under the **All** and **Debt** filters and follows the search box.

**Inputs:** home price, down payment (%), term, Islamic option (Diminishing Musharakah, Ijara or
Murabaha), payment method (Equal unit purchase or Level monthly payment; not for Murabaha), profit or
rent rate, conventional interest rate.

**Islamic side:** the existing home finance maths, used as it is (`homeFinance.ts` is not changed).

**Conventional side:** a fixed-rate repayment loan, its own function:
- worked in whole cents;
- interest each month on the remaining balance;
- the last payment clears the balance.

**Table rows:** amount financed; first, highest and last monthly payment; total cost of finance;
total paid (including the down payment). Under the table is one neutral line, "Difference in total
paid: {amount}". There is no best, lower or cheaper badge anywhere.

**Notes on the page:**
- **Main:** this page shows numbers only, and the two are different kinds of contract.
- **Same rate:** with the same rate and the Level monthly payment the payments can be the same; the
  difference is the contract, not the arithmetic.
- **Murabaha:** its own note when chosen.
- **Rates:** the Pakistan rates are for reference.
- **Advice:** "For education only. Not Shariah, financial or legal advice. Have any contract reviewed
  by a qualified Shariah scholar and check all terms with the provider."

**Rates card:** the existing Pakistan rates card is shown **read-only**. It's given no `onUse`, so it
has no Use this rate buttons, and PkRatesCard is not edited.

**Known answers** (300,000 home price, 20% down, so 240,000 financed, 5% on both sides, 25 years).
These are the same numbers already documented for the Islamic Mortgage page.

| Option | Islamic side | Conventional loan | Difference in total paid |
|---|---|---|---|
| Diminishing Musharakah, Equal | 1,800.00 first, 803.33 last, 150,500.00 rent, 450,500.00 total paid | 1,403.02 first, 1,400.64 last, 180,903.62 interest, 480,903.62 total paid | 30,403.62 |
| Level (Diminishing Musharakah or Ijara) | same as the loan | 1,403.02 first, 1,400.64 last, 180,903.62 interest, 480,903.62 total paid | 0.00 |
| Murabaha | 1,800.00 every month, 300,000.00 profit, 600,000.00 total paid | 1,403.02 first, 1,400.64 last, 180,903.62 interest, 480,903.62 total paid | 119,096.38 |

**Saving:**
- **New deal type "Home Finance Comparison"**, with its own builder in `BUILDERS`. Save to Vault,
  PDF, CSV, Excel and the share page all go through it.
- **Saved:** the inputs, plus a summary in whole cents (amount financed, then for each side the
  first, highest and last payment, total cost and total paid, then the difference in total paid).
  Never a schedule.
- **Old or broken deals** print "-".

**Kill switch:** `HOME_COMPARE_ON` in `frontend/src/lib/homeCompareSwitch.ts`. The block is hidden
and the page goes to `/calculators`. Saved deals still open, export and share.

## Removing test data (Preview and live share one database)

1. In the Vault, delete any "Home Finance Comparison" test deals you saved.
2. On each test deal's Share Link window, cancel any share links made for the WhatsApp test (or let
   them expire).
3. Nothing else is stored: the WhatsApp card stores nothing.

## Tests

| File | Covers |
|---|---|
| `frontend/src/__tests__/legal/privacyClients.test.tsx` | Stage 3 |
| `frontend/src/__tests__/whatsapp/whatsappShare.test.tsx` | Stage 2, including the Dashboard card order |
| `frontend/src/__tests__/account/whatsappKillSwitch.test.tsx` | Stage 2 kill switch (isolated) |
| `frontend/src/__tests__/homeCompare/homeCompareLib.test.ts` | Stage 1 maths and known answers |
| `frontend/src/__tests__/homeCompare/homeComparePage.test.tsx` | Stage 1 page, saving, exports, report |
| `frontend/src/__tests__/homeCompare/compareSection.test.tsx` | Stage 1 Calculators block and route |
| `frontend/src/__tests__/account/homeCompareFreePlan.test.tsx` | Stage 1 plan rules (isolated) |
| `frontend/src/__tests__/account/homeCompareKillSwitch.test.tsx` | Stage 1 kill switch (isolated) |
