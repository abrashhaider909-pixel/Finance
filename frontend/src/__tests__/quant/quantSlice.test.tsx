/**
 * QUANT-1F: one regression file for the whole quant slice (1A to 1E and NAV) working together:
 * - the Risk Lab page with its three tabs, the /calculators/risk-lab redirect, the navbar link and
 *   the Calculators page still showing its 9 cards;
 * - every Run button is type="button" (class risk-run, never go) and nothing runs until it is pressed;
 * - the five saved forms (Sukuk Rate Risk and Floating Rent Risk with Vasicek and with CIR, and
 *   Asset Value Simulation) keep summary results only, with rateModel only on CIR deals, and open
 *   safely when old or partial;
 * - the report builders of every older deal type are unchanged (a fingerprint of their reports);
 * - narrow screens, as far as jsdom allows: every chart is responsive (Plotly props captured here),
 *   the CSS keeps chart columns and wide tables inside a 320px screen, and the exports at 320px are
 *   the same reports as anywhere else.
 * Plotly is mocked in this file only, to record each chart's props (it draws nothing in jsdom).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const charts = vi.hoisted(() => ({ props: [] as Array<Record<string, unknown>> }));
vi.mock("react-plotly.js", () => ({
  default: (props: Record<string, unknown>) => {
    charts.props.push(props);
    return null;
  },
}));

import App from "../../App";
import RiskLab from "../../calculators/RiskLab";
import Navbar from "../../components/Navbar";
import Calculators from "../../pages/Calculators";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";
import { RISK_LAB_ASSET, RISK_LAB_FLOATING, RISK_LAB_PAGE, RISK_LAB_SCREEN } from "../../lib/glossary";
import { formatValue, type ReportData } from "../../lib/pdfReport";
import { DEFAULT_ASSET_VALUE_TEXT, parseAssetValueText, simulateAssetValue } from "../../lib/quant/assetValue";
import { assetValueSaved } from "../../lib/quant/assetValueReport";
import { simulateFloatingRiskCir, simulateSukukRiskCir } from "../../lib/quant/cirRisk";
import { DEFAULT_FLOATING_RISK_TEXT, parseFloatingRiskText, simulateFloatingRisk } from "../../lib/quant/floatingRentRisk";
import { floatingRiskSaved } from "../../lib/quant/floatingRentReport";
import { floatingRiskSavedCir, sukukRiskSavedCir } from "../../lib/quant/rateModelReport";
import { DEFAULT_SUKUK_RISK_TEXT, parseSukukRiskText, simulateSukukRisk } from "../../lib/quant/sukukRisk";
import { sukukRiskSaved } from "../../lib/quant/sukukRiskReport";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";
import { BAD_TEXT, readCsvExport, readPdf } from "../helpers/readers";

type Saved = { inputs: Record<string, unknown>; results: Record<string, unknown> };
const stable = (data: ReportData) => ({ ...data, generatedAt: undefined, fileName: undefined });
const shownValues = (data: ReportData) =>
  [...data.inputs, ...data.results].map((field) => `${field.label}: ${formatValue(field.value, field.format, field.decimals)}`);

const sukukInput = parseSukukRiskText(DEFAULT_SUKUK_RISK_TEXT).input!;
const floatingInput = parseFloatingRiskText(DEFAULT_FLOATING_RISK_TEXT).input!;
const assetInput = parseAssetValueText(DEFAULT_ASSET_VALUE_TEXT).input!;
const SAVED: Array<{ name: string; type: string; saved: Saved; cir: boolean }> = [
  { name: "Sukuk, Vasicek", type: "Sukuk Rate Risk", saved: sukukRiskSaved(sukukInput, simulateSukukRisk(sukukInput)), cir: false },
  { name: "Sukuk, CIR", type: "Sukuk Rate Risk", saved: sukukRiskSavedCir(sukukInput, 5, simulateSukukRiskCir(sukukInput, 5)), cir: true },
  { name: "Floating rent, Vasicek", type: "Floating Rent Risk", saved: floatingRiskSaved(floatingInput, simulateFloatingRisk(floatingInput)), cir: false },
  { name: "Floating rent, CIR", type: "Floating Rent Risk", saved: floatingRiskSavedCir(floatingInput, 5, simulateFloatingRiskCir(floatingInput, 5)), cir: true },
  { name: "Asset value", type: "Asset Value Simulation", saved: assetValueSaved(assetInput, simulateAssetValue(assetInput)), cir: false },
];

afterEach(() => {
  window.history.replaceState(null, "", "/");
  charts.props = [];
  window.localStorage.clear();
});

describe("the slice's pages", () => {
  it("the Risk Lab has three tabs in order, each panel labelled by its tab; only the first is built at the start", () => {
    render(<MemoryRouter><RiskLab /></MemoryRouter>);
    const tabs = page().getAllByRole("tab");
    expect(tabs.map((tab) => [tab.textContent, tab.id, tab.getAttribute("aria-controls"), tab.getAttribute("type")])).toEqual([
      ["Sukuk rate risk", "risk-tab-sukuk", "risk-panel-sukuk", "button"],
      ["Floating rent risk", "risk-tab-floating", "risk-panel-floating", "button"],
      ["Asset value", "risk-tab-asset", "risk-panel-asset", "button"],
    ]);
    for (const id of ["sukuk", "floating", "asset"]) {
      expect(document.getElementById(`risk-panel-${id}`)?.getAttribute("aria-labelledby")).toBe(`risk-tab-${id}`);
    }
    expect(document.getElementById("risk-panel-floating")?.textContent).toBe("");
    expect(document.getElementById("risk-panel-asset")?.textContent).toBe("");
  });

  it("the navbar link, the page heading and the description that names all three tools", () => {
    render(<MemoryRouter initialEntries={["/risk-lab"]}><Navbar /></MemoryRouter>);
    const link = within(page().getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Risk Lab" });
    expect([link.getAttribute("href"), link.className]).toEqual(["/risk-lab", "nav-link active"]);
    expect(RISK_LAB_PAGE.description).toBe(
      "Simulate how rates and property values could move, and what that means for a Sukuk's value, floating rent and your home ownership share, with Value at Risk and expected shortfall.",
    );
  });

  it("the old address /calculators/risk-lab redirects to /risk-lab and shows all three tabs", async () => {
    window.history.replaceState(null, "", "/calculators/risk-lab");
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/risk-lab"));
    const main = document.querySelector(".site-main") as HTMLElement;
    await waitFor(() => expect(within(main).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Sukuk rate risk", "Floating rent risk", "Asset value"]));
    expect(main.textContent).toContain(RISK_LAB_PAGE.description);
  });

  it("the Calculators page still shows its 9 cards and nothing from the Risk Lab", () => {
    render(<MemoryRouter><Calculators /></MemoryRouter>);
    expect(document.querySelectorAll("article")).toHaveLength(9);
    expect(document.body.textContent).toContain("Showing 9 of 9 calculators");
    expect(document.body.textContent).not.toMatch(/Risk Lab|Black-Scholes|Asset value/);
  });
});

describe("Run buttons", () => {
  it("every Run button in all three tabs is type=button and class risk-run; editing inputs never runs anything", () => {
    render(<MemoryRouter><RiskLab /></MemoryRouter>);
    fireEvent.click(page().getByRole("tab", { name: RISK_LAB_FLOATING.tab }));
    fireEvent.click(page().getByRole("tab", { name: RISK_LAB_ASSET.tab }));
    const runs = [...document.querySelectorAll<HTMLButtonElement>(".risk-lab button.risk-run")];
    expect(runs.map((button) => button.textContent)).toEqual(["Run", "Run", "Run simulation", "Run pricing"]);
    for (const button of runs) {
      expect(button.getAttribute("type")).toBe("button");
      expect(button.className).toBe("risk-run");
    }
    expect(document.querySelector("form, .go")).toBeNull();
    // Change a number in every tab: no results, no free calculation used.
    for (const input of [...document.querySelectorAll<HTMLInputElement>(".risk-lab input[type=number]")].slice(0, 40)) {
      fireEvent.change(input, { target: { value: "7" } });
    }
    expect(document.querySelector(".risk-lab .risk-cards")).toBeNull();
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBeNull();
    expect(charts.props).toHaveLength(0);
  });
});

describe("the five saved forms", () => {
  it.each(SAVED)("$name: summary results only, rateModel only with CIR, small, and a clean report", async ({ type, saved, cir }) => {
    const json = JSON.stringify(saved);
    expect(json.length).toBeLessThan(20000);
    expect(json).not.toMatch(/NaN|Infinity|undefined/);
    expect(JSON.parse(json)).toEqual(saved);
    const arrays = Object.entries(saved.results).filter(([, value]) => Array.isArray(value));
    // Only the histogram and one band table: never the simulated paths.
    expect(arrays.map(([key]) => key)).toEqual(
      type === "Sukuk Rate Risk" ? ["histogram", "fanBands"] : type === "Floating Rent Risk" ? ["histogram", "kiborBands"] : ["histogram", "valueBands"],
    );
    for (const [, rows] of arrays) expect((rows as unknown[]).length).toBeLessThanOrEqual(61);
    expect((saved.results.histogram as unknown[]).length).toBeLessThanOrEqual(30);
    for (const value of Object.values(saved.results)) {
      if (typeof value === "number") expect(Math.round(value * 10000) / 10000).toBe(value);
    }
    expect(saved.inputs.rateModel).toBe(cir ? "cir" : undefined);
    expect(saved.results.rateModel).toBe(cir ? "CIR" : undefined);
    expect(saved.inputs.seed).toBe(12345);
    expect(hasCalculatorReport(type)).toBe(true);
    const report = calculatorReportFor(type, saved.inputs, saved.results)!;
    expect(shownValues(report).join("\n")).not.toMatch(BAD_TEXT);
    expect(report.disclaimer).toBe(RISK_LAB_SCREEN.sukuk.advice);
    const csv = readCsvExport(report, type).map((file) => file.raw).join("\n");
    expect(csv).not.toMatch(BAD_TEXT);
    for (const key of Object.keys(saved.results)) expect(csv).not.toContain(`${key},`);
    if (cir) expect(shownValues(report)[0]).toBe("Rate model: CIR");
  });

  it.each(["Sukuk Rate Risk", "Floating Rent Risk", "Asset Value Simulation"])("%s: old or partial deals open safely (empty, CIR flag only, broken values)", async (type) => {
    for (const [inputs, results] of [
      [{}, {}],
      [{ rateModel: "cir" }, { rateModel: "CIR" }],
      [{ seed: "x", confidence: 90, antithetic: "maybe", rateModel: 3 }, { valueAtRisk: "abc", histogram: "bad", fanBands: [null], kiborBands: {}, valueBands: [[1]] }],
      [null, null],
    ] as Array<[Record<string, unknown>, Record<string, unknown>]>) {
      const report = calculatorReportFor(type, inputs, results)!;
      expect(shownValues(report).join("\n")).not.toMatch(BAD_TEXT);
      const pdf = await readPdf(report);
      expect(pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
    }
  });
});

describe("older deal types", () => {
  // A fingerprint of each older builder's report for an empty deal and for a small deal (title,
  // every label, value and format, tables). The quant slice never edited these builders (it only
  // added entries to BUILDERS); the fingerprint was taken in QUANT-1F and any later change to an
  // older builder changes it. Their numbers are also checked by the consistency tests.
  const OLDER = ["Zakat", "Takaful", "Musharaka", "Mudaraba", "Murabaha", "Ijara", "Islamic Mortgage"];
  const SMALL = { amount: 1000, principal: 1000, capital: 1000, cost: 1000, rate: 5, years: 2, months: 24 };
  const fingerprint = (type: string) =>
    createHash("sha256")
      .update(JSON.stringify([stable(calculatorReportFor(type, {}, {})!), stable(calculatorReportFor(type, SMALL, SMALL)!)]))
      .digest("hex")
      .slice(0, 16);

  it("every older builder is still registered; Bond and Ijara Sukuk still have none", () => {
    for (const type of OLDER) expect(hasCalculatorReport(type)).toBe(true);
    for (const type of ["Bond", "Ijara Sukuk"]) expect(hasCalculatorReport(type)).toBe(false);
  });

  it("every older builder gives the same report as before the quant slice's last stage", () => {
    expect(Object.fromEntries(OLDER.map((type) => [type, fingerprint(type)]))).toEqual(FINGERPRINTS);
  });
});

const FINGERPRINTS: Record<string, string> = {
  Ijara: "864fe15c7eda25a1",
  "Islamic Mortgage": "d72a38dd86f9f301",
  Mudaraba: "474845517e13e6a5",
  Murabaha: "9f5b2973eea7aaee",
  Musharaka: "fa8016bd48501ae7",
  Takaful: "f82d94869faea29d",
  Zakat: "e744c16fb127db97",
};

describe("narrow screens (320px), as far as jsdom allows", () => {
  it("every chart on all three tabs is responsive: autosize, the responsive config, 100% width and no fixed width", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    window.dispatchEvent(new Event("resize"));
    render(<MemoryRouter><RiskLab /></MemoryRouter>);
    const runIn = async (panel: string, name: string) => {
      const scope = within(document.getElementById(`risk-panel-${panel}`) as HTMLElement);
      await act(async () => {
        fireEvent.click(scope.getByRole("button", { name }));
      });
      await waitFor(() => expect(scope.getByRole("button", { name }).textContent).toBe(name));
    };
    await runIn("sukuk", "Run");
    fireEvent.click(page().getByRole("tab", { name: RISK_LAB_FLOATING.tab }));
    await runIn("floating", "Run");
    fireEvent.click(page().getByRole("tab", { name: RISK_LAB_ASSET.tab }));
    await runIn("asset", "Run simulation");
    await runIn("asset", "Run pricing");
    const titles = new Set(charts.props.map((props) => ((props.layout as { title: { text: string } }).title.text)));
    expect([...titles]).toEqual([
      "Short rate paths: 5th, 50th and 95th percentiles", "Value at the horizon",
      "KIBOR by year: 5th, 50th and 95th percentiles", "Total rent over the term",
      "Property value: 5th, 50th and 95th percentiles", "Property value at the horizon",
      "Call price: Monte Carlo against the exact price",
    ]);
    for (const props of charts.props) {
      const layout = props.layout as Record<string, unknown>;
      expect(layout.autosize).toBe(true);
      expect(layout.width).toBeUndefined();
      expect((props.config as Record<string, unknown>).responsive).toBe(true);
      expect((props.style as Record<string, unknown>).width).toBe("100%");
    }
    // Each chart sits in a labelled box; the convergence table sits in a scrolling wrapper.
    expect(document.querySelectorAll(".risk-lab .risk-chart[role=img][aria-label]").length).toBe(7);
    expect(document.querySelector(".risk-convergence .table-wrap table")).toBeTruthy();
  });

  it("the CSS keeps chart columns, cards, inputs and wide tables inside a 320px screen", () => {
    const css = readFileSync("src/site.css", "utf8").replace(/\r\n/g, "\n");
    expect(css).toContain(".risk-charts {\n  grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));\n}");
    expect(css.indexOf("minmax(min(320px, 100%), 1fr)")).toBeGreaterThan(css.indexOf("minmax(320px, 1fr)"));
    expect(css).toContain(".risk-convergence .table-wrap {\n  overflow-x: auto;\n}");
    expect(css).toContain(".risk-compare-table-wrap {\n  overflow-x: auto;\n}");
    expect(css).toContain("grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));");
    expect(css).toContain("grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));");
    expect(css).toMatch(/\.risk-tabs \{\n {2}display: inline-flex;\n {2}flex-wrap: wrap;/);
    expect(css).toMatch(/\.risk-chart \{\n {2}padding: 8px;\n {2}min-width: 0;/);
  });

  it("at 320px the live exports are the same reports the Vault and the share page build", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    render(<MemoryRouter><RiskLab /></MemoryRouter>);
    fireEvent.click(page().getByRole("tab", { name: RISK_LAB_ASSET.tab }));
    const scope = within(document.querySelector("#risk-panel-asset .risk-asset-section") as HTMLElement);
    await act(async () => {
      fireEvent.click(scope.getByRole("button", { name: "Run simulation" }));
    });
    await waitFor(() => expect(scope.getByRole("button", { name: "Run simulation" }).textContent).toBe("Run simulation"));
    for (const name of ["Export PDF", "Export CSV", "Export Excel"]) {
      await act(async () => {
        fireEvent.click(scope.getByRole("button", { name }));
      });
    }
    await waitFor(() => expect(captured.xlsx).toHaveLength(1));
    const expected = stable(calculatorReportFor("Asset Value Simulation", SAVED[4].saved.inputs, SAVED[4].saved.results)!);
    expect(stable(captured.pdf[0])).toEqual(expected);
    expect(stable(captured.csv[0].data)).toEqual(expected);
    expect(stable(captured.xlsx[0].data)).toEqual(expected);
  });
});
