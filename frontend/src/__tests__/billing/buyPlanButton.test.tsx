/**
 * Phase 132: the Buy buttons on the Pricing page. The payment helper is a fake here; what it
 * sends (only the plan name) is tested in plans/polarCheckoutClient.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { BUY_MESSAGES } from "../../components/BuyPlanButton";
import { startPolarCheckout, type CheckoutResult } from "../../lib/polarCheckout";
import Pricing from "../../pages/Pricing";

const state = vi.hoisted(() => ({ user: null as { id: string } | null, planId: "free", loading: false }));

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: state.user, loading: false }) }));
vi.mock("../../hooks/usePlan", () => ({ usePlan: () => ({ planId: state.planId, loading: state.loading, error: null }) }));
vi.mock("../../lib/polarCheckout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/polarCheckout")>()),
  startPolarCheckout: vi.fn(),
}));
const start = vi.mocked(startPolarCheckout);

const Where = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
};
const show = () => render(<MemoryRouter initialEntries={["/pricing"]}><Pricing /><Where /></MemoryRouter>);
const card = (name: string) => within(screen.getByRole("article", { name: `${name} plan` }));
const button = (name: string) => card(name).getByRole("button") as HTMLButtonElement;

beforeEach(() => {
  Object.assign(state, { user: { id: "user-1" }, planId: "free", loading: false });
  start.mockReset().mockResolvedValue({ ok: true });
  vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("Buy buttons", () => {
  it.each([undefined, "", "false", "TRUE", " true ", "1"])("flag %j: every paid plan still says Coming soon", (flag) => {
    vi.stubEnv("VITE_BILLING_POLAR_ENABLED", flag);
    show();
    for (const name of ["Basic", "Pro", "Enterprise"]) {
      expect(button(name).textContent).toBe("Coming soon");
      expect(button(name).disabled).toBe(true);
    }
    expect(document.querySelector(".pricing-note")?.textContent).toContain("Online payment is coming soon");
    expect(screen.queryByText("Contact us")).toBeNull();
  });

  it.each([["Basic", "basic"], ["Pro", "pro"]])("free plan: Buy %s sends only the plan name", async (name, plan) => {
    show();
    await act(async () => void fireEvent.click(button(name)));
    expect(start.mock.calls).toEqual([[plan]]);
  });

  it("signed out: goes to login and comes back to Pricing, without starting a payment", () => {
    state.user = null;
    show();
    fireEvent.click(button("Basic"));
    expect(screen.getByTestId("where").textContent).toBe("/login?next=/pricing");
    expect(start).not.toHaveBeenCalled();
  });

  it.each(["basic", "pro", "enterprise"])("already on %s: a link to Billing, no Buy button", (planId) => {
    state.planId = planId;
    show();
    for (const name of ["Basic", "Pro"]) {
      expect(card(name).queryByRole("button")).toBeNull();
      expect(card(name).getByRole("link").getAttribute("href")).toBe("/billing");
    }
  });

  it("while the plan is still loading, nothing can be bought", () => {
    state.loading = true;
    show();
    expect(button("Basic").disabled).toBe(true);
  });

  it("double clicks, or clicking both plans, start only one payment", async () => {
    show();
    fireEvent.click(button("Basic"));
    fireEvent.click(button("Basic"));
    fireEvent.click(button("Pro"));
    await act(async () => undefined);
    expect(start).toHaveBeenCalledTimes(1);
    expect(button("Pro").disabled).toBe(true);
  });

  it("coming back with the browser's Back button makes the buttons work again", async () => {
    show();
    await act(async () => void fireEvent.click(button("Basic")));
    expect(button("Basic").disabled).toBe(true);
    act(() => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    expect(button("Basic").disabled).toBe(false);
  });

  it.each(["already_subscribed", "unavailable", "not_signed_in", "failed"] as const)("%s: a plain message, and the button works again", async (error) => {
    start.mockResolvedValue({ ok: false, error } as CheckoutResult);
    show();
    await act(async () => void fireEvent.click(button("Basic")));
    expect(screen.getByRole("alert").textContent).toContain(BUY_MESSAGES[error]);
    expect(card("Basic").queryByRole("link") !== null).toBe(error === "already_subscribed");
    expect(button("Basic").disabled).toBe(false);
  });

  it("Enterprise is Contact us and Team is not sold", () => {
    show();
    expect(card("Enterprise").queryByRole("button")).toBeNull();
    expect(card("Enterprise").getByRole("link", { name: "Contact us" }).getAttribute("href")).toMatch(/^mailto:/);
    expect(screen.queryByRole("article", { name: "Team plan" })).toBeNull();
  });
});
