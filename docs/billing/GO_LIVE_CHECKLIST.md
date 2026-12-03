# Go-live checklist: selling Basic and Pro with Polar

Do the parts in this order: **1, 2, 3, 4**, then test with a real payment (**5**).
Never put a token or secret in a chat, a file or git. Copy it straight from Polar into Vercel.

## 1. Before the first real sale

**Must be fixed or decided first**

- [x] **The test page `/billing-test` is removed** (Phase 133).
- [x] **Polar's token is removed from the address of the "Thank you" page** as soon as it opens (Phase 133).
- [ ] **Vercel plan.** The free Hobby plan does not allow commercial use. Move to a paid plan before selling.
- [ ] **Render plan.** The free backend sleeps after 15 minutes and takes about a minute to wake. Pro customers pay for
      API access, so move the backend to a paid plan.
- [ ] **Lawyer review** of Terms, Privacy and Refunds. They are drafts, and so is the new Privacy text of Phase 134. The Refunds and
      Privacy pages also say "Online payment is not switched on yet"; remove that sentence from both on go-live day.
- [ ] **Sign-up emails work for strangers.** Do part 7. Without it, real customers cannot confirm their email or sign in.
- [ ] **Polar account review** is finished, and the payout account accepts you as a person in Pakistan.
- [ ] **Polar's acceptable-use rules.** They restrict financial advice and "insights platforms" (item 19). Ask Polar support
      in writing whether NoorFinance's calculators are allowed, and keep the answer. Polar could otherwise close the account.

**Settings in the live Polar dashboard**

- [ ] "Allow multiple subscriptions" is **off**. Our site refuses a second purchase, but someone could still pay on two
      payment pages that were already open.
- [ ] Customers **cannot pause** their subscription.
- [ ] Basic is 2,499 PKR and Pro is 5,499 PKR, both monthly, with no free trial (trials are not supported yet).

**Our side**

- [ ] The sandbox test worked from start to end: buy, get the plan, open "Manage subscription", cancel.
- [ ] The database changes of Phases 126, 128 and 129 have been run on the live database.
- [ ] `supabase/phase131/lifecycle_check.sql` says `28 ok, 0 not ok`.
- [ ] Account deletion (`/account`) was tested with a throwaway account: [PHASE134_ACCOUNT_DELETION.md](PHASE134_ACCOUNT_DELETION.md),
      part 5. It needs no new settings, only the Supabase ones in part 2 below.
- [ ] The code is merged into `main` and is on the live site.

## 2. Vercel settings

Vercel > Settings > Environment Variables. Choose **Production only**, so the Preview keeps its sandbox values.

| Name | Sensitive? | What it is |
|---|---|---|
| `POLAR_WEBHOOK_SECRET` | **Yes** | The secret of the live webhook |
| `POLAR_ACCESS_TOKEN` | **Yes** | The live Polar token |
| `POLAR_CHECKOUT_SUCCESS_URL` | No | Where buyers land after paying |
| `POLAR_SERVER` | No | `production` |
| `VITE_BILLING_POLAR_ENABLED` | No | `true`, in small letters with no spaces |

Check that these already exist for Production, and add any that are missing:

| Name | Sensitive? |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | **Yes** |
| `VITE_SUPABASE_URL` | No |
| `VITE_SUPABASE_ANON_KEY` | No |

If `SUPABASE_URL` or `SUPABASE_ANON_KEY` also exist, they are used first, so they must belong to the same Supabase project.

## 3. Switch on, in this order

Use **polar.sh**, not sandbox.polar.sh. Settings only start working after the redeploy in step 6.

1. **Webhook.** Polar > Settings > Webhooks > add an endpoint:
   - Address: `https://noorfinance.vercel.app/api/billing/polar-webhook`
   - Format: Raw
   - Events, the same as in the sandbox: `subscription.created`, `subscription.updated`, `subscription.active`,
     `subscription.canceled`, `subscription.uncanceled`, `subscription.revoked`, `subscription.past_due`. Nothing else.
   - Copy its secret into Vercel as `POLAR_WEBHOOK_SECRET`.
   - Do not send test messages yet. Polar switches a webhook off after 10 failures in a row.
2. **Token.** Polar > organization settings > access tokens > new token with **only** `checkouts:write` and
   `customer_sessions:write`. Copy it into Vercel as `POLAR_ACCESS_TOKEN`. If it has an end date, put that date in your calendar.
3. **Success address.** Set `POLAR_CHECKOUT_SUCCESS_URL` to `https://noorfinance.vercel.app/billing/thanks`
4. Set `POLAR_SERVER` to `production`.
5. Set `VITE_BILLING_POLAR_ENABLED` to `true`.
6. **Redeploy** Production: Vercel > Deployments > newest Production one > Redeploy.

If the site gets its own domain, use that domain in steps 1 and 3.

## 4. Rollback

1. Set `VITE_BILLING_POLAR_ENABLED` to `false` (Production).
2. Redeploy. This takes a minute of your time, plus the build.

The Buy buttons go back to "Coming soon". Know this before you do it:

- **Existing customers keep their plan and are still charged.** Leave the webhook, its secret and `POLAR_SERVER` alone,
  or renewals and cancellations will not reach us.
- **The Billing page disappears too.** Until it is back, cancel for customers yourself in the Polar dashboard.
- **Pages that are already open can still buy** until they are refreshed. To stop every sale, also delete
  `POLAR_ACCESS_TOKEN` before you redeploy.

## 5. First real payment

Use **Basic, 2,499 PKR**, the smallest price. Use a normal account on the Free plan: not an admin, and not one with a
sandbox subscription (it would be refused, because the sandbox and the live site share one database).

| Step | What should happen |
|---|---|
| 1. Sign out, open Pricing, press "Buy Basic" | Login page, then back to Pricing |
| 2. Press "Buy Basic" again | Polar's page shows Basic and about 2,499 PKR (tax may be added) |
| 3. Pay with a real card | "Thank you" page with nothing after `/billing/thanks` in the address, then the Basic plan within a minute |
| 4. Look at the Vercel log | `Polar webhook: ... result=applied` |
| 5. Open Pricing again | "See your plan" instead of Buy |
| 6. Open Billing, press "Manage subscription" | Polar's customer page opens |
| 7. Cancel there, then refresh Billing | "Cancels on ..." |
| 8. In the Polar dashboard, refund the payment and end the subscription now | Back to Free after Polar's message |

Polar keeps its payment fee when you refund. A refund alone does not remove the plan: ending the subscription does.
If step 3 gives no plan, do the rollback (part 4), then look at part 6.

## 6. What to watch

Vercel > Logs. Check daily in the first week. Also look at the webhook's delivery page in Polar for failures.

| Log line contains | Meaning | What to do |
|---|---|---|
| `result=applied` | All good | Nothing |
| `result=rejected`, `ignored_unknown_user`, `ignored_unknown_product` or `no_valid_user_id` | **Someone may have paid and got no plan** | Act the same day. The reason for `rejected` is in `public.billing_events`, column `note`. Fix the plan by hand or refund. |
| `Polar webhook` with `bad_signature` | The webhook secret is wrong, or someone else is sending messages | Copy the secret again and redeploy |
| `Polar webhook` with `database_failed` or `database_timeout` | Our database did not answer | Polar tries again. Check that a later line says `applied`. |
| `Polar checkout: 409 reason=already_subscribed` | A second purchase was stopped | Nothing, unless the person writes to you |
| `Polar checkout: refused with HTTP` | Polar refused to open a payment page | 401 or 403: check the token. Otherwise check the product in Polar. |
| `server_not_configured`, `polar_not_configured` or `polar_token_scope` | A setting or a token permission is missing | Check parts 2 and 3, then redeploy |

## 7. Sign-up emails (do this before real customers)

Supabase's built-in email sender is only for testing. It sends **only to members of your Supabase organization**, about
2 emails an hour for the whole project. Everyone else gets no confirmation email and cannot sign in.
These are Supabase's documented limits, read in December 2026. Trust the numbers in your own dashboard.

**Set up your own sender (custom SMTP)**

- [ ] You own a domain, and it is verified at an email service (for example Resend). Add the SPF, DKIM and DMARC records it
      gives you, or the emails land in spam. The test sender `onboarding@resend.dev` only reaches you, so it is not enough.
- [ ] Supabase > Authentication > email settings > SMTP: switch on custom SMTP and fill in the sender address, sender name,
      host, port, user and password. Type the password only there: never in a chat, a file or git.
- [ ] "Confirm email" is **on**.
- [ ] URL Configuration: the Site URL is the live site, and `https://noorfinance.vercel.app/auth/confirmed` and
      `https://noorfinance.vercel.app/reset-password` are allowed redirect URLs. If you have your own domain, use that.

**Test with a brand new outside address**

Use an address that never had an account here and is **not** a member of your Supabase organization (ask a friend, or make a
new Gmail or Outlook address).

| Step | What should happen |
|---|---|
| 1. Sign up on the live site | "Check your inbox and your spam folder..." |
| 2. Sign in before opening the link | "Your email address is not confirmed yet", with a resend button |
| 3. Press "Resend confirmation email" a minute after signing up | A second email arrives. The button then waits 60 seconds. |
| 4. Look at the email | In the inbox, not spam, from your own sender name |
| 5. Open the newest link | "Your email address is confirmed", and you can sign in |
| 6. Use "Forgot password?" | That email arrives too |

If nothing arrives, look at Supabase > Logs > Auth, then at the email service's own log.

**Rate limits to review:** Supabase > Authentication > Rate Limits

- [ ] **Emails sent per hour.** With custom SMTP it starts low (about 30). Every sign-up, resend and password reset counts.
      Raise it before you advertise, but not above what your email service allows.
- [ ] **Time between two emails to the same person.** Keep it at 60 seconds. If you change it, also change
      `RESEND_COOLDOWN_MS` in `frontend/src/components/ResendConfirmation.tsx`.
- [ ] **Sign-ups and sign-ins per IP address.** People in one office share an address, so do not set it very low.
- [ ] **Token verifications per IP address** (opening confirmation links). The same advice.
- [ ] The **security check** (Turnstile) is on, in Supabase and in Vercel. It stops robots from using up your emails.
