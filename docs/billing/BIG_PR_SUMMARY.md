# Polar billing, account deletion and sign-up emails (Phases 129 to 135)

This pull request adds everything needed to sell the Basic and Pro plans through Polar, **with selling switched off**.
It also adds a few things that go live as soon as it is merged.

## What visitors will notice after the merge

- **Account deletion works.** Signed-in people can delete their own account at `/account`. This is permanent.
- "Resend confirmation email" appears on Sign up, and on Login if the email is not confirmed yet.
- Unknown addresses show "Page not found" instead of the home page.
- The Dashboard says "Plan: Basic" instead of "Not Pro · basic".
- The Terms and Privacy pages have new text. They are still drafts that no lawyer has reviewed.

The Pricing page stays the same: Basic, Pro and Enterprise still say "Coming soon".

**Before merging, check in Vercel that `VITE_BILLING_POLAR_ENABLED` is not set for Production.** It is the switch that shows
the Buy buttons and billing pages.

## What each phase added

| Phase | What it added |
|---|---|
| 129 | The address Polar sends subscription changes to (`/api/billing/polar-webhook`). It checks that each message really comes from Polar, then passes it to the database, which decides the plan. |
| 130 | The customer's billing page (`/billing`), a button that opens Polar's own page to change a card or cancel, and a "thank you" page after payment. Hidden while billing is off. |
| 131 | A fix: after a failed renewal payment, people keep their plan for 7 days, not about 21. Also a database check of the whole life of a subscription. |
| 132 | Buy buttons for Basic and Pro (hidden while billing is off), a block on buying a second subscription, and the [go-live checklist](GO_LIVE_CHECKLIST.md). |
| 133 | Removed the old billing test page, removed Polar's private token from the "thank you" address, added "Page not found", and updated older database checks. |
| 134 | The account deletion page and its server check. It refuses while the person has a plan or is the only owner of an organization. |
| 135 | The "Resend confirmation email" button, and notes on setting up real email sending. |

The browser only says which plan someone wants. The server works out who they are from their login, and sets the product
and price itself.

## Database (Supabase)

Merging does not change the database. These files are run by hand in the Supabase SQL editor.

| File | What it does |
|---|---|
| `supabase/migrations/20261203130000_phase129_billing_door.sql` | **The only new migration.** Adds one function that lets our server record Polar's messages. It changes no existing data. Needs the Phase 128 migration first. |
| `supabase/phase129/verify.sql` | Checks that migration. Expect `25 ok, 0 not ok` afterwards. Changes nothing. |
| `supabase/phase131/lifecycle_check.sql` | Plays through buying, cancelling and failed payments, then undoes it all. Expect `28 ok, 0 not ok`. |
| `supabase/phase129/undo.sql` | Removes the new function. |
| `verify.sql` for Phases 120 to 124, 126, 127b and 128 | Existing checks, updated to expect today's database. |

Billing also needs the earlier migrations of Phases 126 and 128. `STATUS.md` still lists the Phase 129 migration and the
Phase 131 check as not run, so confirm both before going live.

## Vercel Production settings

**For account deletion, from the moment of the merge:** `SUPABASE_SERVICE_ROLE_KEY`, plus `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. If one is missing, the page says deletion is not available and deletes nothing.

**For billing, only on go-live day** (choose "Production only"):

| Name | Secret? | Value |
|---|---|---|
| `POLAR_WEBHOOK_SECRET` | **Yes** | From the live Polar webhook |
| `POLAR_ACCESS_TOKEN` | **Yes** | From live Polar, with only `checkouts:write` and `customer_sessions:write` |
| `POLAR_CHECKOUT_SUCCESS_URL` | No | `https://noorfinance.vercel.app/billing/thanks` |
| `POLAR_SERVER` | No | `production` |
| `VITE_BILLING_POLAR_ENABLED` | No | `true`. Set this one last, then redeploy. |

The full order of steps is in the [go-live checklist](GO_LIVE_CHECKLIST.md).

## Deliberately not turned on

- **Buying.** There are no Buy buttons and no billing pages until the switch above is `true`.
- **The live Polar webhook.** It is created on go-live day, not before.
- **Free trials, and automatic handling of refunds.** Neither is supported yet.
- **Online purchase of Enterprise and Team.** Enterprise is arranged by hand, and Team is not sold yet.
- **Email sending for real customers.** Custom SMTP must be set up in Supabase first (checklist, part 7).

Still to do before the first sale: a lawyer's review, paid Vercel and Render plans, and Polar's approval of the account.

## How to roll back

**While billing is off:** revert this pull request on GitHub, or go back to the previous deployment in Vercel. The database
can stay as it is. Accounts that people have already deleted cannot be brought back.

**Once real customers are paying: do not revert this pull request.** Polar would keep charging them, but their renewals and
cancellations would no longer reach us. Instead:

1. Set `VITE_BILLING_POLAR_ENABLED` to `false` for Production.
2. To stop every sale at once, also delete `POLAR_ACCESS_TOKEN`. Pages that are already open could otherwise still buy.
3. Redeploy. Leave the webhook, its secret and `POLAR_SERVER` alone.
4. Until billing is back, cancel subscriptions for customers in the Polar dashboard.

**To remove the new database function,** switch the webhook off in Polar first, then run `supabase/phase129/undo.sql`.

## Checks

On commit `2b4c878`: 1030 tests passed in 65 files, with none failing. The type check and production build also passed.
The project has 9 Vercel functions (the limit is 12).

These use stand-ins for Polar and Supabase. They do not prove a real payment or a real account deletion.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
