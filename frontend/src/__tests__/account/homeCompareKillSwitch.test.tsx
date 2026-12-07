/**
 * GROUP-3 Stage 1: the kill switch. With HOME_COMPARE_ON false the Compare block is hidden, the page
 * goes to /calculators and saved deals still have their report. The switch is mocked here only.
 */
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/homeCompareSwitch", () => ({ HOME_COMPARE_ON: false, HOME_COMPARE_PATH: "/calculators/home-finance-compare" }));

import HomeCompareRoute from "../../calculators/HomeCompareCalculator";
import { hasCalculatorReport } from "../../lib/calculatorReports";
import Calculators from "../../pages/Calculators";

describe("kill switch off", () => {
  it("no Compare block; the Calculators page is otherwise as before", () => {
    render(<MemoryRouter><Calculators /></MemoryRouter>);
    expect(document.querySelector(".compare-section")).toBeNull();
    expect(document.querySelectorAll("article")).toHaveLength(9);
    expect(document.body.textContent).toContain("Showing 9 of 9 calculators");
  });

  it("the page goes to /calculators", async () => {
    render(
      <MemoryRouter initialEntries={["/calculators/home-finance-compare"]}>
        <Routes>
          <Route path="/calculators/home-finance-compare" element={<HomeCompareRoute />} />
          <Route path="/calculators" element={<p>CALCULATORS MARKER</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.body.textContent).toContain("CALCULATORS MARKER"));
  });

  it("saved deals still have their report", () => {
    expect(hasCalculatorReport("Home Finance Comparison")).toBe(true);
  });
});
