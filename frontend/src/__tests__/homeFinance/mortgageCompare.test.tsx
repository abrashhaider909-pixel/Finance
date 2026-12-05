import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { compareAll } from "../../lib/homeFinance";
import { clickExports, runCalculator, saveToVault, screenMetric, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { persisted } from "../helpers/vault";

/**
 * Phase 142B: the Compare all view of the Islamic Mortgage page. Screen only: a table with a
 * column per finance type and two charts. Every expected value was checked outside the app with
 * exact fractions in Python.
 */

const TYPES = ["Murabaha", "Ijara", "Diminishing Musharakah"];
const MURABAHA_LINE = "You own the home from the start and pay the bank an agreed price in instalments.";
const IJARA_LINE = "The bank owns the home and leases it to you; you buy it in units and own it at the end.";
const DM_LINE = "You and the bank own the home together; your share grows each month.";
const MATCH_NOTE = "Ijara and Diminishing Musharakah match here";
const EXPORT_NOTE = "Save and Export use the selected finance type.";
const RATE_NOTE = "A flat rate and a rate on the falling balance are not the same. Compare using the true effective annual rate.";
const LOWEST = "Lowest total cost";

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs => ({
  price: "300000", down: "20", rate: "5", years: "25", type, ...extra,
});
const text = () => document.body.textContent ?? "";
const section = () => document.querySelector<HTMLElement>(".mortgage-compare-section");
const toggle = (name: "Single type" | "Compare all") =>
  within(document.querySelector<HTMLElement>(".mortgage-view-toggle")!).getByRole("button", { name });

function showCompare() {
  act(() => {
    fireEvent.click(toggle("Compare all"));
  });
}

/** The compare table as rows of [label, Murabaha, Ijara, Diminishing Musharakah]. */
function compareTable(): string[][] {
  return [...section()!.querySelectorAll("table.mortgage-compare-table tbody tr")].map((tr) => [
    tr.querySelector("th")!.textContent!,
    ...[...tr.querySelectorAll("td")].map((td) => (td.querySelector(".mortgage-compare-value") ?? td).textContent!),
  ]);
}

/** The finance types whose Total paid cell carries the "Lowest total cost" tag. */
function lowestTypes(): string[] {
  const cells = [...section()!.querySelectorAll(".mortgage-compare-total-row td")];
  return cells.flatMap((td, index) => (td.textContent!.includes(LOWEST) ? [TYPES[index]] : []));
}

const DEFAULT_TABLE = [
  ["First monthly payment", "1,800.00", "1,800.00", "1,800.00"],
  ["Last monthly payment", "1,800.00", "803.33", "803.33"],
  ["Total profit or rent", "300,000.00", "150,500.00", "150,500.00"],
  ["Total paid", "600,000.00", "450,500.00", "450,500.00"],
  ["Annual rate (monthly compounding)", "7.67%", "5.00%", "5.00%"],
  ["True effective annual rate", "7.94%", "5.12%", "5.12%"],
  ["Ownership", MURABAHA_LINE, IJARA_LINE, DM_LINE],
];

describe("compareAll (lib/homeFinance.ts)", () => {
  it("the defaults: three types in order, the same numbers as the single view, Ijara and DM lowest", () => {
    const entries = compareAll(300000, 20, 5, 25);
    expect(entries.map(({ type }) => type)).toEqual(TYPES);
    expect(entries.map(({ totalPaid }) => totalPaid.toFixed(2))).toEqual(["600000.00", "450500.00", "450500.00"]);
    expect(entries.map(({ last }) => last.toFixed(2))).toEqual(["1800.00", "803.33", "803.33"]);
    expect(entries.map(({ lowest }) => lowest)).toEqual([false, true, true]);
  });

  it("100% down and a 0% rate: all three tie as lowest; nothing financed has no rate", () => {
    const allDown = compareAll(300000, 100, 5, 25);
    expect(allDown.map(({ lowest }) => lowest)).toEqual([true, true, true]);
    expect(allDown.map(({ rates }) => rates)).toEqual([null, null, null]);
    expect(allDown.map(({ totalPaid }) => totalPaid)).toEqual([300000, 300000, 300000]);
    const zero = compareAll(300000, 20, 0, 25);
    expect(zero.map(({ lowest }) => lowest)).toEqual([true, true, true]);
    expect(zero.map(({ first, last }) => [first.toFixed(2), last.toFixed(2)])).toEqual([
      ["800.00", "800.00"], ["800.00", "800.00"], ["800.00", "800.00"],
    ]);
  });

  it("unusable inputs give nothing", () => {
    expect(compareAll(0, 20, 5, 25)).toEqual([]);
    expect(compareAll(Number.NaN, 20, 5, 25)).toEqual([]);
    expect(compareAll(300000, 120, 5, 25)).toEqual([]);
    expect(compareAll(300000, 20, -1, 25)).toEqual([]);
    expect(compareAll(300000, 20, 5, 0)).toEqual([]);
    expect(compareAll(300000, 20, 5, 2.5)).toEqual([]);
  });
});

describe("the toggle", () => {
  it("is off by default (Single type pressed) and the single view is as before, with nothing new", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    expect(toggle("Single type").getAttribute("aria-pressed")).toBe("true");
    expect(toggle("Compare all").getAttribute("aria-pressed")).toBe("false");
    expect(section()).toBeNull();
    for (const words of [MURABAHA_LINE, IJARA_LINE, MATCH_NOTE, EXPORT_NOTE, LOWEST]) expect(text()).not.toContain(words);
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Total paid")).toBe("450,500.00");
    expect(document.querySelectorAll("table.cashflow-table")).toHaveLength(1);
    expect(document.querySelector(".mortgage-ownership-section")).not.toBeNull();
  });

  it("Compare all replaces the single view; Single type brings it back", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    showCompare();
    expect(toggle("Compare all").getAttribute("aria-pressed")).toBe("true");
    expect(toggle("Single type").getAttribute("aria-pressed")).toBe("false");
    expect(section()).not.toBeNull();
    // The single-type cards, schedule and ownership section are hidden, and the compare table is
    // not a schedule table.
    expect(document.querySelector(".special-calculator-summary")).toBeNull();
    expect(document.querySelector("table.cashflow-table")).toBeNull();
    expect(document.querySelector(".mortgage-ownership-section")).toBeNull();
    // The form and the type picker stay (Save and Export are checked with the toggle on below).
    expect(page().getByRole("button", { name: "Calculate Schedule" })).toBeTruthy();
    expect((page().getByLabelText(spec("Islamic Mortgage").fields.type) as HTMLSelectElement).value).toBe("Diminishing Musharakah");

    act(() => {
      fireEvent.click(toggle("Single type"));
    });
    expect(section()).toBeNull();
    expect(screenMetric("Total paid")).toBe("450,500.00");
    expect(document.querySelectorAll("table.cashflow-table")).toHaveLength(1);
  });

  it("is not kept: a new page starts on Single type", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    showCompare();
    cleanup();
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    expect(toggle("Single type").getAttribute("aria-pressed")).toBe("true");
    expect(section()).toBeNull();
  });
});

describe("the Compare all table", () => {
  it.each(TYPES)("defaults (selected type %s): the same table, Ijara and DM tagged Lowest total cost", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    showCompare();
    expect([...section()!.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Finance type", ...TYPES]);
    expect(compareTable()).toEqual(DEFAULT_TABLE);
    expect(lowestTypes()).toEqual(["Ijara", "Diminishing Musharakah"]);
    expect(section()!.querySelectorAll(".mortgage-compare-lowest")).toHaveLength(2);
    expect(text()).toContain(EXPORT_NOTE);
    expect(text()).toContain(RATE_NOTE);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("15 years: Murabaha 8.29% / 8.61%; Ijara and DM last 1,338.89, rent 90,500.00, total 390,500.00", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { years: "15" }));
    showCompare();
    expect(compareTable().slice(0, 6)).toEqual([
      ["First monthly payment", "2,333.33", "2,333.33", "2,333.33"],
      ["Last monthly payment", "2,333.33", "1,338.89", "1,338.89"],
      ["Total profit or rent", "180,000.00", "90,500.00", "90,500.00"],
      ["Total paid", "480,000.00", "390,500.00", "390,500.00"],
      ["Annual rate (monthly compounding)", "8.29%", "5.00%", "5.00%"],
      ["True effective annual rate", "8.61%", "5.12%", "5.12%"],
    ]);
    expect(lowestTypes()).toEqual(["Ijara", "Diminishing Musharakah"]);
  });

  it("100% down: zeros, rates '-', and all three tagged; never NaN or Infinity", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara", { down: "100" }));
    showCompare();
    expect(compareTable().slice(0, 6)).toEqual([
      ["First monthly payment", "0.00", "0.00", "0.00"],
      ["Last monthly payment", "0.00", "0.00", "0.00"],
      ["Total profit or rent", "0.00", "0.00", "0.00"],
      ["Total paid", "300,000.00", "300,000.00", "300,000.00"],
      ["Annual rate (monthly compounding)", "-", "-", "-"],
      ["True effective annual rate", "-", "-", "-"],
    ]);
    expect(lowestTypes()).toEqual(TYPES);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("0% rate: 800.00 every month, 0.00 rent, 0.00% rates, all three tagged", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha", { rate: "0" }));
    showCompare();
    expect(compareTable().slice(0, 6)).toEqual([
      ["First monthly payment", "800.00", "800.00", "800.00"],
      ["Last monthly payment", "800.00", "800.00", "800.00"],
      ["Total profit or rent", "0.00", "0.00", "0.00"],
      ["Total paid", "300,000.00", "300,000.00", "300,000.00"],
      ["Annual rate (monthly compounding)", "0.00%", "0.00%", "0.00%"],
      ["True effective annual rate", "0.00%", "0.00%", "0.00%"],
    ]);
    expect(lowestTypes()).toEqual(TYPES);
    expect(text()).not.toMatch(BAD_TEXT);
  });
});

describe("the Compare all charts", () => {
  it("payment chart: three lines, Ijara dashed and drawn last over DM, with the legend note", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    showCompare();
    const paths = [...section()!.querySelectorAll("svg.mortgage-compare-line-chart path.mortgage-compare-line")];
    expect(paths.map((path) => path.getAttribute("class"))).toEqual([
      "mortgage-compare-line mortgage-compare-line-murabaha",
      "mortgage-compare-line mortgage-compare-line-dm",
      "mortgage-compare-line mortgage-compare-line-ijara",
    ]);
    const [murabaha, dm, ijara] = paths.map((path) => path.getAttribute("d")!);
    expect(ijara).toBe(dm);
    // Murabaha is flat at the top (1,800.00 is the highest payment): y = 22 from month 1 to month 300.
    expect(murabaha.startsWith("M 0,22 L ")).toBe(true);
    expect(murabaha.endsWith(" L 720,22")).toBe(true);
    expect(dm.startsWith("M 0,22 L ")).toBe(true);
    expect(text()).toContain(MATCH_NOTE);
    expect([...section()!.querySelectorAll(".mortgage-compare-legend span")].map((span) => span.textContent!.trim())).toEqual(TYPES);
    expect(section()!.querySelector("svg.mortgage-compare-line-chart")!.textContent).toContain("Month 300");
  });

  it("total paid bar chart: each value printed as text, the lowest marked", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    showCompare();
    const bars = [...section()!.querySelectorAll(".mortgage-compare-bar")];
    expect(bars.map((bar) => [
      bar.querySelector(".mortgage-compare-bar-label")!.textContent,
      bar.querySelector(".mortgage-compare-bar-value")!.textContent,
      bar.classList.contains("is-lowest"),
    ])).toEqual([
      ["Murabaha", "600,000.00", false],
      ["Ijara", "450,500.00", true],
      ["Diminishing Musharakah", "450,500.00", true],
    ]);
    expect(bars.map((bar) => bar.querySelector("rect")!.getAttribute("width"))).toEqual([
      "100%", `${(450500 / 600000) * 100}%`, `${(450500 / 600000) * 100}%`,
    ]);
  });
});

describe("nothing new when the inputs are invalid", () => {
  it.each([
    ["no price", { price: "" }],
    ["a tenure of 0", { years: "0" }],
    ["a down payment above 100%", { down: "120" }],
  ])("%s: no toggle and no compare view", async (_, extra) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", extra));
    expect(document.querySelector(".mortgage-view-toggle")).toBeNull();
    expect(section()).toBeNull();
    expect(text()).not.toContain("Compare all");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("inputs made invalid while Compare all is on: the view goes away, no NaN", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"));
    showCompare();
    act(() => {
      fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.years), { target: { value: "0" } });
    });
    expect(section()).toBeNull();
    expect(text()).not.toMatch(BAD_TEXT);
  });
});

describe("screen only: exports and saved deals are the same with the toggle on and off", () => {
  it.each(TYPES)("%s: PDF, CSV and Excel are identical, and carry none of the compare words", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    const off = await clickExports();
    showCompare();
    const on = await clickExports();
    expect(JSON.stringify(on.pdf)).toBe(JSON.stringify(off.pdf));
    expect(JSON.stringify(on.csv)).toBe(JSON.stringify(off.csv));
    expect(JSON.stringify(on.xlsx)).toBe(JSON.stringify(off.xlsx));

    const out = await renderAll(on.pdf, on.csv.data, on.csv.calculator, on.xlsx.data);
    const excel: string[] = [];
    out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
    const places = [out.pdf.pages.join(" "), out.csv.map(({ raw }) => raw).join("\n"), excel.join("\n")];
    for (const words of [LOWEST, EXPORT_NOTE, MATCH_NOTE, MURABAHA_LINE, IJARA_LINE, DM_LINE, "Compare all", "Total profit or rent"]) {
      for (const place of places) expect(place).not.toContain(words);
    }
  });

  it("a deal saved with Compare all on is the same as one saved with it off", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    const off = persisted(await saveToVault());
    showCompare();
    const on = persisted(await saveToVault());
    expect(JSON.stringify(on.inputs)).toBe(JSON.stringify(off.inputs));
    expect(JSON.stringify(on.results)).toBe(JSON.stringify(off.results));
    expect(Object.keys(on.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "rentOnRemaining"]);
    expect(Object.keys(on.results)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"]);
    expect(JSON.stringify(on)).not.toMatch(/compare|lowest/i);
  });
});
