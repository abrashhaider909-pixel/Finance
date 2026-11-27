import { describe, expect, it } from "vitest";
import { clickExports, runCalculator, screenMetric, screenTableRows, spec } from "./calculators";
import { checkResult, checkTable, pdfFormattedRows, renderAll } from "./check";

/**
 * For one calculator and 3 realistic inputs (small, normal, long term): the numbers
 * on screen equal the report data, the PDF text, the CSV values and the Excel cells
 * (display and stored value within 0.005). Real components and real builders only.
 * One file per calculator so Vitest can run them in parallel.
 */
export function consistencySuite(name: string) {
  const calc = spec(name);
  describe(`${name}: screen = report data = PDF = CSV = Excel`, () => {
    it.each(["small", "normal", "long"] as const)("%s inputs", async (size) => {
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
    });
  });
}
