import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import ComparePage from "../../features/phase18/pages/ComparePage";
import { calculatorReportFor } from "../../lib/calculatorReports";
import {
  INCOME_MAX,
  compareAllFloating,
  compareAllFor,
  compareCosts,
  highestPayment,
  homeFinanceFloatingSchedule,
  incomeInputErrors,
  kiborByYear,
  paymentToIncome,
  yearlyRentRates,
  type CostInputs,
} from "../../lib/homeFinance";
import { captured } from "../helpers/capture";
import { clickExports, runCalculator, saveToVault, screenMetric, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 145B: monthly income (payment as % of income, with the 40% warning) on the Islamic
 * Mortgage page, and the cost and income rows of Compare all. Every expected value was checked
 * outside the app (a separate script) and against the app's own functions before these tests were
 * written.
 */

const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = () => document.body.textContent ?? "";
const EXAMPLE: CostInputs = { takafulPercent: 0.5, processingFee: 2400, registrationFee: 9000, otherUpfrontCosts: 1500 };
const WARNING = "Your monthly payment is above 40% of your income. Check affordability with your bank.";
const ADVICE = "For illustration only, not financial advice. Check all costs and terms with your bank.";
const floatingRates = () => yearlyRentRates(kiborByYear(3, ["", "", "", "", "5"], 25), 2);

// ---------------- The maths ----------------

describe("paymentToIncome (the checked values)", () => {
  it.each([
    ["Murabaha or Equal, income 6,000", 1800, 6000, 30, false],
    ["Murabaha or Equal, income 4,000", 1800, 4000, 45, true],
    ["Level, income 6,000", 1403.02, 6000, 23.38, false],
    ["Level, income 4,000", 1403.02, 4000, 35.08, false],
    ["exactly 40.00% (income 4,500): no warning", 1800, 4500, 40, false],
    ["just above, 40.01% (income 4,499): the warning", 1800, 4499, 40.01, true],
    ["income 4,499.99 is 40.00% to 2 decimals: no warning", 1800, 4499.99, 40, false],
    ["floating, highest 1,920.00, income 4,800: exactly 40.00%", 1920, 4800, 40, false],
    ["floating, income 4,799: 40.01%", 1920, 4799, 40.01, true],
    ["0% rate, 800.00, income 6,000", 800, 6000, 13.33, false],
    ["100% down, payment 0.00", 0, 6000, 0, false],
    ["the largest income", 1800, INCOME_MAX, 0, false],
  ] as const)("%s", (_, payment, income, percent, above) => {
    expect(paymentToIncome(payment, income)).toEqual({ percent, above });
  });

  it("no income, or values that are not usable: null, never NaN", () => {
    for (const [payment, income] of [[1800, 0], [1800, -6000], [1800, Number.NaN], [Number.NaN, 6000], [1800, 0.004]]) {
      expect(paymentToIncome(payment, income)).toBeNull();
    }
  });

  it("highestPayment: floating rent's highest payment is 1,920.00 at month 61, not month 1", () => {
    const rows = homeFinanceFloatingSchedule(240000, floatingRates(), 25, "equal");
    const payments = rows.map((row) => row.payment);
    expect(money(payments[0])).toBe("1,800.00");
    expect(money(highestPayment(payments))).toBe("1,920.00");
    expect(payments.indexOf(highestPayment(payments)) + 1).toBe(61);
    expect(highestPayment([])).toBe(0);
    expect(highestPayment([Number.NaN, 5, Infinity])).toBe(5);
  });
});

describe("incomeInputErrors", () => {
  it.each([
    ["blank: the feature is off", "", []],
    ["spaces only", "  ", []],
    ["6,000", "6000", []],
    ["the cap", "1000000000000", []],
    ["0", "0", ["The monthly income must be above 0, or leave it blank."]],
    ["negative", "-6000", ["The monthly income must be above 0, or leave it blank."]],
    ["not a number", "abc", ["The monthly income must be above 0, or leave it blank."]],
    ["above the cap", "1000000000001", ["The monthly income must be at most 1,000,000,000,000."]],
  ] as const)("%s", (_, value, expected) => {
    expect(incomeInputErrors(value)).toEqual(expected);
  });
});

describe("compareCosts (the Compare all rows)", () => {
  const rows = (entries: ReturnType<typeof compareAllFor>, down: number, costs: CostInputs | null, income: number | null) =>
    compareCosts(entries, 300000, down, costs, income).map((row) => [
      row.type,
      row.costs ? money(row.costs.upfront) : null,
      row.costs ? money(row.costs.takaful) : null,
      row.totalCost !== null ? money(row.totalCost) : null,
      row.income ? `${row.income.percent.toFixed(2)}${row.income.above ? "!" : ""}` : null,
    ]);

  it("defaults, Equal, costs and income 6,000", () => {
    expect(rows(compareAllFor(300000, 20, 5, 25, "equal"), 20, EXAMPLE, 6000)).toEqual([
      ["Murabaha", "12,900.00", "37,500.00", "650,400.00", "30.00"],
      ["Ijara", "12,900.00", "37,500.00", "500,900.00", "30.00"],
      ["Diminishing Musharakah", "12,900.00", "37,500.00", "500,900.00", "30.00"],
    ]);
  });

  it("defaults, Equal, income 4,000 only: no cost figures; every type above 40%", () => {
    expect(rows(compareAllFor(300000, 20, 5, 25, "equal"), 20, null, 4000)).toEqual([
      ["Murabaha", null, null, null, "45.00!"],
      ["Ijara", null, null, null, "45.00!"],
      ["Diminishing Musharakah", null, null, null, "45.00!"],
    ]);
  });

  it("defaults, Level, costs and income 6,000", () => {
    expect(rows(compareAllFor(300000, 20, 5, 25, "level"), 20, EXAMPLE, 6000)).toEqual([
      ["Murabaha", "12,900.00", "37,500.00", "650,400.00", "30.00"],
      ["Ijara", "12,900.00", "37,500.00", "531,303.62", "23.38"],
      ["Diminishing Musharakah", "12,900.00", "37,500.00", "531,303.62", "23.38"],
    ]);
  });

  it("floating rent (5% then 7%), Equal, costs and income 4,800: Murabaha uses the year-1 rate", () => {
    expect(rows(compareAllFloating(300000, 20, floatingRates(), 25, "equal"), 20, EXAMPLE, 4800)).toEqual([
      ["Murabaha", "12,900.00", "37,500.00", "650,400.00", "37.50"],
      ["Ijara", "12,900.00", "37,500.00", "539,460.00", "40.00"],
      ["Diminishing Musharakah", "12,900.00", "37,500.00", "539,460.00", "40.00"],
    ]);
  });

  it("0% rate and 100% down", () => {
    expect(rows(compareAllFor(300000, 20, 0, 25, "equal"), 20, EXAMPLE, 6000).map((row) => row.slice(3)))
      .toEqual([["350,400.00", "13.33"], ["350,400.00", "13.33"], ["350,400.00", "13.33"]]);
    expect(rows(compareAllFor(300000, 100, 5, 25, "level"), 100, EXAMPLE, 6000).map((row) => row.slice(1)))
      .toEqual(Array.from({ length: 3 }, () => ["12,900.00", "0.00", "312,900.00", "0.00"]));
  });

  it("neither costs nor income: every figure null", () => {
    expect(rows(compareAllFor(300000, 20, 5, 25, "equal"), 20, null, null).every((row) => row.slice(1).every((cell) => cell === null))).toBe(true);
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const INCOME_FIELD = /^Monthly income \(optional\)$/;
const incomeField = () => page().getByLabelText(INCOME_FIELD) as HTMLInputElement;
const setField = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
const typeIncome = (value: string) => act(() => {
  setField(INCOME_FIELD, value);
});
const messages = () => [...document.querySelectorAll("ul.mortgage-validation-list li")].map((li) => li.textContent);
const card = () => document.querySelector(".mortgage-income-card");
const warnings = () => [...document.querySelectorAll(".mortgage-income-warning")].map((p) => p.textContent);
const chooseLevel = () => act(() => {
  fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: "Level monthly payment" }));
});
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
function useCosts() {
  act(() => {
    fireEvent.click(page().getByRole("button", { name: "Costs" }));
  });
  act(() => {
    setField(/^Takaful( \(as entered\))? per year/, "0.5");
    setField(/^Processing fee$/, "2400");
    setField(/^Registration and stamp duty$/, "9000");
    setField(/^Other upfront costs$/, "1500");
  });
}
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
const showCompare = () => act(() => {
  fireEvent.click(page().getByRole("button", { name: "Compare all" }));
});
/** The cells of the Compare all row with this heading, or null when there is no such row. */
function compareRow(label: string): string[] | null {
  const row = [...document.querySelectorAll(".mortgage-compare-table tbody tr")].find((tr) => tr.querySelector("th")?.textContent === label);
  return row ? [...row.querySelectorAll("td")].map((td) => td.textContent!.trim()) : null;
}
const compareRowLabels = () => [...document.querySelectorAll(".mortgage-compare-table tbody th")].map((th) => th.textContent);
const BEFORE_ROWS = [
  "First monthly payment", "Last monthly payment", "Total profit or rent", "Total paid",
  "Annual rate (monthly compounding)", "True effective annual rate", "Ownership",
];

describe("the Monthly income field", () => {
  it.each(["Murabaha", "Diminishing Musharakah", "Ijara"])("%s: blank by default; the page is exactly as before", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(incomeField().value).toBe("");
    expect(card()).toBeNull();
    expect(warnings()).toEqual([]);
    expect(text()).not.toContain("Payment as % of income");
    expect(text()).not.toContain(ADVICE);
    expect(document.querySelectorAll("button.go")).toHaveLength(1);
    for (const label of Object.values(spec("Islamic Mortgage").fields)) expect(page().getAllByLabelText(label)).toHaveLength(1);
  });

  it.each([
    ["0", ["The monthly income must be above 0, or leave it blank."]],
    ["-6000", ["The monthly income must be above 0, or leave it blank."]],
    ["1000000000001", ["The monthly income must be at most 1,000,000,000,000."]],
  ] as const)("income %s: the message, the results hidden, Save off", async (value, expected) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    typeIncome(value);
    expect(messages()).toEqual(expected);
    expect(document.querySelector(".special-calculator-summary")).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    typeIncome("");
    expect(messages()).toEqual([]);
    expect(screenMetric("Total paid")).toBe("450,500.00");
  });

  it("the 143A and 145A messages come first, then the income message", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    act(() => {
      fireEvent.click(page().getByRole("button", { name: "Costs" }));
    });
    act(() => {
      setField(/^Processing fee$/, "-1");
      setField(INCOME_FIELD, "0");
      setField(spec("Islamic Mortgage").fields.years, "50");
    });
    expect(messages()).toEqual([
      "The tenure must be a whole number of years, from 1 to 40.",
      "Processing fee must be from 0 to 1,000,000,000,000.",
      "The monthly income must be above 0, or leave it blank.",
    ]);
  });
});

describe("Payment as % of income on the page", () => {
  it.each([
    ["Murabaha, 6,000", mortgage("Murabaha"), "equal", "6000", "30.00%", "1,800.00", false],
    ["Diminishing Musharakah, 4,000", mortgage("Diminishing Musharakah"), "equal", "4000", "45.00%", "1,800.00", true],
    ["Ijara, Level, 6,000", mortgage("Ijara"), "level", "6000", "23.38%", "1,403.02", false],
    ["Ijara, Level, 4,000", mortgage("Ijara"), "level", "4000", "35.08%", "1,403.02", false],
    ["Murabaha, exactly 40.00% (4,500): no warning", mortgage("Murabaha"), "equal", "4500", "40.00%", "1,800.00", false],
    ["Murabaha, just above (4,499): 40.01% and the warning", mortgage("Murabaha"), "equal", "4499", "40.01%", "1,800.00", true],
    ["0% rate, DM, 6,000", mortgage("Diminishing Musharakah", { rate: "0" }), "equal", "6000", "13.33%", "800.00", false],
    ["100% down, DM, Level, 6,000", mortgage("Diminishing Musharakah", { down: "100" }), "level", "6000", "0.00%", "0.00", false],
  ] as const)("%s", async (_, inputs, method, income, percent, highest, above) => {
    await runCalculator(spec("Islamic Mortgage"), inputs);
    if (method === "level") act(() => {
      fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: "Level monthly payment" }));
    });
    typeIncome(income);
    expect(screenMetric("Payment as % of income")).toBe(percent);
    expect(text()).toContain(`highest monthly payment ${highest} of ${money(Number(income))} income`);
    expect(warnings()).toEqual(above ? [WARNING] : []);
    expect(card()!.classList.contains("is-above")).toBe(above);
    expect(text()).toContain(ADVICE);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("floating rent (5% then 7%), Equal, 4,800: the highest payment 1,920.00 (month 61) is exactly 40.00%", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating();
    typeIncome("4800");
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Payment as % of income")).toBe("40.00%");
    expect(text()).toContain("highest monthly payment 1,920.00 of 4,800.00 income");
    expect(warnings()).toEqual([]);
    typeIncome("4799");
    expect(screenMetric("Payment as % of income")).toBe("40.01%");
    expect(warnings()).toEqual([WARNING]);
  });

  it("extra payments: the highest regular payment, without the extra", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    extraAt("12", "10000");
    typeIncome("6000");
    expect(screenMetric("Payment as % of income")).toBe("30.00%");
    expect(text()).toContain("highest monthly payment 1,800.00 of 6,000.00 income");
    expect(screenMetric("Term")).toBe("288 months (12 fewer)");
  });

  it("with costs: one not-financial-advice note; the 145A cards unchanged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useCosts();
    typeIncome("6000");
    expect(screenMetric("Total cost of ownership")).toBe("500,900.00");
    expect(screenMetric("Payment as % of income")).toBe("30.00%");
    expect(text().split(ADVICE)).toHaveLength(2);
    expect(["First monthly payment", "Last monthly payment", "Total paid"].map(screenMetric)).toEqual(["1,800.00", "803.33", "450,500.00"]);
  });

  it("clearing the income brings the page back exactly", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    // Everything after the form: the results, notes, Save and Export.
    const results = () => [...document.querySelector(".special-calculator")!.children].filter((el) => el.tagName !== "FORM").map((el) => el.outerHTML).join("");
    const before = results();
    typeIncome("4000");
    expect(warnings()).toEqual([WARNING]);
    typeIncome("");
    expect(results()).toBe(before);
  });
});

describe("Compare all with costs and income", () => {
  it("neither used: the table is exactly as before", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    showCompare();
    expect(compareRowLabels()).toEqual(BEFORE_ROWS);
    expect(document.querySelector(".mortgage-income-compare-note")).toBeNull();
    expect(warnings()).toEqual([]);
  });

  it("income 4,000 only: one income row after the earlier rows, every type above 40%, the warning", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    typeIncome("4000");
    showCompare();
    expect(compareRowLabels()).toEqual([...BEFORE_ROWS, "Payment as % of income"]);
    expect(compareRow("Payment as % of income")).toEqual(["45.00%Above 40%", "45.00%Above 40%", "45.00%Above 40%"]);
    expect(warnings()).toEqual([WARNING]);
    expect(document.querySelector(".mortgage-income-compare-note")!.textContent).toContain(ADVICE);
  });

  it("costs and income 6,000, Equal: the three cost rows then the income row; totals and lowest unchanged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    useCosts();
    typeIncome("6000");
    showCompare();
    expect(compareRowLabels()).toEqual([...BEFORE_ROWS, "Upfront costs", "Takaful over the term", "Total cost of ownership", "Payment as % of income"]);
    expect(compareRow("Upfront costs")).toEqual(["12,900.00", "12,900.00", "12,900.00"]);
    expect(compareRow("Takaful over the term")).toEqual(["37,500.00", "37,500.00 (as entered)", "37,500.00 (as entered)"]);
    expect(compareRow("Total cost of ownership")).toEqual(["650,400.00", "500,900.00", "500,900.00"]);
    expect(compareRow("Payment as % of income")).toEqual(["30.00%", "30.00%", "30.00%"]);
    const totals = [...document.querySelectorAll(".mortgage-compare-total-row .mortgage-compare-value")].map((cell) => cell.textContent);
    expect(totals).toEqual(["600,000.00", "450,500.00", "450,500.00"]);
    expect(document.querySelectorAll(".mortgage-compare-total-row .is-lowest")).toHaveLength(2);
    expect(warnings()).toEqual([]);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("costs only, Level: the cost rows, no income row", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    useCosts();
    showCompare();
    expect(compareRowLabels()).toEqual([...BEFORE_ROWS, "Upfront costs", "Takaful over the term", "Total cost of ownership"]);
    expect(compareRow("Total cost of ownership")).toEqual(["650,400.00", "531,303.62", "531,303.62"]);
  });

  it("floating rent (5% then 7%), costs and income 4,800: Murabaha 37.50%, the others exactly 40.00%, no warning", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating();
    useCosts();
    typeIncome("4800");
    showCompare();
    expect(compareRow("Total cost of ownership")).toEqual(["650,400.00", "539,460.00", "539,460.00"]);
    expect(compareRow("Payment as % of income")).toEqual(["37.50%", "40.00%", "40.00%"]);
    expect(warnings()).toEqual([]);
  });

  it("early payoff and extra payments are left out: Takaful runs the full term; the line is unchanged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    extraAt("12", "10000");
    payOffAt("120");
    useCosts();
    typeIncome("6000");
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe("Early payoff and extra payments are not included here.");
    expect(compareRow("Takaful over the term")).toEqual(["37,500.00", "37,500.00 (as entered)", "37,500.00 (as entered)"]);
    expect(compareRow("Total cost of ownership")).toEqual(["650,400.00", "500,900.00", "500,900.00"]);
  });
});

// ---------------- Saved deals, exports, the Vault, the Compare page ----------------

const BASE = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 };
const BEFORE_KEYS = ["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"];

describe("saving", () => {
  it("DM, income 6,000: monthlyIncome after the old inputs; paymentToIncomePercent after the old results", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const fresh = persisted(await saveToVault());
    typeIncome("6000");
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({ ...BASE, type: "Diminishing Musharakah", monthlyIncome: 6000 });
    expect(Object.keys(deal.results)).toEqual([...BEFORE_KEYS, "paymentToIncomePercent"]);
    expect(deal.results.paymentToIncomePercent).toBe(30);
    for (const key of BEFORE_KEYS) expect(deal.results[key]).toEqual(fresh.results[key]);
  });

  it("costs and income: the income keys go after the 145A keys; whole cents; 2 decimals", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    payOffAt("120");
    useCosts();
    typeIncome("4499.999");
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs).slice(-5)).toEqual(["takafulPercent", "processingFee", "registrationFee", "otherUpfrontCosts", "monthlyIncome"]);
    expect(Object.keys(deal.results)).toEqual([
      ...BEFORE_KEYS, "payoffAmount", "payoffSaving", "upfrontCosts", "takafulTotal", "totalCostOfOwnership", "totalCostWithPayoff", "paymentToIncomePercent",
    ]);
    expect(deal.inputs.monthlyIncome).toBe(4500);
    expect(deal.results.paymentToIncomePercent).toBe(31.18);
    expect(JSON.stringify(deal.results)).not.toMatch(/\.\d{3,}/);
  });

  it.each(["Murabaha", "Diminishing Musharakah", "Ijara"])("%s: typing and clearing the income saves exactly the deal without it", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    const fresh = persisted(await saveToVault());
    typeIncome("6000");
    typeIncome("");
    const again = persisted(await saveToVault());
    expect(JSON.stringify(again.inputs)).toBe(JSON.stringify(fresh.inputs));
    expect(JSON.stringify(again.results)).toBe(JSON.stringify(fresh.results));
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
  it("Murabaha, income 4,000: the income rows and the warning row after the earlier rows; no new table", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    const before = await clickExports();
    typeIncome("4000");
    const exported = await clickExports();
    expect(exported.pdf.inputs).toEqual([...before.pdf.inputs, { label: "Monthly income", value: 4000, format: "money" }]);
    expect(exported.pdf.results).toEqual([
      ...before.pdf.results,
      { label: "Payment as % of income", value: 45, format: "percent" },
      { label: "Note", value: WARNING, format: "text" },
    ]);
    expect(exported.pdf.tables).toEqual(before.pdf.tables);
    expect(exported.pdf.pdfOnlyTables).toBeUndefined();
  });

  it("Murabaha, income 4,000: the rows are printed in the PDF, CSV and Excel files", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    typeIncome("4000");
    const { pdf, csv, excel } = await exportedText();
    for (const place of [pdf, csv, excel]) {
      // The PDF wraps the long warning onto two lines.
      for (const part of ["Monthly income", "Payment as % of income", WARNING]) expect(place.replace(/\s+/g, " ")).toContain(part);
      expect(place).not.toMatch(BAD_TEXT);
    }
    expect(pdf).toContain("45.00%");
  });

  it("exactly 40.00% (income 4,500): the percent row, no warning row", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    typeIncome("4500");
    const exported = await clickExports();
    expect(exported.pdf.results.slice(-2)).toEqual([
      { label: "Total paid (incl. down payment)", value: 600000, format: "money" },
      { label: "Payment as % of income", value: 40, format: "percent" },
    ]);
  });

  it("deals without an income export exactly as before; old and damaged deals add nothing", () => {
    const old = { ...BASE, type: "Diminishing Musharakah" };
    const results = { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: [] };
    const report = calculatorReportFor("Islamic Mortgage", old, results)!;
    for (const [inputs, extra] of [
      [{ ...old, monthlyIncome: 6000 }, {}],
      [old, { paymentToIncomePercent: 30 }],
      [{ ...old, monthlyIncome: "6000" }, { paymentToIncomePercent: 30 }],
      [{ ...old, monthlyIncome: 6000 }, { paymentToIncomePercent: Number.NaN }],
    ] as const) {
      const other = calculatorReportFor("Islamic Mortgage", inputs, { ...results, ...extra })!;
      expect({ ...other, fileName: "" }).toEqual({ ...report, fileName: "" });
    }
  });
});

describe("the Vault and the Compare page", () => {
  it("an income deal: the Vault card shows the same four items; the Vault export equals the live export", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    typeIncome("4000");
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    renderVault([deal]);
    const shown = [...dealCard(deal.title).getByText("totalPaid").closest("dl")!.querySelectorAll("dt")].map((dt) => dt.textContent);
    expect(shown).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "totalProfitOrRent"]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
  });

  it("the Compare page shows an income deal next to one without", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const plain = { ...persisted(await saveToVault()), id: "plain-deal", title: "Mortgage - no income" };
    typeIncome("6000");
    const withIncome = { ...persisted(await saveToVault()), id: "income-deal", title: "Mortgage - with income" };
    cleanup();
    captured.vaultDeals.length = 0;
    captured.vaultDeals.push(plain, withIncome);
    render(
      <MemoryRouter initialEntries={[`/compare?ids=${plain.id},${withIncome.id}`]}>
        <ComparePage />
      </MemoryRouter>,
    );
    expect(page().getAllByRole("columnheader", { name: "Mortgage - with income" }).length).toBeGreaterThan(0);
    expect(text()).toContain("450,500");
    expect(text()).not.toContain("[object Object]");
    expect(text()).not.toMatch(BAD_TEXT);
    captured.vaultDeals.length = 0;
  });
});
