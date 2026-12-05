/**
 * Phase 144A: on the free plan the Rent basis toggle and the floating-rent inputs work before the
 * one free calculation and are disabled once the limit is reached, like every other input.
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
const group = () => within(document.body).getByRole("group", { name: "Rent basis" });
const buttons = () => [...group().querySelectorAll("button")] as HTMLButtonElement[];
const field = (label: RegExp) => within(document.body).getByLabelText(label) as HTMLInputElement;

describe("free plan, Islamic Mortgage page, floating rent", () => {
  it("before the free calculation the inputs work; after it, every floating input is disabled and the results stay", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect(buttons().map((button) => [button.textContent, button.getAttribute("aria-pressed"), button.disabled])).toEqual([
      ["Fixed rate", "true", false], ["Floating (KIBOR + margin)", "false", false],
    ]);
    fireEvent.click(within(group()).getByRole("button", { name: "Floating (KIBOR + margin)" }));
    fireEvent.change(field(/^Starting KIBOR/), { target: { value: "3" } });
    fireEvent.change(field(/^Margin over KIBOR/), { target: { value: "1.5" } });
    fireEvent.change(field(/^KIBOR year 2 \(/), { target: { value: "3.5" } });
    // No results before the free calculation.
    expect(text()).not.toContain("Rent rate by year");
    expect(text()).not.toContain("Compare all");

    fireEvent.click(document.querySelector("button.go")!);
    expect(text()).toContain("1,700.00");
    expect(text()).toContain("Rent rate by year");
    expect(buttons().map((button) => [button.getAttribute("aria-pressed"), button.disabled])).toEqual([["false", true], ["true", true]]);
    for (const label of [/^Starting KIBOR/, /^Margin over KIBOR/, /^Cap/, /^Floor/, /^KIBOR year 2 \(/, /^KIBOR year 25 \(/, /^Profit rate/]) {
      expect(field(label).disabled).toBe(true);
    }
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    // A disabled button does nothing.
    fireEvent.click(within(group()).getByRole("button", { name: "Fixed rate" }));
    expect(text()).toContain("Rent rate by year");
    window.localStorage.clear();
  });
});
