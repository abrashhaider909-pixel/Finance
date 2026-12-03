/** Phase 133: unknown addresses show "Page not found"; the existing routes still open. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import App from "../../App";

beforeEach(() => vi.stubEnv("VITE_BILLING_POLAR_ENABLED", "true"));
afterEach(() => {
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

const main = () => document.querySelector(".site-main") as HTMLElement;

async function heading(path: string) {
  window.history.replaceState(null, "", path);
  render(<App />);
  await waitFor(() => expect(main().querySelector("h1")).toBeTruthy());
  return main().querySelector("h1")!.textContent;
}

describe("unknown addresses", () => {
  it.each(["/no-such-page", "/billing/no-such-page", "/billing-test"])("%s: Page not found", async (path) => {
    expect(await heading(path)).toBe("Page not found");
    expect(within(main()).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
    expect(within(main()).getByRole("link", { name: "Pricing" }).getAttribute("href")).toBe("/pricing");
    expect(screen.queryByRole("button", { name: /checkout/i })).toBeNull();
  });
});

describe("existing addresses still open their own page", () => {
  it.each([
    ["/billing", "Billing"],
    ["/billing/thanks", "Thank you, we are activating your plan"],
    ["/dashboard", "Your Dashboard"],
  ])("%s", async (path, title) => {
    expect(await heading(path)).toBe(title);
  });

  it.each([
    "/", "/pricing", "/activate", "/calculators", "/calculators/bond-sukuk", "/calculators/murabaha",
    "/calculators/zakat", "/calculators/ijara", "/calculators/musharaka", "/calculators/mudaraba",
    "/calculators/takaful", "/calculators/islamic-mortgage", "/login", "/signup", "/forgot-password",
    "/reset-password", "/auth/confirmed", "/account", "/account/security", "/organizations", "/invite", "/vault",
    "/compare", "/shared", "/share/old-token", "/api-keys", "/about", "/terms", "/privacy", "/refunds",
  ])("%s is not Page not found", async (path) => {
    expect(await heading(path)).not.toBe("Page not found");
  });
});
