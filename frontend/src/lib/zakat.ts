/**
 * Zakat maths: pure functions, no UI code. Used by the Zakat page, its exports and the Vault.
 *
 * `ZakatInputs` is also what a saved deal holds. Optional fields were added in Phase 137:
 * deals saved before it do not have them, and mean gold, 85 g.
 */

import type { LocalHijriDate } from "./hijri";

export type Metal = "gold" | "silver";
/** International: grams. Pakistan: tola. Sets the Nisab weight only. */
export type NisabUnits = "international" | "pakistan";

export type WeightUnit = "gram" | "tola";

/** Shown beside amounts. Choosing a currency never converts them. */
export const CURRENCY_SYMBOLS = { PKR: "Rs", USD: "$", SAR: "SAR", AED: "AED", GBP: "£" } as const;
export type Currency = keyof typeof CURRENCY_SYMBOLS;

/** Zakat is 2.5% of a lunar year; a solar year is longer, so its rate is higher. */
const ZAKAT_RATES = {
  lunar: { rate: 0.025, percent: 2.5 },
  solar: { rate: 0.02577, percent: 2.577 },
} as const;
export type YearType = keyof typeof ZAKAT_RATES;

/** Hanafi counts all jewellery. The others leave out jewellery that is worn regularly. */
export const SCHOOLS = { hanafi: "Hanafi", shafii: "Shafi'i", maliki: "Maliki", hanbali: "Hanbali" } as const;
export type School = keyof typeof SCHOOLS;

/** Assets added from Phase 138B on. Each is only saved when it is more than 0; businessReceivables only in business mode. */
export const OTHER_ASSETS = ["businessReceivables", "shares", "foreignCurrency", "crypto", "rentalIncome"] as const;

/** One asset's part of all the assets entered, as saved with a deal (Phase 140). */
export type AssetShare = { asset: string; amount: number; percent: number };

export type ZakatInputs = Partial<Record<(typeof OTHER_ASSETS)[number], number>> & {
  goldValue: number;
  silverValue: number;
  cashSavings: number;
  inventory: number;
  receivables: number;
  debtsOwed: number;
  /** A price is left out when it was not entered. */
  goldPricePerGram?: number;
  silverPricePerGram?: number;
  nisabStandard?: Metal;
  nisabUnits?: NisabUnits;
  /** Only when entered by weight; goldValue / silverValue then hold the value worked out from it. */
  goldWeight?: number;
  goldKarat?: number;
  silverWeight?: number;
  weightUnit?: WeightUnit;
  currency?: Currency;
  /** Added in Phase 138. Only saved with a Hawl start date or a solar year; missing means lunar. */
  yearType?: YearType;
  /** "YYYY-MM-DD". The three Hawl fields are only saved when a start date was entered. */
  hawlStartDate?: string;
  hawlDueDate?: string;
  localHijriDate?: LocalHijriDate;
  /** Added in Phase 138B. Missing means Hanafi. */
  school?: School;
  /** Jewellery left out of the wealth. Never set for Hanafi. */
  jewellery?: number;
  /** Zakat the bank already took this year. Only saved when it is more than 0. */
  bankDeduction?: number;
  /** Added in Phase 139A. Missing means personal. */
  zakatMode?: "business";
  /** Added in Phase 139B, as ready-made text. Only saved when live prices were used. */
  metalRateSource?: string;
  metalRateDate?: string;
  /** Added in Phase 140, by roundedDeal. Only when some asset is above 0. */
  assetBreakdown?: AssetShare[];
};

export type ZakatResults = {
  nisab: number;
  zakatableWealth: number;
  zakatPayable: number;
  eligible: boolean;
  /**
   * Only with a bank deduction. Vault cards and the Dashboard show the first four results, and the database
   * puts short names first, so this name is long to keep "zakatPayable" among them.
   */
  remainingZakatToPay?: number;
};

export const TOLA_GRAMS = 11.664;
const NISAB_GRAMS: Record<Metal, number> = { gold: 85, silver: 595 };
const NISAB_TOLA: Record<Metal, number> = { gold: 7.5, silver: 52.5 };

/** Value of gold (by karat) or silver by weight. Silver and pure gold are 24 of 24 parts. */
export function metalValue(weight: number, unit: WeightUnit, pricePerGram: number, karat = 24): number {
  const grams = unit === "tola" ? weight * TOLA_GRAMS : weight;
  return (grams * karat * pricePerGram) / 24;
}

/** True for deals saved from Phase 137 on, which always say which Nisab they used. */
export function hasNisabChoice(saved: Record<string, unknown>): boolean {
  return saved.nisabStandard === "gold" || saved.nisabStandard === "silver";
}

/** The Nisab of these inputs, with the defaults (gold, International) for anything missing. */
export function nisabBasis(saved: Record<string, unknown>): { metal: Metal; units: NisabUnits; grams: number; note: string } {
  const metal: Metal = saved.nisabStandard === "silver" ? "silver" : "gold";
  if (saved.nisabUnits === "pakistan") {
    const grams = NISAB_TOLA[metal] * TOLA_GRAMS;
    return { metal, units: "pakistan", grams, note: `${NISAB_TOLA[metal]} tola = ${grams.toFixed(2)} g ${metal}` };
  }
  const grams = NISAB_GRAMS[metal];
  return { metal, units: "international", grams, note: `${grams} g ${metal}` };
}

/** The rate of these inputs (lunar when missing), with the note shown beside "Zakat payable". */
export function zakatRate(saved: Record<string, unknown>): { rate: number; percent: number; note: string } {
  const basis = ZAKAT_RATES[saved.yearType === "solar" ? "solar" : "lunar"];
  return { ...basis, note: `${basis.percent}% when eligible` };
}

export function calculateZakat(inputs: ZakatInputs): ZakatResults {
  const { metal, grams } = nisabBasis(inputs);
  const nisab = grams * ((metal === "silver" ? inputs.silverPricePerGram : inputs.goldPricePerGram) ?? 0);
  const otherAssets = OTHER_ASSETS.reduce((sum, asset) => sum + (inputs[asset] ?? 0), 0);
  // Jewellery can be a rounded value, so it must not take more than the gold and silver.
  const metals = Math.max(0, inputs.goldValue + inputs.silverValue - (inputs.jewellery ?? 0));
  const totalAssets =
    metals + inputs.cashSavings + inputs.inventory + inputs.receivables + otherAssets;
  // Debts bigger than assets leave no zakatable wealth, never a negative amount.
  const zakatableWealth = Math.max(0, totalAssets - inputs.debtsOwed);
  const eligible = zakatableWealth >= nisab;
  const zakatPayable = eligible ? zakatableWealth * zakatRate(inputs).rate : 0;
  const results = { nisab, zakatableWealth, zakatPayable, eligible };
  if (inputs.bankDeduction === undefined) return results;
  return { ...results, remainingZakatToPay: roundMoney(Math.max(0, roundMoney(zakatPayable) - inputs.bankDeduction)) };
}

/** What is wrong with a typed amount, or null. A blank field counts as 0. */
export function amountError(typed: string): string | null {
  const value = Number(typed);
  if (!Number.isFinite(value)) return "Enter a number.";
  return value < 0 ? "Enter 0 or more. Negative amounts are not allowed." : null;
}

/** Jewellery is part of the gold and silver. Compares with their rounded values, which are what the page shows. */
export function jewelleryError(jewellery: number, goldValue: number, silverValue: number): string | null {
  return jewellery > roundMoney(roundMoney(goldValue) + roundMoney(silverValue))
    ? "Jewellery cannot be more than the gold and silver entered above."
    : null;
}

const BREAKDOWN_ASSETS = [
  "goldValue", "silverValue", "cashSavings", "inventory", "receivables", ...OTHER_ASSETS,
] as const;

/**
 * Each asset above 0 with its share of all the assets entered, before jewellery and debts are taken off.
 * `labels` gives the name to show for each asset.
 */
export function assetBreakdown(
  inputs: ZakatInputs, labels: Record<(typeof BREAKDOWN_ASSETS)[number], string>,
): AssetShare[] {
  const assets = BREAKDOWN_ASSETS.flatMap((key) => {
    const amount = inputs[key] ?? 0;
    return amount > 0 ? [{ asset: labels[key], amount }] : [];
  });
  const total = assets.reduce((sum, { amount }) => sum + amount, 0);
  return assets.map((share) => ({ ...share, percent: Math.round((share.amount / total) * 1000) / 10 }));
}

const MONEY_INPUTS = [
  "goldValue", "silverValue", "cashSavings", "inventory", "receivables", "debtsOwed", "jewellery", "bankDeduction", ...OTHER_ASSETS,
] as const;

const twoDecimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, useGrouping: false });

/** Rounds exactly as the page displays amounts. */
export function roundMoney(value: number): number {
  return Number(twoDecimals.format(value));
}

/**
 * What is saved and exported: money to 2 decimals. Prices per gram stay as typed.
 * Only for new results; deals already saved are never changed.
 */
export function roundedDeal(inputs: ZakatInputs, results: ZakatResults): { inputs: ZakatInputs; results: ZakatResults } {
  const rounded = { ...inputs };
  for (const key of MONEY_INPUTS) {
    const value = rounded[key];
    if (value !== undefined) rounded[key] = roundMoney(value);
  }
  return {
    inputs: rounded,
    results: {
      ...results,
      nisab: roundMoney(results.nisab),
      zakatableWealth: roundMoney(results.zakatableWealth),
      zakatPayable: roundMoney(results.zakatPayable),
    },
  };
}
