/**
 * QUANT-1C: the Floating rent risk tab of the Risk Lab (Pro plan and a signed-in user from
 * setup.ts): tabs, inputs, the Run flow, the cards, Save to Dashboard, Save to Vault, Share, the
 * live PDF / CSV / Excel exports and the saved deal in the Vault. The Sukuk tab keeps working.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import RiskLab from "../../calculators/RiskLab";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { RISK_LAB_FLOATING as F, SUKUK_RISK_REPORT } from "../../lib/glossary";
import type { ReportData } from "../../lib/pdfReport";
import { FLOATING_RISK_MESSAGES as M } from "../../lib/quant/floatingRentRisk";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

const panel = () => within(document.getElementById("risk-panel-floating") as HTMLElement);
const panelText = () => document.getElementById("risk-panel-floating")?.textContent ?? "";
const input = (label: string) => panel().getByLabelText(label, { exact: false, selector: "input" }) as HTMLInputElement;
const select = (label: string) => panel().getByLabelText(label, { exact: false, selector: "select" }) as HTMLSelectElement;
const button = (name: string | RegExp) => panel().getByRole("button", { name }) as HTMLButtonElement;
const runButton = () => button(/^(Run|Running…)$/);
const C = F.cards;

const EXPECTED_INPUTS = {
  propertyPrice: 300000, downPaymentPercent: 20, tenureYears: 25, financeType: "Ijara", paymentMethod: "equal",
  startingKiborPercent: 3, longRunKiborPercent: 3, marginPercent: 2, meanReversion: 0.1, volatilityPercent: 1,
  paths: 1000, seed: 12345, confidence: 95,
};
const EXPECTED_SCALARS = {
  baseTotalRent: 150500, meanTotalRent: 150230.06, valueAtRisk: 55445.82, expectedShortfall: 70446.34,
  baseTotalPaid: 450500, baseHighestPayment: 1800, p5TotalRent: 95629.84, p50TotalRent: 149919.62, p95TotalRent: 205945.82,
  meanTotalPaid: 450230.06, highestPaymentP5: 1800, highestPaymentP50: 1880.1, highestPaymentP95: 2226.53, tailCount: 50,
};

function renderPage() {
  return render(<MemoryRouter><RiskLab /></MemoryRouter>);
}

function openFloating() {
  fireEvent.click(page().getByRole("tab", { name: F.tab }));
}

async function run() {
  await act(async () => {
    fireEvent.click(runButton());
  });
  await waitFor(() => expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeTruthy());
  await waitFor(() => expect(runButton().textContent).toBe("Run"));
}

async function saveToVault(count = 1) {
  await act(async () => {
    fireEvent.click(button("Save to Vault"));
  });
  await waitFor(() => expect(captured.savedDeals).toHaveLength(count));
}

function card(label: string): string {
  const article = [...document.querySelectorAll("#risk-panel-floating .risk-card")].find((node) => node.querySelector("span")?.textContent === label);
  return article?.querySelector("strong")?.textContent ?? "";
}

const stable = (data: ReportData) => ({ ...data, generatedAt: undefined, fileName: undefined });

describe("tabs", () => {
  it("two tabs; Sukuk is selected and the Floating tab is not built until it is opened", () => {
    renderPage();
    expect(page().getAllByRole("tab").map((tab) => [tab.textContent, tab.getAttribute("aria-selected")])).toEqual([
      // QUANT-1E changed this line: the Risk Lab now has a third tab, Asset value.
      ["Sukuk rate risk", "true"], ["Floating rent risk", "false"], ["Asset value", "false"],
    ]);
    expect(document.getElementById("risk-panel-floating")?.hasAttribute("hidden")).toBe(true);
    expect(panelText()).toBe("");
    openFloating();
    expect(page().getAllByRole("tab").map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]); // QUANT-1E: third tab
    expect(document.getElementById("risk-panel-sukuk")?.hasAttribute("hidden")).toBe(true);
    expect(document.getElementById("risk-panel-floating")?.hasAttribute("hidden")).toBe(false);
  });

  it("each tab keeps its inputs when switching back and forth; arrow keys move between tabs", () => {
    renderPage();
    openFloating();
    fireEvent.change(input(F.fields.propertyPrice), { target: { value: "500000" } });
    fireEvent.click(page().getByRole("tab", { name: "Sukuk rate risk" }));
    const sukukFace = within(document.getElementById("risk-panel-sukuk") as HTMLElement).getByLabelText("Face value", { exact: false, selector: "input" }) as HTMLInputElement;
    fireEvent.change(sukukFace, { target: { value: "2000" } });
    openFloating();
    expect(input(F.fields.propertyPrice).value).toBe("500000");
    expect(sukukFace.value).toBe("2000");
    const floatingTab = page().getByRole("tab", { name: F.tab });
    fireEvent.keyDown(floatingTab, { key: "ArrowRight" });
    // QUANT-1E changed these two lines: ArrowRight from the Floating tab now reaches the third tab
    // (Asset value) instead of wrapping to Sukuk; ArrowLeft from there comes back.
    expect(page().getByRole("tab", { name: "Asset value" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(page().getByRole("tab", { name: "Asset value" }), { key: "ArrowLeft" });
    expect(floatingTab.getAttribute("aria-selected")).toBe("true");
  });
});

describe("Floating rent risk inputs", () => {
  it("the defaults, the assumption line, the advice note and no results before Run", () => {
    renderPage();
    openFloating();
    expect(input(F.fields.propertyPrice).value).toBe("300000");
    expect(input(F.fields.downPaymentPercent).value).toBe("20");
    expect(input(F.fields.tenureYears).value).toBe("25");
    expect(select(F.fields.financeType).value).toBe("Ijara");
    expect([...select(F.fields.financeType).options].map((option) => option.textContent)).toEqual(["Ijara", "Diminishing Musharakah"]);
    expect(select(F.fields.paymentMethod).value).toBe("equal");
    expect([...select(F.fields.paymentMethod).options].map((option) => option.textContent)).toEqual(["Equal unit purchase", "Level monthly payment"]);
    expect(input(F.fields.startingKibor).value).toBe("3");
    expect(input(F.fields.longRunKibor).value).toBe("3");
    expect(input(F.fields.margin).value).toBe("2");
    expect(input(F.fields.cap).value).toBe("");
    expect(input(F.fields.floor).value).toBe("");
    expect(input(F.fields.meanReversion).value).toBe("0.10");
    expect(input(F.fields.volatility).value).toBe("1");
    expect(select(F.fields.confidence).value).toBe("95");
    expect(input(F.fields.income).value).toBe("");
    expect(select(F.fields.paths).value).toBe("1000");
    expect([...select(F.fields.paths).options].map((option) => option.textContent)).toEqual(["1,000", "2,000"]);
    expect(input(F.fields.seed).value).toBe("12345");
    expect(panelText()).toContain("Simulated KIBOR is an assumption, not a forecast.");
    expect(panelText()).toContain(
      "Simulation for education only. Not financial, investment or Shariah advice. Results depend entirely on the assumptions you enter, and real rates and prices can move outside every simulated range.",
    );
    expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeNull();
    for (const name of [/save/i, /share/i, /export/i, /compare/i]) expect(panel().queryByRole("button", { name })).toBeNull();
  });

  it("Run is type=button, not class go, and there is no form", () => {
    renderPage();
    openFloating();
    expect(runButton().getAttribute("type")).toBe("button");
    expect(runButton().className).toBe("risk-run");
    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector(".go")).toBeNull();
  });

  it("the long-run KIBOR follows the starting KIBOR until it is changed by hand", () => {
    renderPage();
    openFloating();
    fireEvent.change(input(F.fields.startingKibor), { target: { value: "7" } });
    expect(input(F.fields.longRunKibor).value).toBe("7");
    fireEvent.change(input(F.fields.longRunKibor), { target: { value: "6" } });
    fireEvent.change(input(F.fields.startingKibor), { target: { value: "8" } });
    expect(input(F.fields.longRunKibor).value).toBe("6");
  });

  it("broken inputs: one message each, Run disabled, nothing runs or counts", () => {
    renderPage();
    openFloating();
    fireEvent.change(input(F.fields.propertyPrice), { target: { value: "" } });
    fireEvent.change(input(F.fields.cap), { target: { value: "3" } });
    fireEvent.change(input(F.fields.floor), { target: { value: "5" } });
    fireEvent.change(input(F.fields.volatility), { target: { value: "12" } });
    fireEvent.change(input(F.fields.income), { target: { value: "-1" } });
    const list = panel().getByRole("alert");
    expect([...list.querySelectorAll("li")].map((item) => item.textContent)).toEqual([M.propertyPrice, M.floorAboveCap, M.volatility, M.income]);
    expect(runButton().disabled).toBe(true);
    fireEvent.click(runButton());
    expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeNull();
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBeNull();
  });
});

describe("Run", () => {
  it("shows Running… first, then the base case and the simulated cards with the seed-12345 numbers", async () => {
    renderPage();
    openFloating();
    fireEvent.click(runButton());
    expect(runButton().textContent).toBe("Running…");
    expect(runButton().disabled).toBe(true);
    expect(panel().getByRole("status").textContent).toBe("Running…");
    expect(input(F.fields.propertyPrice).disabled).toBe(true);
    await waitFor(() => expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeTruthy());
    expect(card(C.baseTotalRent)).toBe("150,500.00");
    expect(card(C.baseTotalPaid)).toBe("450,500.00");
    expect(card(C.baseHighestPayment)).toBe("1,800.00");
    expect(card(C.meanTotalRent)).toBe("150,230.06");
    expect(card(C.p5TotalRent)).toBe("95,629.84");
    expect(card(C.p50TotalRent)).toBe("149,919.62");
    expect(card(C.p95TotalRent)).toBe("205,945.82");
    expect(card(C.valueAtRisk(95))).toBe("55,445.82");
    expect(card(C.expectedShortfall(95))).toBe("70,446.34");
    expect(card(C.meanTotalPaid)).toBe("450,230.06");
    expect(card(C.highestP5)).toBe("1,800.00");
    expect(card(C.highestP50)).toBe("1,880.10");
    expect(card(C.highestP95)).toBe("2,226.53");
    expect(document.querySelectorAll("#risk-panel-floating .risk-card")).toHaveLength(13);
    expect(panelText()).toContain("1,000 paths, seed 12345, 25 years.");
    expect(panelText()).toContain(F.baseCase);
    expect(panel().getByRole("img", { name: F.fanChart.title })).toBeTruthy();
    expect(panel().getByRole("img", { name: F.histogramChart.title })).toBeTruthy();
    expect(panelText()).not.toContain(M.fewTail);
    expect(panelText()).not.toMatch(BAD_TEXT);
  });

  it("income 4,500: the payment-to-income cards and 64.90% of paths above 40%", async () => {
    renderPage();
    openFloating();
    fireEvent.change(input(F.fields.income), { target: { value: "4500" } });
    await run();
    expect(card(C.basePaymentToIncome)).toBe("40.00%");
    expect(card(C.incomeP5)).toBe("40.00%");
    expect(card(C.incomeP50)).toBe("41.78%");
    expect(card(C.incomeP95)).toBe("49.48%");
    expect(card(C.shareAbove)).toBe("64.90%");
    expect(document.querySelectorAll("#risk-panel-floating .risk-card")).toHaveLength(18);
  });

  it("Level at 99%: its own numbers and the few-results warning", async () => {
    renderPage();
    openFloating();
    fireEvent.change(select(F.fields.paymentMethod), { target: { value: "level" } });
    fireEvent.change(select(F.fields.confidence), { target: { value: "99" } });
    await run();
    expect(card(C.baseTotalRent)).toBe("180,903.62");
    expect(card(C.baseHighestPayment)).toBe("1,403.02");
    expect(panelText()).toContain(M.fewTail);
    expect(card(C.valueAtRisk(99))).not.toBe("");
  });

  it("sigma 0: no extra rent is shown in words, never a minus sign, NaN or Infinity", async () => {
    renderPage();
    openFloating();
    fireEvent.change(input(F.fields.volatility), { target: { value: "0" } });
    await run();
    expect(card(C.valueAtRisk(95))).toBe("No extra rent at 95%");
    expect(card(C.expectedShortfall(95))).toBe("No extra rent at 95%");
    expect(card(C.p95TotalRent)).toBe("150,500.00");
    expect(panelText()).not.toMatch(BAD_TEXT);
  });

  it("the same seed shows the same numbers on a second run; changing an input marks the run as old", async () => {
    renderPage();
    openFloating();
    await run();
    const first = [...document.querySelectorAll("#risk-panel-floating .risk-card strong")].map((node) => node.textContent);
    fireEvent.change(input(F.fields.margin), { target: { value: "3" } });
    expect(panelText()).toContain("The inputs have changed since this run. Press Run to update.");
    fireEvent.change(input(F.fields.margin), { target: { value: "2" } });
    await run();
    expect([...document.querySelectorAll("#risk-panel-floating .risk-card strong")].map((node) => node.textContent)).toEqual(first);
  });
});

describe("save, share and export", () => {
  it("after a Run: Save to Dashboard, the exports and the Vault bar; Share asks to sign in in the browser-only Vault", async () => {
    renderPage();
    openFloating();
    await run();
    for (const name of ["Save to Dashboard", "Export PDF", "Export CSV", "Export Excel", "Save to Vault", "Compare"]) {
      expect(button(name).disabled).toBe(false);
    }
    expect(button("Share Link").disabled).toBe(true);
    expect(panelText()).toContain(SUKUK_RISK_REPORT.saveNote);
  });

  it("Save to Vault saves exactly the run shown: deal type, inputs with the seed and summary results only", async () => {
    renderPage();
    openFloating();
    await run();
    await saveToVault();
    const deal = captured.savedDeals[0];
    expect(deal.calculator_type).toBe("Floating Rent Risk");
    expect(deal.inputs).toEqual(EXPECTED_INPUTS);
    expect(deal.results).toMatchObject(EXPECTED_SCALARS);
    expect(deal.results.histogram).toHaveLength(30);
    expect(deal.results.kiborBands).toHaveLength(25);
    expect(Object.keys(deal.results)).not.toContain("paths");
  });

  it("Save to Dashboard saves the same deal", async () => {
    renderPage();
    openFloating();
    await run();
    await act(async () => {
      fireEvent.click(button("Save to Dashboard"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].calculator_type).toBe("Floating Rent Risk");
    expect(captured.savedDeals[0].inputs).toEqual(EXPECTED_INPUTS);
    expect(captured.savedDeals[0].results).toMatchObject(EXPECTED_SCALARS);
  });

  it("the live PDF, CSV and Excel go through the registered builder with the saved deal", async () => {
    renderPage();
    openFloating();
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
    const expected = stable(calculatorReportFor("Floating Rent Risk", deal.inputs, deal.results)!);
    expect(expected.title).toBe("Floating Rent Risk Report");
    expect(stable(captured.pdf[0])).toEqual(expected);
    expect(stable(captured.csv[0].data)).toEqual(expected);
    expect(captured.csv[0].calculator).toBe("floating-rent-risk");
    expect(stable(captured.xlsx[0].data)).toEqual(expected);
    expect(captured.xlsx[0].filename).toMatch(/floating-rent-risk/);
  });

  it("editing an input disables Save, Share and the exports until it is changed back; nothing is saved", async () => {
    renderPage();
    openFloating();
    await run();
    fireEvent.change(input(F.fields.seed), { target: { value: "1" } });
    for (const name of ["Save to Dashboard", "Export PDF", "Export CSV", "Export Excel"]) expect(button(name).disabled).toBe(true);
    const fieldset = document.querySelector("#risk-panel-floating fieldset.risk-save-actions") as HTMLFieldSetElement;
    expect(fieldset.disabled).toBe(true);
    for (const name of ["Save to Vault", "Share Link", "Compare"]) expect(button(name).matches(":disabled")).toBe(true);
    expect(panelText()).toContain(SUKUK_RISK_REPORT.staleSave);
    fireEvent.change(input(F.fields.seed), { target: { value: "12345" } });
    expect(fieldset.disabled).toBe(false);
    expect(button("Save to Dashboard").disabled).toBe(false);
    expect(captured.savedDeals).toHaveLength(0);
  });

  it("a second run with an income saves the new run with its income results, never the earlier one", async () => {
    renderPage();
    openFloating();
    await run();
    await saveToVault();
    fireEvent.change(input(F.fields.income), { target: { value: "6000" } });
    await run();
    await saveToVault(2);
    expect(captured.savedDeals[1].inputs.monthlyIncome).toBe(6000);
    expect(captured.savedDeals[1].results).toMatchObject({ incomeP50: 31.34, shareAbovePercent: 0.6, basePaymentToIncome: 30 });
    expect(captured.savedDeals[0].inputs).not.toHaveProperty("monthlyIncome");
    expect(captured.savedDeals[0].results).not.toHaveProperty("incomeP50");
  });

  it("the Sukuk tab still runs and saves its own deal type after the Floating tab was used", async () => {
    renderPage();
    openFloating();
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
    expect(captured.savedDeals[0].results).toMatchObject({ baseValue: 1084.16, valueAtRisk: 26.57 });
    // The Floating run is still there, hidden.
    expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeTruthy();
  });
});

describe("the saved deal in the Vault", () => {
  it("shows its card (first four results) and exports PDF, CSV and Excel with the run's numbers", async () => {
    renderPage();
    openFloating();
    await run();
    await saveToVault();
    const deal = persisted(captured.savedDeals[0]);
    const live = stable(calculatorReportFor("Floating Rent Risk", deal.inputs, deal.results)!);
    renderVault([deal]);
    const vaultCard = dealCard(deal.title);
    expect(vaultCard.getByText("Floating Rent Risk")).toBeTruthy();
    const preview = [...(vaultCard.getByText("baseTotalRent").closest("dl") as HTMLElement).querySelectorAll("div")].map((row) => row.textContent);
    expect(preview).toEqual(["baseTotalRent150500", "meanTotalRent150230.06", "valueAtRisk55445.82", "expectedShortfall70446.34"]);
    const exported = await clickVaultExports(deal.title);
    expect(stable(exported.pdf)).toEqual(live);
    expect(stable(exported.csv.data)).toEqual(live);
    expect(stable(exported.xlsx.data)).toEqual(live);
    expect(vaultCard.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/NaN|\[object Object\]/);
  });

  it("an old or incomplete Floating Rent Risk deal still lists and exports", async () => {
    const deal = {
      id: "old-float-1", calculator_type: "Floating Rent Risk", title: "Old rent risk deal",
      inputs: { propertyPrice: 300000 }, results: { baseTotalRent: 150500 }, created_at: "2026-12-01T10:00:00.000Z",
    };
    renderVault([deal]);
    const exported = await clickVaultExports("Old rent risk deal");
    const values = exported.pdf.results.map((field) => String(field.value ?? "-"));
    expect(values.join(" ")).not.toMatch(BAD_TEXT);
    expect(within(document.body).getByText("Old rent risk deal")).toBeTruthy();
  });
});
