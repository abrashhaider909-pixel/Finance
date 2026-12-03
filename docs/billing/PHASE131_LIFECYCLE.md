# Phase 131: the life of a subscription

Checks what happens after someone buys: cancelling, failed payments, pauses, and late or repeated messages.
Builds on [PHASE129_POLAR_WEBHOOK.md](PHASE129_POLAR_WEBHOOK.md). There is no database change.

## 1. The bug that was fixed

When a subscription renews, Polar moves its end date a whole period ahead **before** the payment succeeds.
We counted the 7 days of grace from that new date. Someone whose payment failed would have kept the plan until
Polar gave up, about 21 days later, instead of 7 days.

Now, while a subscription is `past_due`, the webhook stores the day the payment failed (Polar's `past_due_at`) as the
end date. The existing 7-day rule (Phase 120) then gives exactly 7 days. When the person pays, the next message
restores the real end date.

The billing page no longer shows "Cancels on ..." while a payment is failing, because the stored date is then not the cancellation date.

## 2. What should happen

| Case | Result |
|---|---|
| a) Cancels at the end of the period | Keeps the plan until the end, then Free when Polar's last message arrives. If that message is lost, Free 7 days later. |
| b) Payment fails | Keeps the plan for 7 days, then Free. Paying brings it back. |
| c) Unpaid | Free. Stored as `canceled`. |
| d) Revoked | Free at once. |
| e) Changes their mind after cancelling | Keeps the plan; the cancellation mark is removed. |
| f) Older message arrives late, or the same one twice | Ignored. |
| g) Paused, then resumed | Free while paused, then the plan is back. |
| h) Second subscription for the same person | Refused while the first is live. Never two live plans. |
| i) Sandbox message for someone not in `billing_test_users` | Ignored. |

## 3. What was proven, and what was not

| Check | Covers | State |
|---|---|---|
| `frontend/src/__tests__/billing/billingLifecycle.test.ts` | What the webhook sends to the database, its answers and its logs, for a to i. The database is a fake. | Passes |
| `supabase/phase131/lifecycle_check.sql` | What the real database does with those messages, for a to i. | **Not run yet.** Only its syntax was checked. |
| Real Polar messages for these cases | | **Not tested.** The rules above come from Polar's docs and public source code, read on 3 December 2026. |

**To run the SQL check:** paste the whole file into the Supabase SQL editor and click Run. It returns one row of JSON.
Good means `summary` is `28 ok, 0 not ok` and `nothing_left` is `true`. It undoes everything it does.

## 4. Known gaps

- **Paying twice.** Someone who is paused, or whose 7 days of grace are over, counts as Free, so our checkout lets
  them buy again. The database refuses the second subscription, so they would pay and get no plan. Polar appears to stop this
  for failed payments, but probably not for paused subscriptions. **Before going live:** keep "allow multiple
  subscriptions" off in Polar, do not let customers pause, and look for `rejected` lines in `public.billing_events`.
- **A refused message is not tried again.** If the first subscription ends later, the second one only gives its plan when
  Polar sends another message about it, for example at the next renewal.
- **If Polar leaves out `past_due_at`,** the normal end date is used, so the grace is longer.

## 5. Undo

Revert the Phase 131 commit and deploy. There is nothing to undo in the database.
