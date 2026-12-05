/**
 * Phase 145C: on the free plan, Download PDF report and Save comparison follow the same rule as
 * today's exports: nothing before the one free calculation; after it, Compare all shows both
 * buttons, enabled, and the inputs stay disabled. usePlan is mocked here only.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { captured } from "../helpers/capture";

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

const page = () => within(document.body);
const text = () => document.body.textContent ?? "";
const button = (name: string) => page().queryByRole("button", { name }) as HTMLButtonElement | null;

describe("free plan, Islamic Mortgage page, the comparison report", () => {
  it("before the free calculation no buttons; after it both work, like the exports", async () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect(button("Compare all")).toBeNull();
    expect(button("Download PDF report")).toBeNull();
    expect(button("Save comparison")).toBeNull();
    expect(button("Export PDF")!.disabled).toBe(true);

    fireEvent.click(document.querySelector("button.go")!);
    act(() => {
      fireEvent.click(button("Compare all")!);
    });
    expect(button("Export PDF")!.disabled).toBe(false);
    expect(button("Download PDF report")!.disabled).toBe(false);
    expect(button("Save comparison")!.disabled).toBe(false);
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);

    const pdfBefore = captured.pdf.length;
    await act(async () => {
      fireEvent.click(button("Download PDF report")!);
    });
    await waitFor(() => expect(captured.pdf.length).toBe(pdfBefore + 1));
    expect(captured.pdf.at(-1)!.title).toBe("Islamic Mortgage Comparison Report");
    const savedBefore = captured.savedDeals.length;
    await act(async () => {
      fireEvent.click(button("Save comparison")!);
    });
    expect(captured.savedDeals.length).toBe(savedBefore + 1);
    expect(Object.keys(captured.savedDeals.at(-1)!.results).at(-1)).toBe("comparison");
    expect(text()).not.toMatch(/NaN|Infinity|undefined/);
    window.localStorage.clear();
  });
});
