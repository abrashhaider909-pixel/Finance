import { describe, it } from "vitest";
import { runCalculator, spec } from "../helpers/calculators";
import { checkLongSchedule } from "../helpers/longSchedule";

describe("Islamic Mortgage long schedules", () => {
  it.each([
    [30, 360],
    [40, 480],
  ])("%i years monthly -> %i rows everywhere, multi-page PDF with repeated header", async (years, months) => {
    await runCalculator(spec("Islamic Mortgage"), { price: "450000", down: "10", rate: "5.5", years: String(years), type: "Diminishing Musharakah" });
    await checkLongSchedule(months, /payment schedule$/, true);
  });
});
