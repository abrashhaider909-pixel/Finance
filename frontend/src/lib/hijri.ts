/**
 * Hawl dates (one year of owning Nisab), for the Zakat page and its exports.
 *
 * Dates are "YYYY-MM-DD" text and all date maths is in UTC, so the user's time zone never moves a day.
 * Hijri dates come from the browser's own Umm al-Qura calendar.
 */

/** The user's local Hijri date compared with that calendar: local moon sighting can differ by a day. */
export const LOCAL_HIJRI_DATES = {
  same: "Same as the calendar",
  behind: "One day behind",
  ahead: "One day ahead",
} as const;
export type LocalHijriDate = keyof typeof LOCAL_HIJRI_DATES;

// Our own names: the browser's contain letters the PDF font cannot print.
const HIJRI_MONTHS = [
  "Muharram", "Safar", "Rabi al-Awwal", "Rabi al-Thani", "Jumada al-Ula", "Jumada al-Akhirah",
  "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhul Qadah", "Dhul Hijjah",
];

const hijriCalendar = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
  timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric",
});
const gregorianDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", year: "numeric", month: "short", day: "numeric",
});

function addDays(date: string, days: number): string {
  const moved = new Date(date);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

function parts(format: Intl.DateTimeFormat, date: string): Record<string, string> {
  return Object.fromEntries(format.formatToParts(new Date(date)).map(({ type, value }) => [type, value]));
}

/** The calendar day that has the same Hijri date as the user's local `date`. */
function calendarDay(date: string, local: unknown): string {
  return addDays(date, local === "behind" ? -1 : local === "ahead" ? 1 : 0);
}

/** For example "18 Feb 2026". */
export function gregorianText(date: string): string {
  const { day, month, year } = parts(gregorianDate, date);
  return `${day} ${month} ${year}`;
}

/** For example "1 Ramadan 1447 AH". */
export function hijriText(date: string, local: unknown): string {
  const { day, month, year } = parts(hijriCalendar, calendarDay(date, local));
  return `${day} ${HIJRI_MONTHS[Number(month) - 1]} ${year} AH`;
}

/** Both dates of a saved date, for exports. Null when it is not a date. */
export function bothDatesText(date: unknown, local: unknown): string | null {
  if (typeof date !== "string" || Number.isNaN(Date.parse(date))) return null;
  return `${gregorianText(date)} (${hijriText(date, local)})`;
}

/** The same Hijri date one year later. Day 30 becomes day 29 when that month has no day 30. */
export function nextHijriYear(start: string, local: LocalHijriDate): string {
  const order = (date: string) => {
    const { year, month, day } = parts(hijriCalendar, calendarDay(date, local));
    return Number(year) * 10000 + Number(month) * 100 + Number(day);
  };
  const target = order(start) + 10000;
  // A Hijri year is never longer than this; step back to the last day that is not past the target.
  let due = addDays(start, 357);
  while (order(due) > target) due = addDays(due, -1);
  return due;
}

/** The same date one solar year later. 29 February becomes 28 February. */
export function nextSolarYear(start: string): string {
  const due = new Date(start);
  due.setUTCFullYear(due.getUTCFullYear() + 1);
  if (due.getUTCMonth() !== new Date(start).getUTCMonth()) due.setUTCDate(0);
  return due.toISOString().slice(0, 10);
}

/** Today where the user is. */
export function localToday(now = new Date()): string {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
}

/** What is wrong with the Hawl start date, or null. Blank is allowed. */
export function hawlStartError(start: string, today: string): string | null {
  if (!start) return null;
  if (start.length > 10 || start > today) return "The Hawl start date cannot be in the future.";
  return start < "1900" ? "Check the year of the Hawl start date." : null;
}
