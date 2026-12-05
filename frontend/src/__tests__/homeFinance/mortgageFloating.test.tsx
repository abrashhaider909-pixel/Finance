import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import ComparePage from "../../features/phase18/pages/ComparePage";
import { calculatorReportFor } from "../../lib/calculatorReports";
import {
  compareAll,
  compareAllFloating,
  compareAllFor,
  floatingInputErrors,
  homeFinanceFloatingSchedule,
  homeFinanceLevelSchedule,
  homeFinanceSchedule,
  kiborByYear,
  rateSummary,
  rentRateRows,
  totalRent,
  yearlyRentRates,
  type PaymentMethod,
} from "../../lib/homeFinance";
import { captured } from "../helpers/capture";
import { clickExports, runCalculator, saveToVault, screenMetric, screenTableRows, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 144A: floating rent (KIBOR + margin, optional cap and floor) for Ijara and Diminishing
 * Musharakah on the Islamic Mortgage page. Every expected value was checked outside the app two
 * ways (floating point in JavaScript, exact fractions in Python) before these tests were written.
 */

const FLOATING = "Floating (KIBOR + margin)";
const FIXED = "Fixed rate";
const LEVEL = "Level monthly payment";
const EQUAL = "Equal unit purchase";
const FLOAT_NOTE =
  "Floating rent: the rate for each year is KIBOR plus the margin, kept within the cap and floor if you set them. A new rate starts in month 13, 25 and so on, on the bank's remaining share.";
const RATE_NOTE =
  "With floating rent these two rates are an average over the whole term, worked out from the KIBOR values you typed. The rate used each year is in the Rent rate by year table.";
const ERR = {
  startBlank: "Enter the starting KIBOR (0 or more).",
  startRange: "The starting KIBOR must be 0% or more.",
  marginBlank: "Enter a margin (0 for none).",
  marginRange: "The margin must be 0% or more.",
  capRange: "The cap must be 0% or more.",
  floorRange: "The floor must be 0% or more.",
  floorAboveCap: "The floor must not be above the cap.",
};

const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = () => document.body.textContent ?? "";
const fill = (years: number, value: number) => Array.from({ length: years }, () => value);
const rising = (years: number) => Array.from({ length: years }, (_, index) => 3 + 0.5 * index);
const CAP_FLOOR_KIBOR = [...fill(5, 1), ...fill(5, 4), ...fill(15, 9)];

// ---------------- The maths ----------------

describe("yearly rates, KIBOR by year and the input rules", () => {
  it("yearlyRentRates: KIBOR + margin to 8 decimals, then the cap and floor", () => {
    expect(yearlyRentRates([2.1, 0.7, 1.1, 4.9], 2.9)).toEqual([5, 3.6, 4, 7.8]);
    expect(yearlyRentRates([3.5], 1.5)).toEqual([5]);
    expect([[0.7, 4.3], [1.1, 3.9], [4.9, 0.1], [3.3, 1.7]].map(([k, m]) => yearlyRentRates([k], m)[0])).toEqual([5, 5, 5, 5]);
    expect(yearlyRentRates(CAP_FLOOR_KIBOR, 1.5, 9, 4).filter((_, index) => index % 5 === 0)).toEqual([4, 5.5, 9, 9, 9]);
    expect(yearlyRentRates([1, 9], 1.5, 6, 6)).toEqual([6, 6]);
    expect(yearlyRentRates([40, 50], 5, 50, null)).toEqual([45, 50]);
  });

  it("kiborByYear: year 1 is the starting KIBOR; a blank later year uses the year before", () => {
    expect(kiborByYear(3, ["", "4", "", "", "2.5"], 6)).toEqual([3, 3, 4, 4, 4, 2.5]);
    expect(kiborByYear(3, [], 3)).toEqual([3, 3, 3]);
    expect(kiborByYear(3, ["9"], 1)).toEqual([3]);
    expect(kiborByYear(3, [], 0)).toEqual([]);
  });

  it("floatingInputErrors: every message, in form order", () => {
    const ok = { startingKibor: "3.5", marginPercent: "1.5", capPercent: "", floorPercent: "", laterKibor: ["", "4"] };
    expect(floatingInputErrors(ok)).toEqual([]);
    expect(floatingInputErrors({ ...ok, startingKibor: "", marginPercent: " " })).toEqual([ERR.startBlank, ERR.marginBlank]);
    expect(floatingInputErrors({ ...ok, startingKibor: "-1", marginPercent: "-0.5" })).toEqual([ERR.startRange, ERR.marginRange]);
    expect(floatingInputErrors({ ...ok, capPercent: "-1", floorPercent: "-2" })).toEqual([ERR.capRange, ERR.floorRange]);
    expect(floatingInputErrors({ ...ok, capPercent: "5", floorPercent: "6" })).toEqual([ERR.floorAboveCap]);
    expect(floatingInputErrors({ ...ok, capPercent: "6", floorPercent: "6" })).toEqual([]);
    expect(floatingInputErrors({ ...ok, laterKibor: ["", "-1", "2", "", "", "-3"] })).toEqual(["KIBOR must be 0% or more in year 3, 7."]);
    expect(floatingInputErrors({ ...ok, laterKibor: ["abc"] })).toEqual(["KIBOR must be 0% or more in year 2."]);
  });
});

describe("KIBOR + margin = 5% every year gives exactly the fixed 5% schedule", () => {
  const pairs = [[3.5, 1.5], [2.1, 2.9], [4.9, 0.1], [0.7, 4.3], [5, 0], [1.1, 3.9]];
  const deals = [[300000, 20, 25], [900000, 12.5, 30], [50000, 10, 1], [1e12, 0, 40]];
  it.each(pairs.flatMap(([k, m]) => deals.map(([p, d, y]) => [k, m, p, d, y])))(
    "KIBOR %s + margin %s, price %s, %s%% down, %s years: Equal and Level, row by row",
    (k, m, price, down, years) => {
      const financed = price * (1 - down / 100);
      const rates = yearlyRentRates(fill(years, k), m);
      expect(homeFinanceFloatingSchedule(financed, rates, years, "equal")).toEqual(homeFinanceSchedule(financed, 5, years, "Ijara"));
      expect(homeFinanceFloatingSchedule(financed, rates, years, "equal")).toEqual(homeFinanceSchedule(financed, 5, years, "Diminishing Musharakah"));
      expect(homeFinanceFloatingSchedule(financed, rates, years, "level")).toEqual(homeFinanceLevelSchedule(financed, 5, years));
    },
  );

  it("compareAllFloating with one rate every year equals compareAll and compareAllFor", () => {
    expect(compareAllFloating(300000, 20, fill(25, 5), 25, "equal")).toEqual(compareAll(300000, 20, 5, 25));
    expect(compareAllFloating(300000, 20, fill(25, 5), 25, "level")).toEqual(compareAllFor(300000, 20, 5, 25, "level"));
    expect(compareAllFloating(300000, 20, [], 25, "equal")).toEqual([]);
    expect(compareAllFloating(300000, 20, fill(24, 5), 25, "equal")).toEqual([]);
    expect(compareAllFloating(0, 20, fill(25, 5), 25, "equal")).toEqual([]);
  });

  it("an unusable rate or term gives no rows", () => {
    expect(homeFinanceFloatingSchedule(240000, [], 25, "equal")).toEqual([]);
    expect(homeFinanceFloatingSchedule(240000, [Number.NaN], 1, "level")).toEqual([]);
    expect(homeFinanceFloatingSchedule(240000, [-1], 1, "equal")).toEqual([]);
    expect(homeFinanceFloatingSchedule(240000, [5], 0, "equal")).toEqual([]);
  });
});

// name, price, down %, years, KIBOR by year, margin, cap, floor,
// Equal [first, last, total rent, total paid], Level [first, last, total rent, total paid], Level payment at each year start (distinct)
const CASES: Array<[string, number, number, number, number[], number, number | null, number | null, string[], string[], string[]]> = [
  ["defaults, KIBOR 3.5 + 1.5 every year", 300000, 20, 25, fill(25, 3.5), 1.5, null, null,
    ["1,800.00", "803.33", "150,500.00", "450,500.00"], ["1,403.02", "1,400.64", "180,903.62", "480,903.62"], ["1,403.02"]],
  ["defaults, rising KIBOR 3.0, 3.5, ... margin 1.5", 300000, 20, 25, rising(25), 1.5, null, null,
    ["1,700.00", "811.00", "253,650.00", "553,650.00"], ["1,334.00", "2,432.53", "360,145.56", "660,145.56"],
    ["1,334.00", "1,400.82", "1,467.10", "1,532.67", "1,597.38", "1,661.07", "1,723.58", "1,784.75"]],
  ["defaults, KIBOR 1 / 4 / 9, margin 1.5, floor 4, cap 9", 300000, 20, 25, CAP_FLOOR_KIBOR, 1.5, 9, 4,
    ["1,600.00", "806.00", "187,330.00", "487,330.00"], ["1,266.81", "1,783.70", "243,602.23", "543,602.23"], ["1,266.81", "1,438.04", "1,785.07"]],
  ["defaults, KIBOR 0, margin 0", 300000, 20, 25, fill(25, 0), 0, null, null,
    ["800.00", "800.00", "0.00", "300,000.00"], ["800.00", "800.00", "0.00", "300,000.00"], ["800.00"]],
  ["100% down, rising KIBOR", 300000, 100, 25, rising(25), 1.5, null, null,
    ["0.00", "0.00", "0.00", "300,000.00"], ["0.00", "0.00", "0.00", "300,000.00"], ["0.00"]],
  ["50,000, 10% down, 1 year, KIBOR 2 + 1", 50000, 10, 1, [2], 1, null, null,
    ["3,862.50", "3,759.38", "731.25", "50,731.25"], ["3,811.22", "3,811.15", "734.57", "50,734.57"], ["3,811.22"]],
  ["900,000, 12.5% down, 15 years, KIBOR 11 then 9, margin 1.5", 900000, 12.5, 15, [...fill(3, 11), ...fill(12, 9)], 1.5, null, null,
    ["12,578.13", "4,413.28", "666,257.81", "1,566,257.81"], ["9,706.11", "8,841.53", "835,088.84", "1,735,088.84"], ["9,706.11", "8,841.45"]],
  ["1,000,000,000,000, 0% down, 2 years, KIBOR 40 then 50, margin 5, cap 50", 1e12, 0, 2, [40, 50], 5, 50, null,
    ["79,166,666,666.67", "43,402,777,777.78", "482,291,666,666.67", "1,482,291,666,666.67"],
    ["63,918,903,343.61", "65,484,926,327.29", "552,845,956,050.69", "1,552,845,956,050.69"], ["63,918,903,343.61", "65,484,926,327.28"]],
];

describe("the checked values (plan tables)", () => {
  it.each(CASES)("%s", (_, price, down, years, kibor, margin, cap, floor, equal, level, levelStarts) => {
    const financed = price * (1 - down / 100);
    const downAmount = price * down / 100;
    const rates = yearlyRentRates(kibor, margin, cap, floor);
    const show = (method: PaymentMethod) => {
      const rows = homeFinanceFloatingSchedule(financed, rates, years, method);
      expect(rows).toHaveLength(years * 12);
      expect(money(rows.at(-1)!.balance)).toBe("0.00");
      return [money(rows[0].payment), money(rows.at(-1)!.payment), money(totalRent(rows)), money(downAmount + financed + totalRent(rows))];
    };
    expect(show("equal")).toEqual(equal);
    expect(show("level")).toEqual(level);
    const levelRows = homeFinanceFloatingSchedule(financed, rates, years, "level");
    const starts = [...new Set(levelRows.filter((_, index) => index % 12 === 0).map((row) => money(row.payment)))];
    expect(starts.slice(0, 8)).toEqual(levelStarts);
    // Level: every row adds up; the unit purchases add up to the financed amount.
    const cents = (value: number) => Math.round(value * 100) + 0;
    for (const row of levelRows) expect(cents(row.payment)).toBe(cents(row.unit) + cents(row.rent));
    expect(cents(levelRows.reduce((sum, row) => sum + row.unit, 0))).toBe(cents(financed));
  });

  it("the rate cards: an average over the term (rising: Equal 7.33% / 7.58%, Level 7.75% / 8.03%; cap and floor: 5.62% / 5.77% and 5.88% / 6.04%)", () => {
    const show = (kibor: number[], cap: number | null, floor: number | null, method: PaymentMethod) => {
      const rows = homeFinanceFloatingSchedule(240000, yearlyRentRates(kibor, 1.5, cap, floor), 25, method);
      const summary = rateSummary(240000, rows.map((row) => row.payment))!;
      return [(summary.annualMonthly * 100).toFixed(2), (summary.trueEffective * 100).toFixed(2)];
    };
    expect(show(rising(25), null, null, "equal")).toEqual(["7.33", "7.58"]);
    expect(show(rising(25), null, null, "level")).toEqual(["7.75", "8.03"]);
    expect(show(CAP_FLOOR_KIBOR, 9, 4, "equal")).toEqual(["5.62", "5.77"]);
    expect(show(CAP_FLOOR_KIBOR, 9, 4, "level")).toEqual(["5.88", "6.04"]);
  });

  it("rentRateRows: the rate used, the limit hit and each year's first payment", () => {
    const rows = homeFinanceFloatingSchedule(240000, yearlyRentRates(CAP_FLOOR_KIBOR, 1.5, 9, 4), 25, "equal");
    const table = rentRateRows(CAP_FLOOR_KIBOR, 1.5, 9, 4, rows.map((row) => row.payment));
    expect(table).toHaveLength(25);
    expect(table[0]).toEqual({ year: 1, kibor: 1, margin: 1.5, rate: 4, limit: "floor", firstPayment: 1600 });
    expect(table[5]).toEqual({ year: 6, kibor: 4, margin: 1.5, rate: 5.5, limit: null, firstPayment: 1680 });
    expect(table[10]).toMatchObject({ year: 11, kibor: 9, rate: 9, limit: "cap" });
    expect(money(table[10].firstPayment!)).toBe("1,880.00");
    expect(rentRateRows([3], 1, null, null, [])[0].firstPayment).toBeNull();
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const basisGroup = () => page().queryByRole("group", { name: "Rent basis" });
const basisPressed = () => [...basisGroup()!.querySelectorAll("button")].map((button) => [button.textContent, button.getAttribute("aria-pressed")]);
const setField = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
const yearField = (year: number) => page().getByLabelText(new RegExp(`^KIBOR year ${year} \\(`)) as HTMLInputElement;
type Floating = { start: string; margin: string; cap?: string; floor?: string; later?: Record<number, string> };
function chooseFloating(values?: Floating) {
  act(() => {
    fireEvent.click(within(basisGroup()!).getByRole("button", { name: FLOATING }));
  });
  if (!values) return;
  act(() => {
    setField(/^Starting KIBOR/, values.start);
    setField(/^Margin over KIBOR/, values.margin);
    if (values.cap !== undefined) setField(/^Cap/, values.cap);
    if (values.floor !== undefined) setField(/^Floor/, values.floor);
    for (const [year, value] of Object.entries(values.later ?? {})) fireEvent.change(yearField(Number(year)), { target: { value } });
  });
}
const chooseLevel = () => act(() => {
  fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: LEVEL }));
});
const chooseType = (type: string) => act(() => {
  fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.type), { target: { value: type } });
});
const messages = () => [...document.querySelectorAll("ul.mortgage-validation-list li")].map((li) => li.textContent);
const profitField = () => page().getByLabelText(spec("Islamic Mortgage").fields.rate) as HTMLInputElement;
const rateTableRows = () =>
  [...page().getByRole("region", { name: "Rent rate by year" }).querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
/** Later-year KIBOR fields for a list of values (index 0 is year 2). */
const laterOf = (values: number[]) => Object.fromEntries(values.slice(1).map((value, index) => [index + 2, String(value)]));
const RISING: Floating = { start: "3", margin: "1.5", later: laterOf(rising(25)) };
// Years 2-5 and 7-10 and 12-25 are left blank: each uses the year before.
const CAP_FLOOR: Floating = { start: "1", margin: "1.5", cap: "9", floor: "4", later: { 6: "4", 11: "9" } };
const cards = () => ["First monthly payment", "Last monthly payment", "Total rent", "Total paid"].map(screenMetric);

describe("the Rent basis toggle and the inputs", () => {
  it.each(["Diminishing Musharakah", "Ijara"])("%s: Fixed rate by default; the page is exactly as before", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(basisPressed()).toEqual([[FIXED, "true"], [FLOATING, "false"]]);
    for (const button of basisGroup()!.querySelectorAll("button")) {
      expect(button.getAttribute("type")).toBe("button");
      expect(button.classList.contains("go")).toBe(false);
    }
    expect(page().queryByLabelText(/^Starting KIBOR/)).toBeNull();
    expect(cards()).toEqual(["1,800.00", "803.33", "150,500.00", "450,500.00"]);
    expect(text()).not.toContain(FLOAT_NOTE);
    expect(text()).not.toContain("Rent rate range");
    expect(page().queryByRole("region", { name: "Rent rate by year" })).toBeNull();
    expect(profitField().disabled).toBe(false);
  });

  it("Murabaha: no toggle; the floating choice is kept and comes back on Ijara or DM", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    expect(basisGroup()).toBeNull();
    expect(text()).not.toContain(FLOATING);
    chooseType("Diminishing Musharakah");
    chooseFloating(RISING);
    expect(screenMetric("First monthly payment")).toBe("1,700.00");
    chooseType("Murabaha");
    expect(basisGroup()).toBeNull();
    expect(page().queryByLabelText(/^Starting KIBOR/)).toBeNull();
    expect(profitField().disabled).toBe(false);
    expect(profitField().value).toBe("5");
    expect(["First monthly payment", "Last monthly payment"].map(screenMetric)).toEqual(["1,800.00", "1,800.00"]);
    expect(screenMetric("Total profit")).toBe("300,000.00");
    expect(text()).not.toContain(FLOAT_NOTE);
    chooseType("Ijara");
    expect(basisPressed()).toEqual([[FIXED, "false"], [FLOATING, "true"]]);
    expect(cards()).toEqual(["1,700.00", "811.00", "253,650.00", "553,650.00"]);
  });

  it("the new labels never start like the old ones; the fields, the year table and the disabled profit rate", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating({ start: "3.5", margin: "1.5" });
    for (const label of [/^Starting KIBOR \(%\)$/, /^Margin over KIBOR \(%\)$/, /^Cap \(%, optional\)$/, /^Floor \(%, optional\)$/]) {
      expect(page().getByLabelText(label)).toBeTruthy();
    }
    // Each old field is still found once by its own label.
    for (const label of Object.values(spec("Islamic Mortgage").fields)) expect(page().getAllByLabelText(label)).toHaveLength(1);
    expect(page().getByRole("group", { name: "KIBOR by year" })).toBeTruthy();
    expect(page().queryByLabelText(/^KIBOR year 1 \(/)).toBeNull();
    expect(yearField(2)).toBeTruthy();
    expect(yearField(25)).toBeTruthy();
    expect(page().queryByLabelText(/^KIBOR year 26 \(/)).toBeNull();
    expect(profitField().disabled).toBe(true);
    expect(profitField().value).toBe("5");
    expect(text()).toContain("With floating rent this shows the year-1 rate (KIBOR + margin).");
    expect(document.querySelectorAll("button.go")).toHaveLength(1);
    expect(document.querySelectorAll("table.cashflow-table")).toHaveLength(1);
  });

  it("a blank later year uses the year before (its placeholder shows the value used)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating({ start: "3", margin: "1.5", later: { 4: "5" } });
    expect([2, 3, 4, 5, 6].map((year) => [yearField(year).value, yearField(year).placeholder])).toEqual([
      ["", "3"], ["", "3"], ["5", "3"], ["", "5"], ["", "5"],
    ]);
    expect(rateTableRows().slice(0, 5).map((row) => row.slice(0, 4))).toEqual([
      ["1", "3.00%", "1.50%", "4.50%"], ["2", "3.00%", "1.50%", "4.50%"], ["3", "3.00%", "1.50%", "4.50%"],
      ["4", "5.00%", "1.50%", "6.50%"], ["5", "5.00%", "1.50%", "6.50%"],
    ]);
  });

  it("a 1-year term has no KIBOR by year table", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { price: "50000", down: "10", rate: "3", years: "1" }));
    chooseFloating({ start: "2", margin: "1" });
    expect(page().queryByRole("group", { name: "KIBOR by year" })).toBeNull();
    expect(cards()).toEqual(["3,862.50", "3,759.38", "731.25", "50,731.25"]);
  });
});

describe("floating rent on the page", () => {
  it("3.5 + 1.5 = 5% every year: exactly the fixed results for both methods", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    const fixedEqual = [cards(), screenTableRows()];
    chooseLevel();
    const fixedLevel = [cards(), screenTableRows()];
    act(() => {
      fireEvent.click(page().getByRole("button", { name: EQUAL }));
    });
    chooseFloating({ start: "3.5", margin: "1.5" });
    expect([cards(), screenTableRows()]).toEqual(fixedEqual);
    expect(cards()).toEqual(["1,800.00", "803.33", "150,500.00", "450,500.00"]);
    expect(screenMetric("Annual rate (monthly compounding)")).toBe("5.00%");
    expect(screenMetric("Rent rate range")).toBe("5.00%");
    expect(screenMetric("Ownership after 5 / 10 / 15 years")).toBe("36.00% / 52.00% / 68.00%");
    chooseLevel();
    expect([cards(), screenTableRows()]).toEqual(fixedLevel);
    expect(cards()).toEqual(["1,403.02", "1,400.64", "180,903.62", "480,903.62"]);
    expect(screenMetric("Ownership after 5 / 10 / 15 years")).toBe("29.14% / 40.86% / 55.91%");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("rising KIBOR: cards, rates, range, the Rent rate by year table and the notes", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating(RISING);
    expect(cards()).toEqual(["1,700.00", "811.00", "253,650.00", "553,650.00"]);
    expect(screenMetric("Annual rate (monthly compounding)")).toBe("7.33%");
    expect(screenMetric("True effective annual rate")).toBe("7.58%");
    expect(screenMetric("Rent rate range")).toBe("4.50% to 16.50%");
    // Equal unit purchase: the units, so the ownership, do not change with the rate.
    expect(screenMetric("Ownership after 5 / 10 / 15 years")).toBe("36.00% / 52.00% / 68.00%");
    const rows = rateTableRows();
    expect(rows).toHaveLength(25);
    expect(rows[0]).toEqual(["1", "3.00%", "1.50%", "4.50%", "1,700.00"]);
    expect(rows[24]).toEqual(["25", "15.00%", "1.50%", "16.50%", rows[24][4]]);
    expect(text()).toContain(FLOAT_NOTE);
    expect(text()).toContain(RATE_NOTE);
    expect(screenTableRows()).toHaveLength(300);
    chooseLevel();
    expect(cards()).toEqual(["1,334.00", "2,432.53", "360,145.56", "660,145.56"]);
    expect(screenMetric("Annual rate (monthly compounding)")).toBe("7.75%");
    expect(screenMetric("True effective annual rate")).toBe("8.03%");
    expect(rateTableRows().slice(0, 3).map((row) => row[4])).toEqual(["1,334.00", "1,400.82", "1,467.10"]);
    expect(text()).toContain("Level monthly payment: you pay the same amount every month");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("cap and floor hit: KIBOR 1 / 4 / 9 (blank years carried), margin 1.5, floor 4, cap 9", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    chooseFloating(CAP_FLOOR);
    expect(cards()).toEqual(["1,600.00", "806.00", "187,330.00", "487,330.00"]);
    expect(screenMetric("Annual rate (monthly compounding)")).toBe("5.62%");
    expect(screenMetric("True effective annual rate")).toBe("5.77%");
    expect(screenMetric("Rent rate range")).toBe("4.00% to 9.00%");
    expect(profitField().value).toBe("4");
    const rows = rateTableRows();
    expect([rows[0], rows[5], rows[10]]).toEqual([
      ["1", "1.00%", "1.50%", "4.00% (floor)", "1,600.00"],
      ["6", "4.00%", "1.50%", "5.50%", "1,680.00"],
      ["11", "9.00%", "1.50%", "9.00% (cap)", "1,880.00"],
    ]);
    chooseLevel();
    expect(cards()).toEqual(["1,266.81", "1,783.70", "243,602.23", "543,602.23"]);
    expect(screenMetric("Annual rate (monthly compounding)")).toBe("5.88%");
    expect(screenMetric("True effective annual rate")).toBe("6.04%");
    expect([0, 5, 10].map((index) => rateTableRows()[index][4])).toEqual(["1,266.81", "1,438.04", "1,785.07"]);
  });

  it("cap equal to floor: the rent is fixed at that rate (6%)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating({ start: "1", margin: "1.5", cap: "6", floor: "6", later: { 10: "9" } });
    const floatingCards = cards();
    expect(screenMetric("Rent rate range")).toBe("6.00%");
    expect(floatingCards[0]).toBe("2,000.00");
    const fixed = homeFinanceSchedule(240000, 6, 25, "Diminishing Musharakah");
    expect(floatingCards).toEqual([money(fixed[0].payment), money(fixed.at(-1)!.payment), money(totalRent(fixed)), money(300000 + totalRent(fixed))]);
  });

  it.each([
    ["0%: KIBOR 0, margin 0", mortgage("Diminishing Musharakah"), { start: "0", margin: "0" }, ["800.00", "800.00", "0.00", "300,000.00"], "0.00%"],
    ["100% down", mortgage("Diminishing Musharakah", { down: "100" }), RISING, ["0.00", "0.00", "0.00", "300,000.00"], "-"],
    ["900,000, 12.5% down, 15 years, KIBOR 11 then 9", mortgage("Ijara", { price: "900000", down: "12.5", years: "15" }),
      { start: "11", margin: "1.5", later: { 4: "9" } }, ["12,578.13", "4,413.28", "666,257.81", "1,566,257.81"], null],
    ["1,000,000,000,000, 2 years, cap hit", mortgage("Ijara", { price: "1000000000000", down: "0", years: "2" }),
      { start: "40", margin: "5", cap: "50", later: { 2: "50" } }, ["79,166,666,666.67", "43,402,777,777.78", "482,291,666,666.67", "1,482,291,666,666.67"], null],
  ] as const)("%s (Equal), no NaN or Infinity", async (_, inputs, values, expected, annual) => {
    await runCalculator(spec("Islamic Mortgage"), inputs);
    chooseFloating(values as Floating);
    expect(cards()).toEqual(expected);
    if (annual) expect(screenMetric("Annual rate (monthly compounding)")).toBe(annual);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("Level: 900,000 case and the 1,000,000,000,000 case", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara", { price: "900000", down: "12.5", years: "15" }));
    chooseLevel();
    chooseFloating({ start: "11", margin: "1.5", later: { 4: "9" } });
    expect(cards()).toEqual(["9,706.11", "8,841.53", "835,088.84", "1,735,088.84"]);
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara", { price: "1000000000000", down: "0", years: "2" }));
    chooseLevel();
    chooseFloating({ start: "40", margin: "5", cap: "50", later: { 2: "50" } });
    expect(cards()).toEqual(["63,918,903,343.61", "65,484,926,327.29", "552,845,956,050.69", "1,552,845,956,050.69"]);
    expect(rateTableRows().map((row) => row[3])).toEqual(["45.00%", "50.00% (cap)"]);
    expect(text()).not.toMatch(BAD_TEXT);
  });
});

describe("the input messages", () => {
  const blocked = () => {
    expect(document.querySelector(".special-calculator-summary")).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    expect(page().queryByRole("button", { name: /^Save to Vault$/ })).toBeNull();
  };

  it("choosing Floating with nothing typed: the starting KIBOR and margin messages; no results; Save off", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating();
    expect(messages()).toEqual([ERR.startBlank, ERR.marginBlank]);
    expect(profitField().value).toBe("");
    blocked();
  });

  it.each([
    ["a negative starting KIBOR", { start: "-1", margin: "1.5" }, [ERR.startRange]],
    ["a negative margin", { start: "3", margin: "-1" }, [ERR.marginRange]],
    ["a negative cap", { start: "3", margin: "1", cap: "-1" }, [ERR.capRange]],
    ["a negative floor", { start: "3", margin: "1", floor: "-1" }, [ERR.floorRange]],
    ["a cap below the floor", { start: "3", margin: "1", cap: "5", floor: "6" }, [ERR.floorAboveCap]],
    ["a negative KIBOR in later years", { start: "3", margin: "1", later: { 3: "-1", 7: "-2" } }, ["KIBOR must be 0% or more in year 3, 7."]],
  ] as const)("%s", async (_, values, expected) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating(values as Floating);
    expect(messages()).toEqual(expected);
    blocked();
  });

  it("the 143A messages still come first, then the floating ones; fixing them brings the results back", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating({ start: "", margin: "1.5" });
    act(() => {
      setField(spec("Islamic Mortgage").fields.price, "");
      setField(spec("Islamic Mortgage").fields.years, "50");
    });
    expect(messages()).toEqual([
      "Enter a property price above 0.",
      "The tenure must be a whole number of years, from 1 to 40.",
      ERR.startBlank,
    ]);
    act(() => {
      setField(spec("Islamic Mortgage").fields.price, "300000");
      setField(spec("Islamic Mortgage").fields.years, "25");
      setField(/^Starting KIBOR/, "3.5");
    });
    expect(messages()).toEqual([]);
    expect(cards()).toEqual(["1,800.00", "803.33", "150,500.00", "450,500.00"]);
  });

  it("back to Fixed rate: the floating messages go and the typed profit rate is used again", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { rate: "6" }));
    chooseFloating({ start: "-1", margin: "1" });
    expect(messages()).toEqual([ERR.startRange]);
    act(() => {
      fireEvent.click(within(basisGroup()!).getByRole("button", { name: FIXED }));
    });
    expect(messages()).toEqual([]);
    expect(profitField().value).toBe("6");
    expect(profitField().disabled).toBe(false);
    expect(screenMetric("First monthly payment")).toBe("2,000.00");
  });
});

describe("Compare all with floating rent", () => {
  const compareTable = () =>
    [...document.querySelectorAll(".mortgage-compare-table tbody tr")].map((tr) =>
      [...tr.querySelectorAll("th, td")].map((cell) => cell.querySelector(".mortgage-compare-value")?.textContent ?? cell.textContent));
  const showCompare = () => act(() => {
    fireEvent.click(page().getByRole("button", { name: "Compare all" }));
  });
  const NOTE = "Ijara and Diminishing Musharakah use the floating rent here. Murabaha's price is fixed at the start, so it uses the year-1 rate (4.50%).";

  it("Ijara and DM use the floating rates; Murabaha uses the year-1 rate, with the note", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating(RISING);
    showCompare();
    expect(compareTable().slice(0, 4)).toEqual([
      ["First monthly payment", "1,700.00", "1,700.00", "1,700.00"],
      ["Last monthly payment", "1,700.00", "811.00", "811.00"],
      ["Total profit or rent", "270,000.00", "253,650.00", "253,650.00"],
      ["Total paid", "570,000.00", "553,650.00", "553,650.00"],
    ]);
    expect(compareTable()[4].slice(2)).toEqual(["7.33%", "7.33%"]);
    expect([...document.querySelectorAll(".mortgage-compare-table td.is-lowest")]).toHaveLength(2);
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe(NOTE);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("with Level: both notes, and the Level floating numbers", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    chooseFloating(RISING);
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe(
      `Ijara and Diminishing Musharakah use the Level monthly payment here. Murabaha is unchanged. ${NOTE}`,
    );
    expect(compareTable()[3]).toEqual(["Total paid", "570,000.00", "660,145.56", "660,145.56"]);
    expect([...document.querySelectorAll(".mortgage-compare-table td.is-lowest")]).toHaveLength(1);
  });

  it("Fixed rate: the same table as before and no floating note", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")).toBeNull();
    expect(compareTable()[3]).toEqual(["Total paid", "600,000.00", "450,500.00", "450,500.00"]);
  });
});

// ---------------- Saved deals, exports, the Vault and the Compare page ----------------

const BASE = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 };
const BEFORE_KEYS = ["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"];
const twoDecimalsAtMost = (value: number) => !/\.\d{3,}/.test(JSON.stringify(value));
function savedNumbers(results: Record<string, unknown>): number[] {
  const rows = results.amortizationSchedule as Record<string, unknown>[];
  return [
    ...Object.values(results).filter((value): value is number => typeof value === "number"),
    ...rows.flatMap((row) => Object.values(row).filter((value): value is number => typeof value === "number")),
  ];
}

describe("saving", () => {
  it("a floating deal saves the new keys after the old ones, the year-1 rate as the profit rate, and whole cents", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseFloating(RISING);
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({
      ...BASE, profitRatePercent: 4.5, type: "Diminishing Musharakah",
      rentBasis: "floating", kiborByYear: rising(25), marginPercent: 1.5,
    });
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "rentBasis", "kiborByYear", "marginPercent",
    ]);
    expect(Object.keys(deal.results)).toEqual(BEFORE_KEYS);
    expect([deal.results.monthlyPayment, deal.results.totalProfit, deal.results.totalPaid, deal.results.totalProfitOrRent, deal.results.yield])
      .toEqual([1700, 253650, 553650, 253650, 4.5]);
    expect(savedNumbers(deal.results).filter((value) => !twoDecimalsAtMost(value))).toEqual([]);
    expect(Object.keys((deal.results.amortizationSchedule as Record<string, unknown>[])[0])).toEqual(["month", "payment", "principal", "profit", "balance"]);
  });

  it("Level Ijara with a cap and floor: every key in order; rounded results", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    chooseLevel();
    chooseFloating(CAP_FLOOR);
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "rentOnRemaining", "paymentMethod",
      "rentBasis", "kiborByYear", "marginPercent", "capPercent", "floorPercent",
    ]);
    expect(deal.inputs).toMatchObject({ profitRatePercent: 4, rentOnRemaining: true, paymentMethod: "level", capPercent: 9, floorPercent: 4, marginPercent: 1.5 });
    expect(deal.inputs.kiborByYear).toEqual(CAP_FLOOR_KIBOR);
    expect([deal.results.monthlyPayment, deal.results.totalProfit, deal.results.totalPaid]).toEqual([1266.81, 243602.23, 543602.23]);
    expect(savedNumbers(deal.results).filter((value) => !twoDecimalsAtMost(value))).toEqual([]);
  });

  // One test per case (two page renders each), so no single test is slow.
  it.each([
    ["Diminishing Musharakah, Equal", "Diminishing Musharakah", false],
    ["Ijara, Equal", "Ijara", false],
    ["Diminishing Musharakah, Level", "Diminishing Musharakah", true],
  ] as const)("%s: a fixed-rate deal saves exactly as before, also after Floating was chosen and undone", async (_, type, level) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    if (level) chooseLevel();
    const fresh = persisted(await saveToVault());
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    if (level) chooseLevel();
    chooseFloating({ start: "3", margin: "1.5", cap: "9", later: { 2: "4" } });
    act(() => {
      fireEvent.click(within(basisGroup()!).getByRole("button", { name: FIXED }));
    });
    const again = persisted(await saveToVault());
    expect(again.inputs).toEqual(fresh.inputs);
    expect(again.results).toEqual(fresh.results);
    expect(fresh.inputs).toEqual({
      ...BASE, type, ...(type === "Ijara" ? { rentOnRemaining: true } : {}), ...(level ? { paymentMethod: "level" } : {}),
    });
    if (!level) {
      // Equal unit purchase keeps its unrounded saved values (143C rounds only Level and floating).
      expect(fresh.results.totalProfit).toBe(totalRent(homeFinanceSchedule(240000, 5, 25, type)));
    }
  });

  it("Murabaha after Floating was chosen saves exactly as a Murabaha deal did before", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"), { submit: true });
    const fresh = persisted(await saveToVault());
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseFloating({ start: "3", margin: "1.5" });
    chooseType("Murabaha");
    const again = persisted(await saveToVault());
    expect(again.inputs).toEqual({ ...BASE, type: "Murabaha" });
    expect(again.inputs).toEqual(fresh.inputs);
    expect(again.results).toEqual(fresh.results);
  });
});

async function exportedText() {
  const exported = await clickExports();
  const out = await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
  const excel: string[] = [];
  out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
  return { exported, out, pdf: out.pdf.pages.join(" "), csv: out.csv.map(({ raw }) => raw).join("\n"), excel: excel.join("\n") };
}

describe("exports", () => {
  it("a floating deal: the input rows in the PDF, CSV and Excel; the Rent rate by year table in the PDF only", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    const fixed = await exportedText();
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    chooseFloating(CAP_FLOOR);
    const { exported, out, pdf, csv, excel } = await exportedText();
    expect(exported.pdf.inputs.map(({ label }) => label)).toEqual([
      ...fixed.exported.pdf.inputs.map(({ label }) => label), "Rent basis", "Margin over KIBOR", "Cap", "Floor", "KIBOR by year",
    ]);
    expect(exported.pdf.inputs.slice(5)).toEqual([
      { label: "Rent basis", value: FLOATING },
      { label: "Margin over KIBOR", value: 1.5, format: "percent" },
      { label: "Cap", value: 9, format: "percent" },
      { label: "Floor", value: 4, format: "percent" },
      { label: "KIBOR by year", value: CAP_FLOOR_KIBOR.map((value, index) => `${index + 1}: ${value.toFixed(2)}%`).join(", "), format: "text" },
    ]);
    expect(exported.pdf.tables).toHaveLength(1);
    expect(exported.pdf.subtitle).toBe(fixed.exported.pdf.subtitle);
    expect(exported.pdf.results.map(({ label }) => label)).toEqual(fixed.exported.pdf.results.map(({ label }) => label));
    const table = exported.pdf.pdfOnlyTables![0];
    expect(table.title).toBe("Rent rate by year");
    expect(table.columns.map(({ label }) => label)).toEqual(["Year", "KIBOR", "Margin", "Rate used", "Limit", "First payment that year"]);
    expect(table.rows).toHaveLength(25);
    expect(table.rows[0]).toEqual({ year: 1, kibor: 1, margin: 1.5, rate: 4, limit: "floor", firstPayment: 1600 });
    expect(table.rows[10]).toMatchObject({ year: 11, rate: 9, limit: "cap", firstPayment: 1880 });
    expect(pdf).toContain("Rent rate by year");
    expect(pdf).toContain("Rate used");
    for (const place of [pdf, csv, excel]) {
      expect(place).toContain("Rent basis");
      expect(place).toContain(FLOATING);
      expect(place).toContain("KIBOR by year");
      expect(place).toContain("1: 1.00%, 2: 1.00%");
      expect(place).not.toMatch(BAD_TEXT);
    }
    // CSV and Excel keep one data table: the same files, sheets and schedule columns as a fixed deal.
    for (const place of [csv, excel]) expect(place).not.toContain("Rent rate by year");
    expect(out.csv.length).toBe(fixed.out.csv.length);
    expect(out.xlsx.worksheets.length).toBe(fixed.out.xlsx.worksheets.length);
    expect(exported.csv.data.tables![0].columns).toEqual(fixed.exported.csv.data.tables![0].columns);
    expect(exported.xlsx.data.tables).toHaveLength(1);
  });

  it("fixed, Level and Murabaha deals export exactly as before (no floating row, no PDF-only table)", async () => {
    for (const [type, level] of [["Diminishing Musharakah", false], ["Ijara", true], ["Murabaha", false]] as const) {
      cleanup();
      await runCalculator(spec("Islamic Mortgage"), mortgage(type));
      if (level) chooseLevel();
      const exported = await clickExports();
      expect(exported.pdf.inputs).toHaveLength(level ? 6 : 5);
      expect(exported.pdf.pdfOnlyTables).toBeUndefined();
      expect(JSON.stringify(exported.pdf)).not.toContain("KIBOR");
    }
  });

  it("old deals export as before; a damaged floating key adds nothing", () => {
    const old = { ...BASE, type: "Diminishing Musharakah" };
    const results = { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: [] };
    const report = calculatorReportFor("Islamic Mortgage", old, results)!;
    expect(report.inputs).toHaveLength(5);
    expect("pdfOnlyTables" in report).toBe(false);
    for (const damaged of [
      { rentBasis: "floating" },
      { rentBasis: "floating", kiborByYear: "3.5" },
      { rentBasis: "floating", kiborByYear: [3.5, "x"] },
      { rentBasis: "fixed", kiborByYear: [3.5] },
    ]) {
      const other = calculatorReportFor("Islamic Mortgage", { ...old, ...damaged }, results)!;
      expect({ ...other, fileName: "" }).toEqual({ ...report, fileName: "" });
    }
    // A floating deal with an empty schedule: the table still prints, with "-" for the payments.
    const floating = calculatorReportFor("Islamic Mortgage", { ...old, rentBasis: "floating", kiborByYear: [3.5, 4], marginPercent: 1.5 }, results)!;
    expect(floating.pdfOnlyTables![0].rows.map((row) => row.firstPayment)).toEqual([null, null]);
    expect(floating.inputs.map(({ label }) => label).slice(5)).toEqual(["Rent basis", "Margin over KIBOR", "KIBOR by year"]);
  });
});

describe("the Vault and the Compare page", () => {
  it("a floating deal: the Vault card, and the Vault export equals the live export (PDF-only table included)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    chooseFloating(RISING);
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    renderVault([deal]);
    const card = dealCard(deal.title);
    const shown = Object.fromEntries([...card.getByText("totalPaid").closest("dl")!.querySelectorAll("div")].map((div) => [
      div.querySelector("dt")!.textContent, div.querySelector("dd")!.textContent,
    ]));
    expect(shown).toEqual({ monthlyPayment: "1334", totalProfit: "360145.56", totalPaid: "660145.56", totalProfitOrRent: "360145.56" });
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.pdf.pdfOnlyTables).toHaveLength(1);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("the Compare page shows a floating deal next to a fixed one; the KIBOR list (an array) is left out", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const fixed = { ...persisted(await saveToVault()), id: "fixed-deal", title: "Mortgage - fixed" };
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseFloating(RISING);
    const floating = { ...persisted(await saveToVault()), id: "floating-deal", title: "Mortgage - floating" };
    cleanup();
    captured.vaultDeals.length = 0;
    captured.vaultDeals.push(fixed, floating);
    render(
      <MemoryRouter initialEntries={[`/compare?ids=${fixed.id},${floating.id}`]}>
        <ComparePage />
      </MemoryRouter>,
    );
    expect(page().getAllByRole("columnheader", { name: "Mortgage - floating" }).length).toBeGreaterThan(0);
    expect(text()).not.toContain("kiborByYear");
    expect(text()).not.toContain("[object Object]");
    expect(text()).not.toMatch(BAD_TEXT);
    captured.vaultDeals.length = 0;
  });
});
