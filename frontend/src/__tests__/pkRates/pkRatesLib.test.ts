/**
 * PK-1A: the rates data file (shape and rules only; the shipped numbers are never pinned, they are
 * updated by hand) and the pure helpers (SAMPLE values only).
 */
import { describe, expect, it } from "vitest";
import { localToday } from "../../lib/hijri";
import {
  PK_RATES_TEXT as T,
  fillValue,
  formatPercent,
  isRealDate,
  isUsablePercent,
  kiborRateState,
  policyRateState,
  rateAgeDays,
} from "../../lib/pkRates";
import { PK_RATES_DATA } from "../../lib/pkRatesData";
import { BAD_TEXT } from "../helpers/readers";
import { NO_STANDARD } from "./samplePkRates";

const maxFourDecimals = (value: number) => Math.abs(value * 10000 - Math.round(value * 10000)) < 1e-6;

describe("the shipped data file: shape and rules (no number pinned)", () => {
  const today = localToday();

  it("has the kill switch, the two old-rate limits and exactly KIBOR 3, 6 and 12 months", () => {
    expect(typeof PK_RATES_DATA.showCard).toBe("boolean");
    expect(PK_RATES_DATA.staleAfterDays).toEqual({ policy: 90, kibor: 14 });
    expect(PK_RATES_DATA.kibor.map((row) => row.months)).toEqual([3, 6, 12]);
  });

  it("the policy rate: null, or 0 to 100 with at most 4 decimals, a real date not after today and a source", () => {
    const { percent, asOf, source } = PK_RATES_DATA.policyRate;
    if (percent === null) return;
    expect(isUsablePercent(percent)).toBe(true);
    expect(maxFourDecimals(percent)).toBe(true);
    expect(isRealDate(asOf)).toBe(true);
    expect(rateAgeDays(asOf as string, today)).toBeGreaterThanOrEqual(0);
    expect(source?.trim()).toBeTruthy();
  });

  it.each([3, 6, 12])("KIBOR %s months: bid and offer 0 to 100, bid not above offer, a real date not after today and a source", (months) => {
    const row = PK_RATES_DATA.kibor.find((entry) => entry.months === months)!;
    for (const value of [row.bid, row.offer]) {
      if (value === null) continue;
      expect(isUsablePercent(value)).toBe(true);
      expect(maxFourDecimals(value)).toBe(true);
    }
    if (row.offer === null) {
      expect(row.bid).toBeNull();
      return;
    }
    if (row.bid !== null) expect(row.bid).toBeLessThanOrEqual(row.offer);
    expect(isRealDate(row.asOf)).toBe(true);
    expect(rateAgeDays(row.asOf as string, today)).toBeGreaterThanOrEqual(0);
    expect(row.source?.trim()).toBeTruthy();
    expect(kiborRateState(row.bid, row.offer, row.asOf, today, PK_RATES_DATA.staleAfterDays.kibor)).toMatch(/^(ok|old)$/);
  });
});

describe("helpers (SAMPLE values only)", () => {
  it("rateAgeDays counts whole days in UTC", () => {
    expect(rateAgeDays("2026-01-01", "2026-01-15")).toBe(14);
    expect(rateAgeDays("2026-01-15", "2026-01-15")).toBe(0);
    expect(rateAgeDays("2025-12-31", "2026-03-01")).toBe(60);
    expect(rateAgeDays("2026-01-16", "2026-01-15")).toBe(-1);
  });

  it("isRealDate accepts only real YYYY-MM-DD dates", () => {
    expect(isRealDate("2026-01-10")).toBe(true);
    expect(isRealDate("2024-02-29")).toBe(true);
    for (const bad of ["2026-02-30", "2026-1-10", "10-01-2026", "", null, undefined, 20260110]) expect(isRealDate(bad)).toBe(false);
  });

  it("isUsablePercent: finite numbers from 0 to 100 only", () => {
    for (const good of [0, 2.22, 100]) expect(isUsablePercent(good)).toBe(true);
    for (const bad of [-0.01, 100.01, Number.NaN, Number.POSITIVE_INFINITY, null, "2.22"]) expect(isUsablePercent(bad)).toBe(false);
  });

  it("policyRateState: ok up to 90 days, old after, unset and bad dates", () => {
    expect(policyRateState(1.11, "2026-01-01", "2026-04-01", 90)).toBe("ok");
    expect(policyRateState(1.11, "2026-01-01", "2026-04-02", 90)).toBe("old");
    expect(policyRateState(null, "2026-01-01", "2026-01-15", 90)).toBe("unset");
    expect(policyRateState(Number.NaN, "2026-01-01", "2026-01-15", 90)).toBe("unset");
    expect(policyRateState(101, "2026-01-01", "2026-01-15", 90)).toBe("unset");
    expect(policyRateState(1.11, "2026-02-01", "2026-01-15", 90)).toBe("badDate");
    expect(policyRateState(1.11, "2026-02-30", "2026-03-15", 90)).toBe("badDate");
    expect(policyRateState(1.11, null, "2026-01-15", 90)).toBe("badDate");
  });

  it("kiborRateState: ok up to 14 days, old after; bid above offer and unset offers", () => {
    expect(kiborRateState(3.0, 3.33, "2026-01-01", "2026-01-15", 14)).toBe("ok");
    expect(kiborRateState(3.0, 3.33, "2026-01-01", "2026-01-16", 14)).toBe("old");
    expect(kiborRateState(3.33, 3.33, "2026-01-01", "2026-01-15", 14)).toBe("ok");
    expect(kiborRateState(null, 3.33, "2026-01-01", "2026-01-15", 14)).toBe("ok");
    expect(kiborRateState(3.5, 3.33, "2026-01-01", "2026-01-15", 14)).toBe("badNumbers");
    expect(kiborRateState(-1, 3.33, "2026-01-01", "2026-01-15", 14)).toBe("badNumbers");
    expect(kiborRateState(3.0, null, "2026-01-01", "2026-01-15", 14)).toBe("unset");
    expect(kiborRateState(3.0, 3.33, "2026-01-20", "2026-01-15", 14)).toBe("badDate");
  });

  it("formatPercent shows 2 decimals; fillValue keeps the number as stored", () => {
    expect(formatPercent(3.33)).toBe("3.33%");
    expect(formatPercent(4)).toBe("4.00%");
    expect(formatPercent(2.2)).toBe("2.20%");
    expect(fillValue(3.33)).toBe("3.33");
    expect(fillValue(2.2)).toBe("2.2");
    expect(fillValue(4.4567)).toBe("4.4567");
  });

  it("every card text is plain: no standard named, no NaN or undefined", () => {
    const texts = Object.values(T).map((value) => (typeof value === "function" ? (value as (arg: never) => string)(6 as never) : value));
    texts.push(T.value(1.11), T.offer(2.22), T.bid(2.0), T.asOf("2026-01-10"), T.source("x"), T.old(14));
    for (const text of texts) {
      expect(text).not.toMatch(BAD_TEXT);
      expect(text).not.toMatch(NO_STANDARD);
    }
    expect(T.asOf("2026-01-10")).toBe("As of 10 Jan 2026");
    expect(T.kiborLabel(6)).toBe("KIBOR 6 months");
    expect(T.advice).toBe("For information only. Not financial advice.");
  });
});
