/**
 * QUANT-1E: the Asset value tab on the free plan follows the same rule as the other Risk Lab tabs
 * and calculators: one free Run (shared by the whole site; either the simulation or the pricing
 * Run uses it), then the inputs and both Run buttons are locked. The free simulation run can be
 * saved and exported. usePlan is mocked here only.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/usePlan", () => ({
  usePlan: () => ({
    planId: "free",
    loading: false,
    calculatorsBasic: false,
    calculatorsPro: false,
    apiAccess: false,
    error: null,
  }),
}));
vi.mock("react-plotly.js", () => ({ default: () => null }));

import PlanGate from "../../components/PlanGate";
import RiskLab from "../../calculators/RiskLab";
import { RISK_LAB_ASSET as A } from "../../lib/glossary";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";

const panel = () => within(document.getElementById("risk-panel-asset") as HTMLElement);
const button = (name: string) => panel().getByRole("button", { name }) as HTMLButtonElement;
const panelText = () => document.getElementById("risk-panel-asset")?.textContent ?? "";
const inputs = () => [...(document.getElementById("risk-panel-asset") as HTMLElement).querySelectorAll("input")];

function renderAsset() {
  render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
  fireEvent.click(page().getByRole("tab", { name: A.tab }));
}

afterEach(() => window.localStorage.clear());

describe("free plan, Asset value", () => {
  it("one free simulation Run: the note before, the cards after, then every input and both Run buttons locked; the run saves and exports", async () => {
    window.localStorage.clear();
    renderAsset();
    expect(panelText()).toContain("Run once to use your free calculation.");
    await act(async () => {
      fireEvent.click(button("Run simulation"));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-asset .risk-cards")).toBeTruthy());
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
    expect(button("Run simulation").disabled).toBe(true);
    expect(button("Run pricing").disabled).toBe(true);
    expect(inputs().length).toBeGreaterThan(10);
    expect(inputs().every((node) => node.disabled)).toBe(true);
    expect(panelText()).toContain("The free plan includes one calculation. Upgrade to continue.");
    for (const name of ["Export PDF", "Export CSV", "Export Excel"]) expect(button(name).disabled).toBe(false);
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].calculator_type).toBe("Asset Value Simulation");
    expect(captured.savedDeals[0].results).toMatchObject({ shareValueToday: 60000, valueAtRisk: 8018.13, expectedShortfall: 12476.9 });
    await act(async () => {
      fireEvent.click(button("Export PDF"));
    });
    await waitFor(() => expect(captured.pdf).toHaveLength(1));
    expect(captured.pdf[0].title).toBe("Asset Value Simulation Report");
    expect(document.body.textContent ?? "").not.toMatch(/NaN|Infinity|\[object Object\]/);
  });

  it("a free pricing Run uses the free calculation too, then the simulation cannot run", async () => {
    window.localStorage.clear();
    renderAsset();
    await act(async () => {
      fireEvent.click(button("Run pricing"));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-asset .risk-black-scholes .risk-cards")).toBeTruthy());
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
    expect(button("Run simulation").disabled).toBe(true);
    expect(button("Run pricing").disabled).toBe(true);
    expect(panelText()).toContain("The free plan includes one calculation. Upgrade to continue.");
    expect(document.querySelector("#risk-panel-asset .risk-asset-section .risk-cards-base")).toBeNull();
  });

  it("with the free calculation already used, the Risk Lab shows the paywall instead of the tab", () => {
    window.localStorage.setItem("noorfinance-free-calculation-count", "1");
    render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
    expect(page().queryByRole("tab", { name: A.tab })).toBeNull();
  });
});
