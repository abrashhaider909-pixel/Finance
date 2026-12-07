/**
 * FD-1B: Fitrana maths and the Sadaqah planner's storage and tally. Prices are SAMPLE values for
 * tests only; the app never fills in a price.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_KG,
  GIFTS_MAX,
  GIVING_CURRENCIES,
  GIVING_TEXT as T,
  SADAQAH_KEY,
  fitranaErrors,
  fitranaResult,
  giftErrors,
  monthGifts,
  monthSummary,
  readSadaqah,
  writeSadaqah,
  type FitranaText,
  type SadaqahState,
} from "../../lib/giving";

const blankPrices = { wheat: "", barley: "", dates: "", raisins: "" };
const fitrana = (overrides: Partial<FitranaText> = {}): FitranaText => ({ people: "3", kg: { ...DEFAULT_KG }, price: { ...blankPrices }, ...overrides });

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Fitrana", () => {
  it("defaults: wheat 2 kg, barley, dates and raisins 4 kg; PKR first", () => {
    expect(DEFAULT_KG).toEqual({ wheat: "2", barley: "4", dates: "4", raisins: "4" });
    expect(GIVING_CURRENCIES[0]).toBe("PKR");
    expect(GIVING_CURRENCIES).toEqual(["PKR", "USD", "SAR", "AED", "GBP"]);
  });

  it("no price typed: nothing worked out for any food", () => {
    expect(fitranaErrors(fitrana())).toEqual([]);
    expect(fitranaResult(fitrana())).toEqual({
      perPerson: { wheat: null, barley: null, dates: null, raisins: null },
      total: { wheat: null, barley: null, dates: null, raisins: null },
    });
  });

  it("SAMPLE prices: wheat 100 and dates 1,000 for 3 people", () => {
    const result = fitranaResult(fitrana({ price: { ...blankPrices, wheat: "100", dates: "1000" } }));
    expect(result.perPerson).toEqual({ wheat: 200, barley: null, dates: 4000, raisins: null });
    expect(result.total).toEqual({ wheat: 600, barley: null, dates: 12000, raisins: null });
  });

  it("cents: 1.75 kg at 33.33 for 7 people", () => {
    const result = fitranaResult(fitrana({ people: "7", kg: { ...DEFAULT_KG, wheat: "1.75" }, price: { ...blankPrices, wheat: "33.33" } }));
    expect(result.perPerson.wheat).toBe(58.33);
    expect(result.total.wheat).toBe(408.31);
  });

  it("errors: people 1 to 50, kg above 0, prices 0 or more", () => {
    expect(fitranaErrors(fitrana({ people: "0" }))).toEqual([T.fitrana.errors.people]);
    expect(fitranaErrors(fitrana({ people: "51" }))).toEqual([T.fitrana.errors.people]);
    expect(fitranaErrors(fitrana({ people: "2.5" }))).toEqual([T.fitrana.errors.people]);
    expect(fitranaErrors(fitrana({ kg: { ...DEFAULT_KG, dates: "0" } }))).toEqual([T.fitrana.errors.kg]);
    expect(fitranaErrors(fitrana({ kg: { ...DEFAULT_KG, dates: "" } }))).toEqual([T.fitrana.errors.kg]);
    expect(fitranaErrors(fitrana({ price: { ...blankPrices, raisins: "-1" } }))).toEqual([T.fitrana.errors.price]);
    expect(fitranaErrors(fitrana({ price: { ...blankPrices, raisins: "0" } }))).toEqual([]);
  });
});

describe("Sadaqah planner", () => {
  const state: SadaqahState = {
    version: 1, currency: "PKR", monthlyTarget: 5000,
    gifts: [
      { id: "a", date: "2026-12-01", amount: 1000, note: "" },
      { id: "b", date: "2026-12-20", amount: 2000.5, note: "Mosque" },
      { id: "c", date: "2026-11-30", amount: 700, note: "" },
    ],
  };

  it("the month tally: given, count, left, share of the target", () => {
    expect(monthSummary(state, "2026-12")).toEqual({ month: "2026-12", given: 3000.5, giftCount: 2, target: 5000, remaining: 1999.5, percentOfTarget: 60.01 });
    expect(monthSummary(state, "2026-11")).toEqual({ month: "2026-11", given: 700, giftCount: 1, target: 5000, remaining: 4300, percentOfTarget: 14 });
    expect(monthSummary({ ...state, monthlyTarget: null }, "2026-12")).toMatchObject({ remaining: null, percentOfTarget: null });
    const over = monthSummary({ ...state, monthlyTarget: 2000 }, "2026-12");
    expect(over.remaining).toBe(0);
    expect(over.percentOfTarget).toBeCloseTo(150.03, 1);
    expect(monthGifts(state, "2026-12").map((gift) => gift.id)).toEqual(["b", "a"]);
  });

  it("storage round trip under its own key only; damaged data gives an empty planner", () => {
    expect(writeSadaqah(state)).toBe("ok");
    expect(Object.keys(window.localStorage)).toEqual([SADAQAH_KEY]);
    expect(readSadaqah()).toEqual(state);
    window.localStorage.setItem(SADAQAH_KEY, "{broken");
    expect(readSadaqah()).toEqual({ version: 1, currency: "PKR", monthlyTarget: null, gifts: [] });
    window.localStorage.setItem(SADAQAH_KEY, JSON.stringify({ ...state, gifts: [...state.gifts, { id: "x", date: "2026-02-30", amount: 5, note: "" }, { id: "y", date: "2026-12-02", amount: -5, note: "" }] }));
    expect(readSadaqah().gifts.map((gift) => gift.id)).toEqual(["a", "b", "c"]);
  });

  it("blocked storage: an empty planner and a blocked answer, nothing thrown", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readSadaqah().gifts).toEqual([]);
    expect(writeSadaqah(state)).toBe("blocked");
  });

  it("gift rules: a real date, an amount above 0, a note up to 80 characters, at most 500 gifts", () => {
    const E = T.sadaqah.errors;
    expect(giftErrors({ date: "2026-12-05", amount: "10", note: "" }, 0)).toEqual([]);
    expect(giftErrors({ date: "2026-13-01", amount: "0", note: "x".repeat(81) }, 0)).toEqual([E.date, E.amount, E.note]);
    expect(giftErrors({ date: "2026-12-05", amount: "10", note: "x".repeat(80) }, GIFTS_MAX)).toEqual([E.full]);
  });
});
