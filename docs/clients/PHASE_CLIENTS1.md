# CLIENTS-1: client workspaces for advisors

## What it is

A Pro advisor can group their saved Vault deals by client and download each deal's PDF **prepared
for** that client.

- **Clients are Vault tags** of the form `Client: {name}`, one client per deal.
- **No migration, no new table, no SQL:** the saved-deal format and the database are unchanged.
- **The only writes** are the app's existing `updateDeal(id, { tags })` calls through `useVault`.
- **Share links never carry tags**, so a client name never reaches a share page.

**Where it is used:**
- **Page:** `/clients` (signed in, same checks as `/account`, **Pro only** through the existing
  `PlanGate`). Free and Basic see the existing paywall.
- **Dashboard:** a **Clients** card, right after the PDF branding card.
- **Vault:** type a client's name in the Vault's existing search box to see only their deals. The
  Vault page itself is unchanged.

## On the Clients page

- **Clients:** each one with their deals.
  - **Download PDF for {client}:** the deal's own report, plus "Prepared for {client}".
  - **Remove from client:** removes only the client tag.
  - **Rename client:** rewrites the tag on every deal of that client and reports any deal it could
    not change.
- **Deals without a client:** type a client name, or pick an existing one, and press **Add to
  client**.
  - This replaces any old client tag and keeps every other tag, in order.
  - A deal that already has 20 tags (the Vault's limit) can't get one, and a message says so.
- **Organization deals:** only people who can already edit a deal's tags in the Vault (owners and
  admins) can change them.
- **Client names:**
  - 1 to 42 characters, so the tag fits the Vault's 50-character limit;
  - **no comma**, because the Vault's tag editor splits tags on commas;
  - only letters the PDF font can print (English letters, numbers, common punctuation and Latin-1
    accents).
- **Privacy note on the page:** "Client names are saved with your deals in your NoorFinance account.
  Anyone in your organization who can see a deal can see its client name. Use a name only: never
  type ID numbers, phone numbers or other private details."

## The PDF

- **New field:** one optional field `ReportData.preparedFor`, set **only** by the Clients page's
  download.
- **No cover:** one line "Prepared for {client}" under the title on page 1. The page count is
  unchanged.
- **Cover** (from PDF branding): the line goes on the cover, under "Prepared by …", and not again on
  page 2.
- **Branding:** the advisor's PDF branding (if set up in this browser) is still added by
  `reportForDownload`.
- **PDF only.** CSV and Excel never get it.

**Without `preparedFor` every PDF is byte-identical to before.** `frontend/src/lib/pdfReport.ts` got
only:
- the optional type field;
- `if (data.preparedFor && !data.cover) { … }` after the subtitle;
- `if (data.preparedFor) { … }` inside the BR-1 cover helper.

Neither block makes a drawing call when the field is absent. The evidence:
- the existing `pdfReportUnchanged` hashes;
- the BR-1 tests;
- the new `preparedForPdf` test;
- a one-off build check comparing 28 PDFs (7 reports × plain, brand, brand + cover, brand + cover +
  assumptions) against a copy of `pdfReport.ts` without the two blocks. All 28 were byte-identical,
  and that temporary check was deleted after it ran.

## Data safety

| What | Where | If the browser is cleared |
|---|---|---|
| Client names (tags) | The database, on each deal | Kept; also on every device and for organization members who can see the deal |
| PDF branding | This browser (BR-1) | Lost; set it up again. Client tags are not affected. |

The Privacy page is not changed in this phase. A line about client names can be added later.

## Kill switch and rollback

- **Kill switch:** set `CLIENTS_ON = false` in `frontend/src/lib/clientsSwitch.ts`.
  - The Dashboard card is hidden.
  - `/clients` goes to `/dashboard`.
  - No PDF ever gets "Prepared for".
  - Client tags already on deals simply stay as ordinary Vault tags.
- **Rollback:** revert the CLIENTS-1 commits. Leftover `Client: …` tags stay as ordinary tags and
  can be removed in the Vault, as described in the next section.

## Removing test data (Preview and live share one database)

1. In the Vault, open each test deal, remove its `Client: …` tag under **Edit tags**, and press
   **Save tags**. Or use **Remove from client** on the Clients page.
2. Delete each test deal in the Vault.
3. Check the Clients page says "No clients yet" (or shows only real clients).

## Left out

- client logins and client portals;
- billing per client;
- sending reports by email or WhatsApp;
- client logos and per-client colours;
- a clients database table;
- client rows in CSV or Excel;
- any server work.

## Tests

| File | About |
|---|---|
| `frontend/src/__tests__/clients/clientsLib.test.ts` | Tag rules |
| `frontend/src/__tests__/clients/clientsPage.test.tsx` | The page; tag-only writes; `preparedFor` on export; no network request |
| `frontend/src/__tests__/clients/preparedForPdf.test.ts` | The pinned plain hashes; branded PDFs without a client; where the line goes |
| `frontend/src/__tests__/clients/clientsDashboard.test.tsx` | The card's place; the route in the real App |
| `frontend/src/__tests__/account/clientsFreePlan.test.tsx` | Plan rules (run isolated, because it mocks modules) |
| `frontend/src/__tests__/account/clientsKillSwitch.test.tsx` | The kill switch (run isolated, because it mocks modules) |
