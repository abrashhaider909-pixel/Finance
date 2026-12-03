# Phase 130: the billing page

Customers can see their plan, open Polar's customer portal, and land on a "thank you" page after paying.
All of it is hidden unless `VITE_BILLING_POLAR_ENABLED` is `true`. There are no Buy buttons and no database changes.

## 1. What was added

| New piece | What it does |
|---|---|
| `/billing` | Shows the plan, its status, and the renewal or cancellation date. The "Manage subscription" button opens Polar's portal, where people change their card, cancel or get invoices. |
| `/billing/thanks` | After payment, checks every 3 seconds for up to 60 seconds until the plan is active. |
| "Billing" link on the Dashboard | Opens `/billing`. |
| `POST /api/billing/polar-portal` | Asks Polar for the signed-in person's own portal link. |

The Dashboard also says "Plan: Basic" instead of "Not Pro · basic". This change is visible even with the flag off.

**Who sees the button:** people whose subscription is at Polar, even an ended one (their invoices are still there).
People on Free, and people whose plan we manage by hand, see no button.

**Failed payments:** the database already keeps a plan for 7 days after its end date. The page only reports what the
database says and has no date rule of its own.

## 2. Set up: the Polar token scope

The button needs a Polar access token with the scope **`customer_sessions:write`**. The token made for the checkout may not have it.

1. Open `sandbox.polar.sh` (for the test) and go to the organization's settings, then the access tokens.
2. Look at the scopes of the token you use in Vercel.
3. If `customer_sessions:write` is missing, add it. If Polar does not let you edit the token, create a new one with
   `checkouts:write` and `customer_sessions:write`, and put it in Vercel as `POLAR_ACCESS_TOKEN` (**Preview only**, marked Sensitive).
4. Deploy again.

**How to check it works:** sign in as the test customer, open `/billing` and press "Manage subscription". Polar's portal should open.
If the Vercel log says `reason=polar_token_scope`, the scope is missing or the token is wrong (for example a live token with the sandbox).

The endpoint also uses `SUPABASE_SERVICE_ROLE_KEY` and `POLAR_SERVER`, which the webhook (Phase 129) already needs.

## 3. Set up: the success address

In Vercel > Settings > Environment Variables, change `POLAR_CHECKOUT_SUCCESS_URL` for **Preview** to:

```
https://<preview address>/billing/thanks
```

Replace `<preview address>` with the branch's Preview address (the one with the branch name in it), with no extra `/`.
Then deploy again. A new branch has a new address, so change this again when you switch branches.

## 4. Error codes

The code is in the `X-Billing-Reason` header and in one Vercel log line,
for example `Polar portal: 404 reason=no_polar_subscription upstream_status=none`.

| Answer | Codes | Meaning |
|---|---|---|
| 401 | `no_token`, `bad_token_shape`, `supabase_rejected`, `supabase_no_user` | Not signed in. |
| 404 | `no_polar_subscription` | No subscription, or it belongs to the other Polar (live or sandbox). |
| 409 | `manual_plan` | We manage this plan by hand. |
| 502 | `polar_unreachable`, `polar_error`, `polar_bad_answer`, `unexpected_error` | Polar did not give a usable link. |
| 503 | `server_not_configured`, `polar_not_configured`, `polar_token_scope` | A setting is missing or wrong. |
| 503 | `supabase_unreachable`, `supabase_error`, `subscription_unreadable` | Supabase could not answer. |

## 5. Assumptions and risks

- **Not yet tested with the real Polar.** The portal call is tested only with fake answers.
- **Live and sandbox share one database.** A sandbox customer sees the button on the live site too, but gets "could not find a subscription".
- **Two-step sign-in** is asked for by the `/billing` page, not by the endpoint itself (the same as the checkout).
- **After a change in the portal,** Polar's message may take a few seconds to arrive. Refresh `/billing` to see it.

## 6. Undo

- **Hide it:** remove `VITE_BILLING_POLAR_ENABLED` in Vercel and deploy again. This also hides `/billing-test`.
- **Remove it:** revert the Phase 130 commit and deploy. There is nothing to undo in the database.
- Either way, change `POLAR_CHECKOUT_SUCCESS_URL` back, or buyers land on the Home page after paying.
