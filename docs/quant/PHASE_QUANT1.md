# Phase QUANT-1: a thin quant slice (Risk Lab)

All of the maths runs in the browser (TypeScript). There is no new package, no server function,
no database change and no paid service.

Stages: 1A foundations and the Sukuk rate risk tab (screen only); 1B save, share and export for
1A; 1C floating rent (KIBOR) risk; 1D CIR model option; 1E asset value (GBM) and reference
pricing; 1F limits, wording, regression tests and docs.

## 1A: foundations and the Sukuk rate risk tab (built, not yet checked on a Preview)

### Where

- Page: **Risk Lab**, `/calculators/risk-lab`, lazy-loaded (`frontend/src/calculators/RiskLab.tsx`),
  with one tab, **Sukuk rate risk** (`frontend/src/calculators/SukukRateRisk.tsx`).
- One new card on the Calculators list ("Risk Lab", Debt, Basic level).
- Maths: `frontend/src/lib/quant/` (`random.ts`, `normal.ts`, `stats.ts`, `vasicek.ts`, `sukukRisk.ts`).
- Labels: `RISK_LAB_SCREEN` at the end of `frontend/src/lib/glossary.ts`. CSS: `risk-*` classes at
  the end of `frontend/src/site.css`.
- Plan: the same rule as the other Basic-level calculators (`PlanGate` + `useCalculatorAccess`). On
  the free plan, one Run uses the free calculation, then the inputs and Run are locked; paid plans
  run as often as they like.
- Screen only: nothing is saved, shared or exported in 1A (no saved keys, no export rows).

### Maths

- **Random numbers:** mulberry32 seeded with a 32-bit integer (default 12345), Box-Muller normals.
  No global state: each run makes its own generator. The same seed and inputs give the same
  numbers in the same browser; other browsers may differ in the last digits because `Math.log`,
  `Math.sin` and `Math.cos` are not required to be bit-identical across engines.
- **Normal CDF:** West (2005), double precision. **Inverse:** Acklam plus one Halley step.
- **Percentile p** of n sorted values: the value at position ceil(p n). **VaR** at alpha: the loss at
  position ceil(alpha n) of the sorted losses. **ES:** the mean of the n - ceil(alpha n) larger losses.
  A VaR or ES of 0 or less is shown as "No loss at 95%" (or 99%). Fewer than 50 losses in the tail
  shows a warning (for example 1,000 paths at 99%).
- **Vasicek:** dr = a(b - r)dt + sigma dW, sampled exactly
  (r' = r e^(-a dt) + b(1 - e^(-a dt)) + sigma sqrt((1 - e^(-2a dt))/2a) Z), weekly steps for the fan
  chart (1 month = 4, 3 months = 13, 1 year = 52). Zero-coupon price P = A e^(-B r) with
  B = (1 - e^(-a tau))/a and ln A = (b - sigma^2/2a^2)(B - tau) - sigma^2 B^2/4a; a series when
  a tau < 0.001 (a = 0 gives B = tau, ln A = sigma^2 tau^3/6).
- **Rates:** the current yield and b are typed like on the Bond & Sukuk page (compounded at the
  payment frequency) and turned into continuous rates, r = f ln(1 + y/f). The fan chart shows them
  back in the typed convention.
- **Sukuk value:** base value = cash flows discounted with the Vasicek curve at r0. Value at the
  horizon = rentals paid by then (not reinvested) + remaining cash flows discounted with the curve
  at the simulated rate. Loss = base value - value at the horizon. Because the value falls as the
  rate rises, the exact VaR is the loss at the upper quantile of the rate; the tests use it (and ES
  by Simpson's rule) to check the simulation.

### Limits and messages

Face value above 0 and at most 1e12; rental rate 0% to 50%; current yield and b -5% to 50%;
years above 0 and at most 50 and at least one payment; a 0 to 10; volatility 0% to 10%; horizon
1 month, 3 months or 1 year and before maturity; paths 1,000 / 5,000 / 10,000 (any whole number
1,000 to 10,000 is accepted by the maths); seed 0 to 4,294,967,295; confidence 95% or 99%;
paths x steps at most 1,000,000. One message per broken rule, and Run is disabled until they are
fixed. Any shown number that is not finite or above 1e15 gives "These inputs give a result too
large to show. Try smaller values." (for example a = 0, volatility 10% and 50 years), so NaN,
Infinity or a 100-digit number never shows. Run runs only when pressed, after one `setTimeout(0)`
so "Running…" shows first. The largest run (10,000 paths, 50 years monthly) takes about 0.2 s on a
laptop.

### Known answers (all checked outside the repo with an independent implementation)

| Check | Value |
|---|---|
| Vasicek P(0,5), r0 3%, a 0.1, b 5%, sigma 1% | 0.843791 |
| E[r5], sd | 3.7869%, 1.7778% |
| z and ES multiplier, 95% / 99% | 1.644854, 2.062713 / 2.326348, 2.665214 |
| Defaults, sigma 0: base value | 1,077.95 (the Bond & Sukuk price) |
| Defaults: base value | 1,084.16 |
| Defaults, exact VaR / ES, 95% | 26.67 / 45.59 |
| Defaults, exact VaR / ES, 99% | 57.58 / 72.44 |
| Defaults, seed 12345, 5,000 paths, 95%: VaR / ES | 26.57 / 45.76 |
| Same, mean / P5 / P50 / P95 | 1,138.19 / 1,057.59 / 1,137.11 / 1,222.38 |
| Same at 99%: VaR / ES | 62.16 / 73.73 |
| Defaults, sigma 0: VaR | -53.82 (a gain), shown "No loss at 95%" |
| Yield and b -2%: base value | 1,902.70 |

Tests: `frontend/src/__tests__/quant/` (`quantFoundations`, `vasicek`, `sukukRisk`, `riskLabPage`)
and `frontend/src/__tests__/account/riskLabFreePlan.test.tsx`.

### For a scholar's review (in code comments, not in the app text)

`lib/quant/sukukRisk.ts`: valuing a Sukuk's risk through an interest-rate model and discounting its
rentals with a market yield.

## 1B: save, share and export for Sukuk rate risk (built, not yet checked on a Preview)

### What changed on the page

- After a Run (never before), the tab shows the same save and export row as the other
  calculators: **Save to Dashboard**, **Export PDF**, **Export CSV**, **Export Excel**, and the Vault
  bar: **Save to Vault**, **Share Link**, **Compare**. All of them use the saved form of the run
  on screen, never the current inputs.
- While the inputs differ from the last run, they are disabled ("Run again to save, share or export
  these inputs."). The Vault bar has no switch of its own, so it sits in a disabled `<fieldset>`.
  It is rebuilt for every run, so a deal saved from an earlier run is never shared again.
- Under the Base value card: "Base value uses the model's rate curve, so it can differ slightly
  from the Bond & Sukuk page unless volatility is 0."
- Free plan: unchanged rule. The one free Run can be saved and exported; the inputs are locked
  after it, so it never goes stale.

### What is saved (deal type "Sukuk Rate Risk")

- `inputs` (numbers, as typed): face, rentalRatePercent, currentYieldPercent, years, frequency,
  meanReversion, longRunRatePercent, volatilityPercent, horizonMonths, paths, seed, confidence.
- `results` (summary only, never the simulated paths): baseValue, meanValue, valueAtRisk,
  expectedShortfall, p5, p50, p95 in whole cents; tailCount; `histogram` (about 30 bars of
  { from, to, count }, edges in whole cents); `fanBands` (5 points of { month, p5, p50, p95 }: today
  and each quarter of the horizon, rates in % a year to 4 decimals, months to 2 decimals).
- A deal is about 1.9 KB. A gain is saved as a negative VaR or ES (for example -53.82 with
  volatility 0) and shown as "No loss at 95%" everywhere.
- Defaults (seed 12345, 5,000 paths, 95%) save exactly the 1A reference values: 1084.16, 1138.19,
  26.57, 45.76, 1057.59, 1137.11, 1222.38, tailCount 250. At 99%: VaR 62.16, ES 73.73.

### Report

- `lib/quant/sukukRiskReport.ts` (`sukukRiskSaved`, `sukukRateRiskReport`), registered as
  `"Sukuk Rate Risk"` in `BUILDERS` (`lib/calculatorReports.ts`; Bond and Ijara Sukuk still have
  none). The live exports, the Vault exports and the share page all use it, and it reads only saved
  values, so all of them show the run's numbers.
- Contents: the 12 inputs, the 7 results, "Results beyond the VaR level", a Note row with the base
  value sentence (so the CSV has it too), the table "Short rate percentiles (% a year)" (5 rows),
  the table "Value at the horizon: histogram" (30 rows), and the not-financial-advice note.
- PDF charts through the existing optional `charts` field (no change to `pdfReport.ts`): the fan
  chart as three lines (95th and 5th percentile dashed, median solid) and the histogram as 15 bars
  (pairs of the saved bars, so it fits on one page), each the share of paths in %. Limits of the
  existing chart drawing, said in the chart notes: the scale starts at 0, so a rate below 0% is
  drawn at 0%; values print with two decimals.
- Old or incomplete deals: anything missing or broken prints "-" (no NaN, no "[object Object]");
  missing tables and charts are left out; an unknown confidence gives the plain labels "Value at
  Risk" and "Expected shortfall".

Tests: `frontend/src/__tests__/quant/{sukukRiskSave.test.ts,riskLabSave.test.tsx}`,
`frontend/src/__tests__/shareLinks/sharedSukukRateRisk.test.tsx`,
`frontend/src/__tests__/account/riskLabSaveFreePlan.test.tsx`. One 1A test changed (in
`riskLabPage.test.tsx`): "nothing is saved... no Vault, PDF, CSV or Excel buttons exist" became "no
Vault, PDF, CSV or Excel buttons before a Run; a Run alone saves and exports nothing".

## 1C: floating rent risk (built, not yet checked on a Preview)

### Where

- A second Risk Lab tab, **Floating rent risk** (`frontend/src/calculators/FloatingRentRisk.tsx`).
  `RiskLab.tsx` now has two tabs; the new one is built the first time it is opened and then kept
  (hidden when not selected), so each tab keeps its inputs and its last run. Left and right arrow
  keys move between the tabs.
- Maths: `frontend/src/lib/quant/floatingRentRisk.ts`. Save and report:
  `frontend/src/lib/quant/floatingRentReport.ts`, registered as `"Floating Rent Risk"` in `BUILDERS`.
- Labels: `RISK_LAB_FLOATING` at the end of `glossary.ts`. CSS: a few `risk-*` classes added at the
  end of `site.css`.
- Plan: the same rule as the Sukuk tab (one free Run for the whole site on the free plan, then
  locked).

### Inputs (all typed in, nothing fetched)

Property price 300,000; down payment 20%; tenure 25 years (whole years 1 to 40); finance type
Ijara or Diminishing Musharakah (the same rent rule, so the same numbers); payment method Equal
unit purchase or Level monthly payment; starting KIBOR 3%; long-run KIBOR b 3% (follows the
starting KIBOR until changed); margin 2%; optional cap and floor; mean reversion a 0.10; KIBOR
volatility 1%; confidence 95% or 99%; optional monthly income. Under Advanced: paths 1,000 or 2,000
(default 1,000) and seed 12345. One short line on the tab: "Simulated KIBOR is an assumption, not
a forecast."

### Maths

- KIBOR moves once a year with the Vasicek model, sampled exactly (yearly steps of the 1A sampler).
  Year 1 uses the starting KIBOR; year y + 1 uses KIBOR after y steps.
- Each path goes through the Islamic Mortgage page's own functions, imported unchanged:
  `yearlyRentRates` (KIBOR + margin, cap, floor), `homeFinanceFloatingSchedule` (Equal or Level),
  `totalRent`, `highestPayment`, `paymentToIncome`. Only the new wrapper (`floatingRentRates`) then
  floors each year's rent rate at 0%; `yearlyRentRates` itself is unchanged.
- Base case: KIBOR at the starting rate in year 1 and at the long-run rate b in every later year.
- Extra rent = a path's total rent - the base case's total rent. VaR and ES are of extra rent,
  with the 1A rules (VaR at position ceil(alpha n); ES the mean of the larger ones). 0 or less
  shows "No extra rent at 95%" (or 99%). Fewer than 50 results in the tail shows the warning (for
  example 1,000 paths at 99%).
- Also: mean, P5, P50 and P95 of total rent, mean total paid, highest monthly payment P5 / P50 /
  P95; with an income, payment as % of income P5 / P50 / P95 and the % of paths above 40% (exactly
  40.00% is not above, as on the mortgage page).
- Exact check for the tests: with the Equal method and no cap or floor binding, total rent is a
  fixed weighted sum of the yearly KIBORs, so it is normal with a known mean and sd
  (`exactEqualRentRisk`).

### Limits and messages

Property price above 0 and at most 1e12; down payment 0% to below 100%; tenure 1 to 40 years; KIBOR
and b -5% to 50%; margin, cap and floor 0% to 50% (floor not above cap); a 0 to 10; volatility 0% to
10%; paths 1,000 to 2,000; seed 0 to 4,294,967,295; income blank or above 0. Paths x months at most
1,000,000 (the largest valid run, 2,000 paths x 40 years, is 960,000 and takes about 0.4 s). Shown
values above 1e15 or not finite give the "too large to show" message, so NaN never shows. The
default run takes about 0.2 s.

### Known answers (checked outside the repo with an independent implementation)

| Check | Value |
|---|---|
| Anchor, sigma 0, KIBOR 3% = b, margin 2%, Equal: total rent / paid / highest | 150,500.00 / 450,500.00 / 1,800.00 |
| Same, Level | 180,903.62 / 480,903.62 / 1,403.02 |
| Defaults (1,000 paths, seed 12345, Equal, 95%): mean / P5 / P50 / P95 total rent | 150,230.06 / 95,629.84 / 149,919.62 / 205,945.82 |
| Defaults: VaR / ES of extra rent | 55,445.82 / 70,446.34 |
| Defaults: highest payment P5 / P50 / P95 | 1,800.00 / 1,880.10 / 2,226.53 |
| Defaults at 99%: VaR / ES (10 in the tail, warning) | 77,569.82 / 88,749.34 |
| Level: mean / VaR / ES | 182,185.06 / 84,564.51 / 107,152.62 |
| Income 6,000: payment as % of income P5 / P50 / P95, above 40% | 30 / 31.34 / 37.11, 0.6% |
| Income 4,500 | 40 / 41.78 / 49.48, 64.9% |
| KIBOR at year 5: exact mean, sd; simulated P5 / P50 / P95 | 3%, 1.6593237%; 0.3885 / 2.9128 / 5.7093 |
| Exact Equal reference (KIBOR = b = 8%): mean = base, sd | 301,000.00, 36,313.88 |
| Same, exact VaR / ES at 95% and 99% | 59,731.01 / 74,905.10; 84,478.71 / 96,784.27 |
| Same, 2,000 simulated paths | 59,323.47 / 73,836.72; 83,388.84 / 91,280.28 |
| KIBOR -3%, margin 2% (0% rent floor) | rent 0, paid 300,000.00, highest 800.00 |
| Cap 6%, floor 4%, sigma 3%: P5 / P50 / P95, VaR | 124,782.03 / 150,896.69 / 175,916.91, 25,416.91 |
| A cap that always binds / a floor that always binds | 180,600.00 (fixed 6%) / 120,400.00 (fixed 4%) |

### What is saved (deal type "Floating Rent Risk")

- `inputs`: propertyPrice, downPaymentPercent, tenureYears, financeType, paymentMethod,
  startingKiborPercent, longRunKiborPercent, marginPercent, capPercent and floorPercent (only when
  typed), meanReversion, volatilityPercent, paths, seed, confidence, monthlyIncome (only when
  typed).
- `results` (summary only, never the paths): baseTotalRent, meanTotalRent, valueAtRisk,
  expectedShortfall (the first four, shown on the Vault card), baseTotalPaid, baseHighestPayment,
  p5TotalRent, p50TotalRent, p95TotalRent, meanTotalPaid, highestPaymentP5 / P50 / P95 (whole
  cents), tailCount; with an income basePaymentToIncome, incomeP5 / P50 / P95 and
  shareAbovePercent (2 decimals); `histogram` (about 30 bars of { from, to, count } of total rent);
  `kiborBands` (one row per year of { year, p5, p50, p95 }, 4 decimals). About 3.2 KB.

### Report

The 15 or 16 inputs, the results, "Results beyond the VaR level", a Note row (the base case
sentence and "Simulated KIBOR is an assumption, not a forecast."), the tables "KIBOR percentiles by
year (% a year)" and "Total rent: histogram", the PDF charts through the existing `charts` field
(KIBOR as three lines by year; total rent as 15 bars, % of paths) and the not-financial-advice
note. Old or incomplete deals print "-".

Tests: `frontend/src/__tests__/quant/{floatingRentRisk.test.ts,floatingRentSave.test.ts,floatingRentPage.test.tsx}`,
`frontend/src/__tests__/account/floatingRentFreePlan.test.tsx`,
`frontend/src/__tests__/shareLinks/sharedFloatingRentRisk.test.tsx`. One 1A test changed (in
`riskLabPage.test.tsx`): "shows one tab" now expects the Sukuk tab selected and the Floating rent
risk tab after it.

### For a scholar's review (in code comments, not in the app text)

`lib/quant/floatingRentRisk.ts`: KIBOR as the benchmark for Ijara and Diminishing Musharakah rent;
the bank's share bought at the agreed unit price, not at the property's market value.

## NAV: the Risk Lab as its own section (built, not yet checked on a Preview)

- **Top navigation:** a "Risk Lab" link after Calculators and before Pricing (`components/Navbar.tsx`,
  one entry added to its list of links). The desktop bar and the phone menu use the same list, so
  it shows in both, with the same active style as the other links (`nav-link active`).
- **Address:** the page's main route is now `/risk-lab` (same lazy page, same `PlanGate` and plan
  rule). The old `/calculators/risk-lab` redirects to `/risk-lab` (replacing the old address in the
  browser history). Nothing else in the app links to the old address: the Vault, the share page and
  the Dashboard do not link deal types to pages.
- **Heading:** a new `components/RiskLabLayout.tsx` (same classes as `CalculatorLayout`, which is
  unchanged) with "← Home" (to `/`), the label "NOORFINANCE RISK LAB", the title "Risk Lab" and the
  same description sentence as before. Labels: `RISK_LAB_PAGE` at the end of `glossary.ts`.
- **Calculators list:** the Risk Lab card was removed, so `pages/Calculators.tsx` is byte for byte
  the file from before 1A (9 calculators, "Showing 9 of 9 calculators").
- **Home and Dashboard:** not changed. They link only to the Calculators section as a whole ("Start
  Calculating", "Explore calculators"), not to single tools, so no Risk Lab link was added there.

Tests: `frontend/src/__tests__/quant/riskLabNav.test.tsx` (9 tests). Two 1A tests changed in
`riskLabPage.test.tsx`: the route test now opens `/risk-lab` and checks the "← Home" link (no "All
calculators"), and the Calculators list test now expects the 9 cards without Risk Lab and "Showing 9
of 9 calculators".

## 1D: the CIR rate model option (built, not yet checked on a Preview)

### What changed on the page

- Both tabs have a **Rate model** choice: two buttons (`type="button"`, `aria-pressed`), **Vasicek**
  (default) and **CIR**, with the line "The CIR model keeps rates from going below zero in this
  simulation." Choosing CIR shows **CIR volatility (sigma, %)** (default 5). Run still runs only when
  pressed, and the plan rule is the same (a CIR Run uses the one free calculation).
- With Vasicek chosen, the page, the run and the saved deal are exactly as in 1A to 1C.
- With CIR chosen, the Sukuk tab's intro names the CIR model, and a CIR run shows "Rate model: CIR."
  under the summary and a **Vasicek and CIR compared** section: a table of the key numbers and one
  chart overlaying the 5th, 50th and 95th percentile of the rate for both models, from the same
  inputs and seed (Vasicek uses the rate volatility field). The comparison is screen only.
- When 2ab is below sigma squared (the Feller condition fails), a note says the CIR rate can reach
  0% in this simulation, and it still runs.

Files: `lib/quant/cir.ts` (the model), `lib/quant/cirRisk.ts` (both tabs with CIR),
`lib/quant/rateModelReport.ts` (saving and report rows), `calculators/RateModelControls.tsx` (the
choice and the comparison), additions to `SukukRateRisk.tsx` and `FloatingRentRisk.tsx`,
`RISK_LAB_MODELS` at the end of `glossary.ts` and a 1D block at the end of `site.css`.

### Maths

- dr = a(b - r)dt + sigma sqrt(r) dW, in decimals. Full-truncation Euler on monthly steps:
  x' = x + a(b - x+)dt + sigma sqrt(x+ dt) Z, the rate used is x+ = max(x, 0), so it is never below 0.
- Zero-coupon price: gamma = sqrt(a^2 + 2 sigma^2), B = 2(e^(gamma tau) - 1) / ((gamma + a)(e^(gamma tau) - 1)
  + 2 gamma), A = [2 gamma e^((a + gamma) tau / 2) / (same denominator)]^(2ab / sigma^2), P = A e^(-B r).
  For sigma below 0.0001 the certain path is used: P = exp(-b tau - (r - b)(1 - e^(-a tau)) / a).
- Exact mean and variance (for the tests): m = b + (r0 - b)e^(-at), v = r0 sigma^2 (e^(-at) - e^(-2at)) / a +
  b sigma^2 (1 - e^(-at))^2 / 2a.
- Sukuk tab: the same cash flows and rate conventions as Vasicek (typed at the payment frequency,
  continuous inside); base value and value at the horizon with the CIR price; one step a month to
  the horizon (1, 3 or 12 steps), so the fan chart is monthly.
- Floating rent tab: twelve steps a year; KIBOR (% a year, never below 0%) goes through the same
  unchanged `floatingOutcome` -> `yearlyRentRates` -> `homeFinanceFloatingSchedule`. The base case is
  the same as for Vasicek.

### Limits and messages

- CIR volatility 0% to 10% ("CIR volatility must be between 0% and 10%."). Rate moves are
  sigma x sqrt(rate) a year, so at the 50% rate limit the largest is 10% x sqrt(0.5) = 7.1% a year,
  inside the plan's 10% cap on rate volatility.
- A starting rate below 0% is refused: "With the CIR model the current yield must be 0% or more,
  because CIR rates cannot go below 0%." (and the same for the starting KIBOR); a long-run rate b
  below 0% is refused too. 0% is allowed. Every other limit is as for Vasicek.
- Speed: the default CIR runs take about 0.05 s (Sukuk) and 0.15 s (floating); the largest about 0.2
  s and 0.4 s.

### Known answers (checked outside the repo with an independent implementation)

| Check | Value |
|---|---|
| P(0,5), r0 3%, a 0.1, b 5%, sigma 5% (closed form = the bond-price differential equations) | 0.843549 |
| Monte Carlo price, 5,000 / 10,000 paths, monthly steps | 0.843199 (-0.04%) / 0.843709 (+0.02%), tolerance 0.5% |
| Exact mean and sd of the rate at year 5 | 3.786939%, 1.660571% |
| P(0,5) with r0 0% / a 0 / a failing Feller case (b 2%, sigma 20%) / sigma 0 | 0.948336 / 0.862037 / 0.882616 / 0.842564 |
| Feller 2ab vs sigma^2: plan inputs / b 2%, sigma 20% / b 1.25%, sigma 5% / a 0 | holds / fails / holds (equal) / fails |
| Sukuk defaults with CIR (sigma 5%, 5,000 paths, seed 12345, 95%): base / mean / VaR / ES | 1,085.41 / 1,139.86 / 38.72 / 64.83 |
| Same: P5 / P50 / P95; rate at 1 year P5 / P50 / P95 | 1,046.63 / 1,141.00 / 1,226.83; 3.3222% / 4.9358% / 6.8975% |
| Same at 99%: VaR / ES | 76.49 / 102.26 |
| Sukuk CIR with sigma 0 = Vasicek with sigma 0 | base 1,077.95, VaR -53.82 |
| Sukuk CIR with yield and b 0% | base 1,600.00, no loss |
| Floating rent defaults with CIR: mean / P95 / VaR / ES | 149,842.37 / 211,240.69 / 60,740.69 / 81,030.12 |
| Floating rent CIR sigma 0: Equal / Level | 150,500.00 / 180,903.62 |
| Vasicek unchanged: Sukuk base / VaR / ES; floating mean / VaR | 1,084.16 / 26.57 / 45.76; 150,230.06 / 55,445.82 |

### What is saved

- A **Vasicek** run saves exactly what it saved in 1B and 1C (no `rateModel` key), so old deals and
  the Vasicek path are unchanged. Through `BUILDERS` its report is identical to before.
- A **CIR** run saves the same keys in the same order, except: in `inputs`, `volatilityPercent` is
  replaced in place by `cirVolatilityPercent`, and `rateModel: "cir"` is added last; in `results`,
  `rateModel: "CIR"` comes first (so the Vault card and the Dashboard show the model) and
  `fellerHolds` (true or false) comes before the arrays. Money in whole cents as before.
- Reports: the builders are wrapped (`withRateModel`). A CIR deal adds "Rate model: CIR" (first input
  and first result), "CIR volatility (sigma, %)" in place of the Vasicek volatility row, "Feller
  condition (2ab at least sigma squared)" and a "Model note" row with the CIR line; the Sukuk
  report's subtitle names CIR. Old or partial CIR deals print "-".

Tests: `frontend/src/__tests__/quant/{cir.test.ts,cirRisk.test.ts,cirSave.test.ts,cirPage.test.tsx}`,
`frontend/src/__tests__/shareLinks/sharedCirRisk.test.tsx`,
`frontend/src/__tests__/account/cirFreePlan.test.tsx` (59 tests). No earlier test changed.
