import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import IslamicMortgageCalculator from "../../calculators/IslamicMortgageCalculator";
import {
  homeFinanceSchedule,
  mortgageInputErrors,
  ownershipAtMonths,
  ownershipPath,
  type MortgageInputText,
} from "../../lib/homeFinance";
import { clickExports, exportsEnabled, runCalculator, saveToVault, screenMetric, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { persisted } from "../helpers/vault";

/**
 * Phase 143A: one message per broken input rule, a Financed amount card and (Diminishing
 * Musharakah only) an Ownership after 5 / 10 / 15 years card, and the form button renamed to
 * Save Calculation. Screen only. Every expected card value was checked outside the app with
 * exact fractions.
 */

// The page tests run on the pro plan (as in setup.ts); one test switches to the free plan.
const plan = vi.hoisted(() => ({ free: false }));
vi.mock("../../hooks/usePlan", () => ({
  usePlan: () => (plan.free
    ? { planId: "free", calculatorsBasic: false, calculatorsPro: false, apiAccess: false, loading: false, error: null }
    : { planId: "pro", calculatorsBasic: true, calculatorsPro: true, apiAccess: true, loading: false, error: null }),
}));

const FINANCED = "Financed amount";
const OWNERSHIP = "Ownership after 5 / 10 / 15 years";
const ERRORS = {
  price: "Enter a property price above 0.",
  downBlank: "Enter a down payment (0 for none).",
  downRange: "The down payment must be between 0% and 100%.",
  rateBlank: "Enter a profit rate (0 for none).",
  rateRange: "The profit rate must be 0% or more.",
  tenure: "The tenure must be a whole number of years, from 1 to 40.",
};
const ENDED = "100.00% (term ended)";

const text = () => document.body.textContent ?? "";
const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const errorList = () =>
  [...document.querySelectorAll("ul.mortgage-validation-list li")].map((item) => item.textContent);
const hasCard = (label: string) => [...document.querySelectorAll(".special-calculator-metric span")].some((span) => span.textContent === label);

// ---------------- The rules ----------------

describe("mortgageInputErrors: one message per broken rule", () => {
  const good: MortgageInputText = { propertyPrice: "300000", downPaymentPercent: "20", profitRatePercent: "5", tenureYears: "25" };
  const errors = (extra: Partial<MortgageInputText>) => mortgageInputErrors({ ...good, ...extra });

  it("usable inputs, including 0% down, a 100% down payment, a 0% rate, 1 year and 40 years: no message", () => {
    for (const extra of [{}, { downPaymentPercent: "0" }, { downPaymentPercent: "100" }, { profitRatePercent: "0" }, { tenureYears: "1" }, { tenureYears: "40" }]) {
      expect(errors(extra)).toEqual([]);
    }
  });

  it.each([
    ["a blank price", { propertyPrice: "" }, [ERRORS.price]],
    ["a price of 0", { propertyPrice: "0" }, [ERRORS.price]],
    ["a negative price", { propertyPrice: "-5" }, [ERRORS.price]],
    ["a blank down payment", { downPaymentPercent: "" }, [ERRORS.downBlank]],
    ["a blank down payment (spaces)", { downPaymentPercent: "  " }, [ERRORS.downBlank]],
    ["a down payment below 0", { downPaymentPercent: "-1" }, [ERRORS.downRange]],
    ["a down payment above 100%", { downPaymentPercent: "120" }, [ERRORS.downRange]],
    ["a blank rate", { profitRatePercent: "" }, [ERRORS.rateBlank]],
    ["a negative rate", { profitRatePercent: "-0.5" }, [ERRORS.rateRange]],
    ["a blank tenure", { tenureYears: "" }, [ERRORS.tenure]],
    ["a tenure of 0", { tenureYears: "0" }, [ERRORS.tenure]],
    ["a tenure in part years", { tenureYears: "2.5" }, [ERRORS.tenure]],
    ["a tenure above 40", { tenureYears: "41" }, [ERRORS.tenure]],
  ])("%s", (_, extra, expected) => {
    expect(errors(extra)).toEqual(expected);
  });

  it("several broken rules: every message, in form order", () => {
    expect(mortgageInputErrors({ propertyPrice: "", downPaymentPercent: "", profitRatePercent: "", tenureYears: "" })).toEqual([
      ERRORS.price, ERRORS.downBlank, ERRORS.rateBlank, ERRORS.tenure,
    ]);
    expect(errors({ propertyPrice: "0", downPaymentPercent: "101", profitRatePercent: "-1", tenureYears: "0" })).toEqual([
      ERRORS.price, ERRORS.downRange, ERRORS.rateRange, ERRORS.tenure,
    ]);
  });
});

describe("ownershipAtMonths", () => {
  const at = (price: number, downPercent: number, rate: number, years: number) => {
    const financed = price * (1 - downPercent / 100);
    const units = homeFinanceSchedule(financed, rate, years, "Diminishing Musharakah").map((row) => row.unit);
    return ownershipAtMonths(ownershipPath(price, price * downPercent / 100, units), [60, 120, 180])
      .map(({ month, percent, termEnded }) => [month, percent.toFixed(2), termEnded]);
  };

  it("defaults, 15 years, and 900,000 / 12.5% / 4.85% / 30 years", () => {
    expect(at(300000, 20, 5, 25)).toEqual([[60, "36.00", false], [120, "52.00", false], [180, "68.00", false]]);
    expect(at(300000, 20, 5, 15)).toEqual([[60, "46.67", false], [120, "73.33", false], [180, "100.00", false]]);
    expect(at(900000, 12.5, 4.85, 30)).toEqual([[60, "27.08", false], [120, "41.67", false], [180, "56.25", false]]);
  });

  it("a month after the end of the term gives the end share, marked termEnded", () => {
    expect(at(50000, 10, 3, 1)).toEqual([[60, "100.00", true], [120, "100.00", true], [180, "100.00", true]]);
    expect(at(300000, 20, 5, 7)).toEqual([[60, "77.14", false], [120, "100.00", true], [180, "100.00", true]]);
    expect(at(300000, 20, 5, 10)).toEqual([[60, "60.00", false], [120, "100.00", false], [180, "100.00", true]]);
  });

  it("no path: nothing", () => {
    expect(ownershipAtMonths([], [60, 120, 180])).toEqual([]);
  });
});

// ---------------- On the page ----------------

describe("the new cards", () => {
  it("Diminishing Musharakah defaults: Financed amount 240,000.00; ownership 36.00% / 52.00% / 68.00%", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    expect(screenMetric(FINANCED)).toBe("240,000.00");
    expect(screenMetric(OWNERSHIP)).toBe("36.00% / 52.00% / 68.00%");
    // The cards before Phase 143A are unchanged.
    expect(screenMetric("First monthly payment")).toBe("1,800.00");
    expect(screenMetric("Last monthly payment")).toBe("803.33");
    expect(screenMetric("Total rent")).toBe("150,500.00");
    expect(screenMetric("Total paid")).toBe("450,500.00");
    expect(screenMetric("True effective annual rate")).toBe("5.12%");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it.each(["Murabaha", "Ijara"])("%s: the Financed amount card, but no ownership card", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(screenMetric(FINANCED)).toBe("240,000.00");
    expect(hasCard(OWNERSHIP)).toBe(false);
  });

  it.each([
    ["15 years", { years: "15" }, "240,000.00", "46.67% / 73.33% / 100.00%"],
    ["900,000 / 12.5% / 4.85% / 30 years", { price: "900000", down: "12.5", rate: "4.85", years: "30" }, "787,500.00", "27.08% / 41.67% / 56.25%"],
    ["0% rate", { rate: "0" }, "240,000.00", "36.00% / 52.00% / 68.00%"],
    ["100% down payment", { down: "100" }, "0.00", "100.00% / 100.00% / 100.00%"],
    ["1 year", { price: "50000", down: "10", rate: "3", years: "1" }, "45,000.00", `${ENDED} / ${ENDED} / ${ENDED}`],
    ["7 years", { years: "7" }, "240,000.00", `77.14% / ${ENDED} / ${ENDED}`],
  ])("Diminishing Musharakah, %s", async (_, extra, financed, ownership) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", extra));
    expect(screenMetric(FINANCED)).toBe(financed);
    expect(screenMetric(OWNERSHIP)).toBe(ownership);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("results stay live: a new input changes the cards with no click", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    expect(screenMetric(FINANCED)).toBe("240,000.00");
    act(() => {
      fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.years), { target: { value: "15" } });
    });
    expect(screenMetric(OWNERSHIP)).toBe("46.67% / 73.33% / 100.00%");
    act(() => {
      fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.down), { target: { value: "10" } });
    });
    expect(screenMetric(FINANCED)).toBe("270,000.00");
  });
});

describe("the input messages on the page", () => {
  it("a blank down payment: its own message, no results, and Save and Export are off", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { down: "" }));
    expect(errorList()).toEqual([ERRORS.downBlank]);
    expect(page().getByRole("alert").tagName).toBe("UL");
    expect(hasCard(FINANCED)).toBe(false);
    expect(hasCard(OWNERSHIP)).toBe(false);
    expect((page().getByRole("button", { name: "Save Calculation" }) as HTMLButtonElement).disabled).toBe(true);
    expect(exportsEnabled()).toBe(false);
  });

  it("a blank rate: its own message", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha", { rate: "" }));
    expect(errorList()).toEqual([ERRORS.rateBlank]);
  });

  it("every field wrong: one message for each, and the message goes as soon as it is fixed", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { price: "0", down: "120", rate: "-1", years: "0" }));
    expect(errorList()).toEqual([ERRORS.price, ERRORS.downRange, ERRORS.rateRange, ERRORS.tenure]);
    act(() => {
      fireEvent.change(page().getByLabelText(spec("Islamic Mortgage").fields.price), { target: { value: "300000" } });
    });
    expect(errorList()).toEqual([ERRORS.downRange, ERRORS.rateRange, ERRORS.tenure]);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("a 100% down payment is still valid: no message", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { down: "100" }));
    expect(document.querySelector(".mortgage-validation-list")).toBeNull();
    expect(screenMetric("True effective annual rate")).toBe("-");
  });
});

describe("the form button", () => {
  it("is Save Calculation, class go, type submit; Calculate Schedule is gone", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    const button = page().getByRole("button", { name: "Save Calculation" });
    expect(button.className).toBe("go");
    expect(button.getAttribute("type")).toBe("submit");
    expect(text()).not.toContain("Calculate Schedule");
  });

  it("free plan: one calculation, then locked, as before", () => {
    plan.free = true;
    try {
      window.localStorage.clear();
      render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
      expect(text()).toContain("Calculate once to use your free calculation.");
      expect(hasCard(FINANCED)).toBe(false);
      fireEvent.click(page().getByRole("button", { name: "Save Calculation" }));
      expect(screenMetric(FINANCED)).toBe("240,000.00");
      expect(screenMetric(OWNERSHIP)).toBe("36.00% / 52.00% / 68.00%");
      expect((page().getByLabelText(spec("Islamic Mortgage").fields.price) as HTMLInputElement).disabled).toBe(true);
      expect((page().getByRole("button", { name: "Save Calculation" }) as HTMLButtonElement).disabled).toBe(true);
    } finally {
      plan.free = false;
      window.localStorage.clear();
    }
  });
});

describe("screen only: exports and saved deals are as before", () => {
  const SCREEN_ONLY = [FINANCED, OWNERSHIP, "term ended", ...Object.values(ERRORS)];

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

  it("a deal saved after Save Calculation has the same inputs and result keys as before", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({ propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25, type: "Diminishing Musharakah" });
    expect(Object.keys(deal.results)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"]);
    expect(JSON.stringify(deal)).not.toMatch(/financed|ownership|termEnded/i);
    cleanup();
  });
});
