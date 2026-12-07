/**
 * GROUP-3 Stage 1: the "Compare" block on the Calculators page. The 9 cards, their h2 headings and
 * "Showing 9 of 9 calculators" are exactly as before; the Family and giving block is still there.
 * The block shows under All and Debt and follows the search. The route works in the real App.
 */
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import App from "../../App";
import { COMPARE_SECTION_LABEL } from "../../components/CompareToolsSection";
import { HOME_COMPARE_TEXT as T } from "../../lib/homeCompare";
import Calculators from "../../pages/Calculators";
import { page } from "../helpers/page";

const NINE = ["Sukuk vs Bond", "Murabaha", "Musharaka", "Mudaraba", "Ijara", "Istisna", "Zakat", "Islamic Mortgage", "Takaful"];
const compareTitles = () => [...document.querySelectorAll(".compare-section h3")].map((heading) => heading.textContent);

describe("the Compare block", () => {
  it("the 9 cards and the count are unchanged; the block has one card and its link", () => {
    render(<MemoryRouter><Calculators /></MemoryRouter>);
    expect(document.querySelectorAll("article")).toHaveLength(9);
    expect(page().getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(NINE);
    expect(document.body.textContent).toContain("Showing 9 of 9 calculators");
    expect(document.body.textContent).toContain(COMPARE_SECTION_LABEL);
    expect(document.querySelector(".family-section")).toBeTruthy();
    expect(compareTitles()).toEqual(["Islamic and conventional home finance"]);
    const block = within(document.querySelector(".compare-section") as HTMLElement);
    expect(block.getByRole("link").getAttribute("href")).toBe("/calculators/home-finance-compare");
    expect(document.querySelectorAll(".compare-section article, .compare-section h2")).toHaveLength(0);
  });

  it("follows the filter (All and Debt) and the search", () => {
    render(<MemoryRouter><Calculators /></MemoryRouter>);
    const filter = (name: string) => fireEvent.click(within(page().getByRole("group", { name: "Filter calculators by category" })).getByRole("button", { name }));
    filter("Social");
    expect(compareTitles()).toEqual([]);
    filter("Equity");
    expect(compareTitles()).toEqual([]);
    filter("Debt");
    expect(compareTitles()).toEqual(["Islamic and conventional home finance"]);
    filter("All");
    fireEvent.change(page().getByLabelText("Search calculators"), { target: { value: "conventional" } });
    expect(compareTitles()).toEqual(["Islamic and conventional home finance"]);
    fireEvent.change(page().getByLabelText("Search calculators"), { target: { value: "zakat" } });
    expect(compareTitles()).toEqual([]);
  });

  it("the real App serves the page", async () => {
    window.history.pushState({}, "", "/calculators/home-finance-compare");
    render(<App />);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy(), { timeout: 10000 });
    window.history.pushState({}, "", "/");
  });
});
