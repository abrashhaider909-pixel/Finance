/**
 * The Pricing page text (Phase 124 stage C, the owner's decisions).
 * Uses the global mocks from setup.ts (a signed-in test user).
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Pricing from "../../pages/Pricing";

const SOURCE = readFileSync(join(resolve(process.cwd()), "src/pages/Pricing.tsx"), "utf8");

function renderPricing() {
  render(
    <MemoryRouter>
      <Pricing />
    </MemoryRouter>,
  );
  return document.body.innerHTML;
}

describe("Pricing page", () => {
  it("does not claim AAOIFI compliance", () => {
    expect(renderPricing()).not.toMatch(/AAOIFI/i);
  });

  it("does not offer Team (5 users)", () => {
    const html = renderPricing();
    expect(html).not.toContain("Team (5 users)");
    expect(screen.queryByRole("article", { name: "Team plan" })).toBeNull();
  });

  it("has no Basic card (the plan stays hidden)", () => {
    renderPricing();
    expect(screen.queryByRole("article", { name: "Basic plan" })).toBeNull();
  });

  it("has no Lemon Squeezy link, in the page or in its source", () => {
    const html = renderPricing();
    expect(html).not.toMatch(/lemonsqueezy|lemon/i);
    expect(SOURCE).not.toMatch(/lemonsqueezy|LEMON/i);
    expect(SOURCE).not.toMatch(/checkout/i);
  });

  it("the Pro card says API access", () => {
    renderPricing();
    const pro = screen.getByRole("article", { name: "Pro plan" });
    expect(pro.textContent).toContain("API access");
  });

  it("Pro and Enterprise have a disabled Coming soon button", () => {
    renderPricing();
    for (const name of ["Pro plan", "Enterprise plan"]) {
      const button = within(screen.getByRole("article", { name })).getByRole("button");
      expect(button.textContent).toBe("Coming soon");
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("Enterprise is a one-time lifetime plan for one person, with services on request", () => {
    renderPricing();
    const text = screen.getByRole("article", { name: "Enterprise plan" }).textContent ?? "";
    expect(text).toContain("lifetime");
    expect(text).toContain("for one person");
    expect(text).toContain("Custom Sukuk engine (on request)");
    expect(text).toContain("On-premise deployment (on request)");
    expect(text).toContain("Shariah Board consultation (on request)");
  });

  it("has a Free card with only today's Free facts", () => {
    renderPricing();
    const text = screen.getByRole("article", { name: "Free plan" }).textContent ?? "";
    expect(text).toContain("One free calculation");
    expect(text).toContain("500 personal deals");
    expect(text).toContain("5 per deal");
  });
});
