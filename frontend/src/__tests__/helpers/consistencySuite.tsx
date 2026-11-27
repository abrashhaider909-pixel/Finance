import { describe, expect, it } from "vitest";
import { clickExports, runCalculator, screenMetric, screenTableRows, spec } from "./calculators";
import { checkResult, checkTable, pdfFormattedRows, renderAll } from "./check";
import { checkCsvFormat, checkXlsxFormat } from "./formatChecks";
import { checkLongSchedulePages } from "./longSchedule";

/**
 * For one calculator and 3 realistic inputs (small, normal, long term): the numbers
 * on screen equal the report data, the PDF text, the CSV values and the Excel cells
 * (display and stored value within 0.005). Real components and real builders only.
 * The same real outputs also get the CSV/ZIP/Excel format checks, and the long case
 * (where it is a 30/40-year monthly schedule) gets the multi-page PDF checks.
 * One file per calculator (the slowest split by case) so Vitest can run them in parallel.
 */
export function consistencySuite(name: string, sizes: ("small" | "normal" | "long")[] = ["small", "normal", "long"]) {
  const calc = spec(name);
  describe(`${name}: screen = report data = PDF = CSV = Excel`, () => {
    it.each(sizes)("%s inputs", async (size) => {
      await runCalculator(calc, calc.cases[size]);
      const screenValues = calc.metrics.map(([label]) => screenMetric(label));
      const screenRows = calc.screenTable ? screenTableRows() : null;

      const exported = await clickExports();
      // All three buttons hand the same report to their builders.
      expect(exported.csv.data).toEqual(exported.pdf);
      expect(exported.xlsx.data).toEqual(exported.pdf);

      const data = exported.pdf;
      const out = await renderAll(data, exported.csv.data, exported.csv.calculator, exported.xlsx.data);

      calc.metrics.forEach(([, reportLabel], i) => checkResult(out, data, screenValues[i], reportLabel));
      if (calc.screenTable && screenRows) {
        const table = data.tables![calc.screenTable.reportTable];
        const headers = [...document.querySelectorAll("table.cashflow-table thead th")].map((th) => th.textContent!.trim());
        expect(headers).toEqual(table.columns.map((c) => c.label));
        checkTable(out, data, calc.screenTable.reportTable, screenRows);
      }
      // Tables not shown on screen (e.g. the bond cash-flow schedule) still agree across formats.
      (data.tables ?? []).forEach((_, index) => {
        if (calc.screenTable?.reportTable !== index) checkTable(out, data, index, pdfFormattedRows(data, index));
      });

      checkCsvFormat(exported.csv.data, exported.csv.calculator);
      checkXlsxFormat(out.xlsx);
      if (size === "long" && calc.longSchedule) checkLongSchedulePages(out, data, calc.longSchedule);
    });
  });
}
