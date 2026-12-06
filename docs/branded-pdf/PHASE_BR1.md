# BR-1: branded PDF reports

## What it is

A Pro user can add their **name or company**, an optional **short line** (for example a licence
number or contact details), an optional **logo**, an optional **cover page** and optional
**assumptions and notes** to the PDF reports they download.

- Page: **/account/branding**, reached from the **PDF branding** card on the Dashboard. There is no
  top-bar item.
- **Pro only:** the page uses the existing `PlanGate` (Free and Basic see the existing paywall).
- **Browser only:** saved in `localStorage` on this device. Nothing goes to Supabase, Polar or any
  other service, and nothing is ever sent over the network. Anyone who uses the same browser can
  see it. It is **not** cleared on sign-out (the page says so).

## What a branded PDF has

| Part | When | What |
|---|---|---|
| Header, every page | a name is saved and "Use my branding on PDF downloads" is ticked | "NoorFinance" and the generated date stay. "Prepared by {name}" goes between them, after the logo (at most 8 mm high and 24 mm wide). A long name is cut with "...". |
| Cover page (page 1) | "Add a cover page" is ticked | Logo, report title and subtitle, "Prepared by {name}", the short line, "Date: ...", and the report's own disclaimer. The report itself starts on page 2. |
| Assumptions and notes (last page) | the notes box has text | One "-" line per note, then "These notes were added by {name}, who prepared this report. They are not checked by NoorFinance." |

**Page X of Y** counts every page actually in the file. The cover adds one page at the front and the
assumptions page one at the end. With neither, the numbering is exactly as before.

**Which downloads are branded:**
- **Branded:** the **Export PDF** button on every calculator and Risk Lab tab, the Islamic Mortgage
  comparison **Download PDF report**, and the **Vault** PDF.
- **Not branded:**
  - CSV and Excel files;
  - the old Vault and Compare PDF path (`pdfGenerator.ts`);
  - share links. The public share page has no PDF, and branding lives only in the sharer's browser.
- **Never saved:** branding is never stored with a deal. Saved deals, share links, CSV and Excel are
  byte-for-byte unchanged.

## Limits

- Name: 1 to 80 characters.
- Short line: up to 120 characters.
- Notes: up to 15 lines and 1,000 characters.
- Letters: only letters the PDF font can print (English letters, numbers, common punctuation and
  Latin-1 accents). Urdu and Arabic letters are refused with a message, because the font would print
  them wrongly.
- Logo:
  - **PNG or JPEG**, recognised from the file's own bytes, not its name;
  - at most **150 KB**;
  - 16 to 2,000 pixels on each side;
  - embedded once per PDF.
- A logo that can't be drawn is skipped, and the rest of the PDF still prints.

## Storage

| Key | Holds |
|---|---|
| `noorfinance-branding` | `{ version: 1, enabled, name, line, cover, assumptions }` |
| `noorfinance-branding-logo` | `{ dataUrl, format: "PNG" or "JPEG", width, height }` |

- Every read and write is wrapped in try/catch.
- Blocked storage shows "This browser is blocking storage, so branding cannot be saved here."
- A full browser shows "There is not enough space in this browser to save the logo. Try a smaller
  file."
- No other key is ever written or removed.
- Damaged or rule-breaking stored values are ignored, so the PDF is then plain.

**Known gap:** the plan is checked on the settings page, not at download time. Someone who drops from
Pro keeps the branding already in their browser until they remove it, and someone who knows how
could set it from the browser console. Plan checks in the app are client-side anyway.

## How the plain PDF stays byte-identical

`frontend/src/lib/pdfReport.ts` got:

1. An import of `reportForDownload` from `./branding`.
2. The `ReportBrand` type and three optional fields on `ReportData`: `brand`, `cover`,
   `assumptions`.
3. New helper functions (`drawBrandLogo`, `fitOneLine`, `drawBrandHeader`, `drawCover`,
   `drawAssumptions`). These are only called by the three guarded blocks below.
4. `if (data.cover) { ... }` before the title block.
5. `if (data.assumptions && data.assumptions.length) { ... }` before the header and footer loop.
6. `if (data.brand) drawBrandHeader(...)` inside that loop.
7. **One changed line:** in `saveReport`, `buildReport(data)` became
   `buildReport(reportForDownload(data))`.

When nothing usable is stored, `reportForDownload` returns the **same object**. The guarded blocks
then make no drawing call at all. The report builders never set the new fields. The existing
`pdfReportUnchanged`, `quantSlice` fingerprint and mortgage regression tests pass unchanged. New
tests also run the real `saveReport` and check its bytes against the pinned hashes.

## Kill switch and rollback

- **Kill switch:** set `BRANDING_FEATURE_ON = false` in `frontend/src/lib/brandingSwitch.ts`. Every
  PDF is plain at once, the Dashboard card is hidden, and /account/branding goes to /dashboard.
  Stored settings are kept but ignored.
- **Rollback:** revert the BR-1 commits. Leftover browser keys are simply ignored.
- **BR-1D** (the two notes below) can be reverted on its own.

## BR-1D: notes that named a standard

The on-screen notes on the Murabaha and Musharaka pages no longer name a standard. They now read:

- **Murabaha:** "Murabaha is a cost-plus sale, not an interest-based loan. This calculator is for
  education only and is not Shariah advice. Have any contract reviewed by a qualified Shariah
  scholar."
- **Musharaka:** "Musharaka is a partnership: profit is shared as agreed and any loss by each
  partner's share of the capital. This calculator is for education only and is not Shariah advice.
  Have any contract reviewed by a qualified Shariah scholar."

These notes were never in any export. The backend messages, `verify.py` and
`docs/SHARIAH_COMPLIANCE.md` are unchanged. `docs/quant/PHASE_QUANT1.md` (lines 494-495) still
describes the old lines as unchanged at the time of that phase.

## Tests

- `frontend/src/__tests__/branding/`:
  - `brandingLib.test.ts`
  - `brandedPdf.test.ts`
  - `brandingPage.test.tsx`
  - `standardWording.test.tsx`
  - `sampleBranding.ts` (sample values for tests only)
- `frontend/src/__tests__/account/` (run in isolation because they mock modules):
  - `brandingFreePlan.test.tsx`
  - `brandingKillSwitch.test.tsx`
  - `brandingRealSave.test.ts`

Run them from `frontend`:

```
npm.cmd exec -- vitest run src/__tests__/branding src/__tests__/account/brandingFreePlan.test.tsx src/__tests__/account/brandingKillSwitch.test.tsx src/__tests__/account/brandingRealSave.test.ts
```
