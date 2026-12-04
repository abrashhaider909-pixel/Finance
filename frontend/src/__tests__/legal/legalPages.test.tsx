/**
 * Phase 133: the Terms, Privacy and Refund pages, the footer links and the sign-up line.
 * This file replaces the global signed-in auth mock with a SIGNED-OUT visitor, so every
 * check here also proves the pages need no login.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "../../App";
import Footer from "../../components/Footer";
import Terms from "../../pages/Terms";
import Privacy from "../../pages/Privacy";
import Refunds from "../../pages/Refunds";
import Signup from "../../pages/Signup";
import { LEGAL, LEGAL_DISCLAIMER, LEGAL_PATHS } from "../../lib/legal";

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => ({
    user: null,
    session: null,
    loading: false,
    authError: null,
    configurationError: null,
    signIn: async () => undefined,
    signUp: async () => false,
    signOut: async () => undefined,
    resendConfirmation: async () => undefined,
    requestPasswordReset: async () => undefined,
  }),
}));

const PAGES = [
  { path: LEGAL_PATHS.terms, title: "Terms of Service", element: <Terms />, disclaimer: true },
  { path: LEGAL_PATHS.privacy, title: "Privacy Policy", element: <Privacy />, disclaimer: true },
  { path: LEGAL_PATHS.refunds, title: "Refund Policy", element: <Refunds />, disclaimer: false },
];

const text = () => document.body.textContent ?? "";

/** Renders the whole app at a path, the same way a visitor would open it. */
function openApp(path: string) {
  window.history.pushState({}, "", path);
  render(<App />);
}

describe("legal pages", () => {
  for (const page of PAGES) {
    it(`${page.path} shows its title, the last-updated date and the contact email`, () => {
      render(<MemoryRouter>{page.element}</MemoryRouter>);
      expect(screen.getByRole("heading", { level: 1, name: page.title })).toBeTruthy();
      expect(text()).toContain(`Last updated: ${LEGAL.lastUpdated}`);
      const mail = screen.getAllByRole("link", { name: LEGAL.contactEmail })[0];
      expect(mail.getAttribute("href")).toBe(`mailto:${LEGAL.contactEmail}`);
    });
  }

  it("Terms and Privacy show the full disclaimer", () => {
    for (const page of PAGES.filter((p) => p.disclaimer)) {
      const { unmount } = render(<MemoryRouter>{page.element}</MemoryRouter>);
      const box = screen.getByRole("complementary", { name: "Important disclaimer" });
      expect(box.textContent).toContain(LEGAL_DISCLAIMER);
      unmount();
    }
  });

  it("the disclaimer says it is not advice and does not handle money", () => {
    for (const phrase of [
      "calculation and educational tool",
      "estimates",
      "investment, financial, tax, legal or religious (Shariah) advice",
      "does not hold or move any money",
      "not a licensed advisor",
      "qualified scholar",
    ]) {
      expect(LEGAL_DISCLAIMER).toContain(phrase);
    }
  });

  it("no page calls results guaranteed, certified or Shariah-compliant", () => {
    for (const page of PAGES) {
      const { unmount } = render(<MemoryRouter>{page.element}</MemoryRouter>);
      expect(text()).not.toMatch(/guaranteed|certified|shariah[- ]compliant/i);
      unmount();
    }
  });

  it("uses the values from legal.ts", () => {
    render(<MemoryRouter><Terms /></MemoryRouter>);
    expect(text()).toContain(LEGAL.operator);
    expect(text()).toContain(LEGAL.governingLaw);
    expect(text()).toContain(`at least ${LEGAL.minimumAge} years old`);
    expect(text()).toContain("Team");
  });

  it("Refunds uses the refund days from legal.ts", () => {
    render(<MemoryRouter><Refunds /></MemoryRouter>);
    expect(text()).toContain(`within ${LEGAL.refunds.monthlyFirstPaymentDays} days of your FIRST payment`);
    expect(text()).toContain("only once per customer");
    expect(text()).toContain("Renewals (the later monthly payments) are not refunded");
    expect(text()).toContain(`within ${LEGAL.refunds.lifetimeDays} days of your payment`);
    expect(text()).toContain("original payment method");
  });

  it("Privacy names the hosting providers and Polar as the only payment processor, not switched on yet", () => {
    render(<MemoryRouter><Privacy /></MemoryRouter>);
    for (const provider of ["Supabase", "Vercel", "Render"]) expect(text()).toContain(provider);
    expect(text()).toContain("Polar is our payment processor");
    expect(text()).not.toMatch(/Paddle|Lemon ?Squeezy|Stripe/i);
    expect(text()).toContain("Online payment is not switched on yet");
  });

  it("Privacy says the Pro plan's priority support uses WhatsApp, and what we see there", () => {
    render(<MemoryRouter><Privacy /></MemoryRouter>);
    expect(text()).toMatch(/WhatsApp \(Meta\) is used for the priority support that comes with the Pro plan/);
    expect(text()).toContain("we see your phone number");
  });

  it("Privacy says which services live Zakat prices contact, and what they can see", () => {
    render(<MemoryRouter><Privacy /></MemoryRouter>);
    expect(text()).toContain(
      "your browser contacts gold-api.com and Frankfurter, which can see your internet (IP) address. The last prices are kept in your browser.",
    );
  });

  it("Privacy says how to delete an account, what is deleted, and what is kept, why and how long", () => {
    render(<MemoryRouter><Privacy /></MemoryRouter>);
    const section = within(screen.getByRole("heading", { name: "8. Deleting your account" }).parentElement!);
    expect(section.getByRole("link", { name: "Account page" }).getAttribute("href")).toBe("/account");
    const words = section.getByText("How:").closest("section")!.textContent;
    for (const phrase of [
      "cannot be undone",
      "your personal Vault deals and their share links",
      "belong to the organization",
      "your email address is removed from them",
      "It no longer points to your account. It has no fixed end date.",
      "Purchases from the earlier payment system",
      "Polar keeps its own payment records",
    ]) {
      expect(words).toContain(phrase);
    }
    expect(text()).not.toContain("There is no delete button");
  });
});

describe("legal pages are public and have their own routes", () => {
  for (const page of PAGES) {
    it(`${page.path} opens for a signed-out visitor (not Login, Pricing or Home)`, async () => {
      openApp(page.path);
      expect(await screen.findByRole("heading", { level: 1, name: page.title })).toBeTruthy();
      expect(window.location.pathname).toBe(page.path);
      expect(screen.queryByRole("heading", { level: 1, name: "Choose the plan for your work." })).toBeNull();
      expect(screen.queryByRole("article", { name: "Pro plan" })).toBeNull();
    });
  }

  it("an unknown URL shows Page not found, not a legal page", async () => {
    openApp("/this-page-does-not-exist");
    const headings = await screen.findAllByRole("heading", { level: 1 });
    expect(headings.map((h) => h.textContent)).toEqual(["Page not found"]);
  });
});

describe("footer and sign-up links", () => {
  it("the footer links to all three pages and mentions the disclaimer", () => {
    render(<MemoryRouter><Footer /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "Footer navigation" });
    expect(within(nav).getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
    expect(within(nav).getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
    expect(within(nav).getByRole("link", { name: "Refunds" }).getAttribute("href")).toBe("/refunds");
    expect(text()).toMatch(/Not investment, financial, tax, legal or Shariah advice/);
    expect(screen.getByRole("link", { name: "Terms of Service" }).getAttribute("href")).toBe("/terms");
  });

  it("sign-up says creating an account means agreeing to the Terms and Privacy Policy", () => {
    render(<MemoryRouter><Signup /></MemoryRouter>);
    expect(text()).toContain("By creating an account you agree to the Terms of Service and Privacy Policy");
    expect(screen.getByRole("link", { name: "Terms of Service" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
  });
});
