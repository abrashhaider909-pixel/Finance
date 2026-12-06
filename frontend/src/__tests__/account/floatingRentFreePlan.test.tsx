/**
 * QUANT-1C: the Floating rent risk tab on the free plan follows the same rule as the Sukuk tab and
 * the other calculators: one free Run (shared by the whole site), then the inputs and Run are
 * locked. The free run can be saved and exported. usePlan is mocked here only.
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
import { RISK_LAB_FLOATING as F } from "../../lib/glossary";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";

const panel = () => within(document.getElementById("risk-panel-floating") as HTMLElement);
const button = (name: string) => panel().getByRole("button", { name }) as HTMLButtonElement;
const panelText = () => document.getElementById("risk-panel-floating")?.textContent ?? "";

function renderFloating() {
  render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
  fireEvent.click(page().getByRole("tab", { name: F.tab }));
}

afterEach(() => window.localStorage.clear());

describe("free plan, Floating rent risk", () => {
  it("one free Run: the note before, the cards after, then inputs and Run locked; the run saves and exports", async () => {
    window.localStorage.clear();
    renderFloating();
    expect(panelText()).toContain("Run once to use your free calculation.");
    await act(async () => {
      fireEvent.click(button("Run"));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeTruthy());
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
    expect(button("Run").disabled).toBe(true);
    expect((panel().getByLabelText(F.fields.propertyPrice, { exact: false, selector: "input" }) as HTMLInputElement).disabled).toBe(true);
    expect(panelText()).toContain("The free plan includes one calculation. Upgrade to continue.");
    for (const name of ["Export PDF", "Export CSV", "Export Excel"]) expect(button(name).disabled).toBe(false);
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].calculator_type).toBe("Floating Rent Risk");
    expect(captured.savedDeals[0].results).toMatchObject({ baseTotalRent: 150500, valueAtRisk: 55445.82, expectedShortfall: 70446.34 });
    await act(async () => {
      fireEvent.click(button("Export PDF"));
    });
    await waitFor(() => expect(captured.pdf).toHaveLength(1));
    expect(captured.pdf[0].title).toBe("Floating Rent Risk Report");
    expect(document.body.textContent ?? "").not.toMatch(/NaN|Infinity|\[object Object\]/);
  });

  it("the free Run used on the Sukuk tab: the Floating tab opens locked and Run does nothing", async () => {
    window.localStorage.clear();
    render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
    const sukuk = within(document.getElementById("risk-panel-sukuk") as HTMLElement);
    await act(async () => {
      fireEvent.click(sukuk.getByRole("button", { name: "Run" }));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-sukuk .risk-cards")).toBeTruthy());
    fireEvent.click(page().getByRole("tab", { name: F.tab }));
    expect(button("Run").disabled).toBe(true);
    fireEvent.click(button("Run"));
    expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeNull();
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
  });

  it("with the free calculation already used, the route shows the paywall, not the page (as before)", () => {
    window.localStorage.setItem("noorfinance-free-calculation-count", "1");
    render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
    expect(document.querySelector(".risk-lab")).toBeNull();
    expect(page().queryByRole("tab", { name: F.tab })).toBeNull();
  });
});
