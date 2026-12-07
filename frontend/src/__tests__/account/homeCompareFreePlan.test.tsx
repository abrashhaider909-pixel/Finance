/**
 * GROUP-3 Stage 1: the compare page is Basic with the one free calculation. On Free the table appears
 * only after Compare, then the inputs lock. usePlan is mocked here only.
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const plan = vi.hoisted(() => ({
  current: { planId: "free", loading: false, calculatorsBasic: false, calculatorsPro: false, apiAccess: false, error: null as string | null },
}));
vi.mock("../../hooks/usePlan", () => ({ usePlan: () => plan.current }));

import HomeCompareRoute from "../../calculators/HomeCompareCalculator";
import { HOME_COMPARE_TEXT as T } from "../../lib/homeCompare";
import { page } from "../helpers/page";

afterEach(() => window.localStorage.clear());

describe("plan rules", () => {
  it("Free: the free calculation, then locked", async () => {
    plan.current = { ...plan.current, planId: "free", calculatorsBasic: false, calculatorsPro: false };
    render(<MemoryRouter><HomeCompareRoute /></MemoryRouter>);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy());
    expect(document.body.textContent).toContain(T.freeNote);
    expect(document.querySelector(".home-compare-table")).toBeNull();
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: T.compare }));
    });
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
    expect(document.querySelector(".home-compare-table")).toBeTruthy();
    expect((page().getByLabelText(T.fields.propertyPrice) as HTMLInputElement).disabled).toBe(true);
  });

  it("Free with the free calculation used: the paywall", async () => {
    plan.current = { ...plan.current, planId: "free", calculatorsBasic: false, calculatorsPro: false };
    window.localStorage.setItem("noorfinance-free-calculation-count", "1");
    render(<MemoryRouter><HomeCompareRoute /></MemoryRouter>);
    await waitFor(() => expect(page().getByRole("dialog")).toBeTruthy());
  });

  it("Basic: live results", async () => {
    plan.current = { ...plan.current, planId: "basic", calculatorsBasic: true, calculatorsPro: false };
    render(<MemoryRouter><HomeCompareRoute /></MemoryRouter>);
    await waitFor(() => expect(document.querySelector(".home-compare-table")).toBeTruthy());
  });
});
