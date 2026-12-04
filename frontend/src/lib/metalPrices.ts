/**
 * Live gold and silver prices for the Zakat page, asked for by the visitor's own browser. No key is needed.
 *
 * gold-api.com gives the metal prices and Frankfurter the exchange rates. If gold-api.com fails, both metals
 * come from Frankfurter. If nothing works, the last prices saved in this browser are used for up to 7 days.
 */
import { gregorianText, localToday } from "./hijri";
import { CURRENCY_SYMBOLS, type Currency } from "./zakat";

export type MetalQuote = {
  /** US dollars per troy ounce. Both metals always come from the same source. */
  gold: number;
  silver: number;
  /** Units of each currency for 1 US dollar. */
  rates: Partial<Record<Currency, number>>;
  source: "gold-api.com" | "Frankfurter";
  /** The day of the prices, "YYYY-MM-DD". */
  date: string;
  fetchedAt: number;
  /** True when the sources failed and these are the last saved prices. */
  lastSaved?: boolean;
};

const OUNCE_GRAMS = 31.1035;
const TIMEOUT_MS = 8_000;
/** gold-api.com asks for no more than one request per second. */
const GOLD_API_GAP_MS = 1_100;
const FRESH_MS = 4 * 60 * 60 * 1000;
const MAX_NEW_DAYS = 3;
const MAX_SAVED_DAYS = 7;
const STORAGE_KEY = "noorfinance-metal-prices";
const CURRENCIES = Object.keys(CURRENCY_SYMBOLS) as Currency[];
const RATES_URL = `https://api.frankfurter.dev/v2/rates?base=USD&quotes=${CURRENCIES.filter((code) => code !== "USD").join()},XAU,XAG`;

const isPositive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/** Counted in calendar days, so Friday's rates still work on Monday. */
function isRecent(date: string, maxDays: number): boolean {
  return (Date.parse(localToday()) - Date.parse(date)) / 86_400_000 <= maxDays;
}

async function getJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type Priced = { value: number; date: string };
let lastGoldApiRequest = 0;

async function fromGoldApi(metal: "XAU" | "XAG"): Promise<Priced | null> {
  const wait = Math.min(GOLD_API_GAP_MS, lastGoldApiRequest + GOLD_API_GAP_MS - Date.now());
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastGoldApiRequest = Date.now();
  const reply = (await getJson(`https://api.gold-api.com/price/${metal}`)) as Record<string, unknown> | null;
  const updated = new Date(String(reply?.updatedAt));
  if (!isPositive(reply?.price) || reply.currency !== "USD" || Number.isNaN(updated.getTime())) return null;
  const date = localToday(updated);
  return isRecent(date, MAX_NEW_DAYS) ? { value: reply.price, date } : null;
}

async function fromFrankfurter(): Promise<Record<string, Priced>> {
  const reply = await getJson(RATES_URL);
  const rates: Record<string, Priced> = {};
  for (const row of Array.isArray(reply) ? reply : []) {
    if (isPositive(row?.rate) && isRecent(String(row.date), MAX_NEW_DAYS)) rates[row.quote] = { value: row.rate, date: row.date };
  }
  return rates;
}

async function fetchQuote(): Promise<MetalQuote | null> {
  const ratesReply = fromFrankfurter();
  let gold = await fromGoldApi("XAU");
  let silver = gold && (await fromGoldApi("XAG"));
  const rates = await ratesReply;
  const source = gold && silver ? "gold-api.com" : "Frankfurter";
  if (source === "Frankfurter") {
    // Frankfurter gives ounces for 1 US dollar.
    gold = rates.XAU && { ...rates.XAU, value: 1 / rates.XAU.value };
    silver = rates.XAG && { ...rates.XAG, value: 1 / rates.XAG.value };
  }
  if (!gold || !silver) return null;
  const quote: MetalQuote = {
    gold: gold.value,
    silver: silver.value,
    rates: { USD: 1 },
    source,
    date: gold.date < silver.date ? gold.date : silver.date,
    fetchedAt: Date.now(),
  };
  for (const code of CURRENCIES) if (rates[code]) quote.rates[code] = rates[code].value;
  if (CURRENCIES.every((code) => quote.rates[code])) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(quote));
    } catch {
      // Browser storage is off: the prices still work, they are only not kept.
    }
  }
  return quote;
}

function savedQuote(): MetalQuote | null {
  try {
    const quote = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as MetalQuote | null;
    return quote && isPositive(quote.gold) && isPositive(quote.silver) && quote.rates && isRecent(quote.date, MAX_SAVED_DAYS)
      ? quote
      : null;
  } catch {
    return null;
  }
}

/** Prices per gram, rounded as the exports show them. Null when there is no rate for the currency. */
export function pricesPerGram(quote: MetalQuote, currency: Currency): { gold: number; silver: number } | null {
  const rate = quote.rates[currency];
  if (!isPositive(rate)) return null;
  const perGram = (price: number, decimals: number) => Number(((price * rate) / OUNCE_GRAMS).toFixed(decimals));
  return { gold: perGram(quote.gold, 2), silver: perGram(quote.silver, 4) };
}

/** Where the prices came from and their day, as text. */
export function quoteSource(quote: MetalQuote, currency: Currency): { source: string; date: string } {
  const converted = quote.source !== "Frankfurter" && currency !== "USD";
  return { source: converted ? `${quote.source} and Frankfurter` : quote.source, date: gregorianText(quote.date) };
}

let running: Promise<MetalQuote | null> | null = null;

/** Prices that can be shown in this currency, or null. Never throws. */
export async function loadMetalQuote(currency: Currency): Promise<MetalQuote | null> {
  const saved = savedQuote();
  const usableSaved = saved && pricesPerGram(saved, currency) ? saved : null;
  const age = usableSaved ? Date.now() - usableSaved.fetchedAt : NaN;
  if (age >= 0 && age < FRESH_MS) return usableSaved;
  running ??= fetchQuote().finally(() => {
    running = null;
  });
  const latest = await running;
  if (latest && pricesPerGram(latest, currency)) return latest;
  return usableSaved && { ...usableSaved, lastSaved: true };
}
