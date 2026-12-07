/**
 * GROUP-3 Stage 1: the comparison maths. Known answers for 300,000 with 20% down (240,000 financed)
 * at 5% over 25 years are the values already documented for the Islamic Mortgage page (Phases 141A
 * and 143B): Equal 1,800.00 first, 803.33 last, 150,500.00 rent; Level 1,403.02 first, 1,400.64
 * last, 180,903.62 rent; Murabaha 300,000.00 profit. The conventional loan is its own function and
 * must match the Level numbers at the same rate.
 */
import { describe, expect, it } from "vitest";
import { HOME_COMPARE_TEXT as T, compareErrors, compareHomeFinance, conventionalSchedule, type CompareText } from "../../lib/homeCompare";
import { BAD_TEXT } from "../helpers/readers";

const base: CompareText = {
  propertyPrice: "300000", downPaymentPercent: "20", tenureYears: "25",
  islamicType: "Diminishing Musharakah", paymentMethod: "equal", islamicRatePercent: "5", conventionalRatePercent: "5",
};
const LOAN = { financed: 240000, firstPayment: 1403.02, highestPayment: 1403.02, lastPayment: 1400.64, totalCost: 180903.62, totalPaid: 480903.62 };

describe("the conventional loan", () => {
  it("240,000 at 5% for 25 years: 1,403.02 a month, 1,400.64 last, 180,903.62 interest, balance exactly 0", () => {
    const rows = conventionalSchedule(240000, 5, 25);
    expect(rows).toHaveLength(300);
    expect(rows[0]).toEqual({ month: 1, payment: 1403.02, interest: 1000, principal: 403.02, balance: 239596.98 });
    expect(rows.at(-1)!.payment).toBe(1400.64);
    expect(rows.at(-1)!.balance).toBe(0);
    expect(Math.round(rows.reduce((sum, row) => sum + row.interest, 0) * 100) / 100).toBe(180903.62);
    expect(Math.round(rows.reduce((sum, row) => sum + row.principal, 0) * 100)).toBe(24_000_000);
  });

  it("0%: equal payments, no interest", () => {
    const rows = conventionalSchedule(120000, 0, 1);
    expect(rows.map((row) => row.payment)).toEqual(Array(12).fill(10000));
    expect(rows.every((row) => row.interest === 0)).toBe(true);
  });

  it("nothing usable: no rows", () => {
    expect(conventionalSchedule(0, 5, 25)).toEqual([]);
    expect(conventionalSchedule(1000, 5, 0)).toEqual([]);
  });
});

describe("side by side", () => {
  it("Diminishing Musharakah, Equal: the documented numbers; difference 30,403.62", () => {
    expect(compareHomeFinance(base)).toEqual({
      islamic: { financed: 240000, firstPayment: 1800, highestPayment: 1800, lastPayment: 803.33, totalCost: 150500, totalPaid: 450500 },
      conventional: LOAN,
      differenceInTotalPaid: 30403.62,
    });
  });

  it("Level at the same rate: the same numbers on both sides (the arithmetic, not the contract)", () => {
    const result = compareHomeFinance({ ...base, paymentMethod: "level" });
    expect(result.islamic).toEqual(LOAN);
    expect(result.differenceInTotalPaid).toBe(0);
  });

  it("Ijara, Equal: the same as Diminishing Musharakah (rent on the bank's remaining share)", () => {
    expect(compareHomeFinance({ ...base, islamicType: "Ijara" }).islamic).toEqual(compareHomeFinance(base).islamic);
  });

  it("Murabaha: 1,800.00 every month, 300,000.00 profit, 600,000.00 paid; the method is ignored", () => {
    const result = compareHomeFinance({ ...base, islamicType: "Murabaha", paymentMethod: "level" });
    expect(result.islamic).toEqual({ financed: 240000, firstPayment: 1800, highestPayment: 1800, lastPayment: 1800, totalCost: 300000, totalPaid: 600000 });
    expect(result.differenceInTotalPaid).toBe(-119096.38);
  });

  it("different rates on each side", () => {
    const result = compareHomeFinance({ ...base, paymentMethod: "level", conventionalRatePercent: "6" });
    expect(result.islamic).toEqual(LOAN);
    expect(result.conventional.firstPayment).toBeGreaterThan(LOAN.firstPayment);
  });
});

describe("input rules", () => {
  it("one message per broken rule, in form order", () => {
    expect(compareErrors(base)).toEqual([]);
    expect(compareErrors({ ...base, propertyPrice: "", downPaymentPercent: "100", tenureYears: "2.5", islamicRatePercent: "-1", conventionalRatePercent: "101" }))
      .toEqual([T.errors.price, T.errors.down, T.errors.years, T.errors.islamicRate, T.errors.conventionalRate]);
    expect(compareErrors({ ...base, tenureYears: "41" })).toEqual([T.errors.years]);
    expect(compareErrors({ ...base, downPaymentPercent: "0", islamicRatePercent: "0" })).toEqual([]);
  });
});

describe("wording", () => {
  it("plain, neutral: no standard named, no ranking words, no NaN or undefined", () => {
    const all = [T.title, T.card, T.mainNote, T.sameRateNote, T.murabahaNote, T.ratesNote, T.advice, T.difference("1.00"), ...Object.values(T.rows), ...Object.values(T.fields)].join(" ");
    expect(all).not.toMatch(BAD_TEXT);
    expect(all).not.toMatch(/AAOIFI|IFSB|IFRS|\bstandard\b/i);
    expect(all).not.toMatch(/\b(best|cheaper|cheapest|lower|lowest|better|recommended)\b/i);
    expect(T.advice).toBe("For education only. Not Shariah, financial or legal advice. Have any contract reviewed by a qualified Shariah scholar and check all terms with the provider.");
  });
});
