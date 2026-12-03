# Phase 129: the Polar webhook

Builds on [PHASE128_BILLING_EVENTS.md](PHASE128_BILLING_EVENTS.md). No page of the site changes.
Nothing happens until you create the webhook in Polar (section 8).

## 1. What it does

When a subscription changes, Polar sends a message to `/api/billing/polar-webhook`. We:

1. Check the signature, to be sure the message really comes from Polar.
2. Translate it: whose subscription, which Polar product, which status.
3. Give it to the database, which records it once and updates the person's plan if every Phase 128
   rule allows it.

The message never decides the plan. The database looks up the Polar product id in our own price table.

| New piece | What it is |
|---|---|
| `frontend/api/billing/polar-webhook.js` | The endpoint. |
| `public.billing_apply_event(...)` | The "door": a small function that only calls `private.apply_billing_event` (Phase 128). The Supabase API cannot reach schema `private`. Only the server key (`service_role`) may use it. |

## 2. The signature check

Polar signs `<webhook-id>.<webhook-timestamp>.<exact body>` with a secret that only Polar and our server know.
We compute the same signature and compare. The header may hold several signatures; one match is enough.
Messages more than 5 minutes old or in the future are refused.

Polar has two ways to turn the secret into a signing key. We accept both, in this order:

1. **Tried first: secrets created on or after 8 September 2026.** Drop `whsec_` and base64-decode the rest.
2. **Tried second: older secrets.** The whole secret text as UTF-8 bytes. (Polar's SDK base64-encodes the
   text and the next library decodes it again, so the result is the same bytes.)

A secret you create now should use the first way. The sandbox test will confirm it.

## 3. Status words

| Polar says | We store | Why |
|---|---|---|
| `trialing` | `trialing` | |
| `active` | `active` | Also while a cancellation waits for the end of the period. |
| `past_due` | `past_due` | A payment failed; Polar is still trying. Since Phase 131 we store `past_due_at` as the end date, so the 7 days of grace start there. |
| `paused` | `paused` | |
| `canceled` | `canceled` | The subscription has ended. |
| `unpaid` | `canceled` | All payment attempts failed, so access has ended. If we ignored it, the person would keep the plan without paying and could not buy again later. If they do pay, a newer `active` message gives the plan back. |
| `incomplete`, `incomplete_expired` | nothing | The first payment never finished. |
| `trial_ended`, or any new word | nothing | We do not guess. See section 6 before offering trials. |

## 4. Which messages count

We act on `subscription.created`, `updated`, `active`, `canceled`, `uncanceled`, `revoked` and `past_due`.
Every other type gets "OK" (200) and is not written down. Nothing is lost: Polar also sends
`subscription.updated` for pauses, resumes and renewals.

The time we store is when the **subscription changed** (`modified_at`), not when the message was delivered.
So an old message that arrives late cannot undo a newer one.

## 5. Answers and log lines

| Answer | Reason codes (`X-Billing-Reason` header) | Meaning |
|---|---|---|
| 200 | none | Recorded, or nothing to do. Polar does not send it again. |
| 400 | `unreadable_body`, `invalid_json` | The body could not be read. |
| 401 | `no_signature_headers`, `bad_timestamp`, `bad_signature` | Not proven to be from Polar. |
| 405 | `method_not_allowed` | Not a POST. Opening the address in a browser gives this. |
| 500 | `database_failed`, `database_timeout`, `unexpected_error` | Polar tries again later. |
| 503 | `server_not_configured`, `polar_not_configured` | A setting is missing or wrong. |

Each message writes one log line, for example
`Polar webhook: type=subscription.active result=applied reason=database_answer`.
Logs never hold the message, a person, an id, the signature or a secret.

When nothing is written, the line says `result=skipped` with `unhandled_event_type`, `no_valid_user_id` or `status_not_mapped`.

## 6. Assumptions and risks

- **Not yet tested with a real Polar message.** The message fields come from Polar's docs and public source code.
- **Raw body on Vercel.** We read it the same way as the Lemon Squeezy webhook. If the log says
  `unreadable_body`, Vercel handed over an empty body and that part needs a fix.
- **Paid but no plan.** If the log says `result=rejected`, `ignored_unknown_user`, `ignored_unknown_product` or
  `no_valid_user_id` for a real customer, they may have paid without getting a plan. Polar will not send that
  message again, so check these lines. The reason for `rejected` is in `public.billing_events.note`.
- **Late first message.** A message with no `modified_at` or `created_at` uses the delivery time. Polar always sends `created_at`.
- **Free trials** are not supported yet: `trial_ended` writes nothing.
- **Refunds and one-time orders** are not handled.

## 7. Undo

1. In the Polar dashboard, switch off or delete the webhook.
2. Run `supabase/phase129/undo.sql`. It removes only the new function; no data is lost.
3. Remove `frontend/api/billing/polar-webhook.js` and `.d.ts` (revert the commit) and deploy.

To undo Phase 128 as well, run its undo file after this one.

## 8. Next phase: the sandbox test, in this order

**Polar switches a webhook off after 10 failed messages in a row, so create it late, not early.**

The endpoint needs `POLAR_WEBHOOK_SECRET` before it can answer, but Polar only shows the secret once the
webhook exists. So everything else goes first, and the secret follows straight after.

1. **Database:** run the Phase 128 and Phase 129 migrations, if not done yet.
2. **Test person:** add your test account to `billing_test_users` (Phase 128 doc, section 5). Use an account with no plan.
3. **Vercel settings, Preview only:** `POLAR_SERVER` = `sandbox`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
   Do not set the sandbox values for Production. Note that the Preview then writes to the same database as the live site.
4. **Deploy** the branch. Copy the branch's Preview address (the one with the branch name, which stays the same after each deploy).
5. **Check Preview protection** (section 9) and choose an option.
6. **Create the webhook** on `sandbox.polar.sh` > Settings > Webhooks:
   - Address: `https://<preview address>/api/billing/polar-webhook`
   - Format: Raw
   - Tick: `subscription.created`, `subscription.updated`, `subscription.active`, `subscription.canceled`,
     `subscription.uncanceled`, `subscription.revoked`, `subscription.past_due`. Nothing else.
7. **Copy the secret** straight from Polar into Vercel as `POLAR_WEBHOOK_SECRET`, **Preview only**, marked Sensitive.
   Never put it in a chat, a file or git.
8. **Deploy again.** New settings only work after a new deploy.
9. **Only now** make a test purchase with a Buy button on the Preview's Pricing page and a fake card. Expect `result=applied` in the Vercel log.
   Polar's delivery page shows what we answered.

## 9. Vercel Preview protection

Preview addresses usually ask visitors to log in to Vercel. Polar cannot log in, so its messages would be stopped
before they reach our code: Polar shows failures and our log shows nothing.

| Option | Good | Bad |
|---|---|---|
| **A. Bypass secret (recommended).** Vercel > Settings > Deployment Protection > Protection Bypass for Automation. Add `?x-vercel-protection-bypass=<that secret>` to the address in Polar. | Previews stay private. Available on all Vercel plans. | The address now holds a secret: treat it like a password. Delete it in Vercel after the test. |
| **B. Exception** for that one Preview address. | No secret in the address. | Anyone with the address can open that Preview. |
| **C. Switch Preview protection off** during the test. | Simple. | Every Preview is public until you switch it back on. |

The live site is not protected this way, so this only matters for the test.
