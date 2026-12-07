/**
 * FD-1C: the "Family and giving" block on the Calculators page. The 9 existing cards, their
 * headings and "Showing 9 of 9 calculators" stay exactly as before (the block has no <article>, no
 * <h2> and is not counted). The block follows the filter and the search. The two routes work in the
 * real App.
 */
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import App from "../../App";
import Calculators from "../../pages/Calculators";
import { FAMILY_SECTION_LABEL } from "../../components/FamilyToolsSection";
import { FARAID_TEXT } from "../../lib/faraid";
import { GIVING_TEXT } from "../../lib/giving";
import { page } from "../helpers/page";

const NINE = ["Sukuk vs Bond", "Murabaha", "Musharaka", "Mudaraba", "Ijara", "Istisna", "Zakat", "Islamic Mortgage", "Takaful"];
const familyTitles = () => [...document.querySelectorAll(".family-section h3")].map((heading) => heading.textContent);

function show() {
  return render(<MemoryRouter><Calculators /></MemoryRouter>);
}

describe("the Calculators page with the Family and giving block", () => {
  it("the 9 cards, their h2 headings and the count are exactly as before", () => {
    show();
    expect(document.querySelectorAll("article")).toHaveLength(9);
    expect(page().getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(NINE);
    expect(document.body.textContent).toContain("Showing 9 of 9 calculators");
  });

  it("the block: two cards with h3 titles, descriptions and links", () => {
    show();
    expect(document.body.textContent).toContain(FAMILY_SECTION_LABEL);
    expect(familyTitles()).toEqual(["Faraid", "Fitrana and Sadaqah"]);
    const block = within(document.querySelector(".family-section") as HTMLElement);
    expect(block.getByText(FARAID_TEXT.description)).toBeTruthy();
    expect(block.getByText(GIVING_TEXT.description)).toBeTruthy();
    expect(block.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/calculators/faraid", "/calculators/fitrana-sadaqah"]);
    expect(document.querySelectorAll(".family-section article, .family-section h2")).toHaveLength(0);
  });

  it("follows the filter: shown on All and Social, hidden on Debt and Equity", () => {
    show();
    const filter = (name: string) => fireEvent.click(within(page().getByRole("group", { name: "Filter calculators by category" })).getByRole("button", { name }));
    filter("Debt");
    expect(familyTitles()).toEqual([]);
    filter("Equity");
    expect(familyTitles()).toEqual([]);
    filter("Social");
    expect(familyTitles()).toEqual(["Faraid", "Fitrana and Sadaqah"]);
    expect(document.body.textContent).toContain("Showing 2 of 9 calculators");
  });

  it("follows the search", () => {
    show();
    const search = (value: string) => fireEvent.change(page().getByLabelText("Search calculators"), { target: { value } });
    search("faraid");
    expect(familyTitles()).toEqual(["Faraid"]);
    search("sadaqah");
    expect(familyTitles()).toEqual(["Fitrana and Sadaqah"]);
    search("mortgage");
    expect(familyTitles()).toEqual([]);
  });

  it.each([
    ["/calculators/faraid", FARAID_TEXT.title],
    ["/calculators/fitrana-sadaqah", GIVING_TEXT.title],
  ])("the real App serves %s", async (path, title) => {
    window.history.pushState({}, "", path);
    render(<App />);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: title })).toBeTruthy(), { timeout: 10000 });
    window.history.pushState({}, "", "/");
  });
});
