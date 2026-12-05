import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { homeFinanceSchedule, totalRent } from "../../lib/homeFinance";
import { clickExports, runCalculator, saveToVault, screenMetric, screenTableRows, spec, type Inputs } from "../helpers/calculators";
import { pdfValueAfterLabel, renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { excelDisplay } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 143C: a Level deal's saved results are rounded to whole cents (180903.62, not
 * 180903.6199999999). Equal unit purchase and Murabaha deals are saved exactly as before, and the
 * page, the Vault card and the exports show the same text as before.
 */

const LEVEL = "Level monthly payment";
const BEFORE_KEYS = ["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"];
const ROW_KEYS = ["month", "payment", "principal", "profit", "balance"];

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const chooseLevel = () => act(() => {
  fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: LEVEL }));
});

/** Every number saved in the results, the schedule rows included. */
function savedNumbers(results: Record<string, unknown>): number[] {
  const rows = results.amortizationSchedule as Record<string, unknown>[];
  return [
    ...Object.values(results).filter((value): value is number => typeof value === "number"),
    ...rows.flatMap((row) => Object.values(row).filter((value): value is number => typeof value === "number")),
  ];
}
/** True when a number, as saved (JSON), has at most 2 decimals. */
const twoDecimalsAtMost = (value: number) => !/\.\d{3,}/.test(JSON.stringify(value));

const LEVEL_CASES = [
  // name, inputs, saved inputs, first payment, total rent, total paid
  ["defaults", {}, { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 }, 1403.02, 180903.62, 480903.62],
  ["15 years", { years: "15" }, { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 15 }, 1897.9, 101623.26, 401623.26],
  ["900,000 / 12.5% / 4.85% / 30 years", { price: "900000", down: "12.5", rate: "4.85", years: "30" },
    { propertyPrice: 900000, downPaymentPercent: 12.5, profitRatePercent: 4.85, tenureYears: 30 }, 4155.57, 708507.88, 1608507.88],
] as const;

describe("a saved Level deal: whole cents", () => {
  it.each(LEVEL_CASES)("Diminishing Musharakah, %s: exact saved results, no value with more than 2 decimals", async (_, extra, savedInputs, first, rent, paid) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", extra), { submit: true });
    chooseLevel();
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({ ...savedInputs, type: "Diminishing Musharakah", paymentMethod: "level" });
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "paymentMethod"]);
    expect(Object.keys(deal.results)).toEqual(BEFORE_KEYS);
    expect(deal.results.monthlyPayment).toBe(first);
    expect(deal.results.totalProfit).toBe(rent);
    expect(deal.results.totalProfitOrRent).toBe(rent);
    expect(deal.results.totalPaid).toBe(paid);
    expect(deal.results.yield).toBe(savedInputs.profitRatePercent);
    const rows = deal.results.amortizationSchedule as Record<string, unknown>[];
    expect(rows).toHaveLength(savedInputs.tenureYears * 12);
    expect(Object.keys(rows[0])).toEqual(ROW_KEYS);
    expect(rows.at(-1)!.balance).toBe(0);
    const numbers = savedNumbers(deal.results);
    expect(numbers.filter((value) => !twoDecimalsAtMost(value))).toEqual([]);
  });

  it("Ijara defaults: the same whole-cent results, inputs unchanged (rentOnRemaining and paymentMethod)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    chooseLevel();
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({
      propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Ijara", rentOnRemaining: true, paymentMethod: "level",
    });
    expect([deal.results.monthlyPayment, deal.results.totalProfit, deal.results.totalPaid, deal.results.totalProfitOrRent]).toEqual([1403.02, 180903.62, 480903.62, 180903.62]);
    expect(savedNumbers(deal.results).filter((value) => !twoDecimalsAtMost(value))).toEqual([]);
  });

  it("the schedule rows are the same as before (they were already whole cents)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    const rows = persisted(await saveToVault()).results.amortizationSchedule as Record<string, unknown>[];
    expect(rows[0]).toEqual({ month: 1, payment: 1403.02, principal: 403.02, profit: 1000, balance: 239596.98 });
    expect(rows.at(-1)).toEqual({ month: 300, payment: 1400.64, principal: 1394.83, profit: 5.81, balance: 0 });
  });
});

describe("Equal unit purchase and Murabaha are saved exactly as before (no rounding)", () => {
  const cases = [
    ["defaults", {}, 300000, 20, 5, 25],
    ["15 years", { years: "15" }, 300000, 20, 5, 15],
    ["900,000 / 12.5% / 4.85% / 30 years", { price: "900000", down: "12.5", rate: "4.85", years: "30" }, 900000, 12.5, 4.85, 30],
    ["100,000 / 0% / 0% / 1 year", { price: "100000", down: "0", rate: "0", years: "1" }, 100000, 0, 0, 1],
  ] as const;
  it.each(cases)("%s: every saved result equals the unrounded calculation", async (_, extra, price, down, rate, years) => {
    for (const type of ["Diminishing Musharakah", "Ijara", "Murabaha"] as const) {
      cleanup();
      await runCalculator(spec("Islamic Mortgage"), mortgage(type, extra), { submit: true });
      const deal = persisted(await saveToVault());
      expect(deal.inputs).toEqual({
        propertyPrice: price, downPaymentPercent: down, profitRatePercent: rate, tenureYears: years, type,
        ...(type === "Ijara" ? { rentOnRemaining: true } : {}),
      });
      const financed = price * (1 - down / 100);
      const rows = homeFinanceSchedule(financed, rate, years, type);
      const profit = totalRent(rows);
      const expected = {
        monthlyPayment: rows[0].payment,
        totalProfit: profit,
        totalPaid: price * down / 100 + financed + profit,
        amortizationSchedule: rows.map(({ month, payment, unit, rent, balance }) => ({ month, payment, principal: unit, profit: rent, balance })),
        totalProfitOrRent: profit,
        yield: rate,
      };
      expect(deal.results).toEqual(persisted({ results: expected } as never).results);
      expect(Object.keys(deal.results)).toEqual(BEFORE_KEYS);
    }
  });

  it("15 years, Equal: the unrounded totals are kept (90499.99999999956 is not rounded)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { years: "15" }), { submit: true });
    const deal = persisted(await saveToVault());
    expect(deal.results.totalProfit).toBe(totalRent(homeFinanceSchedule(240000, 5, 15, "Diminishing Musharakah")));
    expect(twoDecimalsAtMost(deal.results.totalProfit as number)).toBe(false);
  });
});

describe("the page, the Vault card and the exports", () => {
  it("the page shows the same Level numbers as before", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    expect(screenMetric("First monthly payment")).toBe("1,403.02");
    expect(screenMetric("Last monthly payment")).toBe("1,400.64");
    expect(screenMetric("Total rent")).toBe("180,903.62");
    expect(screenMetric("Total paid")).toBe("480,903.62");
    expect(document.body.textContent).toContain("420,903.62 in monthly payments + 60,000.00 down payment");
    expect(screenTableRows()[0]).toEqual(["1", "1,403.02", "403.02", "1,000.00", "239,596.98"]);
  });

  it("a new Level deal's Vault card shows 480903.62 and 180903.62", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    const deal = persisted(await saveToVault());
    renderVault([deal]);
    const card = dealCard(deal.title);
    const shown = Object.fromEntries([...card.getByText("totalPaid").closest("dl")!.querySelectorAll("div")].map((div) => [
      div.querySelector("dt")!.textContent, div.querySelector("dd")!.textContent,
    ]));
    expect(shown).toEqual({ monthlyPayment: "1403.02", totalProfit: "180903.62", totalPaid: "480903.62", totalProfitOrRent: "180903.62" });
  });

  it("an old Level deal saved before 143C is shown and exported as saved; its exports print the same text", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    const fresh = persisted(await saveToVault());
    const old = { ...fresh, results: { ...fresh.results, totalProfit: 180903.6199999999, totalPaid: 480903.6199999999, totalProfitOrRent: 180903.6199999999 } };
    renderVault([old]);
    expect(dealCard(old.title).getByText("480903.6199999999")).toBeTruthy();
    // Its saved values are not changed, and its exports print the same text as a new deal's.
    const printed = async (results: Record<string, unknown>) => {
      const report = calculatorReportFor("Islamic Mortgage", old.inputs, results)!;
      const out = await renderAll(report, report, "islamic-mortgage", report);
      const excel: string[] = [];
      out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
      return { report, pdf: pdfValueAfterLabel(out.pdf, "Total paid (incl. down payment)"), rent: pdfValueAfterLabel(out.pdf, "Total rent"),
        csv: out.csv.map(({ raw }) => raw).join("\n"), excel: excel.join("\n") };
    };
    const before = await printed(old.results);
    const now = await printed(fresh.results);
    expect(before.report.results.map(({ value }) => value)).toEqual([1403.02, 180903.6199999999, 480903.6199999999]);
    expect([before.pdf, before.rent]).toEqual(["480,903.62", "180,903.62"]);
    expect([now.pdf, now.rent]).toEqual(["480,903.62", "180,903.62"]);
    for (const out of [before, now]) {
      expect(out.csv).toContain("480903.62");
      expect(out.csv).not.toContain("6199");
      expect(out.excel).toContain("480,903.62");
    }
  });

  it("Level exports: the same text in the PDF, CSV and Excel; the Vault export equals the live export", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    chooseLevel();
    const live = await clickExports();
    expect(live.pdf.results.map(({ value }) => value)).toEqual([1403.02, 180903.62, 480903.62]);
    const out = await renderAll(live.pdf, live.csv.data, live.csv.calculator, live.xlsx.data);
    const excel: string[] = [];
    out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
    expect(out.pdf.pages.join(" ")).toContain("480,903.62");
    expect(out.csv.map(({ raw }) => raw).join("\n")).toContain("480903.62");
    expect(excel.join("\n")).toContain("480,903.62");
    const deal = persisted(await saveToVault());
    cleanup();
    renderVault([deal]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
  });
});
