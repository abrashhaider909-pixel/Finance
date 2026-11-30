# Phase 125: choosing the new billing provider

Research and decision only. No code was changed in this phase.
Research date: 1 December 2026. Every fact below has a source link. Anything I could not
confirm on an official page is marked **UNCONFIRMED**.

**Short answer:** use **Polar.sh**. Backup: **Paddle**. Second backup: **Creem**.
Before any code is written, the owner must check two things himself (section 4, steps 1 and 2):
that Stripe's onboarding inside Polar really accepts a Pakistani individual with a PKR bank account,
and that Polar's support team agrees NoorFinance is not "financial advice".

---

## 0. Where we are today (what must be rebuilt)

| Piece | What it does today | What happens to it |
|---|---|---|
| `frontend/api/webhook/simple.js` | Lemon Squeezy webhook. Checks an HMAC-SHA256 signature (`x-signature`), handles `order_created` (paid), `order_refunded` and `subscription_expired`. Finds the plan from the Lemon variant id, **matches the buyer by email**, writes a row in the old `public.licenses` table, emails a licence key with Resend, and patches `profiles.plan`. | Replaced by a new provider webhook that writes `public.subscriptions`. Left untouched until then. |
| Old Buy buttons (`git show 7553975:frontend/src/pages/Pricing.tsx`) | Three hard-coded Lemon checkout URLs (Basic, Pro, Enterprise). The browser added `checkout[email]`, `checkout[custom][user_id]` and `checkout[custom][plan]` to the URL and redirected. The browser built the URL, so anyone could change those values. | Rebuilt: the **server** creates each checkout and attaches the user id. |
| `supabase/migrations/20261129110000_phase120_subscriptions.sql` | `public.subscriptions` (holder, plan, one of six statuses, period dates, `cancel_at_period_end`, `provider`, three provider id columns; one live row per holder; a unique index on `(provider, provider_subscription_id)`). `public.plan_provider_prices` (provider price id → plan, interval month/year/once). | Kept as is. The new webhook writes here. |
| `README.md` "Lemon Squeezy payment and license provisioning" | Setup steps for Lemon (secret, variant ids, checkout URLs, test-mode switch). | Rewritten in the go-live phase. |
| `.env.example` setting names | `PAYMENT_WEBHOOK_SECRET`, `LEMONSQUEEZY_PRODUCT_IDS`, `LEMONSQUEEZY_BASIC/PRO/ENTERPRISE_VARIANT_ID`, `LEMONSQUEEZY_ALLOW_TEST_MODE`, `NEXT_PUBLIC_LEMON_BASIC/PRO/ENTERPRISE_URL`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `SUPABASE_SERVICE_ROLE_KEY`, … | Lemon names removed later; new provider names added. |
| STATUS.md Phase 120 / 124 | 120: subscription tables exist, nothing wrote to them yet. 124: `public.my_plan()` gives the browser its own plan from the database; licence key code removed from the frontend. | The plan already comes from the database. Only the "who writes the row" part is missing. |

Lemon is closing: no new sign-ups since 16 Nov 2026, all payments and renewals stop on
31 Mar 2027 ([Lemon blog](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy),
[Lemon migration page](https://docs.lemonsqueezy.com/migration)). Lemon's suggested target,
Stripe Managed Payments, is **not available to Pakistan-based businesses** (see section 1).
We have no real customers, so there is nothing to migrate; we simply build on a new provider.

---

## 1. Research per candidate

Exchange rate used everywhere: **1 USD = 276.30 PKR** (Xe mid-market rate, 30 Nov 2026 19:00 UTC,
[xe.com](https://www.xe.com/currencyconverter/convert/?Amount=1&From=USD&To=PKR)). The State Bank
of Pakistan page refused automated reading, so this is not the official SBP rate.
So **Basic 2,499 PKR ≈ $9.04**, Pro 5,499 PKR ≈ $19.90, Enterprise 99,999 PKR ≈ $361.92.

Words used below:
- **Merchant of record (MoR):** the company that legally sells to the customer. It collects and pays sales tax/VAT in every country, and handles chargebacks. If the provider is not the MoR, the owner has to do all of that himself.
- **Payout:** the provider sending your earnings to your bank.
- **Chargeback / dispute:** the buyer asks their bank to reverse a payment.
- **Webhook:** a message the provider's server sends to our server when something happens (paid, cancelled…).
- **Dunning:** automatically retrying a failed renewal payment and emailing the customer.

### 1.1 Polar.sh (merchant of record) — RECOMMENDED

1. **Pakistan seller and payout.** Pakistan is in Polar's payout country list ("…New Zealand, Pakistan, Philippines…") ([supported countries](https://polar.sh/docs/merchant-of-record/supported-countries)). Payouts go through Stripe Connect Express; you open the payout account in Polar → Finance → Account, choose your country, then finish Stripe's onboarding (identity, bank account) ([accounts](https://polar.sh/docs/finance/accounts)). The bank account must be in the same country and in that country's currency, so a PKR account at a Pakistani bank; Wise/Payoneer virtual accounts are generally not accepted ([accounts](https://polar.sh/docs/finance/accounts)). Identity: the owner verifies with Stripe Identity using "a passport, ID card or driver's license and a selfie" ([review checklist](https://polar.sh/docs/merchant-of-record/review-checklist)). Balance is kept in USD; payouts are manual, at most once every 24 hours, arriving in 4–7 business days; minimum about $10; new sales are held 7 days ([payouts](https://polar.sh/docs/features/finance/payouts)). Payout fees: 0.25% + $0.25 per payout, a cross-border fee of 0–1.25% (the pricing page says 0.25%–1%, the two pages disagree), and $2 per month in which you take a payout ([payouts](https://polar.sh/docs/features/finance/payouts), [pricing](https://polar.sh/resources/pricing)). Selling as an individual: "Yes, if Stripe Connect Express supports individuals in your country" ([supported countries](https://polar.sh/docs/merchant-of-record/supported-countries)).
   - **UNCONFIRMED:** that Stripe's onboarding actually accepts a Pakistani **individual** (not a company). Stripe's own cross-border page only promises self-serve payouts between the US/UK/EEA/Canada/Switzerland ([Stripe cross-border payouts](https://docs.stripe.com/connect/cross-border-payouts)), and Stripe's "recipient" accounts are "available in select countries" without a list I could read ([Stripe agreement types](https://docs.stripe.com/connect/service-agreement-types)). Polar says Pakistan works; Stripe's pages do not confirm or deny it. **UNCONFIRMED:** that a CNIC is accepted as the "ID card".
2. **MoR:** yes. "Polar is the seller on record" ([disputes](https://polar.sh/docs/features/disputes)); fees are charged on the tax-included total ([fees](https://polar.sh/docs/merchant-of-record/fees)). **UNCONFIRMED:** whether Polar adds tax for buyers in Pakistan.
3. **Cost:** new organisations (created on or after 27 May 2026) start on Starter: **5% + $0.50 per sale**, **+1.5% for cards issued outside the US**, no monthly fee. Paid plans: Pro $20/month at 3.8% + 40¢, Growth $100/month, Scale $400/month ([pricing](https://polar.sh/resources/pricing), [fees](https://polar.sh/docs/merchant-of-record/fees)). Pro only pays off at roughly 90+ Basic sales a month.
   **Example, one Basic payment of $9.04 with a Pakistani card:** fee 5% ($0.45) + 1.5% ($0.14) + $0.50 = **$1.09**, leaving **$7.95**. Per-payout costs on that: 0.25% ($0.02) + cross-border up to 1.25% ($0.10) → about **$7.83 ≈ 2,163 PKR** (87% of the price). Fixed per payout: $0.25, plus $2 in any month you withdraw. If this were the only sale of the month, the owner would receive about **$5.58 ≈ 1,542 PKR**. The Pakistani bank's own USD→PKR conversion margin is **UNCONFIRMED**.
4. **Currencies:** a product can have prices in several currencies; "Polar picks the currency from the customer's location at checkout" ([products](https://polar.sh/docs/features/products)). PKR appears in the create-product API's currency list ("PKR: 200" minimum) ([create product API](https://polar.sh/docs/api-reference/current/products/create-product)) — read from a summarised part of that page, so **UNCONFIRMED until seen in the dashboard**. Pakistan is not on the blocked buyer list (only Cuba, Iran, North Korea, Russia, Syria) ([supported countries](https://polar.sh/docs/merchant-of-record/supported-countries)). **UNCONFIRMED:** how often Pakistani cards are declined (many Pakistani debit cards need "international/online use" switched on in the banking app; this is common knowledge, not from an official page).
5. **Subscriptions:** monthly and yearly; cancel at period end keeps the subscription `active` until `current_period_end`, and can be undone ([manage](https://polar.sh/docs/features/subscriptions/manage)). Failed renewals move to `past_due`, retried at 2, 7, 14 and 21 days, then cancelled ([failed payments](https://polar.sh/docs/features/subscriptions/failed-payments)). Hosted customer portal (cancel, undo cancel, change card, change plan) ([customer portal](https://polar.sh/docs/features/customer-portal)). Trials ([trials](https://polar.sh/docs/features/trials)). Upgrade/downgrade with several proration choices ([manage](https://polar.sh/docs/features/subscriptions/manage)).
6. **One-time product:** yes — leave out the recurring interval ([products](https://polar.sh/docs/features/products)). A one-time buy creates an order with `billing_reason = purchase` ([orders and subscriptions](https://polar.sh/docs/concepts/orders-and-subscriptions)) and sends `order.created` then `order.paid` ([events](https://polar.sh/docs/integrate/webhooks/events)).
7. **Webhooks:** Standard Webhooks (headers `webhook-id`, `webhook-timestamp`, `webhook-signature`, HMAC-SHA256) for secrets made after 8 Sep 2026; SDKs reject timestamps more than 5 minutes off ([endpoints](https://polar.sh/docs/integrate/webhooks/endpoints), [delivery](https://polar.sh/docs/integrate/webhooks/delivery)). Must answer 2xx within 10 s; 10 attempts with backoff up to 20 minutes; endpoint auto-disabled after 10 failures in a row. Same event can arrive twice (same `webhook-id`); "Order isn't guaranteed" ([delivery](https://polar.sh/docs/integrate/webhooks/delivery)). Events: `order.paid`, `order.refunded`, `subscription.created/active/updated/canceled/uncanceled/past_due/revoked/paused/resumed/cycled`, `refund.created`, `dispute.created/updated`, `customer.state_changed` ([events](https://polar.sh/docs/integrate/webhooks/events)). Separate sandbox at sandbox.polar.sh with test card 4242…; no identity check is mentioned for sandbox ([sandbox](https://polar.sh/docs/integrate/sandbox)).
8. **Our user id on checkout:** yes. The server creates the checkout with `external_customer_id` = our user id, plus `metadata` that is copied to the order and subscription ([checkout session](https://polar.sh/docs/features/checkout/session)). **UNCONFIRMED:** the exact place metadata appears inside `order.paid` / `subscription.*` payloads — check one real sandbox event.
9. **Refunds and chargebacks:** full or partial refunds from dashboard/API; payment fees are not returned ([refunds](https://polar.sh/docs/features/refunds)). Each dispute costs **$15 whatever the outcome**, and a lost dispute also costs the amount — the owner pays ([fees](https://polar.sh/docs/merchant-of-record/fees), [disputes](https://polar.sh/docs/features/disputes)). Polar may refund a buyer itself up to 60 days after purchase to prevent a dispute ([fees](https://polar.sh/docs/merchant-of-record/fees)).
10. **Risks:** the acceptable-use policy (effective 1 Oct 2026) lists under item 19 "financial trading … investment advisory services (including insights platforms)" and "financial advice content or services related to tax guidance, wealth management, trading signals, or investment strategies" ([acceptable use](https://polar.sh/docs/merchant-of-record/acceptable-use)). A sukuk/bond **calculator** is not named, but a reviewer could read it as an "insights platform". This is the biggest risk. Polar is a young company; uptime history, API rate limits and company finances were **not researched from official sources (UNCONFIRMED)**. Website and support email must be live for review ([review checklist](https://polar.sh/docs/merchant-of-record/review-checklist)).
11. **Lock-in:** no bulk export of customers/subscriptions found; the API has list endpoints, so we can export with a script ([orders and subscriptions](https://polar.sh/docs/concepts/orders-and-subscriptions)). Card details cannot be moved (**UNCONFIRMED** whether Polar/Stripe offers a card data transfer). Medium lock-in.

### 1.2 Paddle Billing (merchant of record) — BACKUP

1. **Pakistan seller and payout:** Pakistan is **not** on the unsupported seller list (Afghanistan, Belarus, Cuba, Iran, … Zimbabwe) ([Paddle countries](https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle)). There is a marketing page for Pakistan ([Paddle Pakistan](https://www.paddle.com/billing/pakistan)) that says nothing about payouts. Payouts: monthly, sent by the 15th, minimum $100, by **wire transfer or Payoneer** ([when and how](https://www.paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid)). Payout currencies do not include PKR; otherwise a default currency is sent ([local currency](https://www.paddle.com/help/manage/get-paid/can-i-be-paid-in-my-local-currency)). Cross-currency SWIFT wire: $15 fee, FX margin up to 1.5% ([payout fees](https://www.paddle.com/help/manage/get-paid/is-there-a-fee-taken-for-payouts)). **UNCONFIRMED:** that Paddle onboards an individual (not a company) from Pakistan, and which KYC documents it asks for.
2. **MoR:** yes ([Paddle Pakistan](https://www.paddle.com/billing/pakistan)).
3. **Cost:** 5% + $0.50 per sale, no monthly fee ([pricing](https://www.paddle.com/pricing)). Example: $9.04 − $0.95 = **$8.09 ≈ 2,235 PKR**, before the $15 monthly wire or Payoneer fees and up to 1.5% FX. Extra fee for non-US cards: **UNCONFIRMED** (not on pricing page).
4. **Currencies:** 33 checkout currencies; PKR was not in the rows I could read (**UNCONFIRMED**, probably not supported) ([currencies](https://developer.paddle.com/concepts/sell/supported-currencies)). Pakistan as a buyer country: **UNCONFIRMED** (table only partly read).
5. **Subscriptions:** yes (events `subscription.created/updated/canceled/past_due`) ([webhooks overview](https://developer.paddle.com/webhooks/overview)). Portal, dunning schedule and trials: **UNCONFIRMED** (not read).
6. **One-time:** a completed transaction (`transaction.completed`) ([webhooks overview](https://developer.paddle.com/webhooks/overview)); a non-recurring price as a product: **UNCONFIRMED** detail.
7. **Webhooks:** `Paddle-Signature: ts=…;h1=…`, HMAC-SHA256 over `ts:rawbody`; 5-second default tolerance ([signature](https://developer.paddle.com/webhooks/signature-verification)). Up to 60 retries over ~2 days; order not guaranteed — check `occurred_at`; dedupe on `event_id` ([respond to webhooks](https://developer.paddle.com/webhooks/about/respond-to-webhooks)). Refunds/chargebacks via `adjustment.created`. Separate sandbox account; verification for sandbox not mentioned ([sandbox](https://developer.paddle.com/getting-started/3ba0852f4760c-create-a-paddle-sandbox-account)).
8. **Our user id:** `custom_data` on the transaction, returned in transaction webhooks and copied to the subscription ([custom data](https://developer.paddle.com/build/transactions/custom-data)).
9. **Refunds/chargebacks:** handled through adjustments; chargeback fee **UNCONFIRMED**.
10. **Risks:** restricted category 10 "Trading and financial services/advice": regulated financial products, "Investment or financial advice, including trading signals and strategies" ([not allowed](https://www.paddle.com/help/start/intro-to-paddle/what-am-i-not-allowed-to-sell-on-paddle)). Same risk as Polar. Paddle is an older, larger company (founded 2012 — general knowledge, not checked).
11. **Lock-in:** **UNCONFIRMED** (export not researched).

### 1.3 Stripe Managed Payments / Stripe Connect — NOT POSSIBLE

1. **Not possible.** Managed Payments business locations are only Canada, US, most of Europe, UK, Switzerland, Norway, Liechtenstein, Australia, Hong Kong, Japan, Singapore. "Your business must be based in one of the supported business locations." Pakistan is not listed ([eligibility](https://docs.stripe.com/payments/managed-payments/eligibility)). Pakistan is not a Stripe account country ([stripe.com/global](https://stripe.com/global)). Lemon itself says unsupported sellers must "move to another provider" ([Lemon migration](https://docs.lemonsqueezy.com/migration)).
2. MoR: Stripe ("Sold through Link") ([how it works](https://docs.stripe.com/payments/managed-payments/how-it-works)). 3–11: not researched further because the owner cannot sign up. Lemon suggests forming a company in a supported country (e.g. Stripe Atlas, US) — this is a legal/tax decision, not recommended for a student now.

### 1.4 Creem (merchant of record) — SECOND BACKUP

1. **Pakistan seller:** Pakistan is listed as a supported merchant country, marked "**", meaning bank-transfer partner limits (e.g. only personal accounts) ([Creem countries](https://docs.creem.io/merchant-of-record/supported-countries)). Payouts by bank transfer on the 1st and 15th, minimum $50, fee $7 or 1% (whichever is higher); USDC payout option at 2%; payments may be held 7–12 days ([payouts](https://docs.creem.io/merchant-of-record/finance/payouts.md)). KYC documents: **UNCONFIRMED**.
2. **MoR:** yes ([pricing](https://www.creem.io/pricing)).
3. **Cost:** 3.9% + $0.40, no monthly fee ([pricing](https://www.creem.io/pricing)). Example: $9.04 − $0.75 = **$8.29 ≈ 2,290 PKR**, before the $7 (or 1%) per payout. Extra fee for international cards: **UNCONFIRMED**.
4. **Currencies:** **USD or EUR only** — no PKR ([create product API](https://docs.creem.io/api-reference/endpoint/create-product.md), [Lemon migration guide](https://docs.creem.io/getting-started/migrate/lemon-squeezy.md)).
5. **Subscriptions:** cancel now or at period end, `past_due` → `unpaid` → canceled with automatic retries (schedule **UNCONFIRMED**), customer portal, trials, upgrades with proration ([managing](https://docs.creem.io/features/subscriptions/managing.md), [portal](https://docs.creem.io/features/customer-portal.md), [trials](https://docs.creem.io/features/trials.md)).
6. **One-time:** yes ([create checkout](https://docs.creem.io/api-reference/endpoint/create-checkout)); arrives as `checkout.completed`.
7. **Webhooks:** `creem-signature`, HMAC-SHA256 of raw body; 5 attempts (30 s, 5 min, 30 min, 6 h); events `checkout.completed`, `subscription.active/paid/canceled/scheduled_cancel/past_due/unpaid/expired`, `refund.created`; `dispute.created` **UNCONFIRMED** ([webhooks](https://docs.creem.io/code/webhooks.md)). Test mode needs no verification ([test mode](https://docs.creem.io/getting-started/test-mode.md)).
8. **Our user id:** `request_id` and `metadata` on checkout, echoed in the checkout object ([create checkout](https://docs.creem.io/api-reference/endpoint/create-checkout)).
9. **Refunds/chargebacks:** handled by Creem as MoR; who pays the fees **UNCONFIRMED**.
10. **Risks:** prohibits trading tools and "banking/financing services"; restricts "Services of any kind" ([account reviews](https://docs.creem.io/merchant-of-record/account-reviews/account-reviews.md)). **Requires your own domain**: "yourapp.vercel.app … are not accepted" — our current `noorfinance.vercel.app` would fail review. Young company (stability **UNCONFIRMED**).
11. **Lock-in:** no export documented; API list endpoints exist.

### 1.5 Dodo Payments — NOT POSSIBLE

Pakistan is a buyer country only. "Dodo Payments does not yet support merchant onboarding for Pakistan-based sellers" ([Dodo blog](https://dodopayments.com/blogs/sell-software-from-pakistan), [merchant countries](https://docs.dodopayments.com/miscellaneous/accepted-countries-and-territories)). Owner's starting fact confirmed.

### 1.6 FastSpring (merchant of record)

MoR "available … anywhere in the world" (marketing, no country list); custom pricing only, "fees vary" ([pricing](https://fastspring.com/pricing/)). Payouts through PayPal, wire, ACH, etc.; individuals need a national tax ID ([payout account](https://developer.fastspring.com/docs/set-up-your-payout-account.md)). Pakistan eligibility, fees, PKR, webhooks: **UNCONFIRMED**. Built for larger companies; requires a sales call. Not recommended.

### 1.7 Gumroad (merchant of record since 1 Jan 2025)

10% + $0.50 per direct sale ([pricing](https://gumroad.com/pricing)); MoR for sales tax worldwide. Example: $9.04 − $1.40 = **$7.64 ≈ 2,111 PKR**. Payout countries/methods for Pakistan: **UNCONFIRMED** (help pages did not load). Webhooks ("Ping") signing, metadata and plan changes: **UNCONFIRMED**. Built for creators selling files, weak for SaaS subscriptions. Not recommended.

### 1.8 Safepay (Pakistani local gateway) — last-resort, local only

1. **Seller:** the merchant must be "duly organized … under the laws of the Islamic Republic of Pakistan", with a Pakistani bank account, a bank maintenance certificate, and a **UBL account within 6 months** ([services agreement](https://getsafepay.pk/legal/content/services-agreement)). Whether a student with only a CNIC (no NTN, no registered business) is accepted: **UNCONFIRMED**. Settlement in PKR to the linked bank; schedule **UNCONFIRMED**.
2. **Not a MoR:** "The Merchant shall bear sole responsibility … for … remitting all applicable Taxes" (clause 8.3).
3. **Cost:** domestic cards 2.9% + Rs 30, wallets 1.5%, international cards +0.3%, disputes Rs 3,000 ([pricing](https://getsafepay.pk/pricing)). Example: 2,499 − 102 = **2,397 PKR** — but the owner handles all tax himself.
4. PKR, local cards, wallets, Raast ([pricing](https://getsafepay.pk/pricing)).
5. Recurring subscriptions by auto-debit, plans and trials ([subscriptions](https://getsafepay.pk/subscriptions)). Dunning/portal **UNCONFIRMED**.
6. One-time: yes.
7. Webhooks: `X-SFPY-SIGNATURE` HMAC (sha512 in the sample) ([verify signatures](https://safepay-docs.netlify.app/developers/webhooks/verify-hmac-signatures)).
8. Own user id on checkout: **UNCONFIRMED** (only a `tracker.token` was found).
9–11: **UNCONFIRMED**. PayFast (gopayfast.com) blocked automated reading; nothing confirmed.

Useful later if most buyers are Pakistani and the owner registers a business. Not a replacement for an international MoR.

---

## 2. Comparison table

| Provider | 1 PK seller + payout | 2 MoR | 3 Owner gets from 2,499 PKR* | 4 PKR prices | 5 Subscriptions | 6 One-time | 7 Webhooks | 8 Our user id | 9 Chargeback cost | 10 Main risk | 11 Export |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Polar** | Listed; Stripe Express to PKR bank; ~$10 min; Pakistani individual UNCONFIRMED | Yes | ~2,163 PKR (+$0.25 and $2/month payout) | Yes (UNCONFIRMED in dashboard) | Full (portal, dunning 21 days, trials, plan change) | Yes, `order.paid` | Standard Webhooks, 10 retries, unordered | `external_customer_id` + metadata | $15 + amount | Finance AUP item 19 | API only |
| **Paddle** | Not excluded; wire/Payoneer; $100 min; UNCONFIRMED | Yes | ~2,235 PKR (+$15 wire/month) | Probably no | Yes (details UNCONFIRMED) | Yes | HMAC ts+h1, 60 retries, unordered | `custom_data` | UNCONFIRMED | Finance AUP cat. 10 | UNCONFIRMED |
| **Stripe MP** | **No** | Yes | — | — | — | — | — | — | — | Not available | — |
| **Creem** | Listed (bank limits); $50 min | Yes | ~2,290 PKR (+$7 per payout) | **No** (USD/EUR) | Full | Yes | HMAC, 5 retries | `request_id` + metadata | UNCONFIRMED | Needs own domain; finance rules | API only |
| **Dodo** | **No** | Yes | — | — | — | — | — | — | — | Not available | — |
| **FastSpring** | UNCONFIRMED | Yes | Custom quote | UNCONFIRMED | Yes | Yes | UNCONFIRMED | UNCONFIRMED | UNCONFIRMED | Sales-led, big-company focus | UNCONFIRMED |
| **Gumroad** | UNCONFIRMED | Yes | ~2,111 PKR | UNCONFIRMED | Basic | Yes | UNCONFIRMED | UNCONFIRMED | UNCONFIRMED | Weak for SaaS | UNCONFIRMED |
| **Safepay** | Needs PK registered business + UBL | **No** | ~2,397 PKR, owner pays tax | Yes | Yes | Yes | HMAC sha512 | UNCONFIRMED | Rs 3,000 | Owner does all tax/compliance | UNCONFIRMED |

\* One Basic payment by a Pakistani card, at 276.30 PKR/USD, after per-sale fees and percentage payout fees, before fixed monthly payout fees and before the bank's own conversion margin.

---

## 3. Recommendation

**Recommended: Polar.sh.**
1. It is the only international merchant of record whose own documentation **names Pakistan** as a payout country, and payouts land in a normal PKR bank account (no Payoneer needed).
2. It fits our database almost one-to-one: real subscription statuses (`active`, `past_due`, `canceled`…), `cancel_at_period_end`, one-time products, and `external_customer_id` so we **never match people by email**.
3. It supports PKR prices, Standard Webhooks signatures, a free sandbox, no monthly fee, and a hosted customer portal we don't have to build.

**Backup: Paddle.** Pakistan is not excluded, it is long-established, and Payoneer is a payout route many Pakistani freelancers already use. Prices would be in USD.

**If Polar rejects the application** (Stripe onboarding refuses Pakistan, or the finance rule):
1. Ask Polar why, and appeal once with a clear description ("calculation software; no advice, no trading, no money handling"). Polar replies to appeals in 1–2 business days ([account reviews](https://polar.sh/docs/merchant-of-record/account-reviews)).
2. If still refused, apply to Paddle (same description). Only the provider-specific parts change: the checkout call and the event-reading part of the webhook. The database stays the same.
3. If Paddle also refuses, Creem — after buying a custom domain (needed anyway).
4. Safepay only as an extra, Pakistan-only option once the owner has a registered business.

---

## 4. What is UNCONFIRMED and how the owner checks it

1. **Does Stripe (inside Polar) accept a Pakistani individual?** Create a production Polar account at polar.sh → Finance → Account → "Create payout account" → choose Pakistan, Individual. Note whether Pakistan appears and whether it asks for a company. Stop before entering bank details if you are unsure.
2. **Is NoorFinance allowed under Polar's finance rules?** Email Polar support before building: "NoorFinance is software with calculators for Islamic finance instruments (sukuk, bonds). It gives no personalised advice, no trading signals, does not hold or move customer money. Is it allowed under acceptable-use item 19?" Keep the written answer.
3. **Is a CNIC accepted** by Stripe Identity as the "ID card"? (Seen during step 1, or ask Polar.) A passport is the safe fallback.
4. **Can a product be priced in PKR?** In the Polar sandbox, create a product and look for PKR in the currency list.
5. **Do Pakistani cards work?** In production, buy your own Basic plan with your own Pakistani debit card (switch on international/online use in your banking app first), then refund it. Note any decline.
6. **Exact payout fees to Pakistan** (cross-border % and the bank's PKR conversion). Do one small real payout and compare what arrives.
7. **Does Polar add tax for Pakistani buyers?** Visible at checkout in step 5.
8. **Where our metadata appears in webhooks:** look at one sandbox `order.paid` and one `subscription.active` payload (Polar dashboard → Webhooks → deliveries).
9. For the backup: email Paddle support "Can an individual in Pakistan (no company) sell SaaS and be paid via Payoneer?"

---

## 5. Prices: PKR or USD?

| | Option A: PKR for Pakistan + USD for everyone else (both on the same Polar product) | Option B: USD only ($9, $19.90, $362) |
|---|---|---|
| Pros | Pakistani buyers see the same familiar prices as today; no surprise conversion on their statement (likely); keeps current marketing text. | One price list; simplest; same on every provider (easy to switch to Paddle or Creem later). |
| Cons | Two prices per plan to keep in step; your income in USD moves with the exchange rate; PKR support is UNCONFIRMED until checked; a Pakistani card may still be treated as international. | Pakistani buyers see dollars and pay their bank's conversion fee; prices "jump" each month in PKR. |

**Recommendation: Option A** if step 4 confirms PKR, otherwise Option B. Our database does not care: each price id is one row in `plan_provider_prices`.

---

## 6. How it fits our database (Polar)

**Ids:**

| Our column | Polar value |
|---|---|
| `provider` | `polar` |
| `provider_customer_id` | Polar customer id |
| `provider_subscription_id` | Polar subscription id (monthly plans). For the one-time Enterprise purchase: the Polar **order** id (recommended default, see decision 3) |
| `provider_price_id` | Polar price id; also the key in `plan_provider_prices` |
| `plan_provider_prices.billing_interval` | `month` for Basic/Pro, `once` for Enterprise |

**One checkout carries our user id:** the browser asks *our* server for a checkout; the server reads the signed-in user, creates the Polar checkout with `external_customer_id` = our user id and `metadata` = { user id, plan id }, and returns the checkout link. The webhook reads the user id back from the Polar customer / metadata, never the email.

**Events → our six status words:**

| Polar event / state | Our row |
|---|---|
| `subscription.active` (or `order.paid` with `subscription_create`) | `active`, set period start/end |
| Subscription in trial | `trialing` |
| `subscription.cycled` + `order.paid` (renewal) | stays `active`, new period dates |
| `subscription.past_due` (renewal failed, retries running) | `past_due` |
| `subscription.paused` / `subscription.resumed` | `paused` / `active` |
| `subscription.canceled` while still active (cancel at period end) | stays `active`, `cancel_at_period_end = true` |
| `subscription.uncanceled` | `active`, `cancel_at_period_end = false` |
| `subscription.revoked` at the natural end of the period | `expired` |
| `subscription.revoked` early (all retries failed, immediate revoke, full refund) | `canceled` |
| `order.paid` with `billing_reason = purchase` (Enterprise lifetime) | `active`, `current_period_start` = paid time, **`current_period_end` = empty** (never ends) |
| `order.refunded` (full) on the Enterprise order | `canceled` |
| `dispute.created` | no change; alert the owner. Lost dispute → `canceled` |

Note: the database allows one live row per person. Buying Enterprise while on Pro means the server must first cancel the Pro subscription at Polar and end its row.

---

## 7. Decisions the owner must make

1. **Provider:** Polar first, Paddle backup. *Default: yes.*
2. **Price currency:** *Default: PKR + USD on Polar (Option A), USD only if PKR is not available.*
3. **Where to store the Enterprise order id:** *Default: in `provider_subscription_id`, so the existing unique index blocks double grants; no schema change.*
4. **Polar plan:** *Default: Starter (5% + 50¢, no monthly fee) until sales pass about 90 a month.*
5. **Free trial on Basic/Pro?** *Default: no trial at launch (simpler, less abuse); add later.*
6. **Grace period after a failed renewal:** *Default: keep access while `past_due` (Polar grace setting 7 days), then remove.*

---

## 8. Security checklist for the future webhook

- [ ] Read the **raw body** and verify the Standard Webhooks signature (secret, `webhook-id`, `webhook-timestamp`) **before** parsing or touching the database. Wrong signature → 401, nothing else.
- [ ] Reject events whose `webhook-timestamp` is more than 5 minutes from now (stops replays).
- [ ] Store every `webhook-id` in a database table with a unique key; if it already exists, answer 200 and do nothing (never count the same event twice).
- [ ] Never trust the order of events: on each event, fetch the **current** subscription/order from the Polar API and write that state; ignore an event older than what we already stored.
- [ ] Find the person only by `external_customer_id` / our metadata user id — never by email, never by anything the browser sent.
- [ ] Map the Polar price id through `plan_provider_prices`; an unknown price id → log and refuse, never guess a plan.
- [ ] Only the server (service role) writes `subscriptions`; secrets live only in server settings, never in `VITE_` / `NEXT_PUBLIC_` names; logs never print secrets or full payloads.
- [ ] Answer within 10 seconds; on our own error return 500 so Polar retries, and alert if the endpoint is close to auto-disable (10 failures in a row).

---

## 9. Plan for Phases 126–131 (Polar)

| Phase | What we build | Owner's actions |
|---|---|---|
| **126 – Accounts and products** | Docs only plus seed data: a migration that adds sandbox Polar price ids to `plan_provider_prices`; new setting names in `.env.example` (e.g. `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_SERVER=sandbox`). | Do checks 1–4 in section 4. Create sandbox org, three products (Basic, Pro monthly; Enterprise one-time). Make the 6 decisions. |
| **127 – Event log + write function** | A server-only `webhook_events` table (event id unique) and a server-only database function that applies one provider event to `subscriptions` following the table in section 6. SQL tests for every row. | Review the mapping table. |
| **128 – New webhook route** | A new route (e.g. `/api/billing/polar`) following the section 8 checklist, with tests using recorded sandbox payloads. `simple.js` stays untouched. | Add the sandbox webhook in Polar; put the secret in Vercel settings. |
| **129 – Checkout and portal** | Server endpoint that creates a Polar checkout for the signed-in user; Buy buttons on Pricing call it; success page waits for `my_plan()` to change; "Manage billing" link to the Polar portal. | Click through the sandbox flow with test card 4242…. |
| **130 – Full sandbox test, Lemon removal** | Test every case: new, renew, failed payment, cancel at period end, uncancel, refund, Enterprise lifetime, upgrade. Then remove `simple.js`, Lemon settings and licence writes. | Approve the test report; delete Lemon webhook and products in Lemon. |
| **131 – Go live** | Production products and price ids, production webhook, README/STATUS billing section rewritten, monitoring for webhook failures. Must finish well before 31 Mar 2027. | Finish Polar identity and payout onboarding; buy your own Basic with a Pakistani card, then refund; do one real payout. |
