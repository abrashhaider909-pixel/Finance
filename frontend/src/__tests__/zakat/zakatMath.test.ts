import { describe, expect, it } from "vitest";
import { amountError, calculateZakat, metalValue, nisabBasis, roundMoney, zakatRate, type ZakatInputs } from "../../lib/zakat";

/** The hand-checked numbers from the Zakat spec. If one fails, fix the code, not the number. */

// Saved in the format used before Phase 137, so this also proves the defaults for missing fields.
const DEFAULTS: ZakatInputs = {
  goldValue: 32892,
  silverValue: 9328,
  cashSavings: 32942,
  inventory: 32438,
  receivables: 0,
  debtsOwed: 0,
  goldPricePerGram: 100,
};

describe("Part 1: wealth and debts", () => {
  it.each([
    ["default inputs", {}, 107600, 2690],
    ["debts owed to you 10,000 are added", { receivables: 10000 }, 117600, 2940],
    ["debts you owe 20,000 are taken off", { debtsOwed: 20000 }, 87600, 2190],
    ["debts bigger than assets give 0, never a negative", { debtsOwed: 500000 }, 0, 0],
  ])("%s", (_, changes, wealth, zakat) => {
    const result = calculateZakat({ ...DEFAULTS, ...changes });
    expect(result.zakatableWealth).toBe(wealth);
    expect(result.zakatPayable).toBeCloseTo(zakat, 6);
  });

  it("is due exactly at Nisab and not just below it", () => {
    const none = { goldValue: 0, silverValue: 0, inventory: 0 };
    expect(calculateZakat({ ...DEFAULTS, ...none, cashSavings: 8500 })).toMatchObject({ eligible: true, zakatPayable: 212.5 });
    expect(calculateZakat({ ...DEFAULTS, ...none, cashSavings: 8499.99 })).toMatchObject({ eligible: false, zakatPayable: 0 });
  });

  it("refuses negative amounts; blank counts as 0", () => {
    expect(amountError("-1")).toMatch(/Negative/);
    expect(amountError("abc")).toMatch(/number/);
    for (const fine of ["", "0", "12.5"]) expect(amountError(fine)).toBeNull();
  });
});

describe("Part 2: Nisab", () => {
  it.each([
    ["gold, International", { goldPricePerGram: 100, nisabStandard: "gold", nisabUnits: "international" }, "8500.00", "85 g gold"],
    ["silver, Pakistan / tola", { silverPricePerGram: 1.2, nisabStandard: "silver", nisabUnits: "pakistan" }, "734.83", "52.5 tola = 612.36 g silver"],
    ["gold, Pakistan / tola", { goldPricePerGram: 100, nisabStandard: "gold", nisabUnits: "pakistan" }, "8748.00", "7.5 tola = 87.48 g gold"],
    ["silver, International", { silverPricePerGram: 1.2, nisabStandard: "silver", nisabUnits: "international" }, "714.00", "595 g silver"],
    ["a deal saved before Phase 137", {}, "8500.00", "85 g gold"],
  ] as const)("%s", (_, choices, nisab, note) => {
    const inputs: ZakatInputs = { ...DEFAULTS, ...choices };
    expect(calculateZakat(inputs).nisab.toFixed(2)).toBe(nisab);
    expect(nisabBasis(inputs).note).toBe(note);
  });
});

describe("Part 3: value by weight", () => {
  it.each([
    ["10 g of 22k gold at 100", metalValue(10, "gram", 100, 22), "916.67"],
    ["10 g of 24k gold at 100", metalValue(10, "gram", 100, 24), "1000.00"],
    ["1 tola of 24k gold at 100", metalValue(1, "tola", 100, 24), "1166.40"],
    ["100 g of silver at 1.2", metalValue(100, "gram", 1.2), "120.00"],
  ])("%s", (_, value, expected) => {
    expect(value.toFixed(2)).toBe(expected);
  });
});

describe("Part 6: year type", () => {
  it.each([
    ["missing (deals saved earlier)", {}, 2690, "2.5% when eligible"],
    ["lunar", { yearType: "lunar" }, 2690, "2.5% when eligible"],
    ["solar", { yearType: "solar" }, 2772.85, "2.577% when eligible"],
  ] as const)("%s", (_, choice, zakat, note) => {
    const inputs: ZakatInputs = { ...DEFAULTS, ...choice };
    expect(roundMoney(calculateZakat(inputs).zakatPayable)).toBe(zakat);
    expect(zakatRate(inputs).note).toBe(note);
  });
});

it("saved money is rounded to 2 decimals", () => {
  expect([1657.2666666666664, 66290.66666666666, 8500, 0].map(roundMoney)).toEqual([1657.27, 66290.67, 8500, 0]);
});
