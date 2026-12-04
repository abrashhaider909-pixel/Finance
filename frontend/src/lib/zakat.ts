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

export type ZakatInputs = {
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
};

export type ZakatResults = {
  nisab: number;
  zakatableWealth: number;
  zakatPayable: number;
  eligible: boolean;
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
  const totalAssets =
    inputs.goldValue + inputs.silverValue + inputs.cashSavings + inputs.inventory + inputs.receivables;
  // Debts bigger than assets leave no zakatable wealth, never a negative amount.
  const zakatableWealth = Math.max(0, totalAssets - inputs.debtsOwed);
  const eligible = zakatableWealth >= nisab;
  return { nisab, zakatableWealth, zakatPayable: eligible ? zakatableWealth * zakatRate(inputs).rate : 0, eligible };
}

/** What is wrong with a typed amount, or null. A blank field counts as 0. */
export function amountError(typed: string): string | null {
  const value = Number(typed);
  if (!Number.isFinite(value)) return "Enter a number.";
  return value < 0 ? "Enter 0 or more. Negative amounts are not allowed." : null;
}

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
  return {
    inputs: {
      ...inputs,
      goldValue: roundMoney(inputs.goldValue),
      silverValue: roundMoney(inputs.silverValue),
      cashSavings: roundMoney(inputs.cashSavings),
      inventory: roundMoney(inputs.inventory),
      receivables: roundMoney(inputs.receivables),
      debtsOwed: roundMoney(inputs.debtsOwed),
    },
    results: {
      ...results,
      nisab: roundMoney(results.nisab),
      zakatableWealth: roundMoney(results.zakatableWealth),
      zakatPayable: roundMoney(results.zakatPayable),
    },
  };
}
