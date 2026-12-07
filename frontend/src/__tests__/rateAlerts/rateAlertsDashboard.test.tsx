/**
 * RATES-ALERTS: the card on the real Dashboard (signed-in user and Pro plan from setup.ts). It is
 * right under the "Your Dashboard" heading; the rest of the page, including the branding card, is
 * still there. The shipped rates are not pinned.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import Dashboard from "../../pages/Dashboard";
import { RATE_ALERTS_TEXT as T } from "../../lib/rateAlerts";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";

describe("the Dashboard", () => {
  it("shows the card right under the heading, and keeps the rest of the page", () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    const heading = document.querySelector(".page-heading");
    expect(heading?.textContent).toContain("Your Dashboard");
    expect(heading?.nextElementSibling?.classList.contains("rate-alerts")).toBe(true);
    expect(page().getByRole("heading", { level: 2, name: T.heading })).toBeTruthy();
    expect(page().getByRole("heading", { name: "PDF branding" })).toBeTruthy();
    expect(page().getByLabelText("Phase 18 workspace overview")).toBeTruthy();
  });

  it("first visit text on a fresh browser", () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(document.body.textContent).toContain(T.firstVisit);
  });

  it("uses the deals the Dashboard already loads for the floating-rent line", () => {
    captured.vaultDeals.push(
      { id: "d1", calculator_type: "Floating Rent Risk", title: "Rent risk", inputs: { startingKiborPercent: 3.75 }, results: {}, created_at: "2026-01-15T10:00:00.000Z" } as never,
    );
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(document.body.textContent).toContain("Your 1 saved floating-rent deal started with KIBOR of 3.75% a year.");
  });
});
