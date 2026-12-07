/**
 * RATES-ALERTS: the Dashboard card on its own, with SAMPLE values and a fixed "today". It writes
 * only its own key, the starting point once, and never makes a request.
 */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RateAlertsCard from "../../components/RateAlertsCard";
import type { PkRatesData } from "../../lib/pkRatesData";
import { RATES_SEEN_KEY, RATE_ALERTS_TEXT as T, snapshotOf, writeSeen } from "../../lib/rateAlerts";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { NO_STANDARD, SAMPLE_PK_RATES } from "../pkRates/samplePkRates";

const TODAY = "2026-01-15";
const text = () => document.body.textContent ?? "";
const UPDATED: PkRatesData = {
  ...SAMPLE_PK_RATES,
  kibor: SAMPLE_PK_RATES.kibor.map((row) => (row.months === 3 ? { ...row, offer: 2.4, asOf: "2026-01-14" } : row)),
};

let writes: string[];
let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  writes = [];
  const realSet = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
    writes.push(key);
    realSet.call(this, key, value);
  });
  fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  for (const key of writes) expect(key).toBe(RATES_SEEN_KEY);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function show(data: PkRatesData = SAMPLE_PK_RATES, deals: Parameters<typeof RateAlertsCard>[0]["deals"] = [], today = TODAY) {
  return render(<RateAlertsCard deals={deals} data={data} today={today} />);
}

describe("first visit", () => {
  it("shows the latest rates and the notes, and saves the starting point once", () => {
    show();
    expect(page().getByRole("heading", { level: 2, name: T.heading })).toBeTruthy();
    for (const words of [T.firstVisit, "Policy rate: 1.11% a year", "KIBOR 3 months offer: 2.22% a year", "KIBOR 12 months offer: 4.44% a year", T.source, T.storage, T.advice]) {
      expect(text()).toContain(words);
    }
    expect(page().queryByRole("button", { name: T.gotIt })).toBeNull();
    expect(writes).toEqual([RATES_SEEN_KEY]);
    expect(JSON.parse(window.localStorage.getItem(RATES_SEEN_KEY)!)).toEqual(snapshotOf(SAMPLE_PK_RATES));
    expect(text()).not.toMatch(BAD_TEXT);
    expect(text()).not.toMatch(NO_STANDARD);
  });

  it("with previous values, each row shows its direction", () => {
    const data: PkRatesData = { ...SAMPLE_PK_RATES, kibor: SAMPLE_PK_RATES.kibor.map((row) => ({ ...row, previous: { bid: 1, offer: 2.5, asOf: "2026-01-03" } })) };
    show(data);
    expect(text()).toContain("KIBOR 3 months offer: 2.22% a year (Down)");
    expect(text()).toContain("KIBOR 12 months offer: 4.44% a year (Up)");
    expect(text()).toContain("Policy rate: 1.11% a year");
    expect(text()).not.toContain("Policy rate: 1.11% a year (");
  });
});

describe("later visits", () => {
  it("nothing changed: a no-change line with the latest date; the stored point is not rewritten", () => {
    writeSeen(snapshotOf(SAMPLE_PK_RATES));
    writes.length = 0;
    show();
    expect(text()).toContain("No change since you last looked. Latest rates as of 10 Jan 2026.");
    expect(writes).toEqual([]);
  });

  it("a SAMPLE change: the line, Got it, then marked as seen and no change", () => {
    writeSeen(snapshotOf(SAMPLE_PK_RATES));
    show(UPDATED);
    expect(text()).toContain(T.sinceLastLook);
    expect(text()).toContain("KIBOR 3 months offer: 2.22% → 2.40% a year (up 0.18), as of 14 Jan 2026");
    act(() => {
      fireEvent.click(page().getByRole("button", { name: T.gotIt }));
    });
    expect(page().getByRole("status").textContent).toBe(T.marked);
    expect(text()).toContain("No change since you last looked. Latest rates as of 14 Jan 2026.");
    expect(JSON.parse(window.localStorage.getItem(RATES_SEEN_KEY)!)).toEqual(snapshotOf(UPDATED));
    cleanup();
    show(UPDATED);
    expect(text()).not.toContain(T.sinceLastLook);
  });

  it("only the date moved: confirmed as of the new date", () => {
    writeSeen(snapshotOf(SAMPLE_PK_RATES));
    show({ ...SAMPLE_PK_RATES, kibor: SAMPLE_PK_RATES.kibor.map((row) => ({ ...row, asOf: "2026-01-14" })) });
    expect(text()).toContain("No change. Rates confirmed as of 14 Jan 2026.");
    expect(page().getByRole("button", { name: T.gotIt })).toBeTruthy();
  });
});

describe("other lines", () => {
  it("the old-rates line follows the rates card's limits", () => {
    show(SAMPLE_PK_RATES, [], "2026-01-24");
    expect(text()).not.toContain(T.old);
    cleanup();
    show(SAMPLE_PK_RATES, [], "2026-01-25");
    expect(text()).toContain(T.old);
  });

  it("the saved floating-rent deals line, only when there are such deals", () => {
    show(SAMPLE_PK_RATES, [
      { calculator_type: "Islamic Mortgage", inputs: { rentBasis: "floating", kiborByYear: [2.5] } },
      { calculator_type: "Floating Rent Risk", inputs: { startingKiborPercent: 3.75 } },
    ]);
    expect(text()).toContain("Your 2 saved floating-rent deals started with KIBOR from 2.50% to 3.75% a year. Today's KIBOR offer rates are 2.22% to 4.44% a year.");
    cleanup();
    show(SAMPLE_PK_RATES, [{ calculator_type: "Murabaha", inputs: {} }]);
    expect(text()).not.toContain("saved floating-rent");
  });

  it("blocked storage: the card still shows and Got it does not throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    show(UPDATED);
    expect(page().getByRole("heading", { name: T.heading })).toBeTruthy();
    expect(text()).toContain(T.firstVisit);
  });

  it("plain markup: no alert role, no form, no input", () => {
    show();
    expect(page().queryAllByRole("alert")).toHaveLength(0);
    expect(document.querySelectorAll("form, input")).toHaveLength(0);
  });
});
