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
const PAID = ["Basic plan", "Pro plan", "Enterprise plan"];
const PRO_LEVEL_CALCULATORS = ["Zakat", "Musharaka", "Mudaraba", "Takaful"];

function renderPricing() {
  render(
    <MemoryRouter>
      <Pricing />
    </MemoryRouter>,
  );
  return document.body.innerHTML;
}

const cardText = (name: string) => screen.getByRole("article", { name }).textContent ?? "";

describe("Pricing page", () => {
  it("shows Free, Basic, Pro and Enterprise, in that order", () => {
    renderPricing();
    const names = screen.getAllByRole("article").map((card) => card.getAttribute("aria-label"));
    expect(names).toEqual(["Free plan", "Basic plan", "Pro plan", "Enterprise plan"]);
  });

  it("Pro is the one marked most popular", () => {
    renderPricing();
    expect(cardText("Pro plan")).toContain("MOST POPULAR");
    for (const name of ["Free plan", "Basic plan", "Enterprise plan"]) {
      expect(cardText(name)).not.toContain("MOST POPULAR");
    }
  });

  it("Basic keeps its old price and period, and offers no API access and no Pro-level calculator", () => {
    renderPricing();
    const text = cardText("Basic plan");
    expect(text).toContain("PKR 2,499");
    expect(text).toContain("/month");
    expect(text).not.toContain("API access");
    expect(text).not.toMatch(/WhatsApp/i);
    for (const calculator of PRO_LEVEL_CALCULATORS) expect(text).not.toContain(calculator);
  });

  it("does not claim AAOIFI compliance", () => {
    expect(renderPricing()).not.toMatch(/AAOIFI/i);
  });

  it("does not offer Team (5 users)", () => {
    const html = renderPricing();
    expect(html).not.toContain("Team (5 users)");
    expect(screen.queryByRole("article", { name: "Team plan" })).toBeNull();
  });

  it("has no Lemon Squeezy link, in the page or in its source", () => {
    const html = renderPricing();
    expect(html).not.toMatch(/lemonsqueezy|lemon/i);
    expect(SOURCE).not.toMatch(/lemonsqueezy|LEMON/i);
    expect(SOURCE).not.toMatch(/checkout/i);
  });

  it("the Pro card says API access", () => {
    renderPricing();
    expect(cardText("Pro plan")).toContain("API access");
  });

  it("every paid plan has a disabled Coming soon button", () => {
    renderPricing();
    for (const name of PAID) {
      const button = within(screen.getByRole("article", { name })).getByRole("button");
      expect(button.textContent).toBe("Coming soon");
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("the note says Basic, Pro and Enterprise cannot be bought here yet", () => {
    renderPricing();
    expect(document.querySelector(".pricing-note")?.textContent).toContain(
      "Basic, Pro and Enterprise cannot be bought on this page",
    );
  });

  it("Enterprise is a one-time lifetime plan for one person, with services on request", () => {
    renderPricing();
    const text = cardText("Enterprise plan");
    expect(text).toContain("lifetime");
    expect(text).toContain("for one person");
    expect(text).toContain("Custom Sukuk engine (on request)");
    expect(text).toContain("On-premise deployment (on request)");
    expect(text).toContain("Shariah Board consultation (on request)");
  });

  it("has a Free card with only today's Free facts", () => {
    renderPricing();
    const text = cardText("Free plan");
    expect(text).toContain("One free calculation");
    expect(text).toContain("500 personal deals");
    expect(text).toContain("5 per deal");
  });
});
