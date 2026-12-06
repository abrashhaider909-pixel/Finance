/**
 * QUANT-NAV: the Risk Lab is its own item in the top navigation (/risk-lab). The desktop bar and
 * the phone menu are the same list of links (the phone menu opens it with the menu button), so
 * both are checked here. The old address /calculators/risk-lab redirects to /risk-lab, and the
 * Calculators list is back to the 9 calculators it had before QUANT-1A.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import App from "../../App";
import Navbar from "../../components/Navbar";
import Calculators from "../../pages/Calculators";
import { RISK_LAB_PAGE } from "../../lib/glossary";
import { page } from "../helpers/page";

const nav = () => within(page().getByRole("navigation", { name: "Main navigation" }));
const navLabels = () => nav().getAllByRole("link").map((link) => link.textContent);

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname}</output>;
}

function renderNavbarAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Navbar />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("top navigation", () => {
  it("desktop: Risk Lab sits after Calculators and before Pricing, linking to /risk-lab, with the other links unchanged", () => {
    renderNavbarAt("/");
    const labels = navLabels();
    expect(labels.slice(0, 5)).toEqual(["Home", "Calculators", "Risk Lab", "Pricing", "About"]);
    const link = nav().getByRole("link", { name: "Risk Lab" });
    expect(link.getAttribute("href")).toBe("/risk-lab");
    expect(link.className).toBe("nav-link");
    for (const [name, href] of [["Home", "/"], ["Calculators", "/calculators"], ["Pricing", "/pricing"], ["About", "/about"]]) {
      expect(nav().getByRole("link", { name }).getAttribute("href")).toBe(href);
    }
  });

  it("signed in (setup.ts): Dashboard is still there after the four links and Risk Lab", () => {
    renderNavbarAt("/");
    expect(navLabels()).toContain("Dashboard");
    expect(navLabels().indexOf("Risk Lab")).toBeLessThan(navLabels().indexOf("Dashboard"));
  });

  it("on /risk-lab the Risk Lab link has the same active style as the others; Home and Calculators are not active", () => {
    renderNavbarAt("/risk-lab");
    expect(nav().getByRole("link", { name: "Risk Lab" }).className).toBe("nav-link active");
    expect(nav().getByRole("link", { name: "Risk Lab" }).getAttribute("aria-current")).toBe("page");
    expect(nav().getByRole("link", { name: "Home" }).className).toBe("nav-link");
    expect(nav().getByRole("link", { name: "Calculators" }).className).toBe("nav-link");
  });

  it("on /calculators, Calculators is active and Risk Lab is not", () => {
    renderNavbarAt("/calculators");
    expect(nav().getByRole("link", { name: "Calculators" }).className).toBe("nav-link active");
    expect(nav().getByRole("link", { name: "Risk Lab" }).className).toBe("nav-link");
  });

  it("phone menu: the menu button opens the same links with Risk Lab; choosing it goes to /risk-lab and closes the menu", () => {
    renderNavbarAt("/");
    const menu = page().getByRole("navigation", { name: "Main navigation" });
    expect(menu.classList.contains("nav-open")).toBe(false);
    fireEvent.click(page().getByRole("button", { name: "Open navigation menu" }));
    expect(menu.classList.contains("nav-open")).toBe(true);
    expect(page().getByRole("button", { name: "Close navigation menu" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(within(menu).getByRole("link", { name: "Risk Lab" }));
    expect(page().getByTestId("where").textContent).toBe("/risk-lab");
    expect(menu.classList.contains("nav-open")).toBe(false);
    expect(within(menu).getByRole("link", { name: "Risk Lab" }).className).toBe("nav-link active");
  });
});

describe("routes", () => {
  it("the whole app: /risk-lab shows the page with the header link active", async () => {
    window.history.replaceState(null, "", "/risk-lab");
    render(<App />);
    const main = document.querySelector(".site-main") as HTMLElement;
    await waitFor(() => expect(main.querySelector("h1")?.textContent).toBe(RISK_LAB_PAGE.title));
    expect(main.querySelector(".eyebrow")?.textContent).toBe("NOORFINANCE RISK LAB");
    expect(main.textContent).not.toMatch(/All calculators|NOORFINANCE CALCULATOR/);
    expect(main.textContent).toContain(RISK_LAB_PAGE.description);
    expect(nav().getByRole("link", { name: "Risk Lab" }).className).toBe("nav-link active");
  });

  it("the old address /calculators/risk-lab redirects to /risk-lab (replacing it in history) and opens the page", async () => {
    window.history.replaceState(null, "", "/calculators/risk-lab");
    const before = window.history.length;
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/risk-lab"));
    expect(window.history.length).toBe(before);
    const main = document.querySelector(".site-main") as HTMLElement;
    await waitFor(() => expect(within(main).getByRole("tab", { name: "Sukuk rate risk" })).toBeTruthy());
    expect(nav().getByRole("link", { name: "Risk Lab" }).className).toBe("nav-link active");
  });

  it("the header link opens the Risk Lab from the home page", async () => {
    window.history.replaceState(null, "", "/");
    render(<App />);
    await act(async () => {
      fireEvent.click(nav().getByRole("link", { name: "Risk Lab" }));
    });
    expect(window.location.pathname).toBe("/risk-lab");
    const main = document.querySelector(".site-main") as HTMLElement;
    await waitFor(() => expect(main.querySelector("h1")?.textContent).toBe("Risk Lab"));
  });
});

describe("Calculators list", () => {
  it("is exactly as before 1A: 9 cards, the same names, links and count; nothing points to the Risk Lab", () => {
    render(<MemoryRouter><Calculators /></MemoryRouter>);
    const cards = [...document.querySelectorAll("article")];
    expect(cards.map((card) => card.querySelector("h2")?.textContent)).toEqual([
      "Sukuk vs Bond", "Murabaha", "Musharaka", "Mudaraba", "Ijara", "Istisna", "Zakat", "Islamic Mortgage", "Takaful",
    ]);
    const hrefs = [...document.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    expect(hrefs.filter((href) => href?.includes("risk-lab"))).toEqual([]);
    expect(document.body.textContent).toContain("Showing 9 of 9 calculators");
    expect(document.body.textContent).not.toContain("Risk Lab");
  });
});
