import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import ComparePage from "../../features/phase18/pages/ComparePage";
import { calculatorReportFor } from "../../lib/calculatorReports";
import {
  COSTS_MONEY_MAX,
  costInputErrors,
  earlyPayoff,
  homeFinanceExtrasSchedule,
  homeFinanceFloatingSchedule,
  homeFinanceLevelSchedule,
  homeFinanceSchedule,
  kiborByYear,
  ownershipCosts,
  totalCostOfOwnership,
  yearlyRentRates,
  type CostInputs,
  type HomeFinanceRow,
} from "../../lib/homeFinance";
import { captured } from "../helpers/capture";
import { clickExports, runCalculator, saveToVault, screenMetric, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 145A: costs and total cost of ownership on the Islamic Mortgage page (all three finance
 * types). Every expected value was checked outside the app (a separate script) and against the
 * app's own functions before these tests were written.
 */

const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = () => document.body.textContent ?? "";
const sum = (rows: HomeFinanceRow[], key: "rent" | "payment") => rows.reduce((total, row) => total + row[key], 0);
/** The example costs: Takaful 0.5% a year, fees 2,400 + 9,000 + 1,500. */
const EXAMPLE: CostInputs = { takafulPercent: 0.5, processingFee: 2400, registrationFee: 9000, otherUpfrontCosts: 1500 };
const NO_COSTS: CostInputs = { takafulPercent: null, processingFee: null, registrationFee: null, otherUpfrontCosts: null };
const OLD_LINE = "Illustrative estimate, not a bank quote. Fees, taxes, insurance, residual value, and contract-specific terms are excluded.";
const NEW_LINE =
  "Illustrative estimate, not a bank quote. Only the costs you entered are included; taxes, other fees, residual value, and contract-specific terms are excluded.";
const ADVICE = "For illustration only, not financial advice. Check all costs and terms with your bank.";

// ---------------- The maths ----------------

/** Total paid with the page's steps: down payment + financed + total rent. */
const paidFor = (price: number, down: number, rows: HomeFinanceRow[]) => price * down / 100 + price * (1 - down / 100) + sum(rows, "rent");
const floatingRates = () => yearlyRentRates(kiborByYear(3, ["", "", "", "", "5"], 25), 2);

type MathCase = [string, number, number, () => HomeFinanceRow[], CostInputs, [string, string, number, string, string]];
// name, price, down %, schedule, costs, [upfront, Takaful, Takaful months, total paid, total cost of ownership]
const MATH: MathCase[] = [
  ["Defaults, Murabaha", 300000, 20, () => homeFinanceSchedule(240000, 5, 25, "Murabaha"), EXAMPLE,
    ["12,900.00", "37,500.00", 300, "600,000.00", "650,400.00"]],
  ["Defaults, Ijara / DM, Equal", 300000, 20, () => homeFinanceSchedule(240000, 5, 25, "Diminishing Musharakah"), EXAMPLE,
    ["12,900.00", "37,500.00", 300, "450,500.00", "500,900.00"]],
  ["Defaults, Ijara / DM, Level", 300000, 20, () => homeFinanceLevelSchedule(240000, 5, 25), EXAMPLE,
    ["12,900.00", "37,500.00", 300, "480,903.62", "531,303.62"]],
  ["0% rate, DM", 300000, 20, () => homeFinanceSchedule(240000, 0, 25, "Diminishing Musharakah"), EXAMPLE,
    ["12,900.00", "37,500.00", 300, "300,000.00", "350,400.00"]],
  ["0% rate, Murabaha", 300000, 20, () => homeFinanceSchedule(240000, 0, 25, "Murabaha"), EXAMPLE,
    ["12,900.00", "37,500.00", 300, "300,000.00", "350,400.00"]],
  ["100% down (nothing financed): no Takaful", 300000, 100, () => homeFinanceLevelSchedule(0, 5, 25), EXAMPLE,
    ["12,900.00", "0.00", 0, "300,000.00", "312,900.00"]],
  ["1-year term", 300000, 20, () => homeFinanceSchedule(240000, 5, 1, "Diminishing Musharakah"), EXAMPLE,
    ["12,900.00", "1,500.00", 12, "306,500.00", "320,900.00"]],
  ["40-year term", 300000, 20, () => homeFinanceSchedule(240000, 5, 40, "Diminishing Musharakah"), EXAMPLE,
    ["12,900.00", "60,000.00", 480, "540,500.00", "613,400.00"]],
  ["Takaful 100% a year for 40 years", 300000, 20, () => homeFinanceSchedule(240000, 5, 40, "Diminishing Musharakah"),
    { ...NO_COSTS, takafulPercent: 100 }, ["0.00", "12,000,000.00", 480, "540,500.00", "12,540,500.00"]],
  ["Floating rent (5% years 1-5, 7% after), DM, Equal", 300000, 20, () => homeFinanceFloatingSchedule(240000, floatingRates(), 25, "equal"), EXAMPLE,
    ["12,900.00", "37,500.00", 300, "489,060.00", "539,460.00"]],
  ["Extra payment 10,000 at month 12, Reduce term (288 months)", 300000, 20,
    () => homeFinanceExtrasSchedule(240000, Array.from({ length: 25 }, () => 5), 25, "equal", { once: { month: 12, amount: 10000 }, yearly: 0, mode: "term" }),
    EXAMPLE, ["12,900.00", "36,000.00", 288, "438,740.00", "487,640.00"]],
  ["1,000,000,000,000, Level, Takaful 0.5%, fee 1,000,000,000", 1e12, 20, () => homeFinanceLevelSchedule(0.8e12, 5, 25),
    { ...NO_COSTS, takafulPercent: 0.5, processingFee: 1e9 },
    ["1,000,000,000.00", "125,000,000,000.00", 300, "1,603,016,099,620.36", "1,729,016,099,620.36"]],
  ["Every money field at the cap", 300000, 20, () => homeFinanceSchedule(240000, 5, 25, "Murabaha"),
    { ...NO_COSTS, processingFee: 1e12, registrationFee: 1e12, otherUpfrontCosts: 1e12 },
    ["3,000,000,000,000.00", "0.00", 300, "600,000.00", "3,000,000,600,000.00"]],
];

describe("ownershipCosts and totalCostOfOwnership (the checked values)", () => {
  it.each(MATH)("%s", (_, price, down, schedule, inputs, expected) => {
    const rows = schedule();
    const costs = ownershipCosts(price, price * (1 - down / 100), rows.length, inputs);
    const paid = paidFor(price, down, rows);
    expect([money(costs.upfront), money(costs.takaful), costs.takafulMonths, money(paid), money(totalCostOfOwnership(paid, costs))]).toEqual(expected);
    // Every result is in whole cents.
    for (const value of [costs.upfront, costs.yearlyTakaful, costs.takaful, totalCostOfOwnership(paid, costs)]) {
      expect(Math.round(value * 100) / 100).toBe(value);
    }
  });

  it.each([
    ["Diminishing Musharakah", "424,100.00", "396,200.00"],
    ["Murabaha", "627,900.00", "600,000.00"],
  ] as const)("early payoff at month 120, %s: Takaful for 120 months only", (type, expected, withPayoff) => {
    const payoff = earlyPayoff(homeFinanceSchedule(240000, 5, 25, type), 120, type, 60000)!;
    const costs = ownershipCosts(300000, 240000, 120, EXAMPLE);
    expect(money(payoff.totalWithPayoff)).toBe(withPayoff);
    expect(money(costs.takaful)).toBe("15,000.00");
    expect(money(totalCostOfOwnership(payoff.totalWithPayoff, costs))).toBe(expected);
  });

  it("no costs: the total cost of ownership is the total paid to the cent", () => {
    const costs = ownershipCosts(300000, 240000, 300, NO_COSTS);
    expect(costs).toEqual({ upfront: 0, yearlyTakaful: 0, takafulMonths: 300, takaful: 0 });
    expect(totalCostOfOwnership(480903.6199999999, costs)).toBe(480903.62);
  });

  it("money is taken to the cent; Takaful is the yearly amount (to the cent) x months / 12", () => {
    expect(ownershipCosts(300000, 240000, 300, { ...NO_COSTS, processingFee: 1234.567 }).upfront).toBe(1234.57);
    const odd = ownershipCosts(123456.78, 100000, 7, { ...NO_COSTS, takafulPercent: 0.35 });
    expect(odd.yearlyTakaful).toBe(432.1);
    expect(odd.takaful).toBe(252.06);
  });

  it("never NaN: unusable values count as none", () => {
    const costs = ownershipCosts(Number.NaN, Number.NaN, 0, { takafulPercent: Number.NaN, processingFee: Number.NaN, registrationFee: null, otherUpfrontCosts: Infinity });
    expect(costs).toEqual({ upfront: 0, yearlyTakaful: 0, takafulMonths: 0, takaful: 0 });
    expect(totalCostOfOwnership(1000, costs)).toBe(1000);
    expect(COSTS_MONEY_MAX).toBe(1e12);
  });
});

describe("costInputErrors", () => {
  const errors = (takaful: string, processing: string, registration: string, other: string) =>
    costInputErrors({ takafulPercent: takaful, processingFee: processing, registrationFee: registration, otherUpfrontCosts: other });
  it("usable values: no message", () => {
    expect(errors("0.5", "2400", "9000", "1500")).toEqual([]);
    expect(errors("", "2400", "", "")).toEqual([]);
    expect(errors("0", "", "", "")).toEqual([]);
    expect(errors("100", "1000000000000", "0", "1000000000000")).toEqual([]);
  });
  it.each([
    ["all blank", " ", "", "", "", ["Enter at least one cost, or turn Costs off."]],
    ["Takaful negative", "-0.1", "", "", "", ["Takaful must be from 0% to 100% of the property price a year."]],
    ["Takaful above 100", "100.01", "", "", "", ["Takaful must be from 0% to 100% of the property price a year."]],
    ["processing fee negative", "", "-1", "", "", ["Processing fee must be from 0 to 1,000,000,000,000."]],
    ["registration above the cap", "", "", "1000000000001", "", ["Registration and stamp duty must be from 0 to 1,000,000,000,000."]],
    ["other not a number", "", "", "", "abc", ["Other upfront costs must be from 0 to 1,000,000,000,000."]],
    ["every rule, in form order", "101", "-1", "-1", "2e12", [
      "Takaful must be from 0% to 100% of the property price a year.",
      "Processing fee must be from 0 to 1,000,000,000,000.",
      "Registration and stamp duty must be from 0 to 1,000,000,000,000.",
      "Other upfront costs must be from 0 to 1,000,000,000,000.",
    ]],
  ] as const)("%s", (_, takaful, processing, registration, other, expected) => {
    expect(errors(takaful, processing, registration, other)).toEqual(expected);
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const toggle = () => page().queryByRole("button", { name: "Costs" }) as HTMLButtonElement | null;
const field = (label: RegExp) => page().queryByLabelText(label) as HTMLInputElement | null;
const TAKAFUL = /^Takaful( \(as entered\))? per year \(% of property price\)$/;
const PROCESSING = /^Processing fee$/;
const REGISTRATION = /^Registration and stamp duty$/;
const OTHER = /^Other upfront costs$/;
const setField = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
type Costs = { takaful?: string; processing?: string; registration?: string; other?: string };
const EXAMPLE_TEXT: Costs = { takaful: "0.5", processing: "2400", registration: "9000", other: "1500" };
function useCosts({ takaful, processing, registration, other }: Costs) {
  act(() => {
    fireEvent.click(toggle()!);
  });
  act(() => {
    if (takaful !== undefined) setField(TAKAFUL, takaful);
    if (processing !== undefined) setField(PROCESSING, processing);
    if (registration !== undefined) setField(REGISTRATION, registration);
    if (other !== undefined) setField(OTHER, other);
  });
}
const chooseLevel = () => act(() => {
  fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: "Level monthly payment" }));
});
function payOffAt(month: string) {
  act(() => {
    fireEvent.click(page().getByRole("button", { name: "Early payoff" }));
  });
  act(() => {
    setField(/^Early payoff month/, month);
  });
}
function extraAt(month: string, amount: string) {
  act(() => {
    fireEvent.click(page().getByRole("button", { name: "Extra payments" }));
  });
  act(() => {
    setField(/^One-time extra payment/, amount);
    setField(/^Month of one-time extra payment/, month);
  });
}
function chooseFloating() {
  act(() => {
    fireEvent.click(within(page().getByRole("group", { name: "Rent basis" })).getByRole("button", { name: "Floating (KIBOR + margin)" }));
  });
  act(() => {
    setField(/^Starting KIBOR/, "3");
    setField(/^Margin over KIBOR/, "2");
    setField(/^KIBOR year 6 \(/, "5");
  });
}
const messages = () => [...document.querySelectorAll("ul.mortgage-validation-list li")].map((li) => li.textContent);
const section = () => page().queryByRole("region", { name: "Total cost of ownership" });
const lastLine = () => [...document.querySelectorAll(".special-calculator > p.calculator-assumption")].at(-1)?.textContent;
const COST_CARDS = (type: string) => ["Upfront costs", type === "Murabaha" ? "Takaful over the term" : "Takaful (as entered) over the term", "Total cost of ownership"];
const MAIN_CARDS = ["First monthly payment", "Last monthly payment", "Total paid"];

describe("the Costs toggle and fields", () => {
  it.each(["Murabaha", "Diminishing Musharakah", "Ijara"])("%s: off by default; the page is exactly as before", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    const button = toggle()!;
    expect([button.getAttribute("aria-pressed"), button.getAttribute("type"), button.classList.contains("go")]).toEqual(["false", "button", false]);
    for (const label of [TAKAFUL, PROCESSING, REGISTRATION, OTHER]) expect(field(label)).toBeNull();
    expect(section()).toBeNull();
    expect(text()).not.toContain("Upfront costs");
    expect(lastLine()).toBe(OLD_LINE);
    expect(text()).not.toContain(ADVICE);
    expect(document.querySelectorAll("button.go")).toHaveLength(1);
    for (const label of Object.values(spec("Islamic Mortgage").fields)) expect(page().getAllByLabelText(label)).toHaveLength(1);
  });

  it("turning it on shows the four fields and the hint; blank: one message, no results, Save off; off brings the page back", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    act(() => {
      fireEvent.click(toggle()!);
    });
    expect(toggle()!.getAttribute("aria-pressed")).toBe("true");
    expect(field(/^Takaful \(as entered\) per year \(% of property price\)$/)).not.toBeNull();
    for (const label of [PROCESSING, REGISTRATION, OTHER]) expect(field(label)).not.toBeNull();
    expect(text()).toContain("All optional. Takaful is charged monthly for the months the finance runs.");
    expect(messages()).toEqual(["Enter at least one cost, or turn Costs off."]);
    expect(document.querySelector(".special-calculator-summary")).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      fireEvent.click(toggle()!);
    });
    expect(field(PROCESSING)).toBeNull();
    expect(messages()).toEqual([]);
    expect(screenMetric("Total paid")).toBe("450,500.00");
    expect(lastLine()).toBe(OLD_LINE);
  });

  it("Murabaha: the field and card say Takaful; switching type keeps the typed values", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    useCosts(EXAMPLE_TEXT);
    expect(field(/^Takaful per year \(% of property price\)$/)!.value).toBe("0.5");
    expect(screenMetric("Takaful over the term")).toBe("37,500.00");
    act(() => {
      setField(spec("Islamic Mortgage").fields.type, "Ijara");
    });
    expect(field(/^Takaful \(as entered\) per year \(% of property price\)$/)!.value).toBe("0.5");
    expect(screenMetric("Takaful (as entered) over the term")).toBe("37,500.00");
    expect(screenMetric("Total cost of ownership")).toBe("500,900.00");
  });

  it.each([
    ["Takaful 100.01", { takaful: "100.01" }, ["Takaful must be from 0% to 100% of the property price a year."]],
    ["Takaful negative", { takaful: "-1" }, ["Takaful must be from 0% to 100% of the property price a year."]],
    ["processing fee negative", { processing: "-1" }, ["Processing fee must be from 0 to 1,000,000,000,000."]],
    ["registration above the cap", { registration: "1000000000001" }, ["Registration and stamp duty must be from 0 to 1,000,000,000,000."]],
    ["other above the cap", { other: "2000000000000" }, ["Other upfront costs must be from 0 to 1,000,000,000,000."]],
  ] as const)("%s: the message, no results", async (_, costs, expected) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useCosts(costs);
    expect(messages()).toEqual(expected);
    expect(section()).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
  });

  it("the 143A and 144C messages still come first, then the cost messages", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    extraAt("12", "0");
    useCosts({ processing: "-1" });
    act(() => {
      setField(spec("Islamic Mortgage").fields.years, "50");
    });
    expect(messages()).toEqual([
      "The tenure must be a whole number of years, from 1 to 40.",
      "An extra payment must be above 0.",
      "Processing fee must be from 0 to 1,000,000,000,000.",
    ]);
  });
});

describe("costs on the page", () => {
  it.each([
    ["Murabaha", "equal", ["1,800.00", "1,800.00", "600,000.00"], ["12,900.00", "37,500.00", "650,400.00"]],
    ["Diminishing Musharakah", "equal", ["1,800.00", "803.33", "450,500.00"], ["12,900.00", "37,500.00", "500,900.00"]],
    ["Ijara", "equal", ["1,800.00", "803.33", "450,500.00"], ["12,900.00", "37,500.00", "500,900.00"]],
    ["Diminishing Musharakah", "level", ["1,403.02", "1,400.64", "480,903.62"], ["12,900.00", "37,500.00", "531,303.62"]],
    ["Ijara", "level", ["1,403.02", "1,400.64", "480,903.62"], ["12,900.00", "37,500.00", "531,303.62"]],
  ] as const)("defaults, %s, %s: the cards; every other card exactly as before", async (type, method, main, costs) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    if (method === "level") chooseLevel();
    useCosts(EXAMPLE_TEXT);
    expect(MAIN_CARDS.map(screenMetric)).toEqual(main);
    expect(COST_CARDS(type).map(screenMetric)).toEqual(costs);
    expect(text()).toContain("1,500.00 a year for 300 months");
    expect(section()).not.toBeNull();
    expect(text()).toContain(ADVICE);
    expect(lastLine()).toBe(NEW_LINE);
    expect(text()).not.toContain("Total cost of ownership with payoff");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it.each([
    ["0% rate, DM", mortgage("Diminishing Musharakah", { rate: "0" }), EXAMPLE_TEXT, ["12,900.00", "37,500.00", "350,400.00"]],
    ["0% rate, Murabaha", mortgage("Murabaha", { rate: "0" }), EXAMPLE_TEXT, ["12,900.00", "37,500.00", "350,400.00"]],
    ["1-year term", mortgage("Diminishing Musharakah", { years: "1" }), EXAMPLE_TEXT, ["12,900.00", "1,500.00", "320,900.00"]],
    ["40-year term", mortgage("Diminishing Musharakah", { years: "40" }), EXAMPLE_TEXT, ["12,900.00", "60,000.00", "613,400.00"]],
    ["Takaful 100% a year, 40 years", mortgage("Diminishing Musharakah", { years: "40" }), { takaful: "100" }, ["0.00", "12,000,000.00", "12,540,500.00"]],
    ["every money field at the cap", mortgage("Murabaha"), { processing: "1000000000000", registration: "1000000000000", other: "1000000000000" },
      ["3,000,000,000,000.00", "0.00", "3,000,000,600,000.00"]],
    ["only zeros typed: the total paid", mortgage("Diminishing Musharakah"), { takaful: "0", processing: "0" }, ["0.00", "0.00", "450,500.00"]],
  ] as const)("%s", async (_, inputs, costs, expected) => {
    await runCalculator(spec("Islamic Mortgage"), inputs);
    useCosts(costs);
    expect(COST_CARDS(inputs.type!).map(screenMetric)).toEqual(expected);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("100% down, Level: nothing is financed, so no Takaful", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { down: "100" }));
    chooseLevel();
    useCosts(EXAMPLE_TEXT);
    expect(COST_CARDS("Diminishing Musharakah").map(screenMetric)).toEqual(["12,900.00", "0.00", "312,900.00"]);
    expect(text()).toContain("nothing is financed");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("1,000,000,000,000, Level, Takaful 0.5%, fee 1,000,000,000", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { price: "1000000000000" }));
    chooseLevel();
    useCosts({ takaful: "0.5", processing: "1000000000" });
    expect(screenMetric("Total paid")).toBe("1,603,016,099,620.36");
    expect(COST_CARDS("Diminishing Musharakah").map(screenMetric)).toEqual(["1,000,000,000.00", "125,000,000,000.00", "1,729,016,099,620.36"]);
  });

  it("floating rent (5% years 1-5, 7% after), Equal", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating();
    useCosts(EXAMPLE_TEXT);
    expect(screenMetric("Total paid")).toBe("489,060.00");
    expect(COST_CARDS("Diminishing Musharakah").map(screenMetric)).toEqual(["12,900.00", "37,500.00", "539,460.00"]);
    expect(screenMetric("Rent rate range")).toBe("5.00% to 7.00%");
  });

  it("extra payment 10,000 at month 12, Reduce term: Takaful stops at month 288", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    extraAt("12", "10000");
    useCosts(EXAMPLE_TEXT);
    expect(screenMetric("Total paid")).toBe("438,740.00");
    expect(screenMetric("Term")).toBe("288 months (12 fewer)");
    expect(COST_CARDS("Diminishing Musharakah").map(screenMetric)).toEqual(["12,900.00", "36,000.00", "487,640.00"]);
    expect(text()).toContain("1,500.00 a year for 288 months");
  });

  it.each([
    ["Diminishing Musharakah", "500,900.00", "424,100.00"],
    ["Murabaha", "650,400.00", "627,900.00"],
  ] as const)("early payoff at month 120, %s: the with-payoff line counts Takaful for 120 months", async (type, total, withPayoff) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    payOffAt("120");
    useCosts(EXAMPLE_TEXT);
    expect(screenMetric("Total cost of ownership")).toBe(total);
    expect(screenMetric("Total cost of ownership with payoff")).toBe(withPayoff);
    expect(text()).toContain("total paid with payoff + upfront costs + Takaful for 120 months");
  });

  it("the schedule ends before the payoff month: no with-payoff line", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    extraAt("60", "1000000");
    payOffAt("120");
    useCosts(EXAMPLE_TEXT);
    expect(text()).toContain("The home is already fully yours by month 60.");
    expect(text()).not.toContain("Total cost of ownership with payoff");
    expect(screenMetric("Takaful (as entered) over the term")).toBe("7,500.00");
  });

  it("Compare all: no cost section (Single type view only); the last line follows Costs", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useCosts(EXAMPLE_TEXT);
    act(() => {
      fireEvent.click(page().getByRole("button", { name: "Compare all" }));
    });
    expect(section()).toBeNull();
    const totals = [...document.querySelectorAll(".mortgage-compare-total-row .mortgage-compare-value")].map((cell) => cell.textContent);
    expect(totals).toEqual(["600,000.00", "450,500.00", "450,500.00"]);
    expect(lastLine()).toBe(NEW_LINE);
  });
});

// ---------------- Saved deals, exports, the Vault, the Compare page ----------------

const BASE = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 };
const BEFORE_KEYS = ["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"];
const COST_INPUT_KEYS = ["takafulPercent", "processingFee", "registrationFee", "otherUpfrontCosts"];
const COST_RESULT_KEYS = ["upfrontCosts", "takafulTotal", "totalCostOfOwnership"];

describe("saving", () => {
  it("DM, Equal, every cost: the cost keys after the old inputs and results; whole cents", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const fresh = persisted(await saveToVault());
    useCosts(EXAMPLE_TEXT);
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({ ...BASE, type: "Diminishing Musharakah", takafulPercent: 0.5, processingFee: 2400, registrationFee: 9000, otherUpfrontCosts: 1500 });
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", ...COST_INPUT_KEYS]);
    expect(Object.keys(deal.results)).toEqual([...BEFORE_KEYS, ...COST_RESULT_KEYS]);
    expect([deal.results.upfrontCosts, deal.results.takafulTotal, deal.results.totalCostOfOwnership]).toEqual([12900, 37500, 500900]);
    // Every earlier key is exactly as saved without costs.
    for (const key of BEFORE_KEYS) expect(deal.results[key]).toEqual(fresh.results[key]);
  });

  it("only a processing fee typed (to the cent): only processingFee; Takaful 0", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"), { submit: true });
    useCosts({ processing: "1234.567" });
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "processingFee"]);
    expect(deal.inputs.processingFee).toBe(1234.57);
    expect([deal.results.upfrontCosts, deal.results.takafulTotal, deal.results.totalCostOfOwnership]).toEqual([1234.57, 0, 601234.57]);
  });

  it("Level, floating, payoff, extras and costs together: the cost keys go last; totalCostWithPayoff last", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    chooseFloating();
    payOffAt("60");
    extraAt("12", "10000");
    useCosts(EXAMPLE_TEXT);
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "paymentMethod",
      "rentBasis", "kiborByYear", "marginPercent", "payoffMonth", "extraOnce", "extraOnceMonth", "extraMode", ...COST_INPUT_KEYS,
    ]);
    expect(Object.keys(deal.results)).toEqual([...BEFORE_KEYS, "payoffAmount", "payoffSaving", "extraSaving", ...COST_RESULT_KEYS, "totalCostWithPayoff"]);
    expect(JSON.stringify(deal.results)).not.toMatch(/\.\d{3,}/);
  });

  it("DM, payoff at month 120: totalCostWithPayoff 424100", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    payOffAt("120");
    useCosts(EXAMPLE_TEXT);
    const deal = persisted(await saveToVault());
    expect([deal.results.totalCostOfOwnership, deal.results.totalCostWithPayoff]).toEqual([500900, 424100]);
  });

  it.each(["Murabaha", "Diminishing Musharakah", "Ijara"])("%s: turning costs on and off again saves exactly the deal without costs", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    const fresh = persisted(await saveToVault());
    useCosts(EXAMPLE_TEXT);
    act(() => {
      fireEvent.click(toggle()!);
    });
    const again = persisted(await saveToVault());
    expect(again.inputs).toEqual(fresh.inputs);
    expect(again.results).toEqual(fresh.results);
    expect(JSON.stringify(again.results)).toBe(JSON.stringify(fresh.results));
    expect(Object.keys(again.results)).toEqual(BEFORE_KEYS);
  });
});

async function exportedText() {
  const exported = await clickExports();
  const out = await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
  const excel: string[] = [];
  out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
  return { exported, pdf: out.pdf.pages.join(" "), csv: out.csv.map(({ raw }) => raw).join("\n"), excel: excel.join("\n") };
}

describe("exports", () => {
  it("Ijara, every cost: the input and result rows after the earlier rows; no new table", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    const before = await clickExports();
    useCosts(EXAMPLE_TEXT);
    const exported = await clickExports();
    expect(exported.pdf.inputs).toEqual([
      ...before.pdf.inputs,
      { label: "Takaful (as entered) per year (% of property price)", value: 0.5, format: "percent" },
      { label: "Processing fee", value: 2400, format: "money" },
      { label: "Registration and stamp duty", value: 9000, format: "money" },
      { label: "Other upfront costs", value: 1500, format: "money" },
    ]);
    expect(exported.pdf.results).toEqual([
      ...before.pdf.results,
      { label: "Upfront costs", value: 12900, format: "money" },
      { label: "Takaful (as entered) over the term", value: 37500, format: "money" },
      { label: "Total cost of ownership", value: 500900, format: "money" },
    ]);
    expect(exported.pdf.tables).toEqual(before.pdf.tables);
    expect(exported.pdf.pdfOnlyTables).toBeUndefined();
    expect(exported.csv.data.tables).toHaveLength(1);
  });

  it("Ijara, every cost: the rows are printed in the PDF, CSV and Excel files", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    useCosts(EXAMPLE_TEXT);
    const { pdf, csv, excel } = await exportedText();
    for (const place of [pdf, csv, excel]) {
      for (const part of ["Takaful (as entered) per year (% of property price)", "Processing fee", "Registration and stamp duty", "Other upfront costs",
        "Upfront costs", "Takaful (as entered) over the term", "Total cost of ownership"]) {
        expect(place).toContain(part);
      }
      expect(place).not.toMatch(BAD_TEXT);
    }
    expect(pdf).toContain("500,900.00");
    expect(csv).toContain("500900");
    expect(excel).toContain("500,900.00");
  });

  it("Murabaha, payoff at month 120, Takaful only: Takaful row and the with-payoff row", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    payOffAt("120");
    useCosts({ takaful: "0.5" });
    const { exported } = await exportedText();
    expect(exported.pdf.inputs.at(-1)).toEqual({ label: "Takaful per year (% of property price)", value: 0.5, format: "percent" });
    expect(exported.pdf.results.slice(-4)).toEqual([
      { label: "Upfront costs", value: 0, format: "money" },
      { label: "Takaful over the term", value: 37500, format: "money" },
      { label: "Total cost of ownership", value: 637500, format: "money" },
      { label: "Total cost of ownership with payoff at month 120", value: 615000, format: "money" },
    ]);
  });

  it("deals without costs export exactly as before; old and damaged deals add nothing", () => {
    const old = { ...BASE, type: "Diminishing Musharakah" };
    const results = { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: [] };
    const report = calculatorReportFor("Islamic Mortgage", old, results)!;
    for (const [inputs, extra] of [
      [{ ...old, takafulPercent: 0.5, processingFee: 2400 }, {}],
      [old, { upfrontCosts: 12900, takafulTotal: 37500 }],
      [old, { totalCostOfOwnership: "500900" }],
      [old, { totalCostOfOwnership: Number.NaN }],
      [old, { totalCostWithPayoff: 424100 }],
    ] as const) {
      const other = calculatorReportFor("Islamic Mortgage", inputs, { ...results, ...extra })!;
      expect({ ...other, fileName: "" }).toEqual({ ...report, fileName: "" });
    }
    // A cost deal with damaged parts: only what was saved well, never NaN; no payoff month, no payoff row.
    const damaged = calculatorReportFor("Islamic Mortgage", { ...old, processingFee: "x", registrationFee: 9000 },
      { ...results, totalCostOfOwnership: 459500, totalCostWithPayoff: 1 })!;
    expect(damaged.inputs.slice(5)).toEqual([{ label: "Registration and stamp duty", value: 9000, format: "money" }]);
    expect(damaged.results.slice(3).map((row) => row.label)).toEqual(["Upfront costs", "Takaful (as entered) over the term", "Total cost of ownership"]);
  });
});

describe("the Vault and the Compare page", () => {
  it("a costs deal: the Vault card shows the same four items; the Vault export equals the live export", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    useCosts(EXAMPLE_TEXT);
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    renderVault([deal]);
    const card = dealCard(deal.title);
    const shown = [...card.getByText("totalPaid").closest("dl")!.querySelectorAll("dt")].map((dt) => dt.textContent);
    expect(shown).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "totalProfitOrRent"]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
  });

  it("the Compare page shows a costs deal next to one without", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const plain = { ...persisted(await saveToVault()), id: "plain-deal", title: "Mortgage - no costs" };
    useCosts(EXAMPLE_TEXT);
    const withCosts = { ...persisted(await saveToVault()), id: "costs-deal", title: "Mortgage - with costs" };
    cleanup();
    captured.vaultDeals.length = 0;
    captured.vaultDeals.push(plain, withCosts);
    render(
      <MemoryRouter initialEntries={[`/compare?ids=${plain.id},${withCosts.id}`]}>
        <ComparePage />
      </MemoryRouter>,
    );
    expect(page().getAllByRole("columnheader", { name: "Mortgage - with costs" }).length).toBeGreaterThan(0);
    expect(text()).toContain("450,500");
    expect(text()).not.toContain("[object Object]");
    expect(text()).not.toMatch(BAD_TEXT);
    captured.vaultDeals.length = 0;
  });
});
