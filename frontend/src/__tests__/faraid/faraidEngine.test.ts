/**
 * FD-1A: the Faraid engine (Hanafi). Every expected fraction and amount below was produced by a
 * second, independent implementation written outside this repository (Python, exact fractions)
 * and checked by hand against the classic textbook cases (awl to 8, 13 and 27; radd with and
 * without a spouse; a spouse with both parents).
 */
import { describe, expect, it } from "vitest";
import {
  FARAID_TEXT as T,
  RELATIVE_QUESTIONS,
  faraid,
  shownQuestions,
  type FaraidHeirs,
  type FaraidInput,
  type QuestionId,
} from "../../lib/faraid";

type Heirs8 = [husband: number, wives: number, sons: number, daughters: number, father: number, mother: number, brothers: number, sisters: number];

const heirsOf = ([husband, wives, sons, daughters, father, mother, fullBrothers, fullSisters]: Heirs8): FaraidHeirs =>
  ({ husband, wives, sons, daughters, father, mother, fullBrothers, fullSisters });

const ALL_NO: Record<QuestionId, boolean> = { sonsChildren: false, grandparents: false, remoteRelatives: false, specialCase: false };

function input(heirs: Heirs8, money: Partial<FaraidInput> = {}): FaraidInput {
  return {
    deceased: heirs[0] ? "woman" : "man",
    estate: 1_000_000,
    funeralCosts: 0,
    debts: 0,
    bequest: 0,
    bequestNotToHeir: false,
    heirs: heirsOf(heirs),
    answers: ALL_NO,
    ...money,
  };
}

function ok(value: ReturnType<typeof faraid>) {
  if (value.status !== "ok") throw new Error(`expected ok, got ${value.status}`);
  return value;
}

/** heir -> [count, share each, share of the group, amount each] */
type Expected = Record<string, [number, string, string, number]>;

function check(heirs: Heirs8, net: number, expected: Expected, flags: { awl?: boolean; radd?: boolean } = {}) {
  const result = ok(faraid(input(heirs, { estate: net })));
  expect(result.netEstate).toBe(net);
  expect(result.shared).toBe(net);
  expect(result.awl).toBe(flags.awl ?? false);
  expect(result.radd).toBe(flags.radd ?? false);
  const got = Object.fromEntries(result.shares.map((row) => [row.heir, [row.count, row.fractionEach, row.fractionGroup, row.amountEachMin]]));
  expect(got).toEqual(expected);
  for (const row of result.shares) expect(row.amountEachMax).toBe(row.amountEachMin);
  expect(result.shares.reduce((sum, row) => sum + row.amountGroup, 0)).toBeCloseTo(net, 6);
  return result;
}

describe("known answers (checked with the outside implementation)", () => {
  it("wife, 2 sons, 1 daughter: 1/8, then 2:1", () => {
    const result = ok(faraid(input([0, 1, 2, 1, 0, 0, 0, 0], { estate: 1_250_000, funeralCosts: 10_000, debts: 40_000 })));
    expect(result.netEstate).toBe(1_200_000);
    expect(Object.fromEntries(result.shares.map((row) => [row.heir, [row.fractionEach, row.amountEachMin, row.amountGroup]]))).toEqual({
      wife: ["1/8", 150_000, 150_000], son: ["7/20", 420_000, 840_000], daughter: ["7/40", 210_000, 210_000],
    });
    expect(result.shares.map((row) => row.percentEach)).toEqual([12.5, 35, 17.5]);
  });

  it("awl to 8: husband, mother, 2 full sisters", () => {
    check([1, 0, 0, 0, 0, 1, 0, 2], 800_000, { husband: [1, "3/8", "3/8", 300_000], mother: [1, "1/8", "1/8", 100_000], fullSister: [2, "1/4", "1/2", 200_000] }, { awl: true });
  });

  it("awl to 27: wife, 2 daughters, father, mother", () => {
    check([0, 1, 0, 2, 1, 1, 0, 0], 2_700_000, {
      wife: [1, "1/9", "1/9", 300_000], daughter: [2, "8/27", "16/27", 800_000], father: [1, "4/27", "4/27", 400_000], mother: [1, "4/27", "4/27", 400_000],
    }, { awl: true });
  });

  it("awl to 13: husband, 2 daughters, mother", () => {
    check([1, 0, 0, 2, 0, 1, 0, 0], 1_300_000, { husband: [1, "3/13", "3/13", 300_000], daughter: [2, "4/13", "8/13", 400_000], mother: [1, "2/13", "2/13", 200_000] }, { awl: true });
  });

  it("radd: mother and 1 daughter", () => {
    check([0, 0, 0, 1, 0, 1, 0, 0], 400_000, { daughter: [1, "3/4", "3/4", 300_000], mother: [1, "1/4", "1/4", 100_000] }, { radd: true });
  });

  it("radd with a spouse: the wife keeps 1/8, the rest goes back to mother and daughter only", () => {
    check([0, 1, 0, 1, 0, 1, 0, 0], 3_200_000, { wife: [1, "1/8", "1/8", 400_000], daughter: [1, "21/32", "21/32", 2_100_000], mother: [1, "7/32", "7/32", 700_000] }, { radd: true });
  });

  it("blocking: a son and the father block the full brothers and sister", () => {
    const result = check([0, 0, 1, 0, 1, 1, 2, 1], 600_000, {
      son: [1, "2/3", "2/3", 400_000], father: [1, "1/6", "1/6", 100_000], mother: [1, "1/6", "1/6", 100_000],
      fullBrother: [2, "0", "0", 0], fullSister: [1, "0", "0", 0],
    });
    expect(result.shares.find((row) => row.heir === "fullBrother")?.note).toBe("No share, because a son is alive.");
  });

  it("the father alone blocks the brothers", () => {
    const result = ok(faraid(input([0, 0, 0, 0, 1, 0, 1, 0])));
    expect(result.shares.find((row) => row.heir === "fullBrother")?.note).toBe("No share, because the father is alive.");
    expect(result.shares.find((row) => row.heir === "father")?.fractionGroup).toBe("1");
  });

  it("husband, father, mother: the mother gets one third of what is left after the husband", () => {
    const result = check([1, 0, 0, 0, 1, 1, 0, 0], 600_000, { husband: [1, "1/2", "1/2", 300_000], mother: [1, "1/6", "1/6", 100_000], father: [1, "1/3", "1/3", 200_000] });
    expect(result.shares.find((row) => row.heir === "mother")?.note).toBe("One third of what is left after the husband's share.");
  });

  it("wife, father, mother", () => {
    check([0, 1, 0, 0, 1, 1, 0, 0], 600_000, { wife: [1, "1/4", "1/4", 150_000], mother: [1, "1/4", "1/4", 150_000], father: [1, "1/2", "1/2", 300_000] });
  });

  it("full sisters with a daughter take what is left", () => {
    check([0, 0, 0, 1, 0, 1, 0, 2], 600_000, { daughter: [1, "1/2", "1/2", 300_000], mother: [1, "1/6", "1/6", 100_000], fullSister: [2, "1/6", "1/3", 100_000] });
  });

  it("4 wives share one eighth equally", () => {
    check([0, 4, 3, 2, 0, 0, 0, 0], 1_000_000, { wife: [4, "1/32", "1/8", 31_250], son: [3, "7/32", "21/32", 218_750], daughter: [2, "7/64", "7/32", 109_375] });
  });
});

describe("bequest (wasiyyah)", () => {
  const family: Heirs8 = [1, 0, 1, 0, 0, 0, 0, 0];

  it("more than one third: capped at one third of the net estate", () => {
    const result = ok(faraid(input(family, { estate: 1_000_000, funeralCosts: 20_000, debts: 80_000, bequest: 400_000, bequestNotToHeir: true })));
    expect([result.netEstate, result.bequestUsed, result.bequestCapped, result.shared]).toEqual([900_000, 300_000, true, 600_000]);
    expect(result.shares.map((row) => [row.heir, row.amountGroup])).toEqual([["husband", 150_000], ["son", 450_000]]);
  });

  it("within one third: used in full", () => {
    const result = ok(faraid(input(family, { estate: 1_000_000, funeralCosts: 20_000, debts: 80_000, bequest: 200_000, bequestNotToHeir: true })));
    expect([result.bequestUsed, result.bequestCapped, result.shared]).toEqual([200_000, false, 700_000]);
    expect(result.shares.map((row) => [row.heir, row.amountGroup])).toEqual([["husband", 175_000], ["son", 525_000]]);
  });

  it("exactly one third is not capped", () => {
    const result = ok(faraid(input(family, { estate: 900_000, bequest: 300_000, bequestNotToHeir: true })));
    expect([result.bequestUsed, result.bequestCapped]).toEqual([300_000, false]);
  });

  it("a bequest without the not-an-heir box is refused", () => {
    expect(faraid(input(family, { bequest: 1 }))).toEqual({ status: "refused", reason: "bequestToHeir", message: T.reasons.bequestToHeir });
  });
});

describe("not supported, nothing to share and errors", () => {
  it("only a spouse, or no heir: refused with a reason", () => {
    expect(faraid(input([0, 1, 0, 0, 0, 0, 0, 0]))).toEqual({ status: "refused", reason: "onlySpouse", message: T.reasons.onlySpouse });
    expect(faraid(input([1, 0, 0, 0, 0, 0, 0, 0]))).toMatchObject({ status: "refused", reason: "onlySpouse" });
    expect(faraid(input([0, 0, 0, 0, 0, 0, 0, 0]))).toEqual({ status: "refused", reason: "noHeir", message: T.reasons.noHeir });
  });

  it("debts and funeral costs that use up the estate: nothing to share", () => {
    expect(faraid(input([0, 1, 1, 0, 0, 0, 0, 0], { estate: 100, funeralCosts: 40, debts: 60 }))).toEqual({ status: "nothing", netEstate: 0 });
    expect(faraid(input([0, 1, 1, 0, 0, 0, 0, 0], { estate: 100, debts: 500 }))).toEqual({ status: "nothing", netEstate: 0 });
  });

  it("broken input: one message per rule", () => {
    expect(faraid(input([0, 5, 1, 0, 0, 0, 0, 0]))).toEqual({ status: "invalid", errors: [T.errors.counts] });
    expect(faraid(input([0, 1, 1.5, 0, 0, 0, 0, 0]))).toEqual({ status: "invalid", errors: [T.errors.counts] });
    expect(faraid(input([0, 1, 1, 0, 0, 0, 0, 0], { estate: Number.NaN, debts: -1 }))).toEqual({ status: "invalid", errors: [T.errors.money] });
    expect(faraid({ ...input([1, 0, 1, 0, 0, 0, 0, 0]), deceased: "man" })).toEqual({ status: "invalid", errors: [T.errors.spouse] });
  });

  it("rounding: the cents always add up, with at most one cent between members of a group", () => {
    const result = ok(faraid(input([0, 3, 0, 0, 0, 0, 0, 3], { estate: 100 })));
    expect(result.shares.reduce((sum, row) => sum + Math.round(row.amountGroup * 100), 0)).toBe(10_000);
    for (const row of result.shares) expect(Math.round((row.amountEachMax - row.amountEachMin) * 100)).toBeLessThanOrEqual(1);
  });
});

describe("the other-relatives questions (blocking table)", () => {
  // [question, heirs, shown?]
  const ROWS: Array<[QuestionId, Heirs8, boolean, string]> = [
    ["sonsChildren", [0, 1, 0, 1, 0, 0, 0, 0], true, "no son: a son's children could inherit"],
    ["sonsChildren", [0, 1, 1, 0, 0, 0, 0, 0], false, "a son blocks a son's children"],
    ["grandparents", [0, 1, 1, 0, 0, 0, 0, 0], true, "no father and no mother"],
    ["grandparents", [0, 1, 1, 0, 1, 0, 0, 0], true, "father but no mother: a grandmother could inherit"],
    ["grandparents", [0, 1, 1, 0, 0, 1, 0, 0], true, "mother but no father: the grandfather could inherit"],
    ["grandparents", [0, 1, 1, 0, 1, 1, 0, 0], false, "father and mother block every grandparent"],
    ["remoteRelatives", [0, 1, 0, 1, 0, 1, 0, 0], true, "no son and no father"],
    ["remoteRelatives", [0, 1, 1, 0, 0, 0, 0, 0], false, "a son blocks them"],
    ["remoteRelatives", [0, 1, 0, 1, 1, 0, 0, 0], false, "the father blocks them"],
    ["specialCase", [0, 1, 1, 0, 1, 1, 0, 0], true, "always asked"],
    ["specialCase", [0, 0, 0, 1, 0, 0, 0, 0], true, "always asked"],
  ];

  it("the table in the code has exactly these four questions", () => {
    expect(RELATIVE_QUESTIONS.map((question) => question.id)).toEqual(["sonsChildren", "grandparents", "remoteRelatives", "specialCase"]);
    for (const id of Object.keys(T.questions)) expect(T.reasons).toHaveProperty(id);
  });

  it.each(ROWS)("%s %j: shown %s (%s)", (id, heirs, shown) => {
    expect(shownQuestions(heirsOf(heirs)).includes(id)).toBe(shown);
  });

  it.each(ROWS.filter((row) => row[2]))("%s %j shown: yes refuses with its reason", (id, heirs) => {
    expect(faraid(input(heirs, { answers: { ...ALL_NO, [id]: true } }))).toEqual({ status: "refused", reason: id, message: T.reasons[id] });
  });

  it.each(ROWS.filter((row) => !row[2]))("%s %j hidden: a yes is ignored and the shares are worked out", (id, heirs) => {
    expect(faraid(input(heirs, { answers: { ...ALL_NO, [id]: true } })).status).toBe("ok");
  });

  it("a shown question with no answer: no shares yet, and only shown questions are listed", () => {
    const heirs: Heirs8 = [0, 1, 2, 1, 0, 0, 0, 0];
    expect(shownQuestions(heirsOf(heirs))).toEqual(["grandparents", "specialCase"]);
    expect(faraid(input(heirs, { answers: {} }))).toEqual({ status: "unanswered", questions: ["grandparents", "specialCase"] });
    expect(faraid(input(heirs, { answers: { grandparents: false } }))).toEqual({ status: "unanswered", questions: ["specialCase"] });
    expect(faraid(input(heirs, { answers: { grandparents: false, specialCase: false } })).status).toBe("ok");
  });
});

/** 24 seeded random families from the outside implementation (heirs, awl, radd, share of each group). */
const OUTSIDE: Array<{ heirs: Heirs8; awl: boolean; radd: boolean; groups: Record<string, string> }> = [{"heirs":[0,0,0,0,1,1,1,0],"awl":false,"radd":false,"groups":{"mother":"1/3","father":"2/3","fullBrother":"0"}},{"heirs":[0,4,3,1,0,0,0,0],"awl":false,"radd":false,"groups":{"wife":"1/8","son":"3/4","daughter":"1/8"}},{"heirs":[0,1,0,0,0,1,2,2],"awl":false,"radd":false,"groups":{"wife":"1/4","mother":"1/6","fullBrother":"7/18","fullSister":"7/36"}},{"heirs":[0,1,1,3,1,1,0,0],"awl":false,"radd":false,"groups":{"wife":"1/8","mother":"1/6","father":"1/6","son":"13/60","daughter":"13/40"}},{"heirs":[0,0,3,0,0,0,0,1],"awl":false,"radd":false,"groups":{"son":"1","fullSister":"0"}},{"heirs":[0,4,0,2,1,0,0,0],"awl":false,"radd":false,"groups":{"wife":"1/8","father":"5/24","daughter":"2/3"}},{"heirs":[1,0,0,0,1,1,1,2],"awl":false,"radd":false,"groups":{"husband":"1/2","mother":"1/6","father":"1/3","fullBrother":"0","fullSister":"0"}},{"heirs":[0,0,0,0,1,0,1,0],"awl":false,"radd":false,"groups":{"father":"1","fullBrother":"0"}},{"heirs":[0,2,0,2,1,0,0,3],"awl":false,"radd":false,"groups":{"wife":"1/8","father":"5/24","daughter":"2/3","fullSister":"0"}},{"heirs":[0,0,2,0,1,0,1,3],"awl":false,"radd":false,"groups":{"father":"1/6","son":"5/6","fullBrother":"0","fullSister":"0"}},{"heirs":[0,0,0,0,0,1,0,3],"awl":false,"radd":true,"groups":{"mother":"1/5","fullSister":"4/5"}},{"heirs":[0,1,3,1,1,1,0,3],"awl":false,"radd":false,"groups":{"wife":"1/8","mother":"1/6","father":"1/6","son":"13/28","daughter":"13/168","fullSister":"0"}},{"heirs":[0,2,2,0,1,1,0,0],"awl":false,"radd":false,"groups":{"wife":"1/8","mother":"1/6","father":"1/6","son":"13/24"}},{"heirs":[0,0,0,0,0,1,1,2],"awl":false,"radd":false,"groups":{"mother":"1/6","fullBrother":"5/12","fullSister":"5/12"}},{"heirs":[0,3,2,0,1,0,2,0],"awl":false,"radd":false,"groups":{"wife":"1/8","father":"1/6","son":"17/24","fullBrother":"0"}},{"heirs":[0,0,3,0,0,0,2,3],"awl":false,"radd":false,"groups":{"son":"1","fullBrother":"0","fullSister":"0"}},{"heirs":[0,2,1,0,0,1,0,1],"awl":false,"radd":false,"groups":{"wife":"1/8","mother":"1/6","son":"17/24","fullSister":"0"}},{"heirs":[1,0,1,1,1,1,0,1],"awl":false,"radd":false,"groups":{"husband":"1/4","mother":"1/6","father":"1/6","son":"5/18","daughter":"5/36","fullSister":"0"}},{"heirs":[0,0,0,0,0,1,0,0],"awl":false,"radd":true,"groups":{"mother":"1"}},{"heirs":[0,0,2,0,1,1,1,3],"awl":false,"radd":false,"groups":{"mother":"1/6","father":"1/6","son":"2/3","fullBrother":"0","fullSister":"0"}},{"heirs":[1,0,1,2,0,0,0,1],"awl":false,"radd":false,"groups":{"husband":"1/4","son":"3/8","daughter":"3/8","fullSister":"0"}},{"heirs":[1,0,0,1,1,0,0,1],"awl":false,"radd":false,"groups":{"husband":"1/4","father":"1/4","daughter":"1/2","fullSister":"0"}},{"heirs":[1,0,1,2,0,1,0,2],"awl":false,"radd":false,"groups":{"husband":"1/4","mother":"1/6","son":"7/24","daughter":"7/24","fullSister":"0"}},{"heirs":[0,2,2,0,1,1,1,3],"awl":false,"radd":false,"groups":{"wife":"1/8","mother":"1/6","father":"1/6","son":"13/24","fullBrother":"0","fullSister":"0"}}];

describe("24 random families agree with the outside implementation", () => {
  it.each(OUTSIDE)("$heirs", ({ heirs, awl, radd, groups }) => {
    const result = ok(faraid(input(heirs)));
    expect(Object.fromEntries(result.shares.map((row) => [row.heir, row.fractionGroup]))).toEqual(groups);
    expect([result.awl, result.radd]).toEqual([awl, radd]);
  });
});

describe("invariants over 500 seeded families", () => {
  it("shares add up to exactly the whole and the cents to exactly the amount shared", () => {
    let seed = 20261207;
    const next = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % (max + 1);
    };
    let checked = 0;
    for (let index = 0; index < 500; index += 1) {
      const woman = next(1) === 1;
      const heirs: Heirs8 = [woman ? next(1) : 0, woman ? 0 : next(4), next(4), next(4), next(1), next(1), next(3), next(3)];
      const result = faraid(input(heirs, { estate: 123_456.78 }));
      if (result.status !== "ok") {
        expect(result.status).toBe("refused");
        continue;
      }
      checked += 1;
      const sum = result.shares.reduce((total, row) => {
        const [n, d] = row.fractionGroup.split("/").map(Number);
        return total + n / (d ?? 1);
      }, 0);
      expect(sum).toBeCloseTo(1, 10);
      expect(result.shares.reduce((total, row) => total + Math.round(row.amountGroup * 100), 0)).toBe(12_345_678);
    }
    expect(checked).toBeGreaterThan(400);
  });
});
