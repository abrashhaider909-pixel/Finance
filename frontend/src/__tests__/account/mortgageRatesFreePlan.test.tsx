/**
 * Phase 142A: on the free plan, before the one free calculation, the Islamic Mortgage page shows
 * nothing new (no rate cards, no note, no ownership section). usePlan is mocked here only.
 */
import { fireEvent, render } from "@testing-library/react";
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

describe("free plan, Islamic Mortgage page", () => {
  it("before the free calculation: nothing new; after it: the rate cards and the ownership section", async () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    const text = () => document.body.textContent ?? "";
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect(text()).not.toContain("Annual rate (monthly compounding)");
    expect(text()).not.toContain("True effective annual rate");
    expect(text()).not.toContain("Your ownership");

    fireEvent.click(document.querySelector("button.go")!);
    expect(text()).toContain("Annual rate (monthly compounding)");
    expect(text()).toContain("5.12%");
    expect(text()).toContain("Your ownership");
  });
});
