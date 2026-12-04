import type { ComponentType } from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BondSukukCalculator from "../../calculators/BondSukukCalculator";
import IjaraCalculator from "../../calculators/IjaraCalculator";
import IslamicMortgageCalculator from "../../calculators/IslamicMortgageCalculator";
import MudarabaCalculator from "../../calculators/MudarabaCalculator";
import MurabahaCalculator from "../../calculators/MurabahaCalculator";
import MusharakaCalculator from "../../calculators/MusharakaCalculator";
import TakafulCalculator from "../../calculators/TakafulCalculator";
import ZakatCalculator from "../../calculators/ZakatCalculator";
import type { ReportData } from "../../lib/pdfReport";
import { captured } from "./capture";
import { page } from "./page";

/**
 * How to drive each real calculator component and where its numbers appear.
 * These specs hold labels and test inputs only; no calculator formula is copied.
 */

export type Inputs = Record<string, string>;

export type CalcSpec = {
  name: string;
  Component: ComponentType;
  /** Vault calculator_type saved by the ActionBar (null when it has no report builder). */
  vaultType: string | null;
  /** Form field label (regex start match) for each input key; selects are set by value. */
  fields: Record<string, RegExp>;
  /** Submit button name (null when the calculator has none). */
  submit: RegExp | null;
  /**
   * True when results only appear after the submit click (Bond, Mudaraba). Otherwise, on the
   * pro tier the submit only writes local history, so it is clicked only when a test asks
   * (each click re-renders a full schedule, which is slow in jsdom).
   */
  submitRequired: boolean;
  /** Screen metric label -> Key-results label in the report. */
  metrics: [screen: string, report: string][];
  /** On-screen schedule table that mirrors report table `reportTable` (index). */
  screenTable?: { reportTable: number };
  cases: { small: Inputs; normal: Inputs; long: Inputs };
  /** When the long case is a 30/40-year monthly schedule: its row count and table title. */
  longSchedule?: { months: number; title: RegExp };
};

export const CALCULATORS: CalcSpec[] = [
  {
    name: "Bond & Sukuk",
    Component: BondSukukCalculator,
    vaultType: null,
    fields: { face: /^Face value/, coupon: /^(Coupon|Rental rate)/, yield: /^Yield/, years: /^Term/, freq: /^Payment frequency/ },
    submit: /^Price instrument$/,
    submitRequired: true,
    metrics: [
      ["price", "Price"],
      ["Macaulay duration", "Macaulay duration"],
      ["Modified duration", "Modified duration"],
      ["Convexity", "Convexity"],
      ["DV01", "DV01"],
      ["PV of coupons", "PV of coupons"],
      ["PV of face", "PV of face"],
      ["Annuity factor", "Annuity factor"],
      ["Accumulation factor", "Accumulation factor"],
      ["Discount factor at maturity", "Discount factor at maturity"],
    ],
    cases: {
      small: { face: "100", coupon: "3", yield: "4", years: "1", freq: "1" },
      normal: { face: "1000", coupon: "6", yield: "5", years: "10", freq: "2" },
      long: { face: "1000000", coupon: "4.25", yield: "5.1", years: "30", freq: "12" },
    },
    longSchedule: { months: 360, title: /^Cash-flow schedule$/ },
  },
  {
    name: "Murabaha",
    Component: MurabahaCalculator,
    vaultType: "Murabaha",
    fields: { assetCost: /^Asset cost/, profitRate: /^Profit rate/, tenureMonths: /^Tenure \(months\)/, downPayment: /^Down payment/ },
    submit: /^Save Calculation$/,
    submitRequired: false,
    metrics: [
      ["Total payable", "Total payable (cost + profit, incl. down payment)"],
      ["Monthly installment", "Monthly installment"],
      ["Profit amount", "Profit amount"],
      ["Profit as % of asset cost", "Profit as % of asset cost"],
    ],
    screenTable: { reportTable: 0 },
    cases: {
      small: { assetCost: "500", profitRate: "3", tenureMonths: "3", downPayment: "0" },
      normal: { assetCost: "10000", profitRate: "8", tenureMonths: "24", downPayment: "1000" },
      long: { assetCost: "750000", profitRate: "6.35", tenureMonths: "60", downPayment: "125000" },
    },
  },
  {
    name: "Islamic Mortgage",
    Component: IslamicMortgageCalculator,
    vaultType: "Islamic Mortgage",
    fields: { price: /^Property price/, down: /^Down payment/, rate: /^Profit rate/, years: /^Tenure \(years\)/, type: /^Finance type/ },
    submit: /^Calculate Schedule$/,
    submitRequired: false,
    metrics: [
      ["First monthly payment", "First monthly payment"],
      ["Total rent", "Total rent"],
      ["Total paid", "Total paid (incl. down payment)"],
    ],
    screenTable: { reportTable: 0 },
    cases: {
      small: { price: "50000", down: "10", rate: "3", years: "1", type: "Diminishing Musharakah" },
      normal: { price: "300000", down: "20", rate: "5", years: "15", type: "Ijara" },
      long: { price: "1250000", down: "15", rate: "6.75", years: "40", type: "Diminishing Musharakah" },
    },
    longSchedule: { months: 480, title: /payment schedule$/ },
  },
  {
    name: "Ijara",
    Component: IjaraCalculator,
    vaultType: "Ijara",
    fields: { price: /^Property price/, down: /^Down payment/, rate: /^Ijara rate/, years: /^Lease term/, residual: /^Residual value/ },
    submit: /^Save Calculation$/,
    submitRequired: false,
    metrics: [
      ["Monthly Ijara payment", "Monthly Ijara payment (rent + equity)"],
      ["Total paid", "Total paid (incl. down payment)"],
      ["Total rent", "Total rent"],
      ["Down payment amount", "Down payment amount"],
      ["Financed amount", "Financed amount"],
      ["Residual value", "Residual value (informational, not in total paid)"],
    ],
    screenTable: { reportTable: 0 },
    cases: {
      small: { price: "40000", down: "5", rate: "2.5", years: "1", residual: "10" },
      normal: { price: "300000", down: "20", rate: "5", years: "15", residual: "0" },
      long: { price: "900000", down: "12.5", rate: "4.85", years: "30", residual: "5" },
    },
    longSchedule: { months: 360, title: /^Monthly rent and equity schedule$/ },
  },
  {
    name: "Mudaraba",
    Component: MudarabaCalculator,
    vaultType: "Mudaraba",
    fields: { capital: /^Invested capital/, profit: /^Net profit/, share: /^Investor's agreed profit share/ },
    submit: /^Calculate allocation$/,
    submitRequired: true,
    metrics: [
      ["Investor profit", "Investor profit"],
      ["Entrepreneur profit", "Entrepreneur profit"],
      ["Total net profit", "Total net profit"],
    ],
    cases: {
      small: { capital: "1000", profit: "37.5", share: "33.33" },
      normal: { capital: "100000", profit: "20000", share: "60" },
      long: { capital: "25000000", profit: "4123456.78", share: "72.5" },
    },
  },
  {
    name: "Musharaka",
    Component: MusharakaCalculator,
    vaultType: "Musharaka",
    fields: {
      cost: /^Total project cost/,
      bank: /^Bank contribution/,
      customer: /^Customer contribution/,
      profit: /^Expected annual profit/,
      bankShare: /^Profit sharing ratio, bank/,
      customerShare: /^Profit sharing ratio, customer/,
      years: /^Tenure \(years\)/,
    },
    submit: /^Save Calculation$/,
    submitRequired: false,
    metrics: [
      ["Bank investment", "Bank investment"],
      ["Customer investment", "Customer investment"],
      ["Expected annual profit (total)", "Expected annual profit (total)"],
      ["Bank's annual profit", "Bank's annual profit"],
      ["Customer's annual profit", "Customer's annual profit"],
      ["Monthly equity buyout", "Monthly equity buyout"],
      ["Bank ROE p.a.", "Bank ROE p.a."],
      ["Customer ROE p.a.", "Customer ROE p.a."],
    ],
    screenTable: { reportTable: 0 },
    cases: {
      small: { cost: "20000", bank: "50", customer: "50", profit: "4", bankShare: "50", customerShare: "50", years: "1" },
      normal: { cost: "4000000", bank: "80", customer: "20", profit: "10", bankShare: "60", customerShare: "40", years: "20" },
      long: { cost: "12500000", bank: "70", customer: "30", profit: "8.5", bankShare: "65", customerShare: "35", years: "50" },
    },
  },
  {
    name: "Takaful",
    Component: TakafulCalculator,
    vaultType: "Takaful",
    fields: { age: /^Age/, coverage: /^Coverage amount/, term: /^Term \(years\)/, model: /^Model/, tabarru: /^Tabarru/ },
    submit: null,
    submitRequired: false,
    metrics: [
      ["Monthly contribution", "Monthly contribution"],
      ["Total contributions", "Total contributions"],
      ["Illustrative surplus to participants", "Illustrative surplus to participants"],
      ["Tabarru pool", "Tabarru pool"],
    ],
    cases: {
      small: { age: "18", coverage: "5000", term: "1", model: "Mudarabah", tabarru: "40" },
      normal: { age: "35", coverage: "100000", term: "20", model: "Wakalah", tabarru: "70" },
      long: { age: "60", coverage: "2500000", term: "50", model: "Mudarabah", tabarru: "85" },
    },
  },
  {
    name: "Zakat",
    Component: ZakatCalculator,
    vaultType: "Zakat",
    fields: {
      goldPrice: /^Gold price per gram/,
      gold: /^Gold value/,
      silver: /^Silver value/,
      cash: /^Cash savings/,
      inventory: /^Business inventory/,
      receivables: /^Debts owed to you/,
      debts: /^Debts due within the next 12 months/,
    },
    submit: /^Save Calculation$/,
    submitRequired: false,
    metrics: [
      ["Nisab threshold", "Nisab threshold (85 g gold)"],
      ["Total zakatable wealth", "Total zakatable wealth (assets less debts you owe)"],
      ["Zakat payable", "Zakat payable (2.5% when eligible)"],
      ["Wealth meets nisab?", "Wealth meets nisab?"],
    ],
    cases: {
      small: { goldPrice: "75", gold: "0", silver: "120", cash: "900", inventory: "0", receivables: "0", debts: "50" },
      normal: { goldPrice: "100", gold: "1242", silver: "1312", cash: "1332", inventory: "312132", receivables: "0", debts: "0" },
      long: { goldPrice: "92.4", gold: "48000", silver: "3150.5", cash: "1250000", inventory: "8800000", receivables: "315000", debts: "1990000.25" },
    },
  },
];

export function spec(name: string): CalcSpec {
  const found = CALCULATORS.find((c) => c.name === name);
  if (!found) throw new Error(`No spec for ${name}`);
  return found;
}

/** Render a calculator, enter inputs, and submit (when the calculator has a submit button). */
export async function runCalculator(calc: CalcSpec, inputs: Inputs, options: { submit?: boolean; before?: () => void } = {}) {
  const view = render(
    <MemoryRouter>
      <calc.Component />
    </MemoryRouter>,
  );
  options.before?.();
  // One batched update for all fields, so big schedules re-render once, not once per field.
  const controls = Object.entries(inputs).map(([key, value]) => {
    const label = calc.fields[key];
    if (!label) throw new Error(`${calc.name}: unknown field ${key}`);
    return [page().getByLabelText(label), value] as const;
  });
  act(() => {
    for (const [control, value] of controls) fireEvent.change(control, { target: { value } });
  });
  if (calc.submit && (options.submit ?? calc.submitRequired)) {
    const button = page().getByRole("button", { name: calc.submit });
    if (!(button as HTMLButtonElement).disabled) {
      await act(async () => {
        fireEvent.click(button);
      });
    }
  }
  return view;
}

/** Text of an on-screen metric, by its caption (span/dt) label. */
export function screenMetric(label: string): string {
  if (label === "price") {
    const el = document.querySelector(".result .price");
    if (!el?.textContent) throw new Error("Bond price not on screen");
    return el.textContent.trim();
  }
  const captions = [...document.querySelectorAll("span, dt")].filter((el) => el.textContent?.trim() === label);
  for (const caption of captions) {
    const value = caption.nextElementSibling;
    if (value && (value.tagName === "STRONG" || value.tagName === "DD")) return value.textContent!.trim();
  }
  throw new Error(`Screen metric "${label}" not found`);
}

/** Every body row of the first on-screen schedule table, as cell texts. */
export function screenTableRows(): string[][] {
  const table = document.querySelector("table.cashflow-table");
  if (!table) throw new Error("No schedule table on screen");
  return [...table.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent!.trim()));
}

function exportButtons() {
  // The SaveCalculationButton row (the ActionBar reuses the same class but has no CSV button).
  const control = [...document.querySelectorAll(".save-calculation-control")].find((el) =>
    [...el.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Export CSV"),
  );
  if (!control) throw new Error("Export controls not found");
  const scope = within(control as HTMLElement);
  return {
    pdf: () => scope.getByRole("button", { name: /^Export PDF$/ }),
    csv: () => scope.getByRole("button", { name: /^Export CSV$/ }),
    xlsx: () => scope.getByRole("button", { name: /^Export Excel$/ }),
  };
}

export function exportsEnabled(): boolean {
  const b = exportButtons();
  return ![b.pdf(), b.csv(), b.xlsx()].some((button) => (button as HTMLButtonElement).disabled);
}

export type Exported = { pdf: ReportData; csv: { data: ReportData; calculator: string }; xlsx: { data: ReportData; filename: string } };

/** Click the real Export PDF, CSV and Excel buttons in turn and return what each one handed to its builder. */
export async function clickExports(): Promise<Exported> {
  const b = exportButtons();
  const before = { pdf: captured.pdf.length, csv: captured.csv.length, xlsx: captured.xlsx.length };
  await act(async () => {
    fireEvent.click(b.pdf());
  });
  await waitFor(() => {
    if (captured.pdf.length <= before.pdf) throw new Error("PDF export not captured");
    if ((b.csv() as HTMLButtonElement).disabled) throw new Error("waiting for PDF export to finish");
  });
  await act(async () => {
    fireEvent.click(b.csv());
  });
  await act(async () => {
    fireEvent.click(b.xlsx());
  });
  await waitFor(() => {
    if (captured.csv.length <= before.csv) throw new Error("CSV export not captured");
    if (captured.xlsx.length <= before.xlsx) throw new Error("Excel export not captured");
  });
  return { pdf: captured.pdf.at(-1)!, csv: captured.csv.at(-1)!, xlsx: captured.xlsx.at(-1)! };
}

/** Click the real "Save to Vault" button and return the saved deal. */
export async function saveToVault() {
  const before = captured.savedDeals.length;
  await act(async () => {
    fireEvent.click(page().getByRole("button", { name: /^Save to Vault$/ }));
  });
  if (captured.savedDeals.length !== before + 1) throw new Error("Save to Vault did not save a deal");
  return captured.savedDeals.at(-1)!;
}

/** Bond only: the Bond/Ijara Sukuk toggle. */
export function chooseBondKind(kind: "Bond" | "Ijara Sukuk") {
  const toggle = document.querySelector(".kind");
  fireEvent.click(within(toggle as HTMLElement).getByRole("button", { name: kind }));
}
