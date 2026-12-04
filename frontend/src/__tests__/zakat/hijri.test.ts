import { describe, expect, it } from "vitest";
import { bothDatesText, hawlStartError, hijriText, localToday, nextHijriYear, nextSolarYear } from "../../lib/hijri";

/** Dates agreed before Phase 138 was built. If one fails, report it; do not change the date to match the code. */

const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

describe("Hawl due date, lunar year", () => {
  it.each([
    ["2025-03-01", "1 Ramadan 1446 AH", "2026-02-18", "1 Ramadan 1447 AH", 354],
    ["2026-02-18", "1 Ramadan 1447 AH", "2027-02-08", "1 Ramadan 1448 AH", 355],
    ["2025-06-26", "1 Muharram 1447 AH", "2026-06-16", "1 Muharram 1448 AH", 355],
    ["2024-02-29", "19 Shaban 1445 AH", "2025-02-18", "19 Shaban 1446 AH", 355],
    // No day 30 in that month next year: day 29.
    ["2024-07-06", "30 Dhul Hijjah 1445 AH", "2025-06-25", "29 Dhul Hijjah 1446 AH", 354],
    ["2024-09-03", "30 Safar 1446 AH", "2025-08-23", "29 Safar 1447 AH", 354],
  ])("%s (%s) is due on %s (%s), %i days later", (start, startHijri, due, dueHijri, length) => {
    expect(hijriText(start, "same")).toBe(startHijri);
    expect(nextHijriYear(start, "same")).toBe(due);
    expect(hijriText(due, "same")).toBe(dueHijri);
    expect(days(start, due)).toBe(length);
  });

  it.each([
    ["behind", "2026-02-19", "2027-02-09"],
    ["ahead", "2026-02-17", "2027-02-07"],
  ] as const)("local date one day %s: 1 Ramadan 1447 is %s, and Zakat is due on %s", (local, start, due) => {
    expect(hijriText(start, local)).toBe("1 Ramadan 1447 AH");
    expect(nextHijriYear(start, local)).toBe(due);
    expect(hijriText(due, local)).toBe("1 Ramadan 1448 AH");
  });

  it("gives the same Hijri date one year later for every day of 5 years", () => {
    for (let day = Date.parse("2023-01-01"); day < Date.parse("2028-01-01"); day += 86_400_000) {
      const start = new Date(day).toISOString().slice(0, 10);
      const [, d, month, year] = hijriText(start, "same").match(/^(\d+) (.+) (\d+) AH$/)!;
      const due = hijriText(nextHijriYear(start, "same"), "same");
      const sameDay = `${d} ${month} ${Number(year) + 1} AH`;
      if (due !== sameDay) expect([d, due]).toEqual(["30", `29 ${month} ${Number(year) + 1} AH`]);
    }
  });
});

it("a solar year ends on the same date next year; 29 February becomes 28 February", () => {
  expect(nextSolarYear("2025-03-01")).toBe("2026-03-01");
  expect(nextSolarYear("2024-02-29")).toBe("2025-02-28");
});

it("refuses a start date in the future or in a wrong year; blank and today are fine", () => {
  expect(hawlStartError("2026-02-19", "2026-02-18")).toMatch(/future/);
  expect(hawlStartError("12026-01-01", "2026-02-18")).toMatch(/future/);
  expect(hawlStartError("0002-01-01", "2026-02-18")).toMatch(/year/);
  for (const fine of ["", "2026-02-18"]) expect(hawlStartError(fine, "2026-02-18")).toBeNull();
});

it("a damaged saved date gives no text, never an error", () => {
  for (const bad of [undefined, null, "", "not a date", 5, {}]) expect(bothDatesText(bad, "same")).toBeNull();
});

it("today is the user's own calendar date, early and late in the day", () => {
  expect(localToday(new Date(2026, 1, 18, 0, 5))).toBe("2026-02-18");
  expect(localToday(new Date(2026, 1, 18, 23, 55))).toBe("2026-02-18");
});

it("exports show both dates as text", () => {
  expect(bothDatesText("2026-02-18", "same")).toBe("18 Feb 2026 (1 Ramadan 1447 AH)");
});
