/**
 * QUANT-1D: the Rate model choice on both Risk Lab tabs (Pro plan and a signed-in user from
 * setup.ts): the buttons, the CIR volatility field and line, the Feller note, a CIR Run with the
 * Vasicek versus CIR comparison, saving, the live exports and the Vault. Vasicek stays the default
 * and saves exactly as before.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import RiskLab from "../../calculators/RiskLab";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { RISK_LAB_FLOATING as F, RISK_LAB_MODELS as M, RISK_LAB_SCREEN, SUKUK_RISK_REPORT } from "../../lib/glossary";
import type { ReportData } from "../../lib/pdfReport";
import { CIR_MESSAGES } from "../../lib/quant/cirRisk";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

const S = RISK_LAB_SCREEN.sukuk;
type Tab = "sukuk" | "floating";
const panelOf = (tab: Tab) => document.getElementById(`risk-panel-${tab}`) as HTMLElement;
const within$ = (tab: Tab) => within(panelOf(tab));
const textOf = (tab: Tab) => panelOf(tab).textContent ?? "";
const button = (tab: Tab, name: string | RegExp) => within$(tab).getByRole("button", { name }) as HTMLButtonElement;
const input = (tab: Tab, label: string) => within$(tab).getByLabelText(label, { exact: false, selector: "input" }) as HTMLInputElement;
const stable = (data: ReportData) => ({ ...data, generatedAt: undefined, fileName: undefined });

function renderPage(tab: Tab = "sukuk") {
  render(<MemoryRouter><RiskLab /></MemoryRouter>);
  if (tab === "floating") fireEvent.click(page().getByRole("tab", { name: F.tab }));
}

async function run(tab: Tab) {
  await act(async () => {
    fireEvent.click(button(tab, /^(Run|Running…)$/));
  });
  await waitFor(() => expect(panelOf(tab).querySelector(".risk-cards")).toBeTruthy());
  await waitFor(() => expect(button(tab, /^(Run|Running…)$/).textContent).toBe("Run"));
}

function card(tab: Tab, label: string): string {
  const article = [...panelOf(tab).querySelectorAll(".risk-card")].find((node) => node.querySelector("span")?.textContent === label);
  return article?.querySelector("strong")?.textContent ?? "";
}

function comparison(tab: Tab): string[][] {
  return [...panelOf(tab).querySelectorAll(".risk-compare-table tbody tr")].map((row) =>
    [...row.querySelectorAll("th, td")].map((cell) => cell.textContent ?? ""));
}

async function saveToVault(tab: Tab, count = 1) {
  await act(async () => {
    fireEvent.click(button(tab, "Save to Vault"));
  });
  await waitFor(() => expect(captured.savedDeals).toHaveLength(count));
}

describe("the Rate model choice", () => {
  it.each<Tab>(["sukuk", "floating"])("%s tab: Vasicek (pressed) and CIR buttons, type=button, not class go; the CIR line; no CIR field yet", (tab) => {
    renderPage(tab);
    const group = within$(tab).getByRole("group", { name: "Rate model" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((node) => [node.textContent, node.getAttribute("aria-pressed"), node.getAttribute("type")])).toEqual([
      ["Vasicek", "true", "button"], ["CIR", "false", "button"],
    ]);
    expect(buttons.some((node) => node.classList.contains("go"))).toBe(false);
    expect(document.querySelector(".go")).toBeNull();
    expect(document.querySelector("form")).toBeNull();
    expect(textOf(tab)).toContain("The CIR model keeps rates from going below zero in this simulation.");
    expect(within$(tab).queryByLabelText(M.cirVolatility, { exact: false })).toBeNull();
    expect(textOf(tab)).toContain("Not financial, investment or Shariah advice.");
  });

  it("choosing CIR shows the CIR volatility (5) and the CIR intro on the Sukuk tab; Vasicek hides it again; nothing runs", () => {
    renderPage();
    fireEvent.click(button("sukuk", "CIR"));
    expect(button("sukuk", "CIR").getAttribute("aria-pressed")).toBe("true");
    expect(input("sukuk", M.cirVolatility).value).toBe("5");
    expect(textOf("sukuk")).toContain(M.sukukIntro);
    expect(textOf("sukuk")).not.toContain(S.intro);
    expect(panelOf("sukuk").querySelector(".risk-cards")).toBeNull();
    fireEvent.click(button("sukuk", "Vasicek"));
    expect(within$("sukuk").queryByLabelText(M.cirVolatility, { exact: false })).toBeNull();
    expect(textOf("sukuk")).toContain(S.intro);
  });

  it("CIR with a negative current yield or a CIR volatility above 10%: the messages, Run disabled", () => {
    renderPage();
    fireEvent.click(button("sukuk", "CIR"));
    fireEvent.change(input("sukuk", S.fields.currentYield), { target: { value: "-1" } });
    fireEvent.change(input("sukuk", M.cirVolatility), { target: { value: "11" } });
    const messages = [...within$("sukuk").getByRole("alert").querySelectorAll("li")].map((item) => item.textContent);
    // b follows the current yield until it is changed by hand, so it is -1% too.
    expect(input("sukuk", S.fields.longRunRate).value).toBe("-1");
    expect(messages).toEqual([CIR_MESSAGES.currentYield, CIR_MESSAGES.longRunRate, CIR_MESSAGES.volatility]);
    expect(button("sukuk", "Run").disabled).toBe(true);
    // The same inputs are fine for Vasicek (it allows negative rates).
    fireEvent.click(button("sukuk", "Vasicek"));
    expect(within$("sukuk").queryByRole("alert")).toBeNull();
    expect(button("sukuk", "Run").disabled).toBe(false);
  });

  it("a failing Feller condition shows its note and still runs (Floating: KIBOR and b 1%, sigma 10%)", async () => {
    renderPage("floating");
    fireEvent.click(button("floating", "CIR"));
    expect(textOf("floating")).not.toContain(M.feller);
    fireEvent.change(input("floating", F.fields.startingKibor), { target: { value: "1" } });
    fireEvent.change(input("floating", M.cirVolatility), { target: { value: "10" } });
    expect(input("floating", F.fields.longRunKibor).value).toBe("1");
    expect(textOf("floating")).toContain(M.feller);
    expect(button("floating", "Run").disabled).toBe(false);
    await run("floating");
    expect(card("floating", F.cards.baseTotalRent)).not.toBe("");
    expect(textOf("floating")).not.toMatch(BAD_TEXT);
  });
});

describe("a CIR run on the Sukuk tab", () => {
  it("the CIR cards, the model line, and the comparison table and chart against Vasicek with the same seed", async () => {
    renderPage();
    fireEvent.click(button("sukuk", "CIR"));
    await run("sukuk");
    expect(card("sukuk", S.cards.base)).toBe("1,085.41");
    expect(card("sukuk", S.cards.mean)).toBe("1,139.86");
    expect(card("sukuk", S.cards.valueAtRisk(95))).toBe("38.72");
    expect(card("sukuk", S.cards.expectedShortfall(95))).toBe("64.83");
    expect(card("sukuk", S.cards.p5)).toBe("1,046.63");
    expect(card("sukuk", S.cards.p50)).toBe("1,141.00");
    expect(card("sukuk", S.cards.p95)).toBe("1,226.83");
    expect(textOf("sukuk")).toContain("5,000 paths, seed 12345, horizon 1 year.");
    expect(textOf("sukuk")).toContain("Rate model: CIR.");
    expect(within$("sukuk").getByRole("region", { name: M.compare.heading })).toBeTruthy();
    expect(comparison("sukuk")).toEqual([
      ["Base value today", "1,084.16", "1,085.41"],
      ["Mean value at the horizon", "1,138.19", "1,139.86"],
      ["Value at Risk (95%)", "26.57", "38.72"],
      ["Expected shortfall (95%)", "45.76", "64.83"],
      ["5th percentile value (P5)", "1,057.59", "1,046.63"],
      ["95th percentile value (P95)", "1,222.38", "1,226.83"],
      ["Short rate at 1 year, 5th percentile", "3.41%", "3.32%"],
      ["Short rate at 1 year, median", "4.99%", "4.94%"],
      ["Short rate at 1 year, 95th percentile", "6.61%", "6.90%"],
    ]);
    expect(within$("sukuk").getByRole("img", { name: "Short rate: Vasicek and CIR, 5th, 50th and 95th percentiles" })).toBeTruthy();
    expect(textOf("sukuk")).toContain(M.compare.note);
    expect(textOf("sukuk")).not.toMatch(BAD_TEXT);
  });

  it("Save to Vault saves the CIR deal: rateModel \"cir\" in the inputs, the model first in the results; no comparison saved", async () => {
    renderPage();
    fireEvent.click(button("sukuk", "CIR"));
    await run("sukuk");
    await saveToVault("sukuk");
    const deal = captured.savedDeals[0];
    expect(deal.calculator_type).toBe("Sukuk Rate Risk");
    expect(deal.inputs).toEqual({
      face: 1000, rentalRatePercent: 6, currentYieldPercent: 5, years: 10, frequency: 2, meanReversion: 0.1,
      longRunRatePercent: 5, cirVolatilityPercent: 5, horizonMonths: 12, paths: 5000, seed: 12345, confidence: 95, rateModel: "cir",
    });
    expect(Object.keys(deal.results).slice(0, 4)).toEqual(["rateModel", "baseValue", "meanValue", "valueAtRisk"]);
    expect(deal.results).toMatchObject({ rateModel: "CIR", baseValue: 1085.41, valueAtRisk: 38.72, expectedShortfall: 64.83, fellerHolds: true });
    expect(JSON.stringify(deal)).not.toMatch(/vasicek|comparison/i);
  });

  it("a Vasicek run (the default) saves exactly the 1B deal, with no rateModel key", async () => {
    renderPage();
    await run("sukuk");
    expect(panelOf("sukuk").querySelector(".risk-compare")).toBeNull();
    expect(textOf("sukuk")).not.toContain("Rate model: CIR.");
    await saveToVault("sukuk");
    const deal = captured.savedDeals[0];
    expect(deal.inputs).toEqual({
      face: 1000, rentalRatePercent: 6, currentYieldPercent: 5, years: 10, frequency: 2, meanReversion: 0.1,
      longRunRatePercent: 5, volatilityPercent: 1, horizonMonths: 12, paths: 5000, seed: 12345, confidence: 95,
    });
    expect(Object.keys(deal.results)).toEqual(["baseValue", "meanValue", "valueAtRisk", "expectedShortfall", "p5", "p50", "p95", "tailCount", "histogram", "fanBands"]);
    expect(deal.results).toMatchObject({ baseValue: 1084.16, valueAtRisk: 26.57, expectedShortfall: 45.76 });
  });

  it("switching the model or the CIR volatility after a run marks it old and disables Save; switching back makes it current", async () => {
    renderPage();
    fireEvent.click(button("sukuk", "CIR"));
    await run("sukuk");
    fireEvent.change(input("sukuk", M.cirVolatility), { target: { value: "6" } });
    expect(button("sukuk", "Save to Dashboard").disabled).toBe(true);
    expect(textOf("sukuk")).toContain(SUKUK_RISK_REPORT.staleSave);
    fireEvent.change(input("sukuk", M.cirVolatility), { target: { value: "5" } });
    expect(button("sukuk", "Save to Dashboard").disabled).toBe(false);
    fireEvent.click(button("sukuk", "Vasicek"));
    expect(button("sukuk", "Save to Dashboard").disabled).toBe(true);
    expect((panelOf("sukuk").querySelector("fieldset.risk-save-actions") as HTMLFieldSetElement).disabled).toBe(true);
    fireEvent.click(button("sukuk", "CIR"));
    expect(button("sukuk", "Save to Dashboard").disabled).toBe(false);
    expect(captured.savedDeals).toHaveLength(0);
  });

  it("the live PDF, CSV and Excel of a CIR run go through the builder with the saved deal (model rows included)", async () => {
    renderPage();
    fireEvent.click(button("sukuk", "CIR"));
    await run("sukuk");
    await saveToVault("sukuk");
    for (const name of ["Export PDF", "Export CSV", "Export Excel"]) {
      await act(async () => {
        fireEvent.click(button("sukuk", name));
      });
    }
    await waitFor(() => expect(captured.xlsx).toHaveLength(1));
    const deal = persisted(captured.savedDeals[0]);
    const expected = stable(calculatorReportFor("Sukuk Rate Risk", deal.inputs, deal.results)!);
    expect(expected.inputs[0]).toEqual({ label: "Rate model", value: "CIR", format: "text" });
    expect(stable(captured.pdf[0])).toEqual(expected);
    expect(stable(captured.csv[0].data)).toEqual(expected);
    expect(stable(captured.xlsx[0].data)).toEqual(expected);
  });
});

describe("a CIR run on the Floating rent tab", () => {
  it("the CIR cards and the comparison with Vasicek (same seed); Save to Vault saves the CIR deal", async () => {
    renderPage("floating");
    fireEvent.click(button("floating", "CIR"));
    await run("floating");
    const C = F.cards;
    expect(card("floating", C.baseTotalRent)).toBe("150,500.00");
    expect(card("floating", C.meanTotalRent)).toBe("149,842.37");
    expect(card("floating", C.p95TotalRent)).toBe("211,240.69");
    expect(card("floating", C.valueAtRisk(95))).toBe("60,740.69");
    expect(card("floating", C.expectedShortfall(95))).toBe("81,030.12");
    expect(card("floating", C.highestP95)).toBe("2,267.86");
    expect(comparison("floating").slice(0, 6)).toEqual([
      ["Total rent (base case)", "150,500.00", "150,500.00"],
      ["Mean total rent", "150,230.06", "149,842.37"],
      ["Total rent, 95th percentile (P95)", "205,945.82", "211,240.69"],
      ["Extra rent at risk, VaR (95%)", "55,445.82", "60,740.69"],
      ["Expected shortfall of extra rent (95%)", "70,446.34", "81,030.12"],
      ["Highest monthly payment, P95", "2,226.53", "2,267.86"],
    ]);
    expect(comparison("floating").slice(6).map((row) => row[0])).toEqual([
      "KIBOR at year 25, 5th percentile", "KIBOR at year 25, median", "KIBOR at year 25, 95th percentile",
    ]);
    expect(comparison("floating")[6][1]).toBe("-0.47%");
    expect(within$("floating").getByRole("img", { name: "KIBOR: Vasicek and CIR, 5th, 50th and 95th percentiles" })).toBeTruthy();
    await saveToVault("floating");
    const deal = captured.savedDeals[0];
    expect(deal.calculator_type).toBe("Floating Rent Risk");
    expect(deal.inputs).toMatchObject({ cirVolatilityPercent: 5, rateModel: "cir" });
    expect(deal.inputs).not.toHaveProperty("volatilityPercent");
    expect(deal.results).toMatchObject({ rateModel: "CIR", meanTotalRent: 149842.37, valueAtRisk: 60740.69 });
  });

  it("a Vasicek run on the Floating tab still saves the 1C deal unchanged", async () => {
    renderPage("floating");
    await run("floating");
    await saveToVault("floating");
    expect(captured.savedDeals[0].inputs).not.toHaveProperty("rateModel");
    expect(captured.savedDeals[0].results).toMatchObject({ baseTotalRent: 150500, meanTotalRent: 150230.06, valueAtRisk: 55445.82 });
    expect(Object.keys(captured.savedDeals[0].results)[0]).toBe("baseTotalRent");
  });
});

describe("a CIR deal in the Vault", () => {
  it("its card shows the model first, then base, mean and VaR; the exports match the live ones; Delete is there", async () => {
    renderPage();
    fireEvent.click(button("sukuk", "CIR"));
    await run("sukuk");
    await saveToVault("sukuk");
    const deal = persisted(captured.savedDeals[0]);
    const live = stable(calculatorReportFor("Sukuk Rate Risk", deal.inputs, deal.results)!);
    renderVault([deal]);
    const vaultCard = dealCard(deal.title);
    const preview = [...(vaultCard.getByText("rateModel").closest("dl") as HTMLElement).querySelectorAll("div")].map((row) => row.textContent);
    expect(preview).toEqual(["rateModelCIR", "baseValue1085.41", "meanValue1139.86", "valueAtRisk38.72"]);
    const exported = await clickVaultExports(deal.title);
    expect(stable(exported.pdf)).toEqual(live);
    expect(stable(exported.csv.data)).toEqual(live);
    expect(stable(exported.xlsx.data)).toEqual(live);
    expect(vaultCard.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/NaN|\[object Object\]/);
  });
});
