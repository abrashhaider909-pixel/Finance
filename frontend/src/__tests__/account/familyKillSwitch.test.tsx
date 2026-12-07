/**
 * FD-1: the kill switch. With FAMILY_TOOLS_ON false the block on the Calculators page is hidden,
 * both pages go to /calculators, and saved deals of the new types still have their reports. The
 * Calculators page is otherwise unchanged. The switch is mocked here only.
 */
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/familyToolsSwitch", () => ({
  FAMILY_TOOLS_ON: false,
  FARAID_PATH: "/calculators/faraid",
  GIVING_PATH: "/calculators/fitrana-sadaqah",
}));

import FaraidRoute from "../../calculators/FaraidCalculator";
import GivingRoute from "../../calculators/GivingCalculator";
import { hasCalculatorReport } from "../../lib/calculatorReports";
import Calculators from "../../pages/Calculators";

describe("kill switch off", () => {
  it("the Calculators page has no Family and giving block and is otherwise as before", () => {
    render(<MemoryRouter><Calculators /></MemoryRouter>);
    expect(document.querySelector(".family-section")).toBeNull();
    expect(document.body.textContent).not.toContain("FAMILY AND GIVING");
    expect(document.querySelectorAll("article")).toHaveLength(9);
    expect(document.body.textContent).toContain("Showing 9 of 9 calculators");
  });

  it.each([
    ["/calculators/faraid", <FaraidRoute key="f" />],
    ["/calculators/fitrana-sadaqah", <GivingRoute key="g" />],
  ])("%s goes to /calculators", async (path, element) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={path} element={element} />
          <Route path="/calculators" element={<p>CALCULATORS MARKER</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.body.textContent).toContain("CALCULATORS MARKER"));
  });

  it("saved deals of the new types still have their reports", () => {
    for (const type of ["Faraid", "Fitrana", "Sadaqah Plan"]) expect(hasCalculatorReport(type)).toBe(true);
  });
});
