/**
 * FD-1: plan rules. Faraid is Pro (Free and Basic see the existing paywall). Fitrana and Sadaqah is
 * Basic with the one free calculation: on Free the results appear only after Save Calculation, then
 * the inputs and the Sadaqah planner lock. usePlan is mocked here only.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const plan = vi.hoisted(() => ({
  current: { planId: "free", loading: false, calculatorsBasic: false, calculatorsPro: false, apiAccess: false, error: null as string | null },
}));
vi.mock("../../hooks/usePlan", () => ({ usePlan: () => plan.current }));

import FaraidRoute from "../../calculators/FaraidCalculator";
import GivingRoute from "../../calculators/GivingCalculator";
import { FARAID_TEXT } from "../../lib/faraid";
import { GIVING_TEXT as T } from "../../lib/giving";
import { page } from "../helpers/page";

const text = () => document.body.textContent ?? "";

afterEach(() => window.localStorage.clear());

describe("Faraid is Pro only", () => {
  it.each([
    ["Free", { planId: "free", calculatorsBasic: false, calculatorsPro: false }],
    ["Basic", { planId: "basic", calculatorsBasic: true, calculatorsPro: false }],
  ])("%s: the paywall, not the page", async (_, switches) => {
    plan.current = { ...plan.current, ...switches };
    render(<MemoryRouter><FaraidRoute /></MemoryRouter>);
    await waitFor(() => expect(page().getByRole("dialog")).toBeTruthy());
    expect(page().queryByRole("heading", { level: 1, name: FARAID_TEXT.title })).toBeNull();
  });
});

describe("Fitrana and Sadaqah: the one free calculation", () => {
  it("Free: results only after Save Calculation, then locked; the Sadaqah planner is locked too", async () => {
    plan.current = { ...plan.current, planId: "free", calculatorsBasic: false, calculatorsPro: false };
    render(<MemoryRouter><GivingRoute /></MemoryRouter>);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy());
    fireEvent.change(page().getByLabelText(T.fitrana.fields.price(T.fitrana.foods.wheat)), { target: { value: "100" } });
    expect(text()).toContain("Calculate once to use your free calculation.");
    expect(document.querySelector(".family-table")).toBeNull();
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: T.fitrana.save }));
    });
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe("1");
    expect(document.querySelector(".family-table")).toBeTruthy();
    expect((page().getByLabelText(T.fitrana.fields.people) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(within(page().getByRole("group", { name: T.tabsLabel })).getByRole("button", { name: T.tabs.sadaqah }));
    expect((page().getByRole("button", { name: T.sadaqah.add }) as HTMLButtonElement).disabled).toBe(true);
    expect((page().getByLabelText(T.sadaqah.fields.amount) as HTMLInputElement).disabled).toBe(true);
  });

  it("Basic: live results and nothing locked", async () => {
    plan.current = { ...plan.current, planId: "basic", calculatorsBasic: true, calculatorsPro: false };
    render(<MemoryRouter><GivingRoute /></MemoryRouter>);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy());
    fireEvent.change(page().getByLabelText(T.fitrana.fields.price(T.fitrana.foods.wheat)), { target: { value: "100" } });
    expect(document.querySelector(".family-table")).toBeTruthy();
    expect(text()).not.toContain("Calculate once to use your free calculation.");
  });
});
