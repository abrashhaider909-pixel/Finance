/**
 * Phase 144C: on the free plan the Extra payments toggle, its fields and the "After an extra
 * payment" buttons work before the one free calculation and are disabled once the limit is
 * reached, like every other input. usePlan is mocked here only.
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
const toggle = () => body().getByRole("button", { name: "Extra payments" }) as HTMLButtonElement;
const field = (label: RegExp) => body().getByLabelText(label) as HTMLInputElement;
const modeButton = (name: string) =>
  within(body().getByRole("group", { name: "After an extra payment" })).getByRole("button", { name }) as HTMLButtonElement;

describe("free plan, Islamic Mortgage page, extra payments", () => {
  it("before the free calculation the toggle, fields and mode work; after it, all are disabled and the results stay", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["false", false]);
    fireEvent.click(toggle());
    fireEvent.change(field(/^One-time extra payment/), { target: { value: "10000" } });
    fireEvent.change(field(/^Month of one-time extra payment/), { target: { value: "12" } });
    fireEvent.click(modeButton("Reduce payment"));
    fireEvent.click(modeButton("Reduce term"));
    expect(text()).not.toContain("Extra payments made");

    fireEvent.click(document.querySelector("button.go")!);
    expect(text()).toContain("Extra payments made");
    expect(text()).toContain("11,760.00");
    expect(text()).toContain("288 months (12 fewer)");
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["true", true]);
    for (const label of [/^One-time extra payment/, /^Month of one-time extra payment/, /^Yearly extra payment/]) {
      expect(field(label).disabled).toBe(true);
    }
    expect([modeButton("Reduce term").disabled, modeButton("Reduce payment").disabled]).toEqual([true, true]);
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    // A disabled button does nothing.
    fireEvent.click(toggle());
    fireEvent.click(modeButton("Reduce payment"));
    expect(text()).toContain("288 months (12 fewer)");
    expect(text()).not.toMatch(/NaN|Infinity|undefined/);
    window.localStorage.clear();
  });
});
