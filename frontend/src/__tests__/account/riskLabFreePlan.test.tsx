/**
 * QUANT-1A: on the free plan the Risk Lab follows the other calculators' rule: one free
 * calculation (one Run), then the inputs and Run are locked; with the free run used, the route
 * shows the paywall. usePlan is mocked here only.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import { RISK_LAB_SCREEN } from "../../lib/glossary";

const S = RISK_LAB_SCREEN.sukuk;
const KEY = "noorfinance-free-calculation-count";
const text = () => document.body.textContent ?? "";

function renderRoute() {
  return render(
    <MemoryRouter>
      <PlanGate>
        <RiskLab />
      </PlanGate>
    </MemoryRouter>,
  );
}

afterEach(() => window.localStorage.clear());

describe("free plan, Risk Lab", () => {
  it("before the free run: the note; after it: results, inputs and Run locked, the note to upgrade", async () => {
    window.localStorage.clear();
    renderRoute();
    expect(text()).toContain(S.freeFirst);
    const run = screen.getByRole("button", { name: "Run" }) as HTMLButtonElement;
    expect(run.disabled).toBe(false);
    fireEvent.click(run);
    expect(window.localStorage.getItem(KEY)).toBe("1");
    await waitFor(() => expect(document.querySelector(".risk-cards")).toBeTruthy());
    expect(text()).not.toContain(S.freeFirst);
    expect(text()).toContain(S.freeUsed);
    expect((screen.getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled).toBe(true);
    for (const field of document.querySelectorAll(".risk-inputs input, .risk-inputs select")) {
      expect((field as HTMLInputElement).disabled).toBe(true);
    }
    expect(text()).not.toMatch(/NaN|Infinity/);
  });

  it("with the free calculation already used, the route shows the paywall, not the page", () => {
    window.localStorage.setItem(KEY, "1");
    renderRoute();
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    expect(document.querySelector(".risk-lab")).toBeNull();
  });
});
