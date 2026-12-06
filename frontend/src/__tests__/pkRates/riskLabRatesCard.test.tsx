/**
 * PK-1B: the rates card on the Risk Lab Floating rent tab. The defaults (3 / 3 / 2) and the
 * seed-12345 results stay exactly as before; a press gives exactly what typing the number gives.
 * The shipped numbers are read from pkRatesData.ts, never pinned.
 */
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import RiskLab from "../../calculators/RiskLab";
import { RISK_LAB_FLOATING as F, SUKUK_RISK_REPORT } from "../../lib/glossary";
import { PK_RATES_TEXT as T, fillValue, isUsablePercent } from "../../lib/pkRates";
import { PK_RATES_DATA } from "../../lib/pkRatesData";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";

const panelElement = () => document.getElementById("risk-panel-floating") as HTMLElement;
const panel = () => within(panelElement());
const panelText = () => panelElement()?.textContent ?? "";
const input = (label: string) => panel().getByLabelText(label, { exact: false, selector: "input" }) as HTMLInputElement;
const button = (name: string | RegExp) => panel().getByRole("button", { name }) as HTMLButtonElement;
const runButton = () => button(/^(Run|Running…)$/);
const useButtons = () => panel().queryAllByRole("button", { name: T.use }) as HTMLButtonElement[];
const describedBy = (item: HTMLElement) => document.getElementById(item.getAttribute("aria-describedby") ?? "")?.textContent;
const threeMonths = PK_RATES_DATA.kibor.find((row) => row.months === 3)!;
const threeUsable = PK_RATES_DATA.showCard && isUsablePercent(threeMonths.offer);

function renderFloating() {
  render(<MemoryRouter><RiskLab /></MemoryRouter>);
  fireEvent.click(page().getByRole("tab", { name: F.tab }));
}

async function run() {
  await act(async () => {
    fireEvent.click(runButton());
  });
  await waitFor(() => expect(document.querySelector("#risk-panel-floating .risk-cards")).toBeTruthy());
  await waitFor(() => expect(runButton().textContent).toBe("Run"));
}

async function saveToVault(count: number) {
  await act(async () => {
    fireEvent.click(button("Save to Vault"));
  });
  await waitFor(() => expect(captured.savedDeals).toHaveLength(count));
  return JSON.parse(JSON.stringify(captured.savedDeals[count - 1]));
}

function pressThreeMonths() {
  const item = useButtons().find((candidate) => describedBy(candidate) === "KIBOR 3 months")!;
  act(() => {
    fireEvent.click(item);
  });
}

describe("Risk Lab: where the card is shown", () => {
  it("not on the Sukuk tab; on the Floating rent tab after the inputs, with the examples note", () => {
    render(<MemoryRouter><RiskLab /></MemoryRouter>);
    expect(document.querySelector("section.pk-rates")).toBeNull();
    fireEvent.click(page().getByRole("tab", { name: F.tab }));
    if (!PK_RATES_DATA.showCard) {
      expect(panelElement().querySelector("section.pk-rates")).toBeNull();
      return;
    }
    const card = panelElement().querySelector("section.pk-rates")!;
    expect(card).toBeTruthy();
    expect(card.nextElementSibling?.classList.contains("risk-advanced")).toBe(true);
    expect(panelText()).toContain(T.riskLabHint);
    expect(panelText()).toContain("The starting values on this tab are examples, not today's rates.");
    expect(panelText()).toContain(T.advice);
    expect(panelText()).not.toMatch(BAD_TEXT);
    expect(document.querySelector("#risk-panel-sukuk section.pk-rates")).toBeNull();
  });

  it("the defaults stay 3 / 3 / 2 until a press, and a default Run gives the same pinned seed-12345 results", async () => {
    renderFloating();
    expect(input(F.fields.startingKibor).value).toBe("3");
    expect(input(F.fields.longRunKibor).value).toBe("3");
    expect(input(F.fields.margin).value).toBe("2");
    expect(input(F.fields.seed).value).toBe("12345");
    await run();
    const deal = await saveToVault(1);
    expect(deal.inputs).toMatchObject({ startingKiborPercent: 3, longRunKiborPercent: 3, marginPercent: 2, seed: 12345 });
    expect(deal.results).toMatchObject({ baseTotalRent: 150500, valueAtRisk: 55445.82, expectedShortfall: 70446.34 });
  });
});

describe.skipIf(!threeUsable)("Risk Lab: Use this rate (KIBOR 3 months)", () => {
  it("fills Starting KIBOR with the 3-month OFFER; Long-run KIBOR follows while untouched; margin stays 2", () => {
    renderFloating();
    pressThreeMonths();
    const value = fillValue(threeMonths.offer as number);
    expect(input(F.fields.startingKibor).value).toBe(value);
    expect(input(F.fields.longRunKibor).value).toBe(value);
    expect(input(F.fields.margin).value).toBe("2");
  });

  it("once Long-run KIBOR is changed by hand, a press fills Starting KIBOR only", () => {
    renderFloating();
    fireEvent.change(input(F.fields.longRunKibor), { target: { value: "4" } });
    pressThreeMonths();
    expect(input(F.fields.startingKibor).value).toBe(fillValue(threeMonths.offer as number));
    expect(input(F.fields.longRunKibor).value).toBe("4");
  });

  it("after a run, a press makes the exports wait for a new run, as typing does", async () => {
    renderFloating();
    await run();
    pressThreeMonths();
    expect(button("Save to Dashboard").disabled).toBe(true);
    expect(button("Save to Vault").matches(":disabled")).toBe(true);
    expect(panelText()).toContain(SUKUK_RISK_REPORT.staleSave);
  });

  it("a run after the press gives exactly the same saved deal as typing the number by hand", async () => {
    renderFloating();
    pressThreeMonths();
    await run();
    const pressed = await saveToVault(1);
    cleanup();

    renderFloating();
    fireEvent.change(input(F.fields.startingKibor), { target: { value: String(threeMonths.offer) } });
    await run();
    const typed = await saveToVault(2);
    expect(pressed.calculator_type).toBe(typed.calculator_type);
    expect(pressed.inputs).toEqual(typed.inputs);
    expect(pressed.results).toEqual(typed.results);
  });
});
