/**
 * QUANT-1E: the Asset value tab of the Risk Lab (Pro plan and a signed-in user from setup.ts):
 * three tabs, the Asset value simulation (inputs, the Run flow, the cards, Save to Dashboard, Save
 * to Vault, Share, the live PDF / CSV / Excel exports and the saved deal in the Vault) and the
 * Black-Scholes reference pricing (screen only). The other tabs keep working.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import RiskLab from "../../calculators/RiskLab";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { RISK_LAB_ASSET as A, SUKUK_RISK_REPORT } from "../../lib/glossary";
import type { ReportData } from "../../lib/pdfReport";
import { ASSET_MESSAGES as M } from "../../lib/quant/assetValue";
import { BS_MESSAGES as BM } from "../../lib/quant/blackScholesReference";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

const B = A.blackScholes;
const C = A.cards;
const panelNode = () => document.getElementById("risk-panel-asset") as HTMLElement;
const panelText = () => panelNode()?.textContent ?? "";
const simNode = () => panelNode().querySelector(".risk-asset-section:not(.risk-black-scholes)") as HTMLElement;
const bsNode = () => panelNode().querySelector(".risk-black-scholes") as HTMLElement;
const sim = () => within(simNode());
const bs = () => within(bsNode());
const input = (label: string) => sim().getByLabelText(label, { exact: false, selector: "input" }) as HTMLInputElement;
const select = (label: string) => sim().getByLabelText(label, { exact: false, selector: "select" }) as HTMLSelectElement;
const bsInput = (label: string) => bs().getByLabelText(label, { exact: false, selector: "input" }) as HTMLInputElement;
const button = (name: string | RegExp) => sim().getByRole("button", { name }) as HTMLButtonElement;
const runButton = () => button(/^(Run simulation|Running…)$/);
const pricingButton = () => bs().getByRole("button", { name: /^(Run pricing|Running…)$/ }) as HTMLButtonElement;
const stable = (data: ReportData) => ({ ...data, generatedAt: undefined, fileName: undefined });

const EXPECTED_INPUTS = {
  propertyValue: 300000, ownershipPercent: 20, driftPercent: 5, volatilityPercent: 10, horizonYears: 5, confidence: 95, paths: 5000, seed: 12345,
};
const EXPECTED_SCALARS = {
  shareValueToday: 60000, meanShareValue: 77069.97, valueAtRisk: 8018.13, expectedShortfall: 12476.9,
  propertyValueToday: 300000, meanPropertyValue: 385349.83, p5PropertyValue: 259905.83, p50PropertyValue: 373714.85, p95PropertyValue: 543963.55,
  p5ShareValue: 51981.17, p50ShareValue: 74742.97, p95ShareValue: 108792.71, tailCount: 250,
};

function renderPage() {
  return render(<MemoryRouter><RiskLab /></MemoryRouter>);
}

function openAsset() {
  fireEvent.click(page().getByRole("tab", { name: A.tab }));
}

async function run() {
  await act(async () => {
    fireEvent.click(runButton());
  });
  await waitFor(() => expect(simNode().querySelector(".risk-cards")).toBeTruthy());
  await waitFor(() => expect(runButton().textContent).toBe("Run simulation"));
}

async function price() {
  await act(async () => {
    fireEvent.click(pricingButton());
  });
  await waitFor(() => expect(bsNode().querySelector(".risk-cards")).toBeTruthy());
  await waitFor(() => expect(pricingButton().textContent).toBe("Run pricing"));
}

async function saveToVault(count = 1) {
  await act(async () => {
    fireEvent.click(button("Save to Vault"));
  });
  await waitFor(() => expect(captured.savedDeals).toHaveLength(count));
}

function card(node: HTMLElement, label: string): string {
  const article = [...node.querySelectorAll(".risk-card")].find((item) => item.querySelector("span")?.textContent === label);
  return article?.querySelector("strong")?.textContent ?? "";
}

describe("tabs", () => {
  it("three tabs; the Asset value tab is last, not selected, and not built until it is opened", () => {
    renderPage();
    expect(page().getAllByRole("tab").map((tab) => [tab.textContent, tab.getAttribute("aria-selected")])).toEqual([
      ["Sukuk rate risk", "true"], ["Floating rent risk", "false"], ["Asset value", "false"],
    ]);
    expect(panelNode().hasAttribute("hidden")).toBe(true);
    expect(panelText()).toBe("");
    openAsset();
    expect(page().getAllByRole("tab").map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "false", "true"]);
    expect(panelNode().hasAttribute("hidden")).toBe(false);
    expect(panelNode().getAttribute("aria-labelledby")).toBe("risk-tab-asset");
    expect(document.getElementById("risk-panel-sukuk")?.hasAttribute("hidden")).toBe(true);
  });

  it("arrow keys move through all three tabs and wrap; each tab keeps its inputs", () => {
    renderPage();
    const tab = (name: string) => page().getByRole("tab", { name });
    fireEvent.keyDown(tab("Sukuk rate risk"), { key: "ArrowLeft" });
    expect(tab(A.tab).getAttribute("aria-selected")).toBe("true");
    fireEvent.change(input(A.fields.propertyValue), { target: { value: "500000" } });
    fireEvent.keyDown(tab(A.tab), { key: "ArrowRight" });
    expect(tab("Sukuk rate risk").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("Sukuk rate risk"), { key: "ArrowRight" });
    expect(tab("Floating rent risk").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("Floating rent risk"), { key: "ArrowRight" });
    expect(tab(A.tab).getAttribute("aria-selected")).toBe("true");
    expect(input(A.fields.propertyValue).value).toBe("500000");
  });
});

describe("Asset value inputs and notes", () => {
  it("the defaults, the notes and no results before Run", () => {
    renderPage();
    openAsset();
    expect(input(A.fields.propertyValue).value).toBe("300000");
    expect(input(A.fields.ownershipPercent).value).toBe("20");
    expect(input(A.fields.drift).value).toBe("5");
    expect(input(A.fields.volatility).value).toBe("10");
    expect(input(A.fields.horizonYears).value).toBe("5");
    expect(select(A.fields.confidence).value).toBe("95");
    expect(select(A.fields.paths).value).toBe("5000");
    expect([...select(A.fields.paths).options].map((option) => option.textContent)).toEqual(["1,000", "5,000", "10,000"]);
    expect(input(A.fields.seed).value).toBe("12345");
    expect(input(A.fields.antithetic).type).toBe("checkbox");
    expect(input(A.fields.antithetic).checked).toBe(false);
    expect(bsInput(B.fields.spot).value).toBe("100");
    expect(bsInput(B.fields.strike).value).toBe("100");
    expect(bsInput(B.fields.rate).value).toBe("5");
    expect(bsInput(B.fields.dividend).value).toBe("0");
    expect(bsInput(B.fields.volatility).value).toBe("20");
    expect(bsInput(B.fields.maturity).value).toBe("1");
    expect(bsInput(B.fields.seed).value).toBe("12345");
    expect(panelText()).toContain("Simulated property values are an assumption, not a forecast.");
    expect(bs().getByRole("note").textContent).toBe(
      "Reference tool only. Black-Scholes prices conventional options, which are not Islamic instruments and which many scholars do not permit. It is shown to explain market reference prices and the maths of risk, not as a product or a recommendation.",
    );
    expect(panelText()).toContain(
      "Simulation for education only. Not financial, investment or Shariah advice. Results depend entirely on the assumptions you enter, and real rates and prices can move outside every simulated range.",
    );
    expect(page().getByRole("region", { name: "Asset value simulation" })).toBeTruthy();
    expect(page().getByRole("region", { name: "Black-Scholes reference pricing" })).toBeTruthy();
    expect(panelNode().querySelector(".risk-cards")).toBeNull();
    for (const name of [/save/i, /share/i, /export/i, /compare/i]) expect(within(panelNode()).queryByRole("button", { name })).toBeNull();
  });

  it("both Run buttons are type=button, class risk-run (never go), and there is no form", () => {
    renderPage();
    openAsset();
    for (const node of [runButton(), pricingButton()]) {
      expect(node.getAttribute("type")).toBe("button");
      expect(node.className).toBe("risk-run");
    }
    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector(".go")).toBeNull();
  });

  it("broken inputs: one message each, Run disabled, nothing runs or counts", () => {
    renderPage();
    openAsset();
    fireEvent.change(input(A.fields.propertyValue), { target: { value: "" } });
    fireEvent.change(input(A.fields.volatility), { target: { value: "101" } });
    fireEvent.change(input(A.fields.horizonYears), { target: { value: "51" } });
    expect([...sim().getByRole("alert").querySelectorAll("li")].map((item) => item.textContent)).toEqual([M.propertyValue, M.volatility, M.horizon]);
    expect(runButton().disabled).toBe(true);
    fireEvent.click(runButton());
    fireEvent.change(bsInput(B.fields.strike), { target: { value: "-1" } });
    fireEvent.change(bsInput(B.fields.maturity), { target: { value: "50.5" } });
    expect([...bs().getByRole("alert").querySelectorAll("li")].map((item) => item.textContent)).toEqual([BM.strike, BM.maturity]);
    expect(pricingButton().disabled).toBe(true);
    fireEvent.click(pricingButton());
    expect(panelNode().querySelector(".risk-cards")).toBeNull();
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBeNull();
  });
});

describe("Run the simulation", () => {
  it("shows Running… first, then the cards with the seed-12345 numbers, both charts and the share note", async () => {
    renderPage();
    openAsset();
    fireEvent.click(runButton());
    expect(runButton().textContent).toBe("Running…");
    expect(runButton().disabled).toBe(true);
    expect(pricingButton().disabled).toBe(true);
    expect(sim().getByRole("status").textContent).toBe("Running…");
    expect(input(A.fields.propertyValue).disabled).toBe(true);
    await waitFor(() => expect(simNode().querySelector(".risk-cards")).toBeTruthy());
    const node = simNode();
    expect(card(node, C.propertyToday)).toBe("300,000.00");
    expect(card(node, C.shareToday)).toBe("60,000.00");
    expect(card(node, C.meanValue)).toBe("385,349.83");
    expect(card(node, C.p5Value)).toBe("259,905.83");
    expect(card(node, C.p50Value)).toBe("373,714.85");
    expect(card(node, C.p95Value)).toBe("543,963.55");
    expect(card(node, C.meanShare)).toBe("77,069.97");
    expect(card(node, C.p5Share)).toBe("51,981.17");
    expect(card(node, C.p50Share)).toBe("74,742.97");
    expect(card(node, C.p95Share)).toBe("108,792.71");
    expect(card(node, C.valueAtRisk(95))).toBe("8,018.13");
    expect(card(node, C.expectedShortfall(95))).toBe("12,476.90");
    expect(node.querySelectorAll(".risk-card")).toHaveLength(12);
    expect(node.textContent).toContain("5,000 paths, seed 12345, horizon 5 years.");
    expect(node.textContent).toContain(A.shareNote);
    expect(node.textContent).toContain("Loss in your share's value from today, exceeded in only 5% of paths.");
    expect(sim().getByRole("img", { name: A.fanChart.title })).toBeTruthy();
    expect(sim().getByRole("img", { name: A.histogramChart.title })).toBeTruthy();
    expect(node.textContent).not.toContain(M.fewTail);
    expect(panelText()).not.toMatch(BAD_TEXT);
  });

  it("99% with 1,000 paths: its own numbers and the few-results warning", async () => {
    renderPage();
    openAsset();
    fireEvent.change(select(A.fields.confidence), { target: { value: "99" } });
    fireEvent.change(select(A.fields.paths), { target: { value: "1000" } });
    await run();
    expect(simNode().textContent).toContain(M.fewTail);
    expect(card(simNode(), C.valueAtRisk(99))).toMatch(/^\d{1,3}(,\d{3})*\.\d{2}$/);
  });

  it("sigma 0: the certain value, and the gain shown in words, never a minus sign, NaN or Infinity", async () => {
    renderPage();
    openAsset();
    fireEvent.change(input(A.fields.volatility), { target: { value: "0" } });
    await run();
    expect(card(simNode(), C.p5Value)).toBe("385,207.63");
    expect(card(simNode(), C.p95Value)).toBe("385,207.63");
    expect(card(simNode(), C.valueAtRisk(95))).toBe("No loss at 95%");
    expect(card(simNode(), C.expectedShortfall(95))).toBe("No loss at 95%");
    expect(panelText()).not.toMatch(BAD_TEXT);
  });

  it("antithetic draws: the summary says so, the numbers change and the saved inputs carry antithetic: true", async () => {
    renderPage();
    openAsset();
    fireEvent.click(input(A.fields.antithetic));
    expect(input(A.fields.antithetic).checked).toBe(true);
    await run();
    expect(simNode().textContent).toContain("5,000 paths, seed 12345, horizon 5 years, antithetic draws.");
    expect(card(simNode(), C.valueAtRisk(95))).toBe("7,810.26");
    await saveToVault();
    expect(captured.savedDeals[0].inputs).toEqual({ ...EXPECTED_INPUTS, antithetic: true });
  });

  it("the same seed shows the same numbers on a second run; changing an input marks the run as old", async () => {
    renderPage();
    openAsset();
    await run();
    const first = [...simNode().querySelectorAll(".risk-card strong")].map((node) => node.textContent);
    fireEvent.change(input(A.fields.drift), { target: { value: "3" } });
    expect(simNode().textContent).toContain("The inputs have changed since this run. Press Run to update.");
    fireEvent.change(input(A.fields.drift), { target: { value: "5" } });
    await run();
    expect([...simNode().querySelectorAll(".risk-card strong")].map((node) => node.textContent)).toEqual(first);
  });
});

describe("save, share and export", () => {
  it("after a Run: Save to Dashboard, the exports and the Vault bar; Share asks to sign in in the browser-only Vault", async () => {
    renderPage();
    openAsset();
    await run();
    for (const name of ["Save to Dashboard", "Export PDF", "Export CSV", "Export Excel", "Save to Vault", "Compare"]) {
      expect(button(name).disabled).toBe(false);
    }
    expect(button("Share Link").disabled).toBe(true);
    expect(simNode().textContent).toContain(SUKUK_RISK_REPORT.saveNote);
    // The Black-Scholes section has no save or export buttons.
    for (const name of [/save/i, /share/i, /export/i]) expect(bs().queryByRole("button", { name })).toBeNull();
  });

  it("Save to Vault and Save to Dashboard save exactly the run shown: deal type, inputs with the seed, summary results only", async () => {
    renderPage();
    openAsset();
    await run();
    await saveToVault();
    const deal = captured.savedDeals[0];
    expect(deal.calculator_type).toBe("Asset Value Simulation");
    expect(deal.inputs).toEqual(EXPECTED_INPUTS);
    expect(deal.results).toMatchObject(EXPECTED_SCALARS);
    expect(deal.results.histogram).toHaveLength(30);
    expect(deal.results.valueBands).toHaveLength(61);
    expect(Object.keys(deal.results)).not.toContain("paths");
    await act(async () => {
      fireEvent.click(button("Save to Dashboard"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(2));
    expect(captured.savedDeals[1].calculator_type).toBe("Asset Value Simulation");
    expect(captured.savedDeals[1].inputs).toEqual(EXPECTED_INPUTS);
    expect(captured.savedDeals[1].results).toEqual(deal.results);
  });

  it("the live PDF, CSV and Excel go through the registered builder with the saved deal", async () => {
    renderPage();
    openAsset();
    await run();
    await saveToVault();
    await act(async () => {
      fireEvent.click(button("Export PDF"));
    });
    await act(async () => {
      fireEvent.click(button("Export CSV"));
    });
    await act(async () => {
      fireEvent.click(button("Export Excel"));
    });
    await waitFor(() => expect(captured.xlsx).toHaveLength(1));
    const deal = persisted(captured.savedDeals[0]);
    const expected = stable(calculatorReportFor("Asset Value Simulation", deal.inputs, deal.results)!);
    expect(expected.title).toBe("Asset Value Simulation Report");
    expect(stable(captured.pdf[0])).toEqual(expected);
    expect(stable(captured.csv[0].data)).toEqual(expected);
    expect(captured.csv[0].calculator).toBe("asset-value-simulation");
    expect(stable(captured.xlsx[0].data)).toEqual(expected);
    expect(captured.xlsx[0].filename).toMatch(/asset-value-simulation/);
  });

  it("editing an input disables Save, Share and the exports until it is changed back; nothing is saved", async () => {
    renderPage();
    openAsset();
    await run();
    fireEvent.change(input(A.fields.seed), { target: { value: "1" } });
    for (const name of ["Save to Dashboard", "Export PDF", "Export CSV", "Export Excel"]) expect(button(name).disabled).toBe(true);
    const fieldset = simNode().querySelector("fieldset.risk-save-actions") as HTMLFieldSetElement;
    expect(fieldset.disabled).toBe(true);
    for (const name of ["Save to Vault", "Share Link", "Compare"]) expect(button(name).matches(":disabled")).toBe(true);
    expect(simNode().textContent).toContain(SUKUK_RISK_REPORT.staleSave);
    fireEvent.click(input(A.fields.antithetic));
    fireEvent.click(input(A.fields.antithetic));
    fireEvent.change(input(A.fields.seed), { target: { value: "12345" } });
    expect(fieldset.disabled).toBe(false);
    expect(button("Save to Dashboard").disabled).toBe(false);
    // A Black-Scholes run or edit does not touch the simulation's Save.
    fireEvent.change(bsInput(B.fields.spot), { target: { value: "90" } });
    expect(button("Save to Dashboard").disabled).toBe(false);
    expect(captured.savedDeals).toHaveLength(0);
  });

  it("the Sukuk and Floating tabs still run and save their own deal types after the Asset value tab was used", async () => {
    renderPage();
    openAsset();
    await run();
    fireEvent.click(page().getByRole("tab", { name: "Sukuk rate risk" }));
    const sukuk = within(document.getElementById("risk-panel-sukuk") as HTMLElement);
    await act(async () => {
      fireEvent.click(sukuk.getByRole("button", { name: "Run" }));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-sukuk .risk-cards")).toBeTruthy());
    await waitFor(() => expect(sukuk.getByRole("button", { name: "Run" }).textContent).toBe("Run"));
    await act(async () => {
      fireEvent.click(sukuk.getByRole("button", { name: "Save to Vault" }));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].calculator_type).toBe("Sukuk Rate Risk");
    expect(captured.savedDeals[0].results).toMatchObject({ baseValue: 1084.16, valueAtRisk: 26.57, expectedShortfall: 45.76 });
    fireEvent.click(page().getByRole("tab", { name: "Floating rent risk" }));
    const floating = within(document.getElementById("risk-panel-floating") as HTMLElement);
    await act(async () => {
      fireEvent.click(floating.getByRole("button", { name: "Run" }));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeTruthy());
    await waitFor(() => expect(floating.getByRole("button", { name: "Run" }).textContent).toBe("Run"));
    await act(async () => {
      fireEvent.click(floating.getByRole("button", { name: "Save to Vault" }));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(2));
    expect(captured.savedDeals[1].calculator_type).toBe("Floating Rent Risk");
    expect(captured.savedDeals[1].results).toMatchObject({ meanTotalRent: 150230.06, valueAtRisk: 55445.82 });
    // The Asset value run is still there, hidden.
    expect(simNode().querySelector(".risk-cards")).toBeTruthy();
  });
});

describe("the saved deal in the Vault", () => {
  it("shows its card (first four results) and exports PDF, CSV and Excel with the run's numbers", async () => {
    renderPage();
    openAsset();
    await run();
    await saveToVault();
    const deal = persisted(captured.savedDeals[0]);
    const live = stable(calculatorReportFor("Asset Value Simulation", deal.inputs, deal.results)!);
    renderVault([deal]);
    const vaultCard = dealCard(deal.title);
    expect(vaultCard.getByText("Asset Value Simulation")).toBeTruthy();
    const preview = [...(vaultCard.getByText("shareValueToday").closest("dl") as HTMLElement).querySelectorAll("div")].map((row) => row.textContent);
    expect(preview).toEqual(["shareValueToday60000", "meanShareValue77069.97", "valueAtRisk8018.13", "expectedShortfall12476.9"]);
    const exported = await clickVaultExports(deal.title);
    expect(stable(exported.pdf)).toEqual(live);
    expect(stable(exported.csv.data)).toEqual(live);
    expect(stable(exported.xlsx.data)).toEqual(live);
    expect(vaultCard.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/NaN|\[object Object\]/);
  });

  it("an old or incomplete Asset Value Simulation deal still lists and exports", async () => {
    const deal = {
      id: "old-asset-1", calculator_type: "Asset Value Simulation", title: "Old asset deal",
      inputs: { propertyValue: 300000 }, results: { shareValueToday: 60000 }, created_at: "2026-12-01T10:00:00.000Z",
    };
    renderVault([deal]);
    const exported = await clickVaultExports("Old asset deal");
    const values = exported.pdf.results.map((field) => String(field.value ?? "-"));
    expect(values.join(" ")).not.toMatch(BAD_TEXT);
    expect(within(document.body).getByText("Old asset deal")).toBeTruthy();
  });
});

describe("Black-Scholes reference pricing", () => {
  it("Run pricing: call 10.4506, put 5.5735, parity holds, the Monte Carlo cards, the convergence chart and table", async () => {
    renderPage();
    openAsset();
    fireEvent.click(pricingButton());
    expect(pricingButton().textContent).toBe("Running…");
    expect(runButton().disabled).toBe(true);
    await waitFor(() => expect(bsNode().querySelector(".risk-cards")).toBeTruthy());
    const node = bsNode();
    expect(card(node, B.cards.call)).toBe("10.4506");
    expect(card(node, B.cards.put)).toBe("5.5735");
    expect(card(node, B.cards.callMinusPut)).toBe("4.8771");
    expect(card(node, B.cards.forwardGap)).toBe("4.8771");
    expect(card(node, B.cards.parity)).toBe("Holds");
    expect(card(node, B.cards.monteCarloCall("100,000"))).toBe("10.4631");
    expect(card(node, B.cards.monteCarloPut("100,000"))).toBe("5.5599");
    expect(node.textContent).toContain("100,000 draws, seed 12345.");
    expect(bs().getByRole("img", { name: B.convergence.chartTitle })).toBeTruthy();
    const rows = [...node.querySelectorAll(".risk-convergence-table tbody tr")].map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows.map((row) => row[0])).toEqual(["100", "250", "500", "1,000", "2,500", "5,000", "10,000", "25,000", "50,000", "100,000"]);
    expect(rows[9]).toEqual(["100,000", "10.4631", "10.4506", "0.0125", "0.0468"]);
    expect(rows[0][1]).toBe("10.1166");
    // Screen only: nothing is saved and the simulation section shows no results.
    expect(simNode().querySelector(".risk-cards")).toBeNull();
    expect(captured.savedDeals).toHaveLength(0);
    expect(panelText()).not.toMatch(BAD_TEXT);
  });

  it("Hull's example 42 / 40 / 10% / 20% / 0.5 year: call 4.7594, put 0.8086", async () => {
    renderPage();
    openAsset();
    fireEvent.change(bsInput(B.fields.spot), { target: { value: "42" } });
    fireEvent.change(bsInput(B.fields.strike), { target: { value: "40" } });
    fireEvent.change(bsInput(B.fields.rate), { target: { value: "10" } });
    fireEvent.change(bsInput(B.fields.maturity), { target: { value: "0.5" } });
    await price();
    expect(card(bsNode(), B.cards.call)).toBe("4.7594");
    expect(card(bsNode(), B.cards.put)).toBe("0.8086");
    expect(card(bsNode(), B.cards.parity)).toBe("Holds");
  });

  it("the edge notes for strike 0, maturity 0 and volatility 0; an edit marks the pricing run as old", async () => {
    renderPage();
    openAsset();
    fireEvent.change(bsInput(B.fields.strike), { target: { value: "0" } });
    await price();
    expect(bsNode().textContent).toContain(B.edges.strikeZero);
    expect(card(bsNode(), B.cards.call)).toBe("100.0000");
    expect(card(bsNode(), B.cards.put)).toBe("0.0000");
    fireEvent.change(bsInput(B.fields.strike), { target: { value: "100" } });
    fireEvent.change(bsInput(B.fields.maturity), { target: { value: "0" } });
    expect(bsNode().textContent).toContain("The inputs have changed since this run. Press Run to update.");
    await price();
    expect(bsNode().textContent).toContain(B.edges.maturityZero);
    expect(card(bsNode(), B.cards.call)).toBe("0.0000");
    fireEvent.change(bsInput(B.fields.maturity), { target: { value: "1" } });
    fireEvent.change(bsInput(B.fields.volatility), { target: { value: "0" } });
    await price();
    expect(bsNode().textContent).toContain(B.edges.volatilityZero);
    expect(card(bsNode(), B.cards.call)).toBe("4.8771");
    expect(panelText()).not.toMatch(BAD_TEXT);
  });
});
