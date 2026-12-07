/**
 * PK-1B: the rates card on the Islamic Mortgage page (Floating rent only). The shipped numbers are
 * read from pkRatesData.ts, never pinned: a press must give exactly what typing the same number gives.
 */
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PK_RATES_TEXT as T, fillValue, isUsablePercent } from "../../lib/pkRates";
import { PK_RATES_DATA } from "../../lib/pkRatesData";
import { runCalculator, saveToVault, screenMetric, spec, type Inputs } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { persisted } from "../helpers/vault";

const FLOATING = "Floating (KIBOR + margin)";
const mortgage = (type: string): Inputs => ({ price: "300000", down: "20", rate: "5", years: "25", type });
const text = () => document.body.textContent ?? "";
const card = () => document.querySelector("section.pk-rates");
const startField = () => page().getByLabelText(/^Starting KIBOR/) as HTMLInputElement;
const marginField = () => page().getByLabelText(/^Margin over KIBOR/) as HTMLInputElement;
const cards = () => ["First monthly payment", "Last monthly payment", "Total rent", "Total paid"].map(screenMetric);
const useButtons = () => page().queryAllByRole("button", { name: T.use }) as HTMLButtonElement[];
const describedBy = (button: HTMLElement) => document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;
const sixMonths = PK_RATES_DATA.kibor.find((row) => row.months === 6)!;
const sixUsable = PK_RATES_DATA.showCard && isUsablePercent(sixMonths.offer);

function chooseFloating() {
  act(() => {
    fireEvent.click(within(page().getByRole("group", { name: "Rent basis" })).getByRole("button", { name: FLOATING }));
  });
}

function pressSixMonths() {
  const button = useButtons().find((item) => describedBy(item) === "KIBOR 6 months")!;
  act(() => {
    fireEvent.click(button);
  });
}

describe("Islamic Mortgage page: where the card is shown", () => {
  it.each(["Diminishing Musharakah", "Ijara"])("%s, Fixed rate (the default): no card", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(card()).toBeNull();
    expect(text()).not.toContain(T.heading);
  });

  it("Murabaha: no card", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"));
    expect(card()).toBeNull();
  });

  it("Floating: the card comes right after the floating fields; Starting KIBOR stays blank until a press", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating();
    if (!PK_RATES_DATA.showCard) {
      expect(card()).toBeNull();
      return;
    }
    expect(card()).toBeTruthy();
    expect(document.querySelector(".mortgage-floating-inputs")!.nextElementSibling).toBe(card());
    expect(startField().value).toBe("");
    expect(marginField().value).toBe("");
    expect(text()).toContain(T.mortgageHint);
    expect(text()).not.toContain(T.riskLabSampleNote);
    expect(text()).toContain(T.advice);
    expect(text()).not.toMatch(BAD_TEXT);
    // Each old field is still found once by its own label.
    for (const label of Object.values(spec("Islamic Mortgage").fields)) expect(page().getAllByLabelText(label)).toHaveLength(1);
    expect(document.querySelectorAll("button.go")).toHaveLength(1);
  });
});

describe.skipIf(!sixUsable)("Islamic Mortgage page: Use this rate (KIBOR 6 months)", () => {
  it("fills Starting KIBOR with the 6-month OFFER as stored, and nothing else", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseFloating();
    pressSixMonths();
    expect(startField().value).toBe(fillValue(sixMonths.offer as number));
    expect(marginField().value).toBe("");
    // In Floating mode the Profit rate box is the page's own read-only year-1 rate, as before.
    expect((page().getByLabelText(spec("Islamic Mortgage").fields.rate) as HTMLInputElement).disabled).toBe(true);
  });

  it.each(["Diminishing Musharakah", "Ijara"])("%s: the screen and the saved deal are the same as typing the number by hand", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    chooseFloating();
    pressSixMonths();
    act(() => {
      fireEvent.change(marginField(), { target: { value: "2" } });
    });
    const pressedCards = cards();
    const pressed = persisted(await saveToVault());
    cleanup();

    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    chooseFloating();
    act(() => {
      fireEvent.change(startField(), { target: { value: String(sixMonths.offer) } });
      fireEvent.change(marginField(), { target: { value: "2" } });
    });
    expect(cards()).toEqual(pressedCards);
    const typed = persisted(await saveToVault());
    expect(pressed.calculator_type).toBe(typed.calculator_type);
    expect(pressed.inputs).toEqual(typed.inputs);
    expect(pressed.results).toEqual(typed.results);
    // Nothing about the card is saved.
    expect([...Object.keys(pressed.inputs), ...Object.keys(pressed.results)].join(" ")).not.toMatch(/asOf|source|offer|\bbid|pkRates/i);
  });
});

describe("the other pages have no card", () => {
  it.each(["Ijara", "Murabaha"])("%s page: no card", async (name) => {
    await runCalculator(spec(name), spec(name).cases.normal);
    expect(card()).toBeNull();
    expect(text()).not.toContain(T.heading);
  });
});
