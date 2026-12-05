import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { calculatorReportFor } from "../../lib/calculatorReports";
import {
  compareAll,
  compareAllFor,
  homeFinanceLevelSchedule,
  homeFinanceSchedule,
  homeFinanceScheduleFor,
  levelMonthlyPayment,
  ownershipAtMonths,
  ownershipPath,
  rateSummary,
  totalRent,
} from "../../lib/homeFinance";
import { clickExports, runCalculator, saveToVault, screenMetric, screenTableRows, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { clickVaultExports, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 143B: the Level monthly payment for Ijara and Diminishing Musharakah on the Islamic
 * Mortgage page. Every expected value was checked outside the app two ways (exact fractions in
 * Python and floating point in JavaScript) with the cent rule: the payment rounded to the cent,
 * the rent each month rounded to the cent, the unit purchase = payment - rent, and the whole
 * remaining share bought in the last month.
 */

const LEVEL = "Level monthly payment";
const EQUAL = "Equal unit purchase";
const LEVEL_NOTE =
  "Level monthly payment: you pay the same amount every month (the last payment takes the rounding). Early payments are mostly rent, so you buy the bank's share more slowly and pay more rent in total than with Equal unit purchase at the same rate.";
const COMPARE_NOTE = "Ijara and Diminishing Musharakah use the Level monthly payment here. Murabaha is unchanged.";
const OWNERSHIP_CARD = "Ownership after 5 / 10 / 15 years";
const ENDED = "100.00% (term ended)";

const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Whole cents; "+ 0" turns -0 (a float running total a hair below 0) into 0. */
const cents = (value: number) => Math.round(value * 100) + 0;
const text = () => document.body.textContent ?? "";

// ---------------- The maths ----------------

describe("the Level schedule (cent rule)", () => {
  it.each([
    // name, price, down %, rate %, years, first, last, total rent, total paid
    ["defaults", 300000, 20, 5, 25, "1,403.02", "1,400.64", "180,903.62", "480,903.62"],
    ["15 years", 300000, 20, 5, 15, "1,897.90", "1,899.16", "101,623.26", "401,623.26"],
    ["0% rate", 300000, 20, 0, 25, "800.00", "800.00", "0.00", "300,000.00"],
    ["100% down", 300000, 100, 5, 25, "0.00", "0.00", "0.00", "300,000.00"],
    ["900,000 / 12.5% / 4.85% / 30 years", 900000, 12.5, 4.85, 30, "4,155.57", "4,158.25", "708,507.88", "1,608,507.88"],
    ["1 year, 50,000 / 10% / 3%", 50000, 10, 3, 1, "3,811.22", "3,811.15", "734.57", "50,734.57"],
    ["1 year, 1,000,000,000,000 / 0% / 50%", 1e12, 0, 50, 1, "107,585,118,538.98", "107,585,118,538.99", "291,021,422,467.77", "1,291,021,422,467.77"],
    ["1 year, 100,000 / 0% / 0%", 100000, 0, 0, 1, "8,333.33", "8,333.37", "0.00", "100,000.00"],
  ])("%s", (_, price, downPercent, rate, years, first, last, rent, paid) => {
    const downAmount = price * downPercent / 100;
    const financed = price * (1 - downPercent / 100);
    const rows = homeFinanceLevelSchedule(financed, rate, years);
    expect(rows).toHaveLength(years * 12);
    expect(money(rows[0].payment)).toBe(first);
    expect(money(rows.at(-1)!.payment)).toBe(last);
    expect(money(totalRent(rows))).toBe(rent);
    expect(money(downAmount + financed + totalRent(rows))).toBe(paid);
    // The final balance is exactly 0.
    expect(rows.at(-1)!.balance).toBe(0);
    // Every payment but the last is the same.
    for (const row of rows.slice(0, -1)) expect(row.payment).toBe(rows[0].payment);
    // The rows add up: payments = total paid - down payment; units = the financed amount;
    // each payment = unit + rent; each balance = the last balance - unit.
    const paymentsTotal = rows.reduce((sum, row) => sum + row.payment, 0);
    expect(cents(paymentsTotal)).toBe(cents(downAmount + financed + totalRent(rows) - downAmount));
    expect(cents(rows.reduce((sum, row) => sum + row.unit, 0))).toBe(cents(financed));
    let balance = financed;
    for (const row of rows) {
      expect(cents(row.payment)).toBe(cents(row.unit) + cents(row.rent));
      balance -= row.unit;
      expect(cents(row.balance)).toBe(cents(balance));
      expect(row.unit).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.payment) && Number.isFinite(row.balance)).toBe(true);
    }
  });

  it("the defaults' first and last rows", () => {
    const rows = homeFinanceLevelSchedule(240000, 5, 25);
    expect(rows[0]).toEqual({ month: 1, payment: 1403.02, unit: 403.02, rent: 1000, balance: 239596.98 });
    expect(rows[299]).toEqual({ month: 300, payment: 1400.64, unit: 1394.83, rent: 5.81, balance: 0 });
  });

  it("levelMonthlyPayment is the exact annuity payment (financed / months at 0%; 0 when nothing is financed)", () => {
    expect(levelMonthlyPayment(240000, 5, 25)).toBeCloseTo(1403.01609962, 7);
    expect(levelMonthlyPayment(240000, 0, 25)).toBe(800);
    expect(levelMonthlyPayment(100000, 0, 1)).toBeCloseTo(8333.3333333, 6);
    expect(levelMonthlyPayment(0, 5, 25)).toBe(0);
    expect(levelMonthlyPayment(Number.NaN, 5, 25)).toBe(0);
  });

  it("homeFinanceScheduleFor: Equal (and Murabaha) is exactly the existing schedule; Level only for Ijara and DM", () => {
    for (const type of ["Murabaha", "Ijara", "Diminishing Musharakah"] as const) {
      expect(homeFinanceScheduleFor(240000, 5, 25, type, "equal")).toEqual(homeFinanceSchedule(240000, 5, 25, type));
    }
    expect(homeFinanceScheduleFor(240000, 5, 25, "Murabaha", "level")).toEqual(homeFinanceSchedule(240000, 5, 25, "Murabaha"));
    expect(homeFinanceScheduleFor(240000, 5, 25, "Ijara", "level")).toEqual(homeFinanceLevelSchedule(240000, 5, 25));
    expect(homeFinanceScheduleFor(240000, 5, 25, "Diminishing Musharakah", "level")).toEqual(homeFinanceLevelSchedule(240000, 5, 25));
  });

  it("the rates do not change with Level (to two decimals)", () => {
    const show = (financed: number, rate: number, years: number) => {
      const summary = rateSummary(financed, homeFinanceLevelSchedule(financed, rate, years).map((row) => row.payment))!;
      return [(summary.annualMonthly * 100).toFixed(2), (summary.trueEffective * 100).toFixed(2)];
    };
    expect(show(240000, 5, 25)).toEqual(["5.00", "5.12"]);
    expect(show(240000, 5, 15)).toEqual(["5.00", "5.12"]);
    expect(show(787500, 4.85, 30)).toEqual(["4.85", "4.96"]);
    expect(show(1e12, 50, 1)).toEqual(["50.00", "63.21"]);
    expect(rateSummary(0, homeFinanceLevelSchedule(0, 5, 25).map((row) => row.payment))).toBeNull();
  });

  it("ownership with Level: the path and the 5 / 10 / 15 year values", () => {
    const path = (price: number, downPercent: number, rate: number, years: number) =>
      ownershipPath(price, price * downPercent / 100, homeFinanceLevelSchedule(price * (1 - downPercent / 100), rate, years).map((row) => row.unit));
    const defaults = path(300000, 20, 5, 25);
    expect([0, 1, 12, 60, 150, 300].map((month) => [money(defaults[month].amount), defaults[month].percent.toFixed(2)])).toEqual([
      ["60,000.00", "20.00"], ["60,403.02", "20.13"], ["64,948.63", "21.65"], ["87,407.84", "29.14"], ["143,746.45", "47.92"], ["300,000.00", "100.00"],
    ]);
    const card = (points: ReturnType<typeof path>) =>
      ownershipAtMonths(points, [60, 120, 180]).map(({ percent, termEnded }) => `${percent.toFixed(2)}${termEnded ? " ended" : ""}`);
    expect(card(defaults)).toEqual(["29.14", "40.86", "55.91"]);
    expect(card(path(300000, 20, 5, 15))).toEqual(["40.35", "66.48", "100.00"]);
    expect(card(path(900000, 12.5, 4.85, 30))).toEqual(["19.82", "29.15", "41.03"]);
    expect(card(path(300000, 20, 0, 25))).toEqual(["36.00", "52.00", "68.00"]);
    expect(card(path(50000, 10, 3, 1))).toEqual(["100.00 ended", "100.00 ended", "100.00 ended"]);
  });

  it("compareAllFor: Equal is exactly compareAll; Level changes Ijara and DM only; unusable inputs give []", () => {
    expect(compareAllFor(300000, 20, 5, 25, "equal")).toEqual(compareAll(300000, 20, 5, 25));
    const level = compareAllFor(300000, 20, 5, 25, "level");
    expect(level.map(({ type, first, last, totalRent: rent, totalPaid, lowest }) => [type, money(first), money(last), money(rent), money(totalPaid), lowest])).toEqual([
      ["Murabaha", "1,800.00", "1,800.00", "300,000.00", "600,000.00", false],
      ["Ijara", "1,403.02", "1,400.64", "180,903.62", "480,903.62", true],
      ["Diminishing Musharakah", "1,403.02", "1,400.64", "180,903.62", "480,903.62", true],
    ]);
    expect(level[0]).toEqual(compareAll(300000, 20, 5, 25)[0]);
    expect(compareAllFor(300000, 20, 5, 0, "level")).toEqual([]);
    expect(compareAllFor(300000, 120, 5, 25, "level")).toEqual([]);
    expect(compareAllFor(300000, 100, 5, 25, "level").map(({ lowest }) => lowest)).toEqual([true, true, true]);
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const methodGroup = () => page().queryByRole("group", { name: "Payment method" });
const methodButton = (name: string) => within(methodGroup()!).getByRole("button", { name });
const pressed = () => [...methodGroup()!.querySelectorAll("button")].map((button) => [button.textContent, button.getAttribute("aria-pressed")]);
const chooseLevel = () => act(() => {
  fireEvent.click(methodButton(LEVEL));
});
const chooseType = (type: string) => act(() => {
  fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.type), { target: { value: type } });
});
const ownershipRows = () =>
  [...page().getByRole("region", { name: "Your ownership" }).querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

describe("the payment method toggle", () => {
  it.each(["Diminishing Musharakah", "Ijara"])("%s: two buttons, Equal unit purchase pressed by default; the page is as before", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(pressed()).toEqual([[EQUAL, "true"], [LEVEL, "false"]]);
    expect(methodButton(EQUAL).getAttribute("type")).toBe("button");
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Last monthly payment")).toBe("803.33");
    expect(screenMetric("Total paid")).toBe("450,500.00");
    expect(text()).not.toContain(LEVEL_NOTE);
  });

  it("Murabaha: no toggle", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    expect(methodGroup()).toBeNull();
    expect(text()).not.toContain(LEVEL);
  });

  it("Level is ignored for Murabaha and comes back on Ijara or DM", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    expect(screenMetric("First monthly payment")).toBe("1,403.02");
    chooseType("Murabaha");
    expect(methodGroup()).toBeNull();
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Last monthly payment")).toBe("1,800.00");
    expect(screenMetric("Total profit")).toBe("300,000.00");
    expect(text()).not.toContain(LEVEL_NOTE);
    chooseType("Ijara");
    expect(pressed()).toEqual([[EQUAL, "false"], [LEVEL, "true"]]);
    expect(screenMetric("First monthly payment")).toBe("1,403.02");
    act(() => {
      fireEvent.click(methodButton(EQUAL));
    });
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
  });
});

describe("Level on the page", () => {
  it("Diminishing Musharakah defaults: cards, schedule, rates, ownership and the note", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    expect(pressed()).toEqual([[EQUAL, "false"], [LEVEL, "true"]]);
    expect(screenMetric("First monthly payment")).toBe("1,403.02");
    expect(screenMetric("Last monthly payment")).toBe("1,400.64");
    expect(screenMetric("Total rent")).toBe("180,903.62");
    expect(screenMetric("Total paid")).toBe("480,903.62");
    expect(text()).toContain("420,903.62 in monthly payments + 60,000.00 down payment");
    expect(screenMetric("Financed amount")).toBe("240,000.00");
    expect(screenMetric("Annual rate (monthly compounding)")).toBe("5.00%");
    expect(screenMetric("True effective annual rate")).toBe("5.12%");
    expect(screenMetric(OWNERSHIP_CARD)).toBe("29.14% / 40.86% / 55.91%");
    // The schedule: the same columns, 300 rows, the rounding in the last row, balance 0.00.
    expect([...document.querySelectorAll("table.cashflow-table thead th")].map((th) => th.textContent)).toEqual([
      "Month", "Payment", "Unit purchase", "Rent on bank's share", "Balance",
    ]);
    const rows = screenTableRows();
    expect(rows).toHaveLength(300);
    expect(rows[0]).toEqual(["1", "1,403.02", "403.02", "1,000.00", "239,596.98"]);
    expect(rows[299]).toEqual(["300", "1,400.64", "1,394.83", "5.81", "0.00"]);
    expect(text()).toContain("300 monthly payments");
    expect(ownershipRows()).toEqual([
      ["Start (down payment)", "60,000.00", "20.00%"],
      ["Month 1", "60,403.02", "20.13%"],
      ["Year 1 (month 12)", "64,948.63", "21.65%"],
      ["Year 5 (month 60)", "87,407.84", "29.14%"],
      ["Half-term (month 150)", "143,746.45", "47.92%"],
      ["End (month 300)", "300,000.00", "100.00%"],
    ]);
    // The note comes under the schedule, after the type note.
    const note = [...document.querySelectorAll("p.home-finance-level-note")];
    expect(note.map((p) => p.textContent)).toEqual([LEVEL_NOTE]);
    expect(document.querySelector("p.home-finance-type-note")!.compareDocumentPosition(note[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("Ijara defaults: the same numbers, its own headings, no ownership", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    chooseLevel();
    expect(screenMetric("First monthly payment")).toBe("1,403.02");
    expect(screenMetric("Last monthly payment")).toBe("1,400.64");
    expect(screenMetric("Total rent")).toBe("180,903.62");
    expect(screenMetric("Total paid")).toBe("480,903.62");
    expect(screenTableRows()[0]).toEqual(["1", "1,403.02", "403.02", "1,000.00", "239,596.98"]);
    expect(page().queryByRole("region", { name: "Your ownership" })).toBeNull();
    expect(text()).not.toContain(OWNERSHIP_CARD);
    expect(text()).toContain(LEVEL_NOTE);
  });

  it.each([
    ["15 years", { years: "15" }, "1,897.90", "1,899.16", "101,623.26", "401,623.26", "40.35% / 66.48% / 100.00%"],
    ["900,000 / 12.5% / 4.85% / 30 years", { price: "900000", down: "12.5", rate: "4.85", years: "30" }, "4,155.57", "4,158.25", "708,507.88", "1,608,507.88", "19.82% / 29.15% / 41.03%"],
    ["0% rate", { rate: "0" }, "800.00", "800.00", "0.00", "300,000.00", "36.00% / 52.00% / 68.00%"],
    ["100% down", { down: "100" }, "0.00", "0.00", "0.00", "300,000.00", "100.00% / 100.00% / 100.00%"],
    ["1 year", { price: "50000", down: "10", rate: "3", years: "1" }, "3,811.22", "3,811.15", "734.57", "50,734.57", `${ENDED} / ${ENDED} / ${ENDED}`],
    ["1 year at 0%", { price: "100000", down: "0", rate: "0", years: "1" }, "8,333.33", "8,333.37", "0.00", "100,000.00", `${ENDED} / ${ENDED} / ${ENDED}`],
  ])("Diminishing Musharakah, %s", async (_, extra, first, last, rent, paid, ownership) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", extra));
    chooseLevel();
    expect(screenMetric("First monthly payment")).toBe(first);
    expect(screenMetric("Last monthly payment")).toBe(last);
    expect(screenMetric("Total rent")).toBe(rent);
    expect(screenMetric("Total paid")).toBe(paid);
    expect(screenMetric(OWNERSHIP_CARD)).toBe(ownership);
    expect(screenTableRows().at(-1)![4]).toBe("0.00");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("1,000,000,000,000 at 50% for 1 year, Ijara: no NaN or Infinity, rates 50.00% and 63.21%", async () => {
    await runCalculator(spec("Islamic Mortgage"), { price: "1000000000000", down: "0", rate: "50", years: "1", type: "Ijara" });
    chooseLevel();
    expect(screenMetric("First monthly payment")).toBe("107,585,118,538.98");
    expect(screenMetric("Last monthly payment")).toBe("107,585,118,538.99");
    expect(screenMetric("True effective annual rate")).toBe("63.21%");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("143A still works with Level: input messages and the Financed amount card", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    act(() => {
      fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.rate), { target: { value: "" } });
    });
    expect([...document.querySelectorAll("ul.mortgage-validation-list li")].map((li) => li.textContent)).toEqual([
      "Enter a profit rate (0 for none).",
    ]);
    expect(text()).not.toContain(LEVEL_NOTE);
    expect(methodGroup()).not.toBeNull();
    act(() => {
      fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.rate), { target: { value: "5" } });
    });
    expect(screenMetric("Financed amount")).toBe("240,000.00");
    expect(screenMetric("First monthly payment")).toBe("1,403.02");
  });
});

describe("Compare all with Level", () => {
  const compareTable = () =>
    [...document.querySelectorAll(".mortgage-compare-table tbody tr")].map((tr) =>
      [...tr.querySelectorAll("th, td")].map((cell) => cell.querySelector(".mortgage-compare-value")?.textContent ?? cell.textContent));
  const showCompare = () => act(() => {
    fireEvent.click(page().getByRole("button", { name: "Compare all" }));
  });

  it("Ijara and DM follow Level, with the note; Murabaha is unchanged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    showCompare();
    expect(compareTable().slice(0, 6)).toEqual([
      ["First monthly payment", "1,800.00", "1,403.02", "1,403.02"],
      ["Last monthly payment", "1,800.00", "1,400.64", "1,400.64"],
      ["Total profit or rent", "300,000.00", "180,903.62", "180,903.62"],
      ["Total paid", "600,000.00", "480,903.62", "480,903.62"],
      ["Annual rate (monthly compounding)", "7.67%", "5.00%", "5.00%"],
      ["True effective annual rate", "7.94%", "5.12%", "5.12%"],
    ]);
    expect([...document.querySelectorAll(".mortgage-compare-table td.is-lowest")]).toHaveLength(2);
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe(COMPARE_NOTE);
    expect(text()).toContain("Ijara and Diminishing Musharakah match here");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("Equal unit purchase: no note and the same table as before", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")).toBeNull();
    expect(compareTable()[0]).toEqual(["First monthly payment", "1,800.00", "1,800.00", "1,800.00"]);
    expect(compareTable()[3]).toEqual(["Total paid", "600,000.00", "450,500.00", "450,500.00"]);
  });

  it("Murabaha selected after choosing Level: the Equal table and no note", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    chooseType("Murabaha");
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")).toBeNull();
    expect(compareTable()[3]).toEqual(["Total paid", "600,000.00", "450,500.00", "450,500.00"]);
  });
});

// ---------------- Saved deals and exports ----------------

const BEFORE_KEYS = ["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"];
const BASE = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 };

async function exportedText() {
  const exported = await clickExports();
  const out = await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
  const excel: string[] = [];
  out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
  return { exported, pdf: out.pdf.pages.join(" "), csv: out.csv.map(({ raw }) => raw).join("\n"), excel: excel.join("\n") };
}

describe("saving", () => {
  it("Level saves paymentMethod: level (DM; Ijara also keeps rentOnRemaining), with the same result keys", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    const dm = persisted(await saveToVault());
    expect(dm.inputs).toEqual({ ...BASE, type: "Diminishing Musharakah", paymentMethod: "level" });
    expect(Object.keys(dm.results)).toEqual(BEFORE_KEYS);
    expect(dm.results.monthlyPayment).toBe(1403.02);
    expect(money(dm.results.totalProfit as number)).toBe("180,903.62");
    expect(money(dm.results.totalPaid as number)).toBe("480,903.62");
    const rows = dm.results.amortizationSchedule as Record<string, unknown>[];
    expect(Object.keys(rows[0])).toEqual(["month", "payment", "principal", "profit", "balance"]);
    expect(rows.at(-1)).toEqual({ month: 300, payment: 1400.64, principal: 1394.83, profit: 5.81, balance: 0 });

    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    chooseLevel();
    const ijara = persisted(await saveToVault());
    expect(ijara.inputs).toEqual({ ...BASE, type: "Ijara", rentOnRemaining: true, paymentMethod: "level" });
  });

  it("Equal and Murabaha deals save exactly today's inputs (Murabaha even after Level was chosen)", async () => {
    for (const type of ["Diminishing Musharakah", "Ijara", "Murabaha"]) {
      cleanup();
      await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
      const deal = persisted(await saveToVault());
      expect(deal.inputs).toEqual({ ...BASE, type, ...(type === "Ijara" ? { rentOnRemaining: true } : {}) });
      expect(Object.keys(deal.results)).toEqual(BEFORE_KEYS);
    }
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    chooseType("Murabaha");
    const murabaha = persisted(await saveToVault());
    expect(murabaha.inputs).toEqual({ ...BASE, type: "Murabaha" });
  });
});

describe("exports", () => {
  it("Level: one extra input row, Payment method: Level monthly payment, in the PDF, CSV and Excel", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    const { exported, pdf, csv, excel } = await exportedText();
    expect(exported.pdf.inputs.at(-1)).toEqual({ label: "Payment method", value: LEVEL });
    expect(exported.pdf.inputs).toHaveLength(6);
    expect(exported.pdf.subtitle).toBe("Finance type: Diminishing Musharakah");
    expect(exported.pdf.results.map(({ label }) => label)).toEqual(["First monthly payment", "Total rent", "Total paid (incl. down payment)"]);
    for (const place of [pdf, csv, excel]) {
      expect(place).toContain("Payment method");
      expect(place).toContain(LEVEL);
      expect(place).not.toContain(LEVEL_NOTE);
      expect(place).not.toMatch(BAD_TEXT);
    }
  });

  it.each(["Diminishing Musharakah", "Ijara", "Murabaha"])("Equal (%s): no payment method row anywhere", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    const { exported, pdf, csv, excel } = await exportedText();
    expect(exported.pdf.inputs).toHaveLength(5);
    for (const place of [JSON.stringify(exported.pdf), pdf, csv, excel]) {
      expect(place).not.toContain("Payment method");
      expect(place).not.toContain(LEVEL);
    }
  });

  it("a Level deal: the Vault export equals the live export", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    chooseLevel();
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    cleanup();
    renderVault([deal]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
    // A Level Ijara deal carries rentOnRemaining, so it never gets the earlier-method note.
    expect(JSON.stringify(vault.pdf)).not.toContain("Saved with the earlier Ijara method");
  });

  it("old deals (no paymentMethod) export as before: no row; the old Ijara note logic is unchanged", () => {
    const old = { ...BASE, type: "Diminishing Musharakah" };
    const results = { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: [] };
    const report = calculatorReportFor("Islamic Mortgage", old, results)!;
    expect(report.inputs.map(({ label }) => label)).not.toContain("Payment method");
    expect(report.inputs).toHaveLength(5);
    // Adding the Level key adds exactly one row and changes nothing else.
    const level = calculatorReportFor("Islamic Mortgage", { ...old, paymentMethod: "level" }, results)!;
    expect(level.inputs.slice(0, 5)).toEqual(report.inputs);
    expect(level.inputs[5]).toEqual({ label: "Payment method", value: LEVEL });
    expect({ ...level, inputs: [], fileName: "" }).toEqual({ ...report, inputs: [], fileName: "" });
    // An old Ijara deal (no rentOnRemaining, rate above 0) still gets its note; any other value of
    // paymentMethod adds no row.
    const oldIjara = calculatorReportFor("Islamic Mortgage", { ...BASE, type: "Ijara" }, results)!;
    expect(oldIjara.subtitle).toContain("Saved with the earlier Ijara method");
    expect(calculatorReportFor("Islamic Mortgage", { ...old, paymentMethod: "equal" }, results)!.inputs).toHaveLength(5);
  });
});
