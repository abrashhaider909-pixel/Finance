import { describe, it } from "vitest";
import { runCalculator, spec } from "../helpers/calculators";
import { checkLongSchedule } from "../helpers/longSchedule";

describe("Ijara long schedule (30 years is its maximum term)", () => {
  it("30 years monthly -> 360 rows everywhere, multi-page PDF with repeated header", async () => {
    await runCalculator(spec("Ijara"), { price: "450000", down: "10", rate: "5.5", years: "30", residual: "0" });
    await checkLongSchedule(360, /^Monthly rent and equity schedule$/, true);
  });
});

describe("Bond monthly cash-flow schedule", () => {
  it.each([
    [30, 360],
    [40, 480],
  ])("%i years monthly -> %i rows everywhere, multi-page PDF with repeated header", async (years, months) => {
    await runCalculator(spec("Bond & Sukuk"), { face: "1000", coupon: "5", yield: "4.5", years: String(years), freq: "12" });
    // The full cash-flow schedule is in the report only (the screen shows 12 months).
    await checkLongSchedule(months, /^Cash-flow schedule$/, false);
  });
});
