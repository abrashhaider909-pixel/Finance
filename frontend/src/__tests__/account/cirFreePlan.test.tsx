/**
 * QUANT-1D: on the free plan, choosing CIR changes nothing about the plan rule: one free Run (a
 * CIR run uses it), then the inputs, the model buttons and Run are locked. The free CIR run can be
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
import { captured } from "../helpers/capture";

const panel = () => within(document.getElementById("risk-panel-sukuk") as HTMLElement);
const button = (name: string) => panel().getByRole("button", { name }) as HTMLButtonElement;

afterEach(() => window.localStorage.clear());

describe("free plan, CIR", () => {
  it("one free CIR Run, then the model buttons, the CIR field and Run are locked; the run saves and exports", async () => {
    window.localStorage.clear();
    render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
    fireEvent.click(button("CIR"));
    await act(async () => {
      fireEvent.click(button("Run"));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-sukuk .risk-cards")).toBeTruthy());
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
    expect(button("Run").disabled).toBe(true);
    expect(button("Vasicek").disabled).toBe(true);
    expect(button("CIR").disabled).toBe(true);
    expect((panel().getByLabelText("CIR volatility (sigma, %)", { exact: false, selector: "input" }) as HTMLInputElement).disabled).toBe(true);
    expect(panel().getByRole("region", { name: "Vasicek and CIR compared" })).toBeTruthy();
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].inputs).toMatchObject({ rateModel: "cir", cirVolatilityPercent: 5 });
    expect(captured.savedDeals[0].results).toMatchObject({ rateModel: "CIR", baseValue: 1085.41, valueAtRisk: 38.72 });
    await act(async () => {
      fireEvent.click(button("Export PDF"));
    });
    await waitFor(() => expect(captured.pdf).toHaveLength(1));
    expect(captured.pdf[0].inputs[0]).toEqual({ label: "Rate model", value: "CIR", format: "text" });
    expect(document.body.textContent ?? "").not.toMatch(/NaN|Infinity|\[object Object\]/);
  });
});
