/**
 * FD-1B: the Fitrana and Sadaqah page (Pro plan from setup.ts, so results are live). Prices are
 * SAMPLE values for tests only. The Sadaqah planner writes only its own key, never makes a request,
 * and only a month summary reaches the Vault.
 */
import { act, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GivingCalculator } from "../../calculators/GivingCalculator";
import { GIVING_TEXT as T, SADAQAH_KEY } from "../../lib/giving";
import { fitranaReport } from "../../lib/givingReport";
import { clickExports, saveToVault } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { persisted } from "../helpers/vault";

const F = T.fitrana;
const S = T.sadaqah;
const text = () => document.body.textContent ?? "";
const field = (label: string) => page().getByLabelText(label) as HTMLInputElement;
const change = (label: string, value: string) => act(() => {
  fireEvent.change(field(label), { target: { value } });
});
const metric = (label: string) =>
  [...document.querySelectorAll(".special-calculator-metric")].find((node) => node.querySelector("span")?.textContent === label)?.querySelector("strong")?.textContent;

function show() {
  return render(<MemoryRouter><GivingCalculator /></MemoryRouter>);
}

function openSadaqah() {
  act(() => {
    fireEvent.click(within(page().getByRole("group", { name: T.tabsLabel })).getByRole("button", { name: T.tabs.sadaqah }));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("Fitrana tab", () => {
  it("defaults: 1 person, PKR, the kg defaults and blank prices; the scholar note and the advice note", () => {
    show();
    expect(field(F.fields.people).value).toBe("1");
    expect(field(F.fields.currency).value).toBe("PKR");
    expect(field(F.fields.kg(F.foods.wheat)).value).toBe("2");
    for (const food of ["barley", "dates", "raisins"] as const) expect(field(F.fields.kg(F.foods[food])).value).toBe("4");
    for (const food of ["wheat", "barley", "dates", "raisins"] as const) expect(field(F.fields.price(F.foods[food])).value).toBe("");
    for (const words of [F.intro, F.kgNote, T.advice, F.choosePrice]) expect(text()).toContain(words);
    expect(metric(F.payByTotal)).toBe("-");
    expect((page().getByRole("button", { name: /^Export PDF$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(text()).not.toMatch(BAD_TEXT);
    expect(text()).not.toMatch(/AAOIFI|\bstandard\b/i);
  });

  it("SAMPLE prices: wheat 100 and dates 1,000 for 3 people; pay by dates", () => {
    show();
    change(F.fields.people, "3");
    change(F.fields.price(F.foods.wheat), "100");
    change(F.fields.price(F.foods.dates), "1000");
    const rows = [...document.querySelectorAll(".family-table tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows).toEqual([
      ["Wheat or wheat flour", "PKR 200.00", "PKR 600.00"],
      ["Barley", F.noPrice],
      ["Dates", "PKR 4,000.00", "PKR 12,000.00"],
      ["Raisins", F.noPrice],
    ]);
    expect(metric(F.payByTotal)).toBe("PKR 600.00");
    change(F.fields.payBy, "dates");
    expect(metric(F.payByTotal)).toBe("PKR 12,000.00");
  });

  it("saves and exports the inputs and results; a food without a price is saved as null", async () => {
    show();
    change(F.fields.people, "3");
    change(F.fields.price(F.foods.wheat), "100");
    const deal = persisted(await saveToVault());
    expect(deal.calculator_type).toBe("Fitrana");
    expect(deal.inputs).toEqual({
      people: 3, currency: "PKR", payBy: "wheat",
      wheatKg: 2, wheatPrice: 100, barleyKg: 4, barleyPrice: null, datesKg: 4, datesPrice: null, raisinsKg: 4, raisinsPrice: null,
    });
    expect(deal.results).toEqual({
      payByPerPerson: 200, payByTotal: 600, wheatPerPerson: 200, wheatTotal: 600,
      barleyPerPerson: null, barleyTotal: null, datesPerPerson: null, datesTotal: null, raisinsPerPerson: null, raisinsTotal: null,
    });
    const out = await clickExports();
    expect({ ...out.pdf, fileName: undefined }).toEqual({ ...fitranaReport(deal.inputs, deal.results), fileName: undefined });
  });

  it("broken input: one message", () => {
    show();
    change(F.fields.people, "0");
    expect(page().getByRole("alert").textContent).toBe(F.errors.people);
  });
});

describe("Sadaqah tab", () => {
  it("adds and deletes gifts, keeps a month tally, and writes only its own key with no network request", () => {
    window.localStorage.setItem("unrelated-key", "keep");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const xhrSpy = vi.spyOn(XMLHttpRequest.prototype, "open");
    const writes: string[] = [];
    const realSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      writes.push(key);
      realSet.call(this, key, value);
    });

    show();
    openSadaqah();
    for (const words of [S.intro, S.storage, T.advice]) expect(text()).toContain(words);
    change(S.fields.month, "2026-12");
    change(S.fields.target, "5000");
    for (const [date, amount, note] of [["2026-12-01", "1000", ""], ["2026-12-20", "2000.5", "Mosque"], ["2026-11-30", "700", ""]]) {
      change(S.fields.date, date);
      change(S.fields.amount, amount);
      change(S.fields.note, note);
      act(() => {
        fireEvent.click(page().getByRole("button", { name: S.add }));
      });
    }
    expect(metric(S.given)).toBe("PKR 3,000.50");
    expect(metric(S.count)).toBe("2");
    expect(metric(S.left)).toBe("PKR 1,999.50");
    expect(metric(S.percent)).toBe("60.01%");
    act(() => {
      fireEvent.click(within(page().getByRole("list", { name: S.count })).getAllByRole("button", { name: S.remove })[0]);
    });
    expect(metric(S.given)).toBe("PKR 1,000.00");
    change(S.fields.month, "2026-11");
    expect(metric(S.given)).toBe("PKR 700.00");

    expect(new Set(writes)).toEqual(new Set([SADAQAH_KEY]));
    expect(window.localStorage.getItem("unrelated-key")).toBe("keep");
    expect(JSON.parse(window.localStorage.getItem(SADAQAH_KEY)!).gifts).toHaveLength(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
  });

  it("a broken gift shows the messages and adds nothing", () => {
    show();
    openSadaqah();
    change(S.fields.amount, "0");
    act(() => {
      fireEvent.click(page().getByRole("button", { name: S.add }));
    });
    expect(page().getByRole("alert").textContent).toBe(S.errors.amount);
    expect(window.localStorage.getItem(SADAQAH_KEY)).toBeNull();
  });

  it("only the month summary is saved to the Vault: no gifts, no notes", async () => {
    window.localStorage.setItem(SADAQAH_KEY, JSON.stringify({
      version: 1, currency: "PKR", monthlyTarget: 5000,
      gifts: [{ id: "a", date: "2026-12-01", amount: 1000, note: "PRIVATE NOTE" }, { id: "b", date: "2026-12-20", amount: 2000, note: "" }],
    }));
    show();
    openSadaqah();
    change(S.fields.month, "2026-12");
    const deal = persisted(await saveToVault());
    expect(deal.calculator_type).toBe("Sadaqah Plan");
    expect(deal.inputs).toEqual({ month: "2026-12", currency: "PKR", monthlyTarget: 5000 });
    expect(deal.results).toEqual({ given: 3000, giftCount: 2, remaining: 2000, percentOfTarget: 60 });
    expect(JSON.stringify(deal)).not.toContain("PRIVATE NOTE");
  });

  it("blocked storage: a clear message, the page keeps working", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    show();
    openSadaqah();
    change(S.fields.date, "2026-12-05");
    change(S.fields.amount, "10");
    act(() => {
      fireEvent.click(page().getByRole("button", { name: S.add }));
    });
    expect(page().getByRole("alert").textContent).toBe(S.errors.blocked);
  });
});
