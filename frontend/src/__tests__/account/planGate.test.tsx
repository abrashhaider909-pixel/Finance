/**
 * PlanGate, the guard on the 8 calculator routes (Phase 124 stage C), with a controlled
 * plan. Replaces the global usePlan mock from setup.ts for this file only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  plan: {
    planId: "free", calculatorsBasic: false, calculatorsPro: false, apiAccess: false,
    loading: false, error: null as string | null,
  },
}));

vi.mock("../../hooks/usePlan", () => ({ usePlan: () => state.plan }));

import PlanGate from "../../components/PlanGate";

const FREE = { planId: "free", calculatorsBasic: false, calculatorsPro: false, apiAccess: false, loading: false, error: null };
const BASIC = { ...FREE, planId: "basic", calculatorsBasic: true };
const PRO = { ...FREE, planId: "pro", calculatorsBasic: true, calculatorsPro: true, apiAccess: true };
const FREE_COUNT_KEY = "noorfinance-free-calculation-count";

function renderGate(level?: "basic" | "pro") {
  return render(
    <MemoryRouter>
      <PlanGate requiredLevel={level}>
        <p>THE CALCULATOR</p>
      </PlanGate>
    </MemoryRouter>,
  );
}

afterEach(() => {
  state.plan = { ...FREE };
  window.localStorage.clear();
});

describe("PlanGate", () => {
  it("allowed: a Pro plan opens a Pro-level calculator", () => {
    state.plan = { ...PRO };
    renderGate("pro");
    expect(screen.getByText("THE CALCULATOR")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("allowed: a Basic plan opens a Basic-level calculator", () => {
    state.plan = { ...BASIC };
    renderGate("basic");
    expect(screen.getByText("THE CALCULATOR")).toBeTruthy();
  });

  it("not allowed: a Basic plan on a Pro-level calculator shows the paywall, not the calculator", () => {
    state.plan = { ...BASIC };
    renderGate("pro");
    expect(screen.queryByText("THE CALCULATOR")).toBeNull();
    expect(screen.getByRole("dialog").textContent).toContain("Pro unlocks this calculator");
  });

  it("not allowed: Free on a Pro-level calculator shows the paywall (no free run there)", () => {
    renderGate("pro");
    expect(screen.queryByText("THE CALCULATOR")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("Free keeps its one free run on a Basic-level calculator, as before", () => {
    renderGate("basic");
    expect(screen.getByText("THE CALCULATOR")).toBeTruthy();
  });

  it("Free with the free run used: the paywall, not the calculator", () => {
    window.localStorage.setItem(FREE_COUNT_KEY, "1");
    renderGate("basic");
    expect(screen.queryByText("THE CALCULATOR")).toBeNull();
    expect(screen.getByRole("dialog").textContent).toContain("A paid plan unlocks this calculator");
  });

  it("loading: a neutral loading line, no calculator and no paywall", () => {
    state.plan = { ...FREE, loading: true };
    renderGate("basic");
    expect(screen.queryByText("THE CALCULATOR")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("the paywall no longer offers to activate a licence", () => {
    renderGate("pro");
    expect(screen.getByRole("dialog").textContent?.toLowerCase()).not.toContain("licen");
    expect(document.querySelector('a[href="/activate"]')).toBeNull();
  });
});
