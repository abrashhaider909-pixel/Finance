# Phase 128: the billing events notebook

Database only. No endpoint, no page and no app code uses it yet.
Builds on [PHASE127B_POLAR_SANDBOX_PRODUCTS.md](PHASE127B_POLAR_SANDBOX_PRODUCTS.md).

## 1. What and why

When someone pays, Polar sends our server a message. Polar may send the same message twice, or
send messages in the wrong order. This phase makes the database safe against both, before any
message can arrive.

| New piece | What it is |
|---|---|
| `public.billing_events` | The notebook: one line per message and what we did with it. Never the message itself, no emails or names. |
| `public.billing_test_users` | People whose plan a sandbox (test) message may change. **Empty.** You add your test user by hand. |
| `private.apply_billing_event(...)` | The one function that records a message and, if every rule allows it, writes the person's row in `public.subscriptions`. |

The browser can reach none of these. Only the server key (`service_role`) can.

## 2. The rules, in order

The result is returned and, except for `duplicate`, written in the notebook.

| Situation | Result |
|---|---|
| The same message was already recorded | `duplicate` |
| Sandbox message, and the person is not in `billing_test_users` | `ignored_sandbox` |
| Not a subscription message (for example `order.paid`) | `ignored_unhandled_type` |
| No such person | `ignored_unknown_user` |
| The product is not an active row in `plan_provider_prices` for that provider | `ignored_unknown_product` |
| Bad data, or an existing rule of `subscriptions` says no (the reason is in `note`) | `rejected` |
| A newer message for the same subscription was already applied | `ignored_stale` |
| Otherwise | `applied` |

Only `applied` changes `public.subscriptions`. The plan always comes from our own table, never from
the message. "Newest applied" is read from the notebook, so `public.subscriptions` got no new column.

A call with no provider, event id, event type or event time is a bug in our own code: it gives an
error and records nothing.

## 3. Grace period

This phase adds no grace period and no renewal logic; that comes in a later phase. But note that
the Phase 120 rule (`private.subscription_grants_plan`) **already** keeps a `trialing`, `active` or
`past_due` plan for 7 days after its end date. That rule was not changed. The later phase should
build on it, not add a second 7 days.

## 4. Things to know

- **One live subscription per person** (Phase 120 rule). If someone with a hand-given plan buys on
  Polar, the message is `rejected` and their plan does not change, although they paid. The checkout
  already refuses people who have a plan, so this should be rare. Look for `rejected` lines.
- **A recorded message is never tried again.** After fixing the cause of an ignored or rejected
  message, wait for Polar's next message about that subscription, or correct the row by hand.
- **Retiring a product** (`is_active = false`) also makes us ignore later messages (renewals,
  cancellations) from people who already have it. Do not retire a product that still has subscribers.
- **Status words** must be ours: `trialing`, `active`, `past_due`, `paused`, `canceled`, `expired`.
  Anything else (Polar's `incomplete`, `unpaid`) is `rejected`.
- **Refunds and one-time orders** are not handled yet.

## 5. Adding your test user (after the migration)

```sql
insert into public.billing_test_users (user_id)
select id from auth.users where email = '<your test email>';
```

Use an account with no plan. A sandbox message then gives that account a real plan in the live database.

## 6. Checks and undo

- `supabase/phase128/verify.sql`: run before ("12 ok, 23 not ok") and after ("35 ok, 0 not ok").
  Its test messages are rolled back.
- `supabase/phase128/undo.sql`: removes only the three new pieces. It refuses once a message has been
  applied, so the history is not lost by accident; the file explains how to undo anyway. It never
  removes rows from `public.subscriptions`.

**Older verify files.** Their check "functions whose body names a Phase 120 table" now also finds the
new function. So Phases 120, 121, 122, 123, 124, 126 and 127b each show **one more "not ok"** row than
before. That is this phase, not a bug. Those files were not edited.

## 7. What the next phase does

It adds the webhook endpoint: check Polar's signature, read the message, call the function. It must also:

1. Find a way to call the function. Schema `private` is not open to the Supabase API, so the endpoint
   needs a small `service_role`-only wrapper in schema `public`.
2. Translate Polar's status words into ours (at least `unpaid` → `canceled`).
3. Take the person's id from Polar's `external_customer_id`, never from an email.
