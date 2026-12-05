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
