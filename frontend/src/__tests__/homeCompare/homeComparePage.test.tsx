/**
 * GROUP-3 Stage 1: the page (Pro from setup.ts, so results are live), saving, exports and the report.
 * The rates card is shown read-only (no Use this rate buttons). The shipped rates are not pinned.
 */
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { HomeCompareCalculator } from "../../calculators/HomeCompareCalculator";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";
import { HOME_COMPARE_TEXT as T } from "../../lib/homeCompare";
import { homeCompareReport } from "../../lib/homeCompareReport";
import { PK_RATES_TEXT } from "../../lib/pkRates";
import { clickExports, saveToVault } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT, readPdf } from "../helpers/readers";
import { persisted } from "../helpers/vault";

const text = () => document.body.textContent ?? "";
const field = (label: string) => page().getByLabelText(label) as HTMLInputElement;
const change = (label: string, value: string) => act(() => {
  fireEvent.change(field(label), { target: { value } });
});
const rows = () => [...document.querySelectorAll(".home-compare-table tbody tr")].map((tr) => [...tr.querySelectorAll("th, td")].map((cell) => cell.textContent));

function show() {
  return render(<MemoryRouter><HomeCompareCalculator /></MemoryRouter>);
}

describe("the page", () => {
  it("defaults: 300,000, 20%, 25 years, Diminishing Musharakah, Equal, 5% and 5%; the notes; the rates card read-only", () => {
    show();
    expect(field(T.fields.propertyPrice).value).toBe("300000");
    expect(field(T.fields.islamicType).value).toBe("Diminishing Musharakah");
    expect(field(T.fields.paymentMethod).value).toBe("equal");
    for (const words of [T.mainNote, T.sameRateNote, T.ratesNote, T.advice]) expect(text()).toContain(words);
    expect(page().getByRole("region", { name: PK_RATES_TEXT.heading })).toBeTruthy();
    expect(page().queryAllByRole("button", { name: PK_RATES_TEXT.use })).toHaveLength(0);
    expect(text()).not.toMatch(BAD_TEXT);
    expect(text()).not.toMatch(/AAOIFI|\bstandard\b/i);
    expect(text()).not.toMatch(/\b(best|cheaper|cheapest|lowest|recommended)\b/i);
  });

  it("the table with the documented numbers and the neutral difference line", () => {
    show();
    expect(rows()).toEqual([
      [T.rows.financed, "240,000.00", "240,000.00"],
      [T.rows.firstPayment, "1,800.00", "1,403.02"],
      [T.rows.highestPayment, "1,800.00", "1,403.02"],
      [T.rows.lastPayment, "803.33", "1,400.64"],
      [T.rows.totalCost, "150,500.00", "180,903.62"],
      [T.rows.totalPaid, "450,500.00", "480,903.62"],
    ]);
    expect(text()).toContain("Difference in total paid: 30,403.62");
    expect([...document.querySelectorAll(".home-compare-table thead th")].map((th) => th.textContent)).toEqual(["Item", "Islamic option (Diminishing Musharakah)", "Conventional loan"]);
  });

  it("Level at the same rate: the same payments on both sides, difference 0.00", () => {
    show();
    change(T.fields.paymentMethod, "level");
    expect(rows()[1]).toEqual([T.rows.firstPayment, "1,403.02", "1,403.02"]);
    expect(text()).toContain("Difference in total paid: 0.00");
  });

  it("Murabaha: its own note, no payment method field, 600,000.00 paid", () => {
    show();
    change(T.fields.islamicType, "Murabaha");
    expect(page().queryByLabelText(T.fields.paymentMethod)).toBeNull();
    expect(text()).toContain(T.murabahaNote);
    expect(rows()[5]).toEqual([T.rows.totalPaid, "600,000.00", "480,903.62"]);
    expect(text()).toContain("Difference in total paid: 119,096.38");
  });

  it("broken input: the messages, no table", () => {
    show();
    change(T.fields.downPaymentPercent, "100");
    expect(page().getByRole("alert").textContent).toBe(T.errors.down);
    expect(document.querySelector(".home-compare-table")).toBeNull();
  });

  it("Save to Vault saves the inputs and a summary; the exports are the report of what was saved", async () => {
    show();
    const deal = persisted(await saveToVault());
    expect(deal.calculator_type).toBe("Home Finance Comparison");
    expect(deal.inputs).toEqual({
      propertyPrice: 300000, downPaymentPercent: 20, tenureYears: 25, islamicType: "Diminishing Musharakah",
      paymentMethod: "equal", islamicRatePercent: 5, conventionalRatePercent: 5,
    });
    expect(deal.results).toEqual({
      financed: 240000,
      islamicFirstPayment: 1800, conventionalFirstPayment: 1403.02,
      islamicHighestPayment: 1800, conventionalHighestPayment: 1403.02,
      islamicLastPayment: 803.33, conventionalLastPayment: 1400.64,
      islamicTotalCost: 150500, conventionalTotalCost: 180903.62,
      islamicTotalPaid: 450500, conventionalTotalPaid: 480903.62,
      differenceInTotalPaid: 30403.62,
    });
    const out = await clickExports();
    expect({ ...out.pdf, fileName: undefined }).toEqual({ ...homeCompareReport(deal.inputs, deal.results), fileName: undefined });
    expect(out.csv.calculator).toBe("home-finance-comparison");
  });
});

describe("the report", () => {
  it("is registered; the side-by-side table reads cleanly", async () => {
    expect(hasCalculatorReport("Home Finance Comparison")).toBe(true);
    const report = calculatorReportFor("Home Finance Comparison",
      { propertyPrice: 300000, downPaymentPercent: 20, tenureYears: 25, islamicType: "Murabaha", paymentMethod: "equal", islamicRatePercent: 5, conventionalRatePercent: 5 },
      { financed: 240000, islamicTotalPaid: 600000, conventionalTotalPaid: 480903.62, differenceInTotalPaid: -119096.38 })!;
    expect(report.results).toEqual([{ label: "Difference in total paid", value: 119096.38, format: "money" }]);
    expect(report.tables![0].rows[0]).toEqual({ row: T.rows.financed, islamic: 240000, conventional: 240000 });
    expect(report.tables![0].note).toContain(T.murabahaNote);
    expect(report.inputs.find((input) => input.label === T.fields.paymentMethod)?.value).toBeNull();
    const pdf = await readPdf(report);
    expect(pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
  });

  it("empty or broken deals open safely", async () => {
    for (const [inputs, results] of [[{}, {}], [{ islamicType: 5 }, { financed: "x", differenceInTotalPaid: Number.NaN }]] as const) {
      const pdf = await readPdf(calculatorReportFor("Home Finance Comparison", inputs as Record<string, unknown>, results as Record<string, unknown>)!);
      expect(pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
    }
  });
});
