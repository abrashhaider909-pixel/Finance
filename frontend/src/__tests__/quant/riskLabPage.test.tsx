/**
 * QUANT-1A: the Risk Lab page and its Sukuk rate risk tab (Pro plan, from setup.ts).
 * Screen only: nothing is saved, shared or exported.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import App from "../../App";
import Calculators from "../../pages/Calculators";
import RiskLab from "../../calculators/RiskLab";
import { RISK_LAB_SCREEN } from "../../lib/glossary";
import { SUKUK_RISK_MESSAGES as M } from "../../lib/quant/sukukRisk";
import { captured } from "../helpers/capture";

const S = RISK_LAB_SCREEN.sukuk;
const text = () => document.body.textContent ?? "";
const input = (label: string) => screen.getByLabelText(label, { exact: false, selector: "input" }) as HTMLInputElement;
const select = (label: string) => screen.getByLabelText(label, { exact: false, selector: "select" }) as HTMLSelectElement;
const runButton = () => screen.getByRole("button", { name: /^(Run|Running…)$/ }) as HTMLButtonElement;

function renderPage() {
  return render(<MemoryRouter><RiskLab /></MemoryRouter>);
}

async function runAndWait() {
  fireEvent.click(runButton());
  await waitFor(() => expect(document.querySelector(".risk-cards")).toBeTruthy());
}

function card(label: string): string {
  const article = [...document.querySelectorAll(".risk-card")].find((node) => node.querySelector("span")?.textContent === label);
  return article?.querySelector("strong")?.textContent ?? "";
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("Risk Lab page", () => {
  // QUANT-1C changed this 1A test: the Risk Lab now has a second tab (Floating rent risk), so it
  // checks that the Sukuk tab is listed first and selected, with the new tab after it.
  it("shows the Sukuk tab selected (then the Floating rent risk tab), the defaults, the advice note and no results before Run", () => {
    renderPage();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute("aria-selected")])).toEqual([["Sukuk rate risk", "true"], ["Floating rent risk", "false"], ["Asset value", "false"]]); // QUANT-1E: third tab
    expect(input(S.fields.face).value).toBe("1000");
    expect(input(S.fields.rentalRate).value).toBe("6");
    expect(input(S.fields.currentYield).value).toBe("5");
    expect(input(S.fields.years).value).toBe("10");
    expect(select(S.fields.frequency).value).toBe("2");
    expect(input(S.fields.meanReversion).value).toBe("0.10");
    expect(input(S.fields.longRunRate).value).toBe("5");
    expect(input(S.fields.volatility).value).toBe("1");
    expect(select(S.fields.horizon).value).toBe("12");
    expect(select(S.fields.confidence).value).toBe("95");
    expect(select(S.fields.paths).value).toBe("5000");
    expect([...select(S.fields.paths).options].map((option) => option.textContent)).toEqual(["1,000", "5,000", "10,000"]);
    expect([...select(S.fields.horizon).options].map((option) => option.textContent)).toEqual(["1 month", "3 months", "1 year"]);
    expect([...select(S.fields.confidence).options].map((option) => option.textContent)).toEqual(["95%", "99%"]);
    expect(input(S.fields.seed).value).toBe("12345");
    expect(text()).toContain(
      "Simulation for education only. Not financial, investment or Shariah advice. Results depend entirely on the assumptions you enter, and real rates and prices can move outside every simulated range.",
    );
    expect(document.querySelector(".risk-cards")).toBeNull();
    expect(text()).not.toContain("Run once to use your free calculation.");
  });

  it("Run is type=button, not class go, and there is no form submit", () => {
    renderPage();
    expect(runButton().getAttribute("type")).toBe("button");
    expect(runButton().classList.contains("go")).toBe(false);
    expect(runButton().className).toBe("risk-run");
    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector(".go")).toBeNull();
  });

  it("the long-run rate follows the current yield until it is changed by hand", () => {
    renderPage();
    fireEvent.change(input(S.fields.currentYield), { target: { value: "7" } });
    expect(input(S.fields.longRunRate).value).toBe("7");
    fireEvent.change(input(S.fields.longRunRate), { target: { value: "6" } });
    fireEvent.change(input(S.fields.currentYield), { target: { value: "8" } });
    expect(input(S.fields.longRunRate).value).toBe("6");
  });

  it("Run: shows Running… first, then the seven cards with the seed-12345 numbers", async () => {
    renderPage();
    fireEvent.click(runButton());
    // Before the setTimeout(0) fires: Running… shows, inputs are locked, no results yet.
    expect(runButton().textContent).toBe("Running…");
    expect(runButton().disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Running…");
    expect(input(S.fields.face).disabled).toBe(true);
    expect(document.querySelector(".risk-cards")).toBeNull();
    await waitFor(() => expect(document.querySelector(".risk-cards")).toBeTruthy());
    expect(runButton().textContent).toBe("Run");
    expect(card(S.cards.base)).toBe("1,084.16");
    expect(card(S.cards.mean)).toBe("1,138.19");
    expect(card(S.cards.valueAtRisk(95))).toBe("26.57");
    expect(card(S.cards.expectedShortfall(95))).toBe("45.76");
    expect(card(S.cards.p5)).toBe("1,057.59");
    expect(card(S.cards.p50)).toBe("1,137.11");
    expect(card(S.cards.p95)).toBe("1,222.38");
    expect(document.querySelectorAll(".risk-card")).toHaveLength(7);
    expect(text()).toContain("5,000 paths, seed 12345, horizon 1 year.");
    expect(screen.getByRole("img", { name: S.fanChart.title })).toBeTruthy();
    expect(screen.getByRole("img", { name: S.histogramChart.title })).toBeTruthy();
    expect(text()).not.toContain(M.fewTail);
  });

  it("99%: the cards say 99% and show VaR 62.16 and ES 73.73", async () => {
    renderPage();
    fireEvent.change(select(S.fields.confidence), { target: { value: "99" } });
    await runAndWait();
    expect(card(S.cards.valueAtRisk(99))).toBe("62.16");
    expect(card(S.cards.expectedShortfall(99))).toBe("73.73");
  });

  it("the same seed shows the same numbers on a second run; changing the inputs marks the run as old", async () => {
    renderPage();
    await runAndWait();
    const first = [...document.querySelectorAll(".risk-card strong")].map((node) => node.textContent);
    fireEvent.change(input(S.fields.face), { target: { value: "2000" } });
    expect(text()).toContain(S.stale);
    fireEvent.change(input(S.fields.face), { target: { value: "1000" } });
    expect(text()).not.toContain(S.stale);
    await act(async () => {
      fireEvent.click(runButton());
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    await waitFor(() => expect(runButton().textContent).toBe("Run"));
    expect([...document.querySelectorAll(".risk-card strong")].map((node) => node.textContent)).toEqual(first);
  });

  it("sigma 0: no loss is shown in words, never a minus sign, NaN or Infinity", async () => {
    renderPage();
    fireEvent.change(input(S.fields.volatility), { target: { value: "0" } });
    await runAndWait();
    expect(card(S.cards.valueAtRisk(95))).toBe("No loss at 95%");
    expect(card(S.cards.expectedShortfall(95))).toBe("No loss at 95%");
    expect(card(S.cards.base)).toBe("1,077.95");
    expect(card(S.cards.p5)).toBe("1,131.77");
    expect(text()).not.toMatch(/NaN|Infinity|-53/);
  });

  it("1,000 paths at 99%: the few-results warning", async () => {
    renderPage();
    fireEvent.change(select(S.fields.paths), { target: { value: "1000" } });
    fireEvent.change(select(S.fields.confidence), { target: { value: "99" } });
    await runAndWait();
    expect(text()).toContain(M.fewTail);
  });

  it("broken inputs: one message each, Run disabled, nothing runs", () => {
    renderPage();
    fireEvent.change(input(S.fields.face), { target: { value: "" } });
    fireEvent.change(input(S.fields.volatility), { target: { value: "12" } });
    fireEvent.change(input(S.fields.seed), { target: { value: "-1" } });
    const list = screen.getByRole("alert");
    expect([...list.querySelectorAll("li")].map((item) => item.textContent)).toEqual([M.face, M.volatility, M.seed]);
    expect(runButton().disabled).toBe(true);
    fireEvent.click(runButton());
    expect(document.querySelector(".risk-cards")).toBeNull();
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBeNull();
  });

  it("horizon on or after maturity: its message", () => {
    renderPage();
    fireEvent.change(input(S.fields.years), { target: { value: "1" } });
    expect(within(screen.getByRole("alert")).getByText(M.horizonBeforeMaturity)).toBeTruthy();
    fireEvent.change(select(S.fields.horizon), { target: { value: "3" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a too-large result shows its message, not a number", async () => {
    renderPage();
    fireEvent.change(input(S.fields.face), { target: { value: "1000000000000" } });
    fireEvent.change(input(S.fields.rentalRate), { target: { value: "50" } });
    fireEvent.change(input(S.fields.currentYield), { target: { value: "-5" } });
    fireEvent.change(input(S.fields.meanReversion), { target: { value: "0" } });
    fireEvent.change(input(S.fields.volatility), { target: { value: "10" } });
    fireEvent.change(input(S.fields.years), { target: { value: "50" } });
    fireEvent.change(select(S.fields.frequency), { target: { value: "12" } });
    fireEvent.change(select(S.fields.paths), { target: { value: "1000" } });
    fireEvent.click(runButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(M.tooLarge));
    expect(document.querySelector(".risk-cards")).toBeNull();
    expect(text()).not.toMatch(/NaN|Infinity/);
  });

  // QUANT-1B changed this 1A test: Save, Share and the exports now appear after a Run (1B), so it
  // checks that they are absent before a Run and that a Run by itself saves or exports nothing.
  it("no Vault, PDF, CSV or Excel buttons before a Run; a Run alone saves and exports nothing", async () => {
    renderPage();
    expect(screen.queryByRole("button", { name: /vault|share|pdf|csv|excel|export/i })).toBeNull();
    await runAndWait();
    expect(captured.savedDeals).toHaveLength(0);
    expect(captured.pdf).toHaveLength(0);
    expect(captured.csv).toHaveLength(0);
    expect(captured.xlsx).toHaveLength(0);
  });
});

describe("route and Calculators list", () => {
  // QUANT-NAV changed this 1A test: the Risk Lab's main address is now /risk-lab, in its own
  // section (back link to Home, label "NoorFinance Risk Lab"), not inside the calculator layout.
  it("/risk-lab opens the Risk Lab (lazy-loaded) in its own section", async () => {
    window.history.replaceState(null, "", "/risk-lab");
    render(<App />);
    const main = document.querySelector(".site-main") as HTMLElement;
    await waitFor(() => expect(main.querySelector("h1")?.textContent).toBe("Risk Lab"));
    await waitFor(() => expect(within(main).getByRole("tab", { name: "Sukuk rate risk" })).toBeTruthy());
    expect(within(main).getByRole("link", { name: "← Home" }).getAttribute("href")).toBe("/");
    expect(within(main).queryByRole("link", { name: "← All calculators" })).toBeNull();
  });

  // QUANT-NAV changed this 1A test: the Risk Lab card was removed from the Calculators list (it is
  // in the top navigation now), so the list is the 9 calculators it had before 1A.
  it("the Calculators list has no Risk Lab card; the 9 cards are as before 1A", () => {
    render(<MemoryRouter><Calculators /></MemoryRouter>);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual([
      "Sukuk vs Bond", "Murabaha", "Musharaka", "Mudaraba", "Ijara", "Istisna", "Zakat", "Islamic Mortgage", "Takaful",
    ]);
    expect(screen.queryByRole("heading", { name: "Risk Lab" })).toBeNull();
    expect(text()).toContain("Showing 9 of 9 calculators");
  });
});
