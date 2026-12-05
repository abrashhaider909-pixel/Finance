/**
 * Phase 145B: on the free plan the Monthly income field works before the one free
 * calculation and is disabled once the limit is reached, like every other input. usePlan is
 * mocked here only.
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
const field = () => within(document.body).getByLabelText(/^Monthly income \(optional\)$/) as HTMLInputElement;

describe("free plan, Islamic Mortgage page, monthly income", () => {
  it("before the free calculation the field works; after it, it is disabled and the results stay", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect(field().disabled).toBe(false);
    fireEvent.change(field(), { target: { value: "4000" } });
    expect(text()).not.toContain("Payment as % of income");

    fireEvent.click(document.querySelector("button.go")!);
    expect(text()).toContain("Payment as % of income");
    expect(text()).toContain("45.00%");
    expect(text()).toContain("Your monthly payment is above 40% of your income. Check affordability with your bank.");
    expect(field().disabled).toBe(true);
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    expect(text()).not.toMatch(/NaN|Infinity|undefined/);
    window.localStorage.clear();
  });
});
