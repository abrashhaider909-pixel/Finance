/**
 * FD-1: the three new report builders (Faraid, Fitrana, Sadaqah Plan): registered in BUILDERS under
 * names that do not clash; full, empty and broken deals; the PDF reads cleanly. Older builders are
 * still registered (their fingerprints are checked by quantSlice.test.tsx, unchanged).
 */
import { describe, expect, it } from "vitest";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";
import { faraid } from "../../lib/faraid";
import type { ReportData } from "../../lib/pdfReport";
import { BAD_TEXT, readPdf } from "../helpers/readers";

const shown = (data: ReportData) => [...data.inputs, ...data.results].map((field) => [field.label, field.value]);

const FARAID_INPUTS = {
  deceased: "man", estate: 1250000, funeralCosts: 10000, debts: 40000, bequest: 0, bequestNotToHeir: false,
  husband: 0, wives: 1, sons: 2, daughters: 1, father: 0, mother: 0, fullBrothers: 0, fullSisters: 0, school: "hanafi", rulesVersion: 1,
};

function faraidResults() {
  const result = faraid({
    deceased: "man", estate: 1250000, funeralCosts: 10000, debts: 40000, bequest: 0, bequestNotToHeir: false,
    heirs: { husband: 0, wives: 1, sons: 2, daughters: 1, father: 0, mother: 0, fullBrothers: 0, fullSisters: 0 },
    answers: { grandparents: false, specialCase: false },
  });
  if (result.status !== "ok") throw new Error("expected ok");
  const { status: _status, ...rest } = result;
  void _status;
  return rest;
}

describe("registration", () => {
  it("Faraid, Fitrana and Sadaqah Plan have builders; the older types still do; Bond still has none", () => {
    for (const type of ["Faraid", "Fitrana", "Sadaqah Plan", "Zakat", "Takaful", "Musharaka", "Mudaraba", "Murabaha", "Ijara", "Islamic Mortgage",
      "Sukuk Rate Risk", "Floating Rent Risk", "Asset Value Simulation"]) {
      expect(hasCalculatorReport(type)).toBe(true);
    }
    expect(hasCalculatorReport("Bond")).toBe(false);
  });
});

describe("Faraid report", () => {
  it("a full deal: inputs, the summary and one row per heir group, with the advice as the footer", async () => {
    const report = calculatorReportFor("Faraid", FARAID_INPUTS, faraidResults())!;
    expect(report.title).toBe("Faraid (Islamic Inheritance) Report");
    expect(shown(report)).toContainEqual(["School", "Hanafi"]);
    expect(shown(report)).toContainEqual(["Net estate (after funeral costs and debts)", 1200000]);
    expect(report.tables![0].rows).toEqual([
      { heir: "Wife", count: 1, fractionEach: "1/8", percentEach: 12.5, amountEach: "150,000.00", amountGroup: 150000, note: "One eighth, because the person who died had children." },
      { heir: "Son", count: 2, fractionEach: "7/20", percentEach: 35, amountEach: "420,000.00", amountGroup: 840000, note: "What is left after the fixed shares; each son gets twice a daughter's share." },
      { heir: "Daughter", count: 1, fractionEach: "7/40", percentEach: 17.5, amountEach: "210,000.00", amountGroup: 210000, note: "What is left after the fixed shares; each daughter gets half a son's share." },
    ]);
    expect(report.disclaimer).toContain("This is not a religious ruling (fatwa)");
    const pdf = await readPdf(report);
    const all = pdf.pages.join("\n");
    expect(all).toContain("Wife");
    expect(all).not.toMatch(BAD_TEXT);
    expect(all).not.toMatch(/AAOIFI|\bstandard\b/i);
  });

  it("an empty or broken deal opens safely with '-'", async () => {
    for (const [inputs, results] of [[{}, {}], [{ deceased: "x", estate: "lots" }, { shares: "broken", netEstate: Number.NaN }], [{}, { shares: [null, { heir: "uncle" }] }]] as const) {
      const report = calculatorReportFor("Faraid", inputs as Record<string, unknown>, results as Record<string, unknown>)!;
      const pdf = await readPdf(report);
      expect(pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
    }
  });
});

describe("Fitrana and Sadaqah Plan reports", () => {
  it("Fitrana: the foods, the pay-by total and the kg note", async () => {
    const report = calculatorReportFor("Fitrana",
      { people: 3, currency: "PKR", payBy: "dates", wheatKg: 2, wheatPrice: 100, barleyKg: 4, barleyPrice: null, datesKg: 4, datesPrice: 1000, raisinsKg: 4, raisinsPrice: null },
      { payByPerPerson: 4000, payByTotal: 12000, wheatPerPerson: 200, wheatTotal: 600, barleyPerPerson: null, barleyTotal: null, datesPerPerson: 4000, datesTotal: 12000, raisinsPerPerson: null, raisinsTotal: null })!;
    expect(shown(report)).toContainEqual(["Pay by", "Dates"]);
    expect(shown(report)).toContainEqual(["Your Fitrana: total", 12000]);
    expect(shown(report)).toContainEqual(["Wheat or wheat flour: total", 600]);
    expect(report.disclaimer).toContain("not a ruling");
    const pdf = await readPdf(report);
    expect(pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
  });

  it("Sadaqah Plan: a month summary only", async () => {
    const report = calculatorReportFor("Sadaqah Plan", { month: "2026-12", currency: "PKR", monthlyTarget: 5000 }, { given: 3000, giftCount: 2, remaining: 2000, percentOfTarget: 60 })!;
    expect(shown(report)).toEqual([
      ["Month", "2026-12"], ["Currency", "PKR"], ["Monthly target", 5000],
      ["Given this month", 3000], ["Gifts this month", 2], ["Left to reach your target", 2000], ["Share of your target", 60],
    ]);
    expect(report.tables).toBeUndefined();
  });

  it("empty deals open safely", async () => {
    for (const type of ["Fitrana", "Sadaqah Plan"]) {
      const pdf = await readPdf(calculatorReportFor(type, {}, {})!);
      expect(pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
    }
  });
});
