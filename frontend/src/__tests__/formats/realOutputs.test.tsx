import { describe, it } from "vitest";
import { CALCULATORS, clickExports, runCalculator } from "../helpers/calculators";
import { checkCsvFormat, checkXlsxFormat } from "../helpers/formatChecks";
import { readXlsx } from "../helpers/readers";

/** CSV/ZIP and Excel structure for the real export of every calculator (normal inputs). */
describe.each(CALCULATORS)("$name export file format", (calc) => {
  it("CSV ZIP and Excel are well formed", async () => {
    await runCalculator(calc, calc.cases.normal);
    const exported = await clickExports();
    checkCsvFormat(exported.csv.data, exported.csv.calculator);
    checkXlsxFormat(await readXlsx(exported.xlsx.data));
  });
});
