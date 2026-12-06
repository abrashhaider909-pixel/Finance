/**
 * QUANT-1B: on the free plan, the one free Run can be saved and exported like the other
 * calculators' free calculation; the inputs are locked after it, so the run never goes stale.
 * usePlan is mocked here only.
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react";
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
import { page } from "../helpers/page";

const button = (name: string) => page().getByRole("button", { name }) as HTMLButtonElement;

afterEach(() => window.localStorage.clear());

describe("free plan, Risk Lab save and export", () => {
  it("no Save before the free run; after it, Save to Vault saves the run and the exports work", async () => {
    window.localStorage.clear();
    render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
    expect(page().queryByRole("button", { name: "Save to Vault" })).toBeNull();
    await act(async () => {
      fireEvent.click(button("Run"));
    });
    await waitFor(() => expect(document.querySelector(".risk-cards")).toBeTruthy());
    expect(button("Run").disabled).toBe(true);
    for (const name of ["Export PDF", "Export CSV", "Export Excel"]) expect(button(name).disabled).toBe(false);
    expect((document.querySelector("fieldset.risk-save-actions") as HTMLFieldSetElement).disabled).toBe(false);
    await act(async () => {
      fireEvent.click(button("Save to Vault"));
    });
    await waitFor(() => expect(captured.savedDeals).toHaveLength(1));
    expect(captured.savedDeals[0].calculator_type).toBe("Sukuk Rate Risk");
    expect(captured.savedDeals[0].results).toMatchObject({ baseValue: 1084.16, valueAtRisk: 26.57, expectedShortfall: 45.76 });
    await act(async () => {
      fireEvent.click(button("Export PDF"));
    });
    await waitFor(() => expect(captured.pdf).toHaveLength(1));
    expect(captured.pdf[0].title).toBe("Sukuk Rate Risk Report");
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
    expect(document.body.textContent ?? "").not.toMatch(/NaN|Infinity|\[object Object\]/);
  });
});
