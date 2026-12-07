/**
 * PK-1B: on the free plan the "Use this rate" buttons work before the one free calculation and are
 * disabled once the limit is reached, like every other input (Islamic Mortgage page and the Risk Lab
 * Floating rent tab). usePlan is mocked here only. The shipped numbers are never pinned.
 */
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/usePlan", () => ({
  usePlan: () => ({
    planId: "free",
    loading: false,
    calculatorsBasic: false,
    calculatorsPro: false,
    apiAccess: false,
    error: null,
  }),
}));
vi.mock("react-plotly.js", () => ({ default: () => null }));

import IslamicMortgageCalculator from "../../calculators/IslamicMortgageCalculator";
import PlanGate from "../../components/PlanGate";
import RiskLab from "../../calculators/RiskLab";
import { RISK_LAB_FLOATING as F } from "../../lib/glossary";
import { PK_RATES_TEXT as T, fillValue, isUsablePercent } from "../../lib/pkRates";
import { PK_RATES_DATA } from "../../lib/pkRatesData";
import { page } from "../helpers/page";

const useButtons = () => page().queryAllByRole("button", { name: T.use }) as HTMLButtonElement[];
const describedBy = (item: HTMLElement) => document.getElementById(item.getAttribute("aria-describedby") ?? "")?.textContent;
const byMonths = (months: number) => useButtons().find((item) => describedBy(item) === `KIBOR ${months} months`)!;
const row = (months: number) => PK_RATES_DATA.kibor.find((entry) => entry.months === months)!;
const usable = PK_RATES_DATA.showCard && [3, 6].every((months) => isUsablePercent(row(months).offer));

afterEach(() => window.localStorage.clear());

describe.skipIf(!usable)("free plan: Use this rate", () => {
  it("Islamic Mortgage: works before the free calculation, then disabled and does nothing", () => {
    window.localStorage.clear();
    render(<MemoryRouter><IslamicMortgageCalculator /></MemoryRouter>);
    fireEvent.click(within(page().getByRole("group", { name: "Rent basis" })).getByRole("button", { name: "Floating (KIBOR + margin)" }));
    const start = () => page().getByLabelText(/^Starting KIBOR/) as HTMLInputElement;
    expect(useButtons().map((item) => item.disabled)).toEqual([false, false, false]);
    fireEvent.click(byMonths(6));
    expect(start().value).toBe(fillValue(row(6).offer as number));
    fireEvent.change(page().getByLabelText(/^Margin over KIBOR/), { target: { value: "2" } });

    fireEvent.click(document.querySelector("button.go")!);
    expect(useButtons().map((item) => item.disabled)).toEqual([true, true, true]);
    fireEvent.click(byMonths(3));
    expect(start().value).toBe(fillValue(row(6).offer as number));
  });

  it("Risk Lab Floating rent: works before the free Run, then disabled and does nothing", async () => {
    window.localStorage.clear();
    render(<MemoryRouter><PlanGate><RiskLab /></PlanGate></MemoryRouter>);
    fireEvent.click(page().getByRole("tab", { name: F.tab }));
    const panel = () => within(document.getElementById("risk-panel-floating") as HTMLElement);
    const start = () => panel().getByLabelText(F.fields.startingKibor, { exact: false, selector: "input" }) as HTMLInputElement;
    expect(start().value).toBe("3");
    expect(useButtons().map((item) => item.disabled)).toEqual([false, false, false]);
    fireEvent.click(byMonths(6));
    expect(start().value).toBe(fillValue(row(6).offer as number));

    await act(async () => {
      fireEvent.click(panel().getByRole("button", { name: "Run" }));
    });
    await waitFor(() => expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeTruthy());
    await waitFor(() => expect(useButtons().map((item) => item.disabled)).toEqual([true, true, true]));
    fireEvent.click(byMonths(3));
    expect(start().value).toBe(fillValue(row(6).offer as number));
  });
});
