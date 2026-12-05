/**
 * Phase 142B: on the free plan, before the one free calculation, the Islamic Mortgage page shows
 * nothing new (no Single type / Compare all toggle). usePlan is mocked here only.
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

describe("free plan, Islamic Mortgage page, Compare all", () => {
  it("before the free calculation: no toggle; after it: the toggle, on Single type", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    const text = () => document.body.textContent ?? "";
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect(document.querySelector(".mortgage-view-toggle")).toBeNull();
    expect(text()).not.toContain("Compare all");
    expect(text()).not.toContain("Lowest total cost");

    fireEvent.click(document.querySelector("button.go")!);
    const pressed = [...document.querySelectorAll(".mortgage-view-toggle button")].map((button) => [
      button.textContent, button.getAttribute("aria-pressed"),
    ]);
    expect(pressed).toEqual([["Single type", "true"], ["Compare all", "false"]]);
    expect(document.querySelector(".mortgage-compare-section")).toBeNull();
  });
});
