/**
 * Phase 143B: on the free plan the payment method toggle works before the one free calculation
 * and is disabled once the limit is reached, like every other input. usePlan is mocked here only.
 */
import { fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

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

import IslamicMortgageCalculator from "../../calculators/IslamicMortgageCalculator";

const text = () => document.body.textContent ?? "";
const group = () => within(document.body).getByRole("group", { name: "Payment method" });
const buttons = () => [...group().querySelectorAll("button")] as HTMLButtonElement[];

describe("free plan, Islamic Mortgage page, payment method", () => {
  it("before the free calculation the toggle works; after it, the toggle is disabled and the Level results stay", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect(buttons().map((button) => [button.textContent, button.getAttribute("aria-pressed"), button.disabled])).toEqual([
      ["Equal unit purchase", "true", false], ["Level monthly payment", "false", false],
    ]);
    fireEvent.click(within(group()).getByRole("button", { name: "Level monthly payment" }));
    expect(text()).not.toContain("1,403.02");

    fireEvent.click(document.querySelector("button.go")!);
    expect(text()).toContain("1,403.02");
    expect(text()).toContain("480,903.62");
    expect(buttons().map((button) => [button.getAttribute("aria-pressed"), button.disabled])).toEqual([["false", true], ["true", true]]);
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    // A disabled button does nothing.
    fireEvent.click(within(group()).getByRole("button", { name: "Equal unit purchase" }));
    expect(text()).toContain("1,403.02");
    window.localStorage.clear();
  });
});
