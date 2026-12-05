/**
 * Phase 145A: on the free plan the Costs toggle and its four fields work before the one free
 * calculation and are disabled once the limit is reached, like every other input. usePlan is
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
const body = () => within(document.body);
const toggle = () => body().getByRole("button", { name: "Costs" }) as HTMLButtonElement;
const field = (label: RegExp) => body().getByLabelText(label) as HTMLInputElement;
const LABELS = [/^Takaful \(as entered\) per year/, /^Processing fee$/, /^Registration and stamp duty$/, /^Other upfront costs$/];

describe("free plan, Islamic Mortgage page, costs", () => {
  it("before the free calculation the toggle and fields work; after it, all are disabled and the results stay", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["false", false]);
    fireEvent.click(toggle());
    ["0.5", "2400", "9000", "1500"].forEach((value, index) => fireEvent.change(field(LABELS[index]), { target: { value } }));
    expect(text()).not.toContain("Upfront costs");

    fireEvent.click(document.querySelector("button.go")!);
    expect(text()).toContain("Upfront costs");
    expect(text()).toContain("500,900.00");
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["true", true]);
    for (const label of LABELS) expect(field(label).disabled).toBe(true);
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    // A disabled button does nothing.
    fireEvent.click(toggle());
    expect(text()).toContain("500,900.00");
    expect(text()).not.toMatch(/NaN|Infinity|undefined/);
    window.localStorage.clear();
  });
});
