import { describe, expect, it } from "vitest";
import { chooseBondKind, clickExports, runCalculator, screenMetric, screenTableRows, spec } from "../helpers/calculators";
import { checkResult, checkTable, pdfFormattedRows, renderAll } from "../helpers/check";
import { consistencySuite } from "../helpers/consistencySuite";

consistencySuite("Bond & Sukuk");

describe("Bond & Sukuk: Ijara Sukuk paying monthly", () => {
  it("12-month cash-flow table on screen = report = PDF = CSV = Excel", async () => {
    const calc = spec("Bond & Sukuk");
    await runCalculator(calc, { face: "5000", coupon: "7.2", yield: "6.4", years: "3", freq: "12" }, { before: () => chooseBondKind("Ijara Sukuk") });
    const metrics: [string, string][] = [
      ["price", "Price"],
      ["PV of rentals", "PV of rentals"],
      ["Macaulay duration", "Macaulay duration"],
      ["DV01", "DV01"],
    ];
    const screenValues = metrics.map(([label]) => screenMetric(label));
    const screenRows = screenTableRows();
    const exported = await clickExports();
    const data = exported.pdf;
    expect(data.title).toBe("Bond & Sukuk Pricing Report: Ijara Sukuk");
    const out = await renderAll(data, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
    metrics.forEach(([, reportLabel], i) => checkResult(out, data, screenValues[i], reportLabel));
    const monthly = data.tables!.findIndex((t) => t.title === "12-month cash flows");
    expect(monthly).toBeGreaterThan(0);
    checkTable(out, data, monthly, screenRows);
    checkTable(out, data, 0, pdfFormattedRows(data, 0));
  });
});
