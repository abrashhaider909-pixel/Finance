/**
 * RATES-ALERTS: the change rules, directions, the browser snapshot and the saved floating-rent
 * deals line. SAMPLE values only (from ../pkRates/samplePkRates.ts); the shipped numbers are never
 * pinned, only their rules.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isRealDate, isUsablePercent } from "../../lib/pkRates";
import { PK_RATES_DATA, type PkRatesData } from "../../lib/pkRatesData";
import {
  RATES_SEEN_KEY,
  RATE_ALERTS_TEXT as T,
  anyOld,
  changesSince,
  floatingDealsLine,
  latestRows,
  readSeen,
  saveStartingPoint,
  snapshotOf,
  startingKiborOf,
  writeSeen,
} from "../../lib/rateAlerts";
import { BAD_TEXT } from "../helpers/readers";
import { NO_STANDARD, SAMPLE_PK_RATES } from "../pkRates/samplePkRates";

/** SAMPLE_PK_RATES with some rows changed. */
function changed(edit: (data: PkRatesData) => void): PkRatesData {
  const data = JSON.parse(JSON.stringify(SAMPLE_PK_RATES)) as PkRatesData;
  edit(data);
  return data;
}
const kibor = (data: PkRatesData, months: number) => data.kibor.find((row) => row.months === months)!;

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("snapshot in this browser", () => {
  it("snapshotOf keeps only the numbers and dates", () => {
    expect(snapshotOf(SAMPLE_PK_RATES)).toEqual({
      version: 1,
      policy: { percent: 1.11, asOf: "2026-01-01" },
      kibor: [
        { months: 3, bid: 2, offer: 2.22, asOf: "2026-01-10" },
        { months: 6, bid: 3, offer: 3.33, asOf: "2026-01-10" },
        { months: 12, bid: 4, offer: 4.44, asOf: "2026-01-10" },
      ],
    });
  });

  it("write and read round trip under its own key only; damaged data reads as nothing", () => {
    expect(writeSeen(snapshotOf(SAMPLE_PK_RATES))).toBe(true);
    expect(Object.keys(window.localStorage)).toEqual([RATES_SEEN_KEY]);
    expect(readSeen()).toEqual(snapshotOf(SAMPLE_PK_RATES));
    window.localStorage.setItem(RATES_SEEN_KEY, "{broken");
    expect(readSeen()).toBeNull();
    window.localStorage.setItem(RATES_SEEN_KEY, JSON.stringify({ version: 2 }));
    expect(readSeen()).toBeNull();
  });

  it("the starting point is saved once, only when nothing is stored", () => {
    expect(saveStartingPoint(SAMPLE_PK_RATES)).toBe(true);
    const other = changed((data) => { kibor(data, 3).offer = 9; });
    expect(saveStartingPoint(other)).toBe(false);
    expect(readSeen()).toEqual(snapshotOf(SAMPLE_PK_RATES));
  });

  it("blocked storage: nothing thrown, nothing saved", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readSeen()).toBeNull();
    expect(writeSeen(snapshotOf(SAMPLE_PK_RATES))).toBe(false);
    expect(saveStartingPoint(SAMPLE_PK_RATES)).toBe(false);
  });
});

describe("what changed", () => {
  const seen = snapshotOf(SAMPLE_PK_RATES);

  it("nothing changed: no lines, not date-only, the latest date", () => {
    expect(changesSince(seen, SAMPLE_PK_RATES)).toEqual({ changes: [], dateOnly: false, latestAsOf: "2026-01-10" });
  });

  it("KIBOR offer and bid are listed separately; the policy rate down", () => {
    const data = changed((d) => {
      d.policyRate = { ...d.policyRate, percent: 1.0, asOf: "2026-02-01" };
      Object.assign(kibor(d, 3), { offer: 2.4, bid: 2.1, asOf: "2026-02-01" });
    });
    const report = changesSince(seen, data);
    expect(report.changes.map(T.changeLine)).toEqual([
      "Policy rate: 1.11% → 1.00% a year (down 0.11), as of 1 Feb 2026",
      "KIBOR 3 months offer: 2.22% → 2.40% a year (up 0.18), as of 1 Feb 2026",
      "KIBOR 3 months bid: 2.00% → 2.10% a year (up 0.10), as of 1 Feb 2026",
    ]);
    expect(report.dateOnly).toBe(false);
    expect(report.latestAsOf).toBe("2026-02-01");
  });

  it("0.01 or more is a change; less is not", () => {
    expect(changesSince(seen, changed((d) => { kibor(d, 6).offer = 3.34; })).changes).toHaveLength(1);
    expect(changesSince(seen, changed((d) => { kibor(d, 6).offer = 3.334; })).changes).toHaveLength(0);
    expect(changesSince(seen, changed((d) => { kibor(d, 6).offer = 3.3249; })).changes).toHaveLength(0);
    expect(changesSince(seen, changed((d) => { kibor(d, 3).offer = 2.23; })).changes.map((change) => change.difference)).toEqual([0.01]);
    expect(changesSince(seen, changed((d) => { kibor(d, 3).offer = 2.21; })).changes.map((change) => change.direction)).toEqual(["down"]);
  });

  it("only a newer date with the same numbers: date-only", () => {
    const report = changesSince(seen, changed((d) => { for (const row of d.kibor) row.asOf = "2026-01-17"; }));
    expect(report).toEqual({ changes: [], dateOnly: true, latestAsOf: "2026-01-17" });
    expect(T.dateOnly("2026-01-17")).toBe("No change. Rates confirmed as of 17 Jan 2026.");
  });

  it("a value that is missing now or was missing before gives no line", () => {
    expect(changesSince(seen, changed((d) => { kibor(d, 12).offer = null; kibor(d, 12).bid = null; })).changes).toEqual([]);
    const fromEmpty = snapshotOf(changed((d) => { d.policyRate.percent = null; }));
    expect(changesSince(fromEmpty, SAMPLE_PK_RATES).changes).toEqual([]);
  });
});

describe("direction against the optional previous value (the offer decides for KIBOR)", () => {
  it("up, down, unchanged, and none when previous is missing", () => {
    const data = changed((d) => {
      d.policyRate.previous = { percent: 1.5, asOf: "2025-12-01" };
      kibor(d, 3).previous = { bid: 1.0, offer: 2.0, asOf: "2026-01-03" };
      kibor(d, 6).previous = { bid: 9.0, offer: 3.33, asOf: "2026-01-03" };
    });
    expect(latestRows(data).map((row) => T.latestLine(row.label, row.value, row.direction))).toEqual([
      "Policy rate: 1.11% a year (Down)",
      "KIBOR 3 months offer: 2.22% a year (Up)",
      "KIBOR 6 months offer: 3.33% a year (Unchanged)",
      "KIBOR 12 months offer: 4.44% a year",
    ]);
  });
});

describe("old rates (same limits as the rates card)", () => {
  it("KIBOR after 14 days, the policy rate after 90 days", () => {
    expect(anyOld(SAMPLE_PK_RATES, "2026-01-24")).toBe(false);
    expect(anyOld(SAMPLE_PK_RATES, "2026-01-25")).toBe(true);
    const onlyPolicy = changed((d) => { for (const row of d.kibor) row.asOf = "2026-03-30"; });
    expect(anyOld(onlyPolicy, "2026-04-01")).toBe(false);
    expect(anyOld(onlyPolicy, "2026-04-02")).toBe(true);
  });
});

describe("saved floating-rent deals line", () => {
  const deals = [
    { calculator_type: "Islamic Mortgage", inputs: { rentBasis: "floating", kiborByYear: [2.5, 3, 3.5], marginPercent: 2 } },
    { calculator_type: "Floating Rent Risk", inputs: { startingKiborPercent: 3.75 } },
    { calculator_type: "Islamic Mortgage", inputs: { profitRatePercent: 5 } },
    { calculator_type: "Islamic Mortgage", inputs: { rentBasis: "floating", kiborByYear: ["x"] } },
    { calculator_type: "Murabaha", inputs: { startingKiborPercent: 9 } },
    { calculator_type: "Floating Rent Risk", inputs: null },
  ];

  it("reads the starting KIBOR the deals already store; anything else is skipped", () => {
    expect(deals.map(startingKiborOf)).toEqual([2.5, 3.75, null, null, null, null]);
  });

  it("the line: count, the deals' range and today's offer range", () => {
    expect(floatingDealsLine(deals, SAMPLE_PK_RATES)).toBe(
      "Your 2 saved floating-rent deals started with KIBOR from 2.50% to 3.75% a year. Today's KIBOR offer rates are 2.22% to 4.44% a year.",
    );
    expect(floatingDealsLine([deals[1]], SAMPLE_PK_RATES)).toBe(
      "Your 1 saved floating-rent deal started with KIBOR of 3.75% a year. Today's KIBOR offer rates are 2.22% to 4.44% a year.",
    );
    expect(floatingDealsLine(deals.slice(2), SAMPLE_PK_RATES)).toBeNull();
    expect(floatingDealsLine(deals, changed((d) => { for (const row of d.kibor) row.offer = null; }))).toBeNull();
  });
});

describe("the shipped data file: rules for the optional previous values (no number pinned)", () => {
  it("when present: 0 to 100, bid not above offer, a real date not after the current one", () => {
    const policy = PK_RATES_DATA.policyRate;
    if (policy.previous) {
      if (policy.previous.percent !== null) expect(isUsablePercent(policy.previous.percent)).toBe(true);
      if (policy.previous.asOf !== null) {
        expect(isRealDate(policy.previous.asOf)).toBe(true);
        if (policy.asOf) expect(policy.previous.asOf <= policy.asOf).toBe(true);
      }
    }
    for (const row of PK_RATES_DATA.kibor) {
      if (!row.previous) continue;
      for (const value of [row.previous.bid, row.previous.offer]) if (value !== null) expect(isUsablePercent(value)).toBe(true);
      if (row.previous.bid !== null && row.previous.offer !== null) expect(row.previous.bid).toBeLessThanOrEqual(row.previous.offer);
      if (row.previous.asOf !== null) {
        expect(isRealDate(row.previous.asOf)).toBe(true);
        if (row.asOf) expect(row.previous.asOf <= row.asOf).toBe(true);
      }
    }
  });
});

describe("wording", () => {
  it("plain: no standard named, no NaN or undefined", () => {
    const texts = [T.heading, T.firstVisit, T.sinceLastLook, T.noChange("2026-01-10"), T.noChangeNoDate, T.dateOnly("2026-01-10"), T.old, T.gotIt, T.marked,
      T.source, T.storage, T.advice, ...Object.values(T.directions)];
    for (const text of texts) {
      expect(text).not.toMatch(BAD_TEXT);
      expect(text).not.toMatch(NO_STANDARD);
    }
  });
});
