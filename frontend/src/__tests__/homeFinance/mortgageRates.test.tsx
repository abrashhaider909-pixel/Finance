import { cleanup, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ownershipRows } from "../../components/MortgageOwnership";
import {
  homeFinanceSchedule,
  monthlyIrr,
  ownershipPath,
  rateSummary,
  type HomeFinanceType,
} from "../../lib/homeFinance";
import { clickExports, runCalculator, saveToVault, screenMetric, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { persisted } from "../helpers/vault";

/**
 * Phase 142A: two annual rates and, for Diminishing Musharakah, the customer's ownership.
 * Screen only. Every expected value was checked outside the app two ways (bisection in
 * JavaScript and Newton's method in Python, with exact fractions for the schedules).
 */

const ANNUAL = "Annual rate (monthly compounding)";
const TRUE_RATE = "True effective annual rate";
const NOTE = "A flat rate and a rate on the falling balance are not the same. Compare using the true effective annual rate.";
const pct = (value: number | undefined) => (value === undefined ? "-" : `${(Math.abs(value) < 0.00005 ? 0 : value * 100).toFixed(2)}%`);

function rates(price: number, downPercent: number, rate: number, years: number, type: HomeFinanceType) {
  const financed = price * (1 - downPercent / 100);
  const summary = rateSummary(financed, homeFinanceSchedule(financed, rate, years, type).map((row) => row.payment));
  return [pct(summary?.annualMonthly), pct(summary?.trueEffective)];
}

describe("the rates (monthly IRR x 12, and the true effective annual rate)", () => {
  it.each([
    // price, down %, rate %, years, Murabaha x12 / true, Ijara and DM x12 / true
    ["defaults", 300000, 20, 5, 25, "7.67%", "7.94%", "5.00%", "5.12%"],
    ["15 years", 300000, 20, 5, 15, "8.29%", "8.61%", "5.00%", "5.12%"],
    ["0% rate", 300000, 20, 0, 25, "0.00%", "0.00%", "0.00%", "0.00%"],
    ["100% down", 300000, 100, 5, 25, "-", "-", "-", "-"],
    ["900,000 / 12.5% / 4.85% / 30 y", 900000, 12.5, 4.85, 30, "7.25%", "7.49%", "4.85%", "4.96%"],
    ["50,000 / 10% / 3% / 1 y", 50000, 10, 3, 1, "5.49%", "5.63%", "3.00%", "3.04%"],
    ["1,000,000,000,000 / 0% / 50% / 1 y", 1e12, 0, 50, 1, "82.38%", "121.84%", "50.00%", "63.21%"],
    ["1,250,000 / 15% / 6.75% / 40 y", 1250000, 15, 6.75, 40, "8.99%", "9.37%", "6.75%", "6.96%"],
  ] as const)("%s", (_, price, down, rate, years, mX12, mTrue, dX12, dTrue) => {
    expect(rates(price, down, rate, years, "Murabaha")).toEqual([mX12, mTrue]);
    expect(rates(price, down, rate, years, "Ijara")).toEqual([dX12, dTrue]);
    expect(rates(price, down, rate, years, "Diminishing Musharakah")).toEqual([dX12, dTrue]);
  });

  it("a 0% rate gives exactly 0, never -0.00%", () => {
    const financed = 240000;
    expect(monthlyIrr(financed, homeFinanceSchedule(financed, 0, 25, "Diminishing Musharakah").map((row) => row.payment))).toBe(0);
    expect(monthlyIrr(100000, homeFinanceSchedule(100000, 0, 1, "Murabaha").map((row) => row.payment))).toBe(0);
  });

  it("no answer gives null: nothing financed, no payments, too little paid back, a bad number, or a rate past the cap", () => {
    expect(monthlyIrr(0, [1, 2])).toBeNull();
    expect(monthlyIrr(-5, [1, 2])).toBeNull();
    expect(monthlyIrr(Number.NaN, [1, 2])).toBeNull();
    expect(monthlyIrr(100, [])).toBeNull();
    expect(monthlyIrr(100, [10, 10])).toBeNull();
    expect(monthlyIrr(100, [60, Number.NaN])).toBeNull();
    expect(monthlyIrr(100, [100 * 3e6])).toBeNull();
    expect(rateSummary(0, [])).toBeNull();
  });

  it("a simple case: 100 now for 110 in one month is 10% a month", () => {
    expect(monthlyIrr(100, [110])).toBeCloseTo(0.1, 12);
  });
});

describe("ownership (Diminishing Musharakah)", () => {
  const path = (price: number, downPercent: number, rate: number, years: number) => {
    const financed = price * (1 - downPercent / 100);
    const rows = homeFinanceSchedule(financed, rate, years, "Diminishing Musharakah");
    return ownershipPath(price, price * downPercent / 100, rows.map((row) => row.unit));
  };
  const show = (point: { amount: number; percent: number }) =>
    [point.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), `${point.percent.toFixed(2)}%`];

  it("defaults: start 60,000.00 = 20.00%, month 1 60,800.00 = 20.27%, month 150 180,000.00 = 60.00%, end 300,000.00 = 100.00%", () => {
    const points = path(300000, 20, 5, 25);
    expect(points).toHaveLength(301);
    expect(show(points[0])).toEqual(["60,000.00", "20.00%"]);
    expect(show(points[1])).toEqual(["60,800.00", "20.27%"]);
    expect(show(points[150])).toEqual(["180,000.00", "60.00%"]);
    expect(show(points[300])).toEqual(["300,000.00", "100.00%"]);
    expect(ownershipRows(points).map((row) => [row.label, ...show(row)])).toEqual([
      ["Start (down payment)", "60,000.00", "20.00%"],
      ["Month 1", "60,800.00", "20.27%"],
      ["Year 1 (month 12)", "69,600.00", "23.20%"],
      ["Year 5 (month 60)", "108,000.00", "36.00%"],
      ["Half-term (month 150)", "180,000.00", "60.00%"],
      ["End (month 300)", "300,000.00", "100.00%"],
    ]);
  });

  it("15 years: half-term is month 90 (180,000.00 = 60.00%) and the end is month 180", () => {
    expect(ownershipRows(path(300000, 20, 5, 15)).map((row) => [row.label, ...show(row)])).toEqual([
      ["Start (down payment)", "60,000.00", "20.00%"],
      ["Month 1", "61,333.33", "20.44%"],
      ["Year 1 (month 12)", "76,000.00", "25.33%"],
      ["Year 5 (month 60)", "140,000.00", "46.67%"],
      ["Half-term (month 90)", "180,000.00", "60.00%"],
      ["End (month 180)", "300,000.00", "100.00%"],
    ]);
  });

  it("a 1-year term: no year 5, and month 12 is the end", () => {
    expect(ownershipRows(path(50000, 10, 3, 1)).map((row) => [row.label, ...show(row)])).toEqual([
      ["Start (down payment)", "5,000.00", "10.00%"],
      ["Month 1", "8,750.00", "17.50%"],
      ["Half-term (month 6)", "27,500.00", "55.00%"],
      ["End (month 12)", "50,000.00", "100.00%"],
    ]);
  });

  it("100% down: 100.00% from the start; the 0% rate gives the same ownership as 5%", () => {
    expect(path(300000, 100, 5, 25).every((point) => point.percent === 100)).toBe(true);
    expect(path(300000, 20, 0, 25)).toEqual(path(300000, 20, 5, 25));
  });

  it("the 900,000 case and the 1,000,000,000,000 case", () => {
    const big = path(900000, 12.5, 4.85, 30);
    expect([show(big[0]), show(big[1]), show(big[180]), show(big[360])]).toEqual([
      ["112,500.00", "12.50%"], ["114,687.50", "12.74%"], ["506,250.00", "56.25%"], ["900,000.00", "100.00%"],
    ]);
    const huge = path(1e12, 0, 50, 1);
    expect([show(huge[0]), show(huge[1]), show(huge[12])]).toEqual([
      ["0.00", "0.00%"], ["83,333,333,333.33", "8.33%"], ["1,000,000,000,000.00", "100.00%"],
    ]);
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const ownershipSection = () => page().queryByRole("region", { name: "Your ownership" });
const text = () => document.body.textContent ?? "";

describe("the Islamic Mortgage page", () => {
  it.each([
    ["Murabaha", "7.67%", "7.94%"],
    ["Ijara", "5.00%", "5.12%"],
    ["Diminishing Musharakah", "5.00%", "5.12%"],
  ])("%s defaults: the two rate cards (%s, %s) and the note", async (type, annual, trueRate) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(screenMetric(ANNUAL)).toBe(annual);
    expect(screenMetric(TRUE_RATE)).toBe(trueRate);
    expect(text()).toContain(NOTE);
    // The existing cards are unchanged.
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Total paid")).toBe(type === "Murabaha" ? "600,000.00" : "450,500.00");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("the ownership section is shown for Diminishing Musharakah only, under its schedule", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    const section = ownershipSection()!;
    expect(section).not.toBeNull();
    const rows = [...section.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows).toEqual([
      ["Start (down payment)", "60,000.00", "20.00%"],
      ["Month 1", "60,800.00", "20.27%"],
      ["Year 1 (month 12)", "69,600.00", "23.20%"],
      ["Year 5 (month 60)", "108,000.00", "36.00%"],
      ["Half-term (month 150)", "180,000.00", "60.00%"],
      ["End (month 300)", "300,000.00", "100.00%"],
    ]);
    // A line chart that starts at the bottom left (20% = y 156.4) and ends at the top right (100% = y 22).
    const line = section.querySelector("path.mortgage-ownership-line")!.getAttribute("d")!;
    expect(line.startsWith("M 0,156.4 L ")).toBe(true);
    expect(line.endsWith(" L 720,22")).toBe(true);
    expect(within(section).getByRole("img").getAttribute("aria-label")).toContain("from 20.00% at the start to 100.00% at month 300");
    // It comes after the schedule, and it is not one of the schedule tables.
    const schedule = document.querySelector(".mortgage-schedule-section")!;
    expect(schedule.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.querySelector("table.cashflow-table")).toBeNull();
    expect(document.querySelectorAll("table.cashflow-table")).toHaveLength(1);

    for (const type of ["Murabaha", "Ijara"]) {
      cleanup();
      await runCalculator(spec("Islamic Mortgage"), mortgage(type));
      expect(ownershipSection()).toBeNull();
    }
  });

  it("15 years, Murabaha: 8.29% and 8.61%", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha", { years: "15" }));
    expect(screenMetric(ANNUAL)).toBe("8.29%");
    expect(screenMetric(TRUE_RATE)).toBe("8.61%");
  });

  it("0% rate: 0.00% for every type", async () => {
    for (const type of ["Murabaha", "Ijara", "Diminishing Musharakah"]) {
      cleanup();
      await runCalculator(spec("Islamic Mortgage"), mortgage(type, { rate: "0" }));
      expect(screenMetric(ANNUAL)).toBe("0.00%");
      expect(screenMetric(TRUE_RATE)).toBe("0.00%");
    }
  });

  it("100% down payment: the rates show '-', and ownership is 100.00% from the start", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { down: "100" }));
    expect(screenMetric(ANNUAL)).toBe("-");
    expect(screenMetric(TRUE_RATE)).toBe("-");
    const shares = [...ownershipSection()!.querySelectorAll("tbody tr td:last-child")].map((td) => td.textContent);
    expect(new Set(shares)).toEqual(new Set(["100.00%"]));
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("1,000,000,000,000 at 50% for 1 year, Ijara: 50.00% and 63.21%", async () => {
    await runCalculator(spec("Islamic Mortgage"), { price: "1000000000000", down: "0", rate: "50", years: "1", type: "Ijara" });
    expect(screenMetric(ANNUAL)).toBe("50.00%");
    expect(screenMetric(TRUE_RATE)).toBe("63.21%");
  });

  it.each([
    ["no price", { price: "" }],
    ["a tenure of 0", { years: "0" }],
    ["a down payment above 100%", { down: "120" }],
  ])("invalid inputs (%s): nothing new is shown", async (_, extra) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", extra));
    expect(text()).not.toContain(ANNUAL);
    expect(text()).not.toContain(TRUE_RATE);
    expect(text()).not.toContain(NOTE);
    expect(ownershipSection()).toBeNull();
    expect(text()).not.toMatch(BAD_TEXT);
  });
});

describe("screen only: exports and saved deals are as before", () => {
  const SCREEN_ONLY = [ANNUAL, TRUE_RATE, NOTE, "Your ownership", "Start (down payment)", "Half-term"];

  it.each(["Murabaha", "Ijara", "Diminishing Musharakah"])("%s: PDF, CSV and Excel carry none of the new items", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    const exported = await clickExports();
    const out = await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
    const excel: string[] = [];
    out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
    const places = [JSON.stringify(exported.pdf), out.pdf.pages.join(" "), out.csv.map(({ raw }) => raw).join("\n"), excel.join("\n")];
    for (const words of SCREEN_ONLY) for (const place of places) expect(place).not.toContain(words);
    expect(exported.pdf.results.map(({ label }) => label)).toEqual([
      "First monthly payment", type === "Murabaha" ? "Total profit" : "Total rent", "Total paid (incl. down payment)",
    ]);
  });

  it("a saved deal has the same inputs and result keys as before", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type"]);
    expect(Object.keys(deal.results)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"]);
    expect(Object.keys((deal.results.amortizationSchedule as Record<string, unknown>[])[0])).toEqual([
      "month", "payment", "principal", "profit", "balance",
    ]);
    expect(JSON.stringify(deal)).not.toMatch(/ownership|annualMonthly|trueEffective/i);
  });
});
