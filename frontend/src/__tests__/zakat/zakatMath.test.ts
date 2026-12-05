import { describe, expect, it } from "vitest";
import { amountError, assetBreakdown, calculateZakat, jewelleryError, metalValue, nisabBasis, roundMoney, zakatRate, type ZakatInputs } from "../../lib/zakat";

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

describe("Part 7: more assets", () => {
  const all = { shares: 10000, foreignCurrency: 5000, crypto: 3000, rentalIncome: 2000 };
  it.each([
    ["shares 10,000", { shares: 10000 }, 117600, 2940],
    ["all four", all, 127600, 3190],
    ["all four, solar", { ...all, yearType: "solar" }, 127600, 3288.25],
  ] as const)("%s", (_, changes, wealth, zakat) => {
    const result = calculateZakat({ ...DEFAULTS, ...changes });
    expect(result.zakatableWealth).toBe(wealth);
    expect(roundMoney(result.zakatPayable)).toBe(zakat);
  });
});

describe("Part 8: jewellery", () => {
  it.each([
    ["12,000 worn", { jewellery: 12000 }, 95600, 2390],
    ["12,000 worn, solar", { jewellery: 12000, yearType: "solar" }, 95600, 2463.61],
    ["all the gold and silver", { jewellery: 42220 }, 65380, 1634.5],
    ["wealth falls below Nisab", { jewellery: 2000, goldValue: 10000, silverValue: 0, cashSavings: 0, inventory: 0 }, 8000, 0],
  ] as const)("%s", (_, changes, wealth, zakat) => {
    const result = calculateZakat({ ...DEFAULTS, school: "shafii", ...changes });
    expect(result.nisab).toBe(8500);
    expect(result.zakatableWealth).toBe(wealth);
    expect(roundMoney(result.zakatPayable)).toBe(zakat);
  });

  it("cannot be more than the gold and silver, compared with their rounded values", () => {
    expect(jewelleryError(42220, 32892, 9328)).toBeNull();
    expect(jewelleryError(42220.01, 32892, 9328)).toMatch(/cannot be more/);
    const weighed = metalValue(10, "gram", 100, 22); // 916.6666...
    expect(jewelleryError(916.67, weighed, 0)).toBeNull();
    expect(jewelleryError(916.68, weighed, 0)).toMatch(/cannot be more/);
    // Leaving all of it out takes nothing from the other assets: still exactly at Nisab.
    const result = calculateZakat({
      ...DEFAULTS, goldValue: weighed, silverValue: 0, inventory: 0, cashSavings: 8500, jewellery: 916.67,
    });
    expect(result).toMatchObject({ zakatableWealth: 8500, eligible: true });
  });
});

describe("Part 9: bank deduction", () => {
  it.each([
    ["500 taken", { bankDeduction: 500 }, 2190],
    ["500 taken, solar", { bankDeduction: 500, yearType: "solar" }, 2272.85],
    ["all of it taken", { bankDeduction: 2690 }, 0],
    ["more than all of it taken", { bankDeduction: 5000 }, 0],
    ["below Nisab", { bankDeduction: 500, debtsOwed: 107000 }, 0],
    ["nothing taken", {}, undefined],
  ] as const)("%s", (_, changes, remaining) => {
    expect(calculateZakat({ ...DEFAULTS, ...changes }).remainingZakatToPay).toBe(remaining);
  });
});

describe("Business mode", () => {
  const business = { zakatMode: "business", businessReceivables: 15000 } as const;
  it.each([
    ["receivables 15,000", business, 122600, 3065],
    ["receivables 15,000, solar", { ...business, yearType: "solar" }, 122600, 3159.4],
    ["receivables 15,000, debts due 20,000", { ...business, debtsOwed: 20000 }, 102600, 2565],
  ] as const)("%s", (_, changes, wealth, zakat) => {
    const result = calculateZakat({ ...DEFAULTS, ...changes });
    expect(result.nisab).toBe(8500);
    expect(result.zakatableWealth).toBe(wealth);
    expect(roundMoney(result.zakatPayable)).toBe(zakat);
  });
});

describe("Phase 140: share of each asset", () => {
  const LABELS = {
    goldValue: "Gold", silverValue: "Silver", cashSavings: "Cash", inventory: "Inventory", receivables: "Owed",
    businessReceivables: "Business", shares: "Shares", foreignCurrency: "Foreign", crypto: "Crypto", rentalIncome: "Rent",
  };
  const shares = (inputs: ZakatInputs) => assetBreakdown(inputs, LABELS).map(({ asset, percent }) => [asset, percent]);

  it("default inputs: 30.6, 8.7, 30.6 and 30.1 percent, with the amounts", () => {
    expect(shares(DEFAULTS)).toEqual([["Gold", 30.6], ["Silver", 8.7], ["Cash", 30.6], ["Inventory", 30.1]]);
    expect(assetBreakdown(DEFAULTS, LABELS)[0]).toEqual({ asset: "Gold", amount: 32892, percent: 30.6 });
  });

  it("shares 10,000 are 8.5 percent of 117,600", () => {
    expect(shares({ ...DEFAULTS, shares: 10000 })).toContainEqual(["Shares", 8.5]);
  });

  it("business receivables 15,000 are 12.2 percent of 122,600", () => {
    expect(shares({ ...DEFAULTS, businessReceivables: 15000 })).toContainEqual(["Business", 12.2]);
  });

  it("only assets above 0; jewellery and debts do not change the shares; all 0 gives none", () => {
    expect(shares({ ...DEFAULTS, silverValue: 0, debtsOwed: 20000, jewellery: 1000 }).map(([asset]) => asset))
      .toEqual(["Gold", "Cash", "Inventory"]);
    expect(shares({ ...DEFAULTS, goldValue: 0, silverValue: 0, cashSavings: 0, inventory: 0 })).toEqual([]);
  });
});

it("saved money is rounded to 2 decimals", () => {
  expect([1657.2666666666664, 66290.66666666666, 8500, 0].map(roundMoney)).toEqual([1657.27, 66290.67, 8500, 0]);
});
