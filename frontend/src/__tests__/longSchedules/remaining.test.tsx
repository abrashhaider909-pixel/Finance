import { describe, it } from "vitest";
import { runCalculator, spec } from "../helpers/calculators";
import { checkLongSchedule } from "../helpers/longSchedule";

/**
 * 30/40-year monthly schedules: 360/480 rows in report data, PDF, CSV and Excel,
 * a multi-page numbered PDF and the header row repeated on every page.
 * Mortgage 40y, Ijara 30y (its maximum) and Bond 30y monthly run as the "long"
 * cases of the consistency suite; these are the remaining two.
 */
describe("Long monthly schedules", () => {
  it("Islamic Mortgage 30 years -> 360 rows", async () => {
    await runCalculator(spec("Islamic Mortgage"), { price: "450000", down: "10", rate: "5.5", years: "30", type: "Diminishing Musharakah" });
    await checkLongSchedule(360, /payment schedule$/, true);
  });

  it("Bond 40 years monthly -> 480 rows (full cash-flow schedule is in the report only)", async () => {
    await runCalculator(spec("Bond & Sukuk"), { face: "1000", coupon: "5", yield: "4.5", years: "40", freq: "12" });
    await checkLongSchedule(480, /^Cash-flow schedule$/, false);
  });
});
