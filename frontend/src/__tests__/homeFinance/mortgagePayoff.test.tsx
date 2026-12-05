import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import ComparePage from "../../features/phase18/pages/ComparePage";
import { calculatorReportFor } from "../../lib/calculatorReports";
import {
  earlyPayoff,
  homeFinanceFloatingSchedule,
  homeFinanceLevelSchedule,
  homeFinanceSchedule,
  payoffInputErrors,
  totalRent,
  yearlyRentRates,
  type HomeFinanceRow,
  type HomeFinanceType,
} from "../../lib/homeFinance";
import { captured } from "../helpers/capture";
import { clickExports, runCalculator, saveToVault, screenMetric, screenTableRows, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 144B: early payoff on the Islamic Mortgage page (all three finance types). Every expected
 * value was checked outside the app two ways (floating point in JavaScript, exact fractions in
 * Python) before these tests were written.
 */

const IBRA = "In Murabaha the sale price is fixed. Any discount (ibra) for paying early is at the bank's choice and is not included here.";
const COMPARE_LINE = "Early payoff and extra payments are not included here.";
const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = () => document.body.textContent ?? "";
const rising = (years: number) => Array.from({ length: years }, (_, index) => 3 + 0.5 * index);

// ---------------- The maths ----------------

type Case = [string, number, number, number, HomeFinanceType, (financed: number) => HomeFinanceRow[], number, string[]];
// name, price, down %, years, type, schedule, payoff month,
// Ijara / DM: [payoff, rent saved, paid up to X, total with payoff, full-term total paid]
// Murabaha: [remaining, cost portion, profit portion, paid up to X, total with payoff]
const CASES: Case[] = [
  ["defaults, Equal, month 60", 300000, 20, 25, "Diminishing Musharakah", (f) => homeFinanceSchedule(f, 5, 25, "Diminishing Musharakah"), 60,
    ["192,000.00", "96,400.00", "102,100.00", "354,100.00", "450,500.00"]],
  ["defaults, Equal, month 120", 300000, 20, 25, "Ijara", (f) => homeFinanceSchedule(f, 5, 25, "Ijara"), 120,
    ["144,000.00", "54,300.00", "192,200.00", "396,200.00", "450,500.00"]],
  ["defaults, Equal, month 299", 300000, 20, 25, "Diminishing Musharakah", (f) => homeFinanceSchedule(f, 5, 25, "Diminishing Musharakah"), 299,
    ["800.00", "3.33", "389,696.67", "450,496.67", "450,500.00"]],
  ["defaults, Level, month 60", 300000, 20, 25, "Diminishing Musharakah", (f) => homeFinanceLevelSchedule(f, 5, 25), 60,
    ["212,592.16", "124,130.26", "84,181.20", "356,773.36", "480,903.62"]],
  ["defaults, rising KIBOR, Equal, month 120", 300000, 20, 25, "Diminishing Musharakah",
    (f) => homeFinanceFloatingSchedule(f, yearlyRentRates(rising(25), 1.5), 25, "equal"), 120,
    ["144,000.00", "127,740.00", "221,910.00", "425,910.00", "553,650.00"]],
  ["defaults, rising KIBOR, Level, month 120", 300000, 20, 25, "Ijara",
    (f) => homeFinanceFloatingSchedule(f, yearlyRentRates(rising(25), 1.5), 25, "level"), 120,
    ["187,569.07", "217,597.49", "194,979.00", "442,548.07", "660,145.56"]],
  ["0% rate, Equal, month 60", 300000, 20, 25, "Diminishing Musharakah", (f) => homeFinanceSchedule(f, 0, 25, "Diminishing Musharakah"), 60,
    ["192,000.00", "0.00", "48,000.00", "300,000.00", "300,000.00"]],
  ["100% down, Equal, month 60", 300000, 100, 25, "Diminishing Musharakah", (f) => homeFinanceSchedule(f, 5, 25, "Diminishing Musharakah"), 60,
    ["0.00", "0.00", "0.00", "300,000.00", "300,000.00"]],
  ["50,000, 10% down, 3%, 1 year, Level, month 6", 50000, 10, 1, "Ijara", (f) => homeFinanceLevelSchedule(f, 3, 1), 6,
    ["22,668.50", "198.75", "22,867.32", "50,535.82", "50,734.57"]],
  ["1,000,000,000,000, 0% down, 50%, 1 year, Level, month 6", 1e12, 0, 1, "Ijara", (f) => homeFinanceLevelSchedule(f, 50, 1), 6,
    ["560,928,694,733.41", "84,582,016,500.48", "645,510,711,233.88", "1,206,439,405,967.29", "1,291,021,422,467.77"]],
  ["Murabaha defaults, month 60", 300000, 20, 25, "Murabaha", (f) => homeFinanceSchedule(f, 5, 25, "Murabaha"), 60,
    ["432,000.00", "192,000.00", "240,000.00", "108,000.00", "600,000.00"]],
  ["Murabaha 50,000, 10% down, 3%, 1 year, month 6", 50000, 10, 1, "Murabaha", (f) => homeFinanceSchedule(f, 3, 1, "Murabaha"), 6,
    ["23,175.00", "22,500.00", "675.00", "23,175.00", "51,350.00"]],
];

describe("earlyPayoff (the checked values)", () => {
  it.each(CASES)("%s", (_, price, down, years, type, build, month, expected) => {
    const financed = price * (1 - down / 100);
    const downAmount = price * down / 100;
    const rows = build(financed);
    const payoff = earlyPayoff(rows, month, type, downAmount)!;
    expect(payoff.ended).toBe(false);
    expect(payoff.endMonth).toBe(years * 12);
    const fullTerm = downAmount + financed + totalRent(rows);
    if (type === "Murabaha") {
      expect([payoff.payoffAmount, payoff.costPortion, payoff.profitPortion, payoff.paidToMonth, payoff.totalWithPayoff].map(money)).toEqual(expected);
      expect(payoff.saving).toBeNull();
      // The price is fixed: paying off early pays the same total.
      expect(money(payoff.totalWithPayoff)).toBe(money(fullTerm));
      expect(money(payoff.costPortion + payoff.profitPortion)).toBe(money(payoff.payoffAmount));
    } else {
      expect([payoff.payoffAmount, payoff.saving!, payoff.paidToMonth, payoff.totalWithPayoff, fullTerm].map(money)).toEqual(expected);
      // Rent saved = the full-term total paid - the total paid with payoff.
      expect(money(fullTerm - payoff.totalWithPayoff)).toBe(money(payoff.saving!));
      expect(payoff.costPortion).toBe(payoff.payoffAmount);
    }
  });

  it("a payoff month at or after the schedule's end: ended, nothing left to pay off (for 144C's shorter schedules)", () => {
    const rows = homeFinanceSchedule(240000, 5, 1, "Ijara");
    const at = earlyPayoff(rows, 12, "Ijara", 60000)!;
    expect([at.ended, at.endMonth, at.payoffAmount, at.saving, at.costPortion, at.profitPortion]).toEqual([true, 12, 0, 0, 0, 0]);
    expect(earlyPayoff(rows, 20, "Murabaha", 0)!.saving).toBeNull();
  });

  it("no rows or an unusable month gives null; the down payment is never negative", () => {
    expect(earlyPayoff([], 1, "Ijara", 0)).toBeNull();
    const rows = homeFinanceSchedule(240000, 5, 25, "Ijara");
    for (const month of [0, -1, 1.5, Number.NaN]) expect(earlyPayoff(rows, month, "Ijara", 60000)).toBeNull();
    expect(earlyPayoff(rows, 60, "Ijara", -5)!.totalWithPayoff).toBe(earlyPayoff(rows, 60, "Ijara", 0)!.totalWithPayoff);
  });

  it("payoffInputErrors: blank, not a whole number, below 1, beyond n - 1; nothing when the term is not usable", () => {
    expect(payoffInputErrors("60", 25)).toEqual([]);
    expect(payoffInputErrors("1", 25)).toEqual([]);
    expect(payoffInputErrors("299", 25)).toEqual([]);
    expect(payoffInputErrors(" ", 25)).toEqual(["Enter the month you would pay off (1 to 299)."]);
    for (const value of ["12.5", "0", "-3", "300", "abc"]) {
      expect(payoffInputErrors(value, 25)).toEqual(["The payoff month must be a whole number from 1 to 299."]);
    }
    expect(payoffInputErrors("12", 1)).toEqual(["The payoff month must be a whole number from 1 to 11."]);
    expect(payoffInputErrors("", 1)).toEqual(["Enter the month you would pay off (1 to 11)."]);
    expect(payoffInputErrors("", 0)).toEqual([]);
    expect(payoffInputErrors("", 50)).toEqual([]);
    expect(payoffInputErrors("", Number.NaN)).toEqual([]);
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const toggle = () => page().getByRole("button", { name: "Early payoff" }) as HTMLButtonElement;
const monthField = () => page().queryByLabelText(/^Early payoff month/) as HTMLInputElement | null;
function payOffAt(month: string) {
  act(() => {
    fireEvent.click(toggle());
  });
  act(() => {
    fireEvent.change(monthField()!, { target: { value: month } });
  });
}
const chooseLevel = () => act(() => {
  fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: "Level monthly payment" }));
});
const setField = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
function chooseRisingFloating() {
  act(() => {
    fireEvent.click(within(page().getByRole("group", { name: "Rent basis" })).getByRole("button", { name: "Floating (KIBOR + margin)" }));
  });
  act(() => {
    setField(/^Starting KIBOR/, "3");
    setField(/^Margin over KIBOR/, "1.5");
    rising(25).slice(1).forEach((value, index) => setField(new RegExp(`^KIBOR year ${index + 2} \\(`), String(value)));
  });
}
const messages = () => [...document.querySelectorAll("ul.mortgage-validation-list li")].map((li) => li.textContent);
const section = () => page().queryByRole("region", { name: "Early payoff" });
const payoffCards = (month: number) =>
  [`Payoff amount at month ${month}`, "Rent saved", `Paid up to month ${month}`, "Total paid with payoff"].map(screenMetric);
const murabahaCards = (month: number) => [`Remaining amount at month ${month}`, "Cost portion", "Profit portion"].map(screenMetric);
const ownershipLine = (month: number) => `With early payoff at month ${month} you own 100% of the home from month ${month}.`;

describe("the Early payoff toggle and field", () => {
  it.each(["Diminishing Musharakah", "Ijara", "Murabaha"])("%s: off by default; the page is exactly as before", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(toggle().getAttribute("type")).toBe("button");
    expect(toggle().classList.contains("go")).toBe(false);
    expect(monthField()).toBeNull();
    expect(section()).toBeNull();
    expect(text()).not.toContain("Payoff amount");
    expect(document.querySelectorAll("button.go")).toHaveLength(1);
    // Each old field is still found once by its own label.
    for (const label of Object.values(spec("Islamic Mortgage").fields)) expect(page().getAllByLabelText(label)).toHaveLength(1);
  });

  it("turning it on shows the field (blank: one message, no results, Save off); turning it off brings the page back", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    act(() => {
      fireEvent.click(toggle());
    });
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(monthField()).not.toBeNull();
    expect(messages()).toEqual(["Enter the month you would pay off (1 to 299)."]);
    expect(document.querySelector(".special-calculator-summary")).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      fireEvent.click(toggle());
    });
    expect(monthField()).toBeNull();
    expect(messages()).toEqual([]);
    expect(screenMetric("Total paid")).toBe("450,500.00");
  });

  it.each([
    ["not a whole number", "12.5", "25", "The payoff month must be a whole number from 1 to 299."],
    ["below 1", "0", "25", "The payoff month must be a whole number from 1 to 299."],
    ["negative", "-3", "25", "The payoff month must be a whole number from 1 to 299."],
    ["the last month (beyond n - 1)", "300", "25", "The payoff month must be a whole number from 1 to 299."],
    ["beyond n - 1 on a 1-year term", "12", "1", "The payoff month must be a whole number from 1 to 11."],
  ])("%s: one message, no results", async (_, month, years, message) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { years }));
    payOffAt(month);
    expect(messages()).toEqual([message]);
    expect(section()).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shortening the term past the payoff month gives the message; the 143A tenure message still works", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    payOffAt("200");
    expect(payoffCards(200)[0]).toBe(money(240000 - 200 * 800));
    act(() => {
      setField(spec("Islamic Mortgage").fields.years, "15");
    });
    expect(messages()).toEqual(["The payoff month must be a whole number from 1 to 179."]);
    act(() => {
      setField(spec("Islamic Mortgage").fields.years, "50");
    });
    expect(messages()).toEqual(["The tenure must be a whole number of years, from 1 to 40."]);
  });
});

describe("early payoff on the page", () => {
  it("defaults, Diminishing Musharakah, month 60: the cards, the ownership line; the schedule and every card unchanged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    const before = { rows: screenTableRows(), cards: ["First monthly payment", "Last monthly payment", "Total rent", "Total paid", "Annual rate (monthly compounding)", "True effective annual rate", "Ownership after 5 / 10 / 15 years"].map(screenMetric) };
    payOffAt("60");
    expect(payoffCards(60)).toEqual(["192,000.00", "96,400.00", "102,100.00", "354,100.00"]);
    expect(text()).toContain("Paying off at the end of month 60, after that month's payment, compared with keeping the same deal to the end.");
    expect(text()).toContain(ownershipLine(60));
    expect(screenTableRows()).toEqual(before.rows);
    expect(["First monthly payment", "Last monthly payment", "Total rent", "Total paid", "Annual rate (monthly compounding)", "True effective annual rate", "Ownership after 5 / 10 / 15 years"].map(screenMetric)).toEqual(before.cards);
    expect(text()).not.toContain(IBRA);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it.each([
    ["Ijara, month 120", "Ijara", {}, "120", ["144,000.00", "54,300.00", "192,200.00", "396,200.00"]],
    ["DM, month 299", "Diminishing Musharakah", {}, "299", ["800.00", "3.33", "389,696.67", "450,496.67"]],
    ["0% rate, month 60", "Diminishing Musharakah", { rate: "0" }, "60", ["192,000.00", "0.00", "48,000.00", "300,000.00"]],
    ["1,000,000,000,000 at 50%, 1 year, Equal Ijara, month 6", "Ijara", { price: "1000000000000", down: "0", rate: "50", years: "1" }, "6", null],
  ] as const)("%s", async (_, type, extra, month, expected) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type, extra));
    payOffAt(month);
    if (expected) expect(payoffCards(Number(month))).toEqual(expected);
    // Ijara has no ownership section, so no ownership line.
    if (type === "Ijara") expect(text()).not.toContain("you own 100% of the home");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("Level, defaults, month 60", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    payOffAt("60");
    expect(payoffCards(60)).toEqual(["212,592.16", "124,130.26", "84,181.20", "356,773.36"]);
    expect(screenMetric("Total paid")).toBe("480,903.62");
  });

  it("Level, 50,000 / 10% / 3% / 1 year, month 6, and 1,000,000,000,000 at 50%, month 6", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara", { price: "50000", down: "10", rate: "3", years: "1" }));
    chooseLevel();
    payOffAt("6");
    expect(payoffCards(6)).toEqual(["22,668.50", "198.75", "22,867.32", "50,535.82"]);
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara", { price: "1000000000000", down: "0", rate: "50", years: "1" }));
    chooseLevel();
    payOffAt("6");
    expect(payoffCards(6)).toEqual(["560,928,694,733.41", "84,582,016,500.48", "645,510,711,233.88", "1,206,439,405,967.29"]);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("floating rent (rising KIBOR), Equal then Level, month 120", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseRisingFloating();
    payOffAt("120");
    expect(payoffCards(120)).toEqual(["144,000.00", "127,740.00", "221,910.00", "425,910.00"]);
    expect(screenMetric("Rent rate range")).toBe("4.50% to 16.50%");
    chooseLevel();
    expect(payoffCards(120)).toEqual(["187,569.07", "217,597.49", "194,979.00", "442,548.07"]);
  });

  it("100% down: 0.00 and Nothing is financed", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { down: "100" }));
    payOffAt("60");
    expect(payoffCards(60)).toEqual(["0.00", "0.00", "0.00", "300,000.00"]);
    expect(text()).toContain("Nothing is financed.");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("Murabaha, month 60: the remaining amount, its split and the note; no saved figure", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    payOffAt("60");
    expect(murabahaCards(60)).toEqual(["432,000.00", "192,000.00", "240,000.00"]);
    expect(text()).toContain(IBRA);
    for (const absent of ["Rent saved", "Payoff amount at month", "Total paid with payoff", "you own 100% of the home"]) expect(text()).not.toContain(absent);
    expect(screenMetric("Total profit")).toBe("300,000.00");
  });

  it("Murabaha, 50,000 / 10% / 3% / 1 year, month 6", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha", { price: "50000", down: "10", rate: "3", years: "1" }));
    payOffAt("6");
    expect(murabahaCards(6)).toEqual(["23,175.00", "22,500.00", "675.00"]);
  });
});

describe("Compare all with early payoff", () => {
  const showCompare = () => act(() => {
    fireEvent.click(page().getByRole("button", { name: "Compare all" }));
  });

  it("the line under the export note; the table is unchanged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    payOffAt("60");
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe(COMPARE_LINE);
    const totals = [...document.querySelectorAll(".mortgage-compare-total-row .mortgage-compare-value")].map((cell) => cell.textContent);
    expect(totals).toEqual(["600,000.00", "450,500.00", "450,500.00"]);
  });

  it("with Level: the Level line, then the payoff line", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    payOffAt("60");
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe(
      `Ijara and Diminishing Musharakah use the Level monthly payment here. Murabaha is unchanged. ${COMPARE_LINE}`,
    );
  });

  it("without payoff: no line", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")).toBeNull();
  });
});

// ---------------- Saved deals, exports, the Vault and the Compare page ----------------

const BASE = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 };
const BEFORE_KEYS = ["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"];

describe("saving", () => {
  it("DM, Equal, month 60: payoffMonth after the old inputs; payoffAmount and payoffSaving after the old results", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const fresh = persisted(await saveToVault());
    payOffAt("60");
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({ ...BASE, type: "Diminishing Musharakah", payoffMonth: 60 });
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "payoffMonth"]);
    expect(Object.keys(deal.results)).toEqual([...BEFORE_KEYS, "payoffAmount", "payoffSaving"]);
    expect([deal.results.payoffAmount, deal.results.payoffSaving]).toEqual([192000, 96400]);
    // Every earlier result is exactly as a deal without payoff saves it.
    const { payoffAmount: _a, payoffSaving: _s, ...rest } = deal.results;
    expect(rest).toEqual(fresh.results);
  });

  it("Murabaha, month 60: payoffAmount only (432000), no payoffSaving", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"), { submit: true });
    payOffAt("60");
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({ ...BASE, type: "Murabaha", payoffMonth: 60 });
    expect(Object.keys(deal.results)).toEqual([...BEFORE_KEYS, "payoffAmount"]);
    expect(deal.results.payoffAmount).toBe(432000);
  });

  it("Level Ijara with floating rent, month 120: payoffMonth after the 144A keys; whole cents", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    chooseLevel();
    chooseRisingFloating();
    payOffAt("120");
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "rentOnRemaining", "paymentMethod",
      "rentBasis", "kiborByYear", "marginPercent", "payoffMonth",
    ]);
    expect([deal.results.payoffAmount, deal.results.payoffSaving]).toEqual([187569.07, 217597.49]);
  });

  it("rising KIBOR, Equal: payoffSaving is whole cents (127740, not a running total)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseRisingFloating();
    payOffAt("120");
    const deal = persisted(await saveToVault());
    expect([deal.results.payoffAmount, deal.results.payoffSaving]).toEqual([144000, 127740]);
    for (const value of [deal.results.payoffAmount, deal.results.payoffSaving]) expect(JSON.stringify(value)).not.toMatch(/\.\d{3,}/);
  });

  it.each(["Diminishing Musharakah", "Murabaha"])("%s: turning payoff on and off again saves exactly the deal without payoff", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    const fresh = persisted(await saveToVault());
    payOffAt("60");
    act(() => {
      fireEvent.click(toggle());
    });
    const again = persisted(await saveToVault());
    expect(again.inputs).toEqual(fresh.inputs);
    expect(again.results).toEqual(fresh.results);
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
  it("DM, month 60: one input row and two result rows in the PDF, CSV and Excel", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    const before = await clickExports();
    payOffAt("60");
    const { exported, pdf, csv, excel } = await exportedText();
    expect(exported.pdf.inputs).toEqual([...before.pdf.inputs, { label: "Early payoff after month", value: 60, format: "number", decimals: 0 }]);
    expect(exported.pdf.results).toEqual([
      ...before.pdf.results,
      { label: "Payoff amount at month 60", value: 192000, format: "money" },
      { label: "Rent saved by paying off early", value: 96400, format: "money" },
    ]);
    expect(exported.pdf.tables).toEqual(before.pdf.tables);
    expect(exported.pdf.subtitle).toBe(before.pdf.subtitle);
    for (const place of [pdf, csv, excel]) {
      expect(place).toContain("Early payoff after month");
      expect(place).toContain("Payoff amount at month 60");
      expect(place).toContain("Rent saved by paying off early");
      expect(place).not.toContain(IBRA);
      expect(place).not.toMatch(BAD_TEXT);
    }
    expect(pdf).toContain("192,000.00");
    expect(csv).toContain("192000.00");
    expect(excel).toContain("96,400.00");
  });

  it("Murabaha, month 60: Remaining amount and a Note row with the ibra text", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    payOffAt("60");
    const { exported, pdf, csv, excel } = await exportedText();
    expect(exported.pdf.results.slice(-2)).toEqual([
      { label: "Remaining amount at month 60", value: 432000, format: "money" },
      { label: "Note", value: IBRA, format: "text" },
    ]);
    for (const place of [pdf, csv, excel]) {
      expect(place).toContain("Remaining amount at month 60");
      expect(place).not.toContain("Rent saved");
    }
    expect(csv).toContain("ibra");
    expect(excel).toContain("ibra");
  });

  it("deals without payoff export exactly as before; old and damaged deals add nothing", () => {
    const old = { ...BASE, type: "Diminishing Musharakah" };
    const results = { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: [] };
    const report = calculatorReportFor("Islamic Mortgage", old, results)!;
    expect(report.inputs).toHaveLength(5);
    expect(report.results).toHaveLength(3);
    for (const [inputs, extra] of [
      [{ ...old, payoffMonth: 60 }, {}],
      [old, { payoffAmount: 192000, payoffSaving: 96400 }],
      [{ ...old, payoffMonth: "60" }, { payoffAmount: 192000 }],
      [{ ...old, payoffMonth: 0 }, { payoffAmount: 192000 }],
    ] as const) {
      const other = calculatorReportFor("Islamic Mortgage", inputs, { ...results, ...extra })!;
      expect({ ...other, fileName: "" }).toEqual({ ...report, fileName: "" });
    }
  });
});

describe("the Vault and the Compare page", () => {
  it("a payoff deal: the Vault card shows the same four items as before; the Vault export equals the live export", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    payOffAt("60");
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    renderVault([deal]);
    const card = dealCard(deal.title);
    const shown = Object.fromEntries([...card.getByText("totalPaid").closest("dl")!.querySelectorAll("div")].map((div) => [
      div.querySelector("dt")!.textContent, div.querySelector("dd")!.textContent,
    ]));
    expect(Object.keys(shown)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "totalProfitOrRent"]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
  });

  it("the Compare page shows a payoff deal next to one without", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const plain = { ...persisted(await saveToVault()), id: "plain-deal", title: "Mortgage - to the end" };
    payOffAt("60");
    const early = { ...persisted(await saveToVault()), id: "payoff-deal", title: "Mortgage - paid off early" };
    cleanup();
    captured.vaultDeals.length = 0;
    captured.vaultDeals.push(plain, early);
    render(
      <MemoryRouter initialEntries={[`/compare?ids=${plain.id},${early.id}`]}>
        <ComparePage />
      </MemoryRouter>,
    );
    expect(page().getAllByRole("columnheader", { name: "Mortgage - paid off early" }).length).toBeGreaterThan(0);
    expect(text()).not.toContain("[object Object]");
    expect(text()).not.toMatch(BAD_TEXT);
    captured.vaultDeals.length = 0;
  });
});
