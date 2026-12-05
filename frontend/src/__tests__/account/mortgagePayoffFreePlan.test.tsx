/**
 * Phase 144B: on the free plan the Early payoff toggle and its month field work before the one
 * free calculation and are disabled once the limit is reached, like every other input.
 * usePlan is mocked here only.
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
const toggle = () => within(document.body).getByRole("button", { name: "Early payoff" }) as HTMLButtonElement;
const field = () => within(document.body).getByLabelText(/^Early payoff month/) as HTMLInputElement;

describe("free plan, Islamic Mortgage page, early payoff", () => {
  it("before the free calculation the toggle and field work; after it, both are disabled and the payoff results stay", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["false", false]);
    fireEvent.click(toggle());
    fireEvent.change(field(), { target: { value: "60" } });
    expect(text()).not.toContain("Payoff amount at month 60");

    fireEvent.click(document.querySelector("button.go")!);
    expect(text()).toContain("Payoff amount at month 60");
    expect(text()).toContain("192,000.00");
    expect(text()).toContain("96,400.00");
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["true", true]);
    expect(field().disabled).toBe(true);
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    // A disabled button does nothing.
    fireEvent.click(toggle());
    expect(text()).toContain("Payoff amount at month 60");
    window.localStorage.clear();
  });
});
