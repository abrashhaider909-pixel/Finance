/**
 * FD-1B: Fitrana (per person, by food) and a simple Sadaqah planner. Pure functions plus the
 * Sadaqah browser storage. Nothing is fetched; no price is ever filled in by the app.
 *
 * Sadaqah gifts are kept in THIS BROWSER ONLY (localStorage key "noorfinance-sadaqah-v1"); every
 * storage call is wrapped. Only a month summary (never the gifts or their notes) can be saved to
 * the Vault, as deal type "Sadaqah Plan".
 */

import { CURRENCY_SYMBOLS, type Currency } from "./zakat";

// ---------------------------------------------------------------------------
// Fitrana
// ---------------------------------------------------------------------------

export const FOODS = ["wheat", "barley", "dates", "raisins"] as const;
export type Food = (typeof FOODS)[number];

/**
 * kg per person. SCHOLAR REVIEW: rounded-up common figures in Pakistan (wheat or wheat flour 2 kg;
 * barley, dates and raisins 4 kg), not a ruling. Editable on the page; a scholar must confirm them.
 */
export const DEFAULT_KG: Record<Food, string> = { wheat: "2", barley: "4", dates: "4", raisins: "4" };

/** PKR first, then the rest of the Zakat list. */
export const GIVING_CURRENCIES: Currency[] = ["PKR", ...(Object.keys(CURRENCY_SYMBOLS) as Currency[]).filter((code) => code !== "PKR")];

export const PEOPLE_MAX = 50;
export const KG_MAX = 100;
export const PRICE_MAX = 1e9;

export type FitranaText = { people: string; kg: Record<Food, string>; price: Record<Food, string> };

/** Whole cents. */
export function cents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export const GIVING_TEXT = {
  title: "Fitrana and Sadaqah",
  description: "Work out Fitrana for your household and keep track of your Sadaqah.",
  tabs: { fitrana: "Fitrana", sadaqah: "Sadaqah planner" },
  tabsLabel: "Fitrana or Sadaqah",
  fitrana: {
    intro: "Fitrana (Sadaqat al-Fitr) is paid for each person in the household before the Eid prayer. Type today's price per kg for each food.",
    kgNote: "The kg amounts are rounded-up common figures in Pakistan, not a ruling. Check them with a scholar or your local mosque.",
    foods: { wheat: "Wheat or wheat flour", barley: "Barley", dates: "Dates", raisins: "Raisins" } as Record<Food, string>,
    fields: {
      people: "Number of people",
      currency: "Currency",
      kg: (food: string) => `${food}: kg per person`,
      price: (food: string) => `${food}: price per kg`,
      payBy: "Pay by",
    },
    perPerson: "Per person",
    total: (people: number) => `Total for ${people} ${people === 1 ? "person" : "people"}`,
    noPrice: "Type a price to see this food.",
    payByTotal: "Your Fitrana",
    choosePrice: "Type a price for the food you will pay by.",
    save: "Save Calculation",
    errors: {
      people: `Enter a number of people from 1 to ${PEOPLE_MAX}.`,
      kg: `Enter kg per person above 0 and up to ${KG_MAX}.`,
      price: "Enter a price of 0 or more.",
    },
  },
  sadaqah: {
    intro: "Sadaqah has no fixed amount. This planner only helps you keep track of what you give.",
    storage: "Your gifts are saved in this browser only. Anyone who uses this browser can see them.",
    fields: {
      currency: "Currency",
      target: "Monthly target (optional)",
      month: "Month",
      date: "Date",
      amount: "Amount",
      note: "Note (optional, do not write anyone's name)",
    },
    add: "Add gift",
    remove: "Delete",
    given: "Given this month",
    left: "Left to reach your target",
    count: "Gifts this month",
    percent: "Share of your target",
    none: "No gifts recorded for this month.",
    errors: {
      date: "Enter a real date.",
      amount: "Enter an amount above 0.",
      note: "Keep the note to 80 characters.",
      target: "Enter a monthly target of 0 or more, or leave it blank.",
      blocked: "This browser is blocking storage, so gifts cannot be saved here.",
      full: "You can keep up to 500 gifts. Delete old ones to add more.",
    },
  },
  advice: "For education only. This is not a religious ruling and not financial advice.",
} as const;

export type FitranaResult = {
  perPerson: Record<Food, number | null>;
  total: Record<Food, number | null>;
};

/** One message per broken rule; [] when fine. A blank price is allowed (that food is skipped). */
export function fitranaErrors(text: FitranaText): string[] {
  const errors: string[] = [];
  const people = Number(text.people);
  if (!text.people.trim() || !Number.isInteger(people) || people < 1 || people > PEOPLE_MAX) errors.push(GIVING_TEXT.fitrana.errors.people);
  if (!FOODS.every((food) => {
    const kg = Number(text.kg[food]);
    return text.kg[food].trim() !== "" && Number.isFinite(kg) && kg > 0 && kg <= KG_MAX;
  })) errors.push(GIVING_TEXT.fitrana.errors.kg);
  if (!FOODS.every((food) => {
    if (!text.price[food].trim()) return true;
    const price = Number(text.price[food]);
    return Number.isFinite(price) && price >= 0 && price <= PRICE_MAX;
  })) errors.push(GIVING_TEXT.fitrana.errors.price);
  return errors;
}

/** Per person (kg x price) and for the household (per person x people), in whole cents. null: no price. */
export function fitranaResult(text: FitranaText): FitranaResult {
  const people = Number(text.people);
  const perPerson = {} as Record<Food, number | null>;
  const total = {} as Record<Food, number | null>;
  for (const food of FOODS) {
    if (!text.price[food].trim()) {
      perPerson[food] = null;
      total[food] = null;
      continue;
    }
    const each = cents(Number(text.kg[food]) * Number(text.price[food]));
    perPerson[food] = each;
    total[food] = cents(each * people);
  }
  return { perPerson, total };
}

// ---------------------------------------------------------------------------
// Sadaqah planner
// ---------------------------------------------------------------------------

export const SADAQAH_KEY = "noorfinance-sadaqah-v1";
export const GIFTS_MAX = 500;
export const NOTE_MAX = 80;
export const AMOUNT_MAX = 1e9;

export type SadaqahGift = { id: string; date: string; amount: number; note: string };
export type SadaqahState = { version: 1; currency: Currency; monthlyTarget: number | null; gifts: SadaqahGift[] };
export type StorageOutcome = "ok" | "blocked";

export const EMPTY_SADAQAH: SadaqahState = { version: 1, currency: "PKR", monthlyTarget: null, gifts: [] };

function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function validAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= AMOUNT_MAX;
}

/** The stored planner, or an empty one when missing, damaged or blocked. Broken gifts are dropped. */
export function readSadaqah(): SadaqahState {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SADAQAH_KEY);
  } catch {
    return { ...EMPTY_SADAQAH, gifts: [] };
  }
  if (raw === null) return { ...EMPTY_SADAQAH, gifts: [] };
  try {
    const value = JSON.parse(raw) as Partial<SadaqahState>;
    if (!value || value.version !== 1) return { ...EMPTY_SADAQAH, gifts: [] };
    const currency = typeof value.currency === "string" && value.currency in CURRENCY_SYMBOLS ? (value.currency as Currency) : "PKR";
    const target = typeof value.monthlyTarget === "number" && Number.isFinite(value.monthlyTarget) && value.monthlyTarget >= 0 ? value.monthlyTarget : null;
    const gifts = (Array.isArray(value.gifts) ? value.gifts : [])
      .filter((gift): gift is SadaqahGift =>
        typeof gift === "object" && gift !== null && typeof gift.id === "string" && isRealDate(gift.date) && validAmount(gift.amount) &&
        typeof gift.note === "string" && gift.note.length <= NOTE_MAX)
      .slice(0, GIFTS_MAX);
    return { version: 1, currency, monthlyTarget: target, gifts };
  } catch {
    return { ...EMPTY_SADAQAH, gifts: [] };
  }
}

export function writeSadaqah(state: SadaqahState): StorageOutcome {
  try {
    window.localStorage.setItem(SADAQAH_KEY, JSON.stringify(state));
    return "ok";
  } catch {
    return "blocked";
  }
}

/** Messages for a new gift; [] when fine. */
export function giftErrors(gift: { date: string; amount: string; note: string }, giftCount: number): string[] {
  const errors: string[] = [];
  const E = GIVING_TEXT.sadaqah.errors;
  if (!isRealDate(gift.date)) errors.push(E.date);
  if (!gift.amount.trim() || !validAmount(Number(gift.amount))) errors.push(E.amount);
  if (gift.note.length > NOTE_MAX) errors.push(E.note);
  if (giftCount >= GIFTS_MAX) errors.push(E.full);
  return errors;
}

export type MonthSummary = { month: string; given: number; giftCount: number; target: number | null; remaining: number | null; percentOfTarget: number | null };

/** The tally for one month ("YYYY-MM"). */
export function monthSummary(state: SadaqahState, month: string): MonthSummary {
  const gifts = state.gifts.filter((gift) => gift.date.startsWith(`${month}-`));
  const given = cents(gifts.reduce((sum, gift) => sum + gift.amount, 0));
  const target = state.monthlyTarget;
  return {
    month,
    given,
    giftCount: gifts.length,
    target,
    remaining: target === null ? null : cents(Math.max(0, target - given)),
    percentOfTarget: target === null || target === 0 ? null : Math.round((given / target) * 10000) / 100,
  };
}

/** The gifts of one month, newest first. */
export function monthGifts(state: SadaqahState, month: string): SadaqahGift[] {
  return state.gifts.filter((gift) => gift.date.startsWith(`${month}-`)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
