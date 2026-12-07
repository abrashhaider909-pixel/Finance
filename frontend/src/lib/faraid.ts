/**
 * FD-1A: Faraid (Islamic inheritance), Hanafi school only. Pure functions, no UI code.
 *
 * Order: estate - funeral costs - debts = net estate; a bequest (wasiyyah) of up to one third of the
 * net estate, only to someone who is not an heir; the rest is shared among the heirs.
 *
 * Heirs in version 1: husband, or 1 to 4 wives (shared equally); sons; daughters; father; mother;
 * full brothers; full sisters. Fractions are exact (BigInt), then whole cents by largest remainder,
 * so the amounts always add up to exactly the amount shared.
 *
 * Anything outside version 1 is REFUSED with an ask-a-scholar message, never a share: other
 * relatives who could change the result (see RELATIVE_QUESTIONS), special cases, only a spouse,
 * no heir, and a bequest to an heir.
 *
 * SCHOLAR REVIEW: every rule in sharesFor() and every row of RELATIVE_QUESTIONS must be checked by
 * a qualified scholar of the Hanafi school before release (docs/faraid-giving/PHASE_FD1.md).
 */

// ---------------------------------------------------------------------------
// Exact fractions
// ---------------------------------------------------------------------------

export type Frac = { n: bigint; d: bigint };

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y) [x, y] = [y, x % y];
  return x || 1n;
}

export function frac(n: bigint | number, d: bigint | number = 1n): Frac {
  let nn = BigInt(n);
  let dd = BigInt(d);
  if (dd < 0n) {
    nn = -nn;
    dd = -dd;
  }
  const g = gcd(nn, dd);
  return { n: nn / g, d: dd / g };
}

const ZERO = frac(0);
const ONE = frac(1);
const add = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Frac, b: Frac) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
const div = (a: Frac, b: Frac) => frac(a.n * b.d, a.d * b.n);
const cmp = (a: Frac, b: Frac) => {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left === right ? 0 : left < right ? -1 : 1;
};

/** "7/40", "1/2", "1" or "0". */
export function fracText(value: Frac): string {
  if (value.n === 0n) return "0";
  return value.d === 1n ? String(value.n) : `${value.n}/${value.d}`;
}

/** The fraction as a percentage, rounded to 4 decimals (for showing only; the maths stays exact). */
export function fracPercent(value: Frac): number {
  const tenThousandths = (value.n * 1_000_000n + value.d / 2n) / value.d;
  return Number(tenThousandths) / 10_000;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export type Deceased = "man" | "woman";

export type FaraidHeirs = {
  husband: number;
  wives: number;
  sons: number;
  daughters: number;
  father: number;
  mother: number;
  fullBrothers: number;
  fullSisters: number;
};

export type QuestionId = "sonsChildren" | "grandparents" | "remoteRelatives" | "specialCase";

export type FaraidInput = {
  deceased: Deceased;
  /** Money, in the currency's main unit. */
  estate: number;
  funeralCosts: number;
  debts: number;
  bequest: number;
  bequestNotToHeir: boolean;
  heirs: FaraidHeirs;
  /** true = yes, false = no, missing = not answered. Only questions that are shown count. */
  answers: Partial<Record<QuestionId, boolean>>;
};

export const MONEY_MAX = 1e13;
export const COUNT_MAX = 30;
export const WIVES_MAX = 4;

/**
 * When each "other relatives" question is shown. A question is shown only when that group could
 * change the result; when it is hidden, the listed heirs already block that group, so the answer
 * cannot matter.
 *
 * SCHOLAR REVIEW: this table (Hanafi blocking, kept on the safe side: a question may be shown
 * when the group would in fact be blocked, never hidden when it could inherit):
 * | Question         | Who                                                       | Shown when                         | Hidden because                                      |
 * | sonsChildren     | a son's son or a son's daughter                           | no son is listed                   | a son blocks all of a son's children                |
 * | grandparents     | grandfather (father's father) and the grandmothers        | the father or the mother is not listed | the father blocks the grandfather and the father's mother; the mother blocks every grandmother |
 * | remoteRelatives  | half-brothers, half-sisters, nephews, uncles, cousins     | no son and no father is listed     | a son or the father blocks every one of them        |
 * | specialCase      | unborn child, missing heir, simultaneous deaths, an heir who caused the death, an heir of another religion | always | (never hidden) |
 */
export const RELATIVE_QUESTIONS: ReadonlyArray<{ id: QuestionId; shown: (heirs: FaraidHeirs) => boolean }> = [
  { id: "sonsChildren", shown: (heirs) => heirs.sons === 0 },
  { id: "grandparents", shown: (heirs) => heirs.father === 0 || heirs.mother === 0 },
  { id: "remoteRelatives", shown: (heirs) => heirs.sons === 0 && heirs.father === 0 },
  { id: "specialCase", shown: () => true },
];

/** The questions to show for these heirs, in order. */
export function shownQuestions(heirs: FaraidHeirs): QuestionId[] {
  return RELATIVE_QUESTIONS.filter((question) => question.shown(heirs)).map((question) => question.id);
}

// ---------------------------------------------------------------------------
// Wording (plain English)
// ---------------------------------------------------------------------------

export const FARAID_TEXT = {
  title: "Faraid (Islamic Inheritance) Calculator",
  description: "Share an estate among close family under the Hanafi school, after funeral costs, debts and any bequest.",
  school: "This calculator follows the Hanafi school only, which most people in Pakistan follow. Other schools can give different shares.",
  order:
    "The estate is shared in this order: 1) funeral costs, 2) debts, 3) a bequest (wasiyyah) of up to one third of what is left, to someone who is not an heir, 4) the heirs.",
  fields: {
    deceased: "The person who died was",
    estate: "Estate value (everything the person owned)",
    funeralCosts: "Funeral costs",
    debts: "Debts",
    bequest: "Bequest (wasiyyah) amount (optional)",
    bequestNotToHeir: "The bequest is to someone who is not an heir",
    husband: "Husband alive",
    wives: "Number of wives (0 to 4)",
    sons: "Sons",
    daughters: "Daughters",
    father: "Father alive",
    mother: "Mother alive",
    fullBrothers: "Full brothers (same father and mother)",
    fullSisters: "Full sisters (same father and mother)",
  },
  deceased: { man: "A man", woman: "A woman" } as Record<Deceased, string>,
  yes: "Yes",
  no: "No",
  questionsTitle: "Other relatives",
  questionsHint: "Only the questions that could change the shares are asked.",
  questions: {
    sonsChildren: "Is any child of a son alive (a grandson or granddaughter through a son)?",
    grandparents: "Is any grandparent alive?",
    remoteRelatives: "Is any of these alive: a half-brother or half-sister, a nephew, an uncle or a cousin?",
    specialCase:
      "Does any of these apply: an unborn child, a missing heir, heirs who died at the same time, an heir who caused the death, or an heir of another religion?",
  } as Record<QuestionId, string>,
  answerQuestions: "Answer the questions about other relatives to see the shares.",
  notSupported: "This case is not supported here. Please ask a qualified scholar.",
  reasons: {
    sonsChildren: "A child of a son is alive, and this calculator does not include them.",
    grandparents: "A grandparent is alive, and this calculator does not include them.",
    remoteRelatives: "Another relative is alive who could inherit, and this calculator does not include them.",
    specialCase: "A special case applies.",
    noHeir: "No heir is listed.",
    onlySpouse: "Only a husband or wife is listed. The rest of the estate may go to other relatives.",
    bequestToHeir:
      "A bequest to an heir needs the other heirs' agreement; this calculator does not handle it. If the bequest is to someone who is not an heir, tick the box.",
  },
  nothing: "The funeral costs and debts use up the whole estate, so there is nothing to share.",
  bequestCapped:
    "The bequest is more than one third of what is left after funeral costs and debts, so only one third is used here. A larger bequest needs the heirs' agreement; ask a scholar.",
  awl: "The fixed shares added up to more than the whole estate, so every share was reduced in the same proportion (awl).",
  radd:
    "The fixed shares added up to less than the whole estate and no one takes the rest, so the rest was returned to the heirs in proportion to their shares (radd). The husband or wife does not take part in this.",
  rounding: "Amounts are rounded to the cent. Any cent left over is given to the largest shares, so the total is exact.",
  advice:
    "For education only. This is not a religious ruling (fatwa) and not financial or legal advice. Have the shares checked by a qualified scholar and the estate settled under the law that applies to you.",
  results: {
    netEstate: "Net estate (after funeral costs and debts)",
    bequestUsed: "Bequest used",
    shared: "Shared among the heirs",
  },
  columns: { heir: "Heir", count: "Number", fractionEach: "Share of the estate (each)", percentEach: "Percentage (each)", amountEach: "Amount each", amountGroup: "Amount for the group", note: "Why" },
  heirNames: {
    husband: "Husband",
    wife: "Wife",
    son: "Son",
    daughter: "Daughter",
    father: "Father",
    mother: "Mother",
    fullBrother: "Full brother",
    fullSister: "Full sister",
  },
  errors: {
    money: "Enter the estate, funeral costs, debts and bequest as amounts of 0 or more.",
    counts: `Enter whole numbers of heirs: up to ${WIVES_MAX} wives, and up to ${COUNT_MAX} in each other group.`,
    spouse: "A man can leave wives and a woman can leave a husband; check the first question.",
  },
} as const;

// ---------------------------------------------------------------------------
// Shares
// ---------------------------------------------------------------------------

export type HeirKey = "husband" | "wife" | "son" | "daughter" | "father" | "mother" | "fullBrother" | "fullSister";

export type ShareGroup = { heir: HeirKey; count: number; fraction: Frac; note: string };

export type SharesOutcome = { groups: ShareGroup[]; awl: boolean; radd: boolean };

const HALF = frac(1, 2);
const QUARTER = frac(1, 4);
const EIGHTH = frac(1, 8);
const THIRD = frac(1, 3);
const SIXTH = frac(1, 6);
const TWO_THIRDS = frac(2, 3);

/**
 * The fraction of the shared amount for each group of heirs (Hanafi). Call only for a family that
 * is supported (at least one heir other than a spouse).
 *
 * SCHOLAR REVIEW: each rule below.
 */
export function sharesFor(heirs: FaraidHeirs): SharesOutcome {
  const { husband, wives, sons, daughters, father, mother, fullBrothers, fullSisters } = heirs;
  const children = sons + daughters > 0;
  const siblings = fullBrothers + fullSisters;
  const spouse: HeirKey | null = husband ? "husband" : wives ? "wife" : null;
  const siblingsBlocked = sons > 0 || father > 0;
  const blockedBy = sons > 0 ? "a son is alive" : "the father is alive";

  type Fixed = { heir: HeirKey; count: number; share: Frac; note: string };
  const fixed: Fixed[] = [];
  let spouseShare = ZERO;
  if (spouse === "husband") {
    spouseShare = children ? QUARTER : HALF;
    fixed.push({ heir: "husband", count: 1, share: spouseShare, note: children ? "One quarter, because the person who died had children." : "One half, because the person who died had no children." });
  } else if (spouse === "wife") {
    spouseShare = children ? EIGHTH : QUARTER;
    const shared = wives > 1 ? ", shared equally by the wives" : "";
    fixed.push({ heir: "wife", count: wives, share: spouseShare, note: children ? `One eighth${shared}, because the person who died had children.` : `One quarter${shared}, because the person who died had no children.` });
  }

  if (mother) {
    // SCHOLAR REVIEW: brothers and sisters reduce the mother to one sixth even when the father blocks them.
    if (children) fixed.push({ heir: "mother", count: 1, share: SIXTH, note: "One sixth, because the person who died had children." });
    else if (siblings >= 2) fixed.push({ heir: "mother", count: 1, share: SIXTH, note: "One sixth, because there are two or more brothers or sisters." });
    else if (spouse && father) {
      // SCHOLAR REVIEW: spouse + father + mother: the mother takes one third of what is left after the spouse.
      fixed.push({ heir: "mother", count: 1, share: mul(THIRD, sub(ONE, spouseShare)), note: `One third of what is left after the ${spouse === "husband" ? "husband's" : "wife's"} share.` });
    } else fixed.push({ heir: "mother", count: 1, share: THIRD, note: "One third, because there are no children and fewer than two brothers or sisters." });
  }

  if (father && sons > 0) fixed.push({ heir: "father", count: 1, share: SIXTH, note: "One sixth, because the person who died had a son." });
  if (father && sons === 0 && daughters > 0) fixed.push({ heir: "father", count: 1, share: SIXTH, note: "One sixth, plus what is left, because there are daughters but no son." });

  if (daughters > 0 && sons === 0) {
    fixed.push(daughters === 1
      ? { heir: "daughter", count: 1, share: HALF, note: "One half, because there is one daughter and no son." }
      : { heir: "daughter", count: daughters, share: TWO_THIRDS, note: "Two thirds, shared equally, because there are two or more daughters and no son." });
  }

  const sistersFixed = fullSisters > 0 && !siblingsBlocked && fullBrothers === 0 && daughters === 0;
  if (sistersFixed) {
    fixed.push(fullSisters === 1
      ? { heir: "fullSister", count: 1, share: HALF, note: "One half, because there is one sister and no brother or child." }
      : { heir: "fullSister", count: fullSisters, share: TWO_THIRDS, note: "Two thirds, shared equally, because there are two or more sisters and no brother or child." });
  }

  // The one residuary class that takes what is left (highest first).
  type Residuary = { members: Array<{ heir: HeirKey; count: number; units: number; note: string }> };
  let residuary: Residuary | null = null;
  if (sons > 0) {
    residuary = {
      members: [
        { heir: "son", count: sons, units: 2, note: daughters ? "What is left after the fixed shares; each son gets twice a daughter's share." : "What is left after the fixed shares, shared equally." },
        ...(daughters ? [{ heir: "daughter" as HeirKey, count: daughters, units: 1, note: "What is left after the fixed shares; each daughter gets half a son's share." }] : []),
      ],
    };
  } else if (father) {
    residuary = { members: [{ heir: "father", count: 1, units: 1, note: daughters ? "" : "What is left after the fixed shares, because there are no children." }] };
  } else if (fullBrothers > 0) {
    residuary = {
      members: [
        { heir: "fullBrother", count: fullBrothers, units: 2, note: fullSisters ? "What is left after the fixed shares; each brother gets twice a sister's share." : "What is left after the fixed shares, shared equally." },
        ...(fullSisters ? [{ heir: "fullSister" as HeirKey, count: fullSisters, units: 1, note: "What is left after the fixed shares; each sister gets half a brother's share." }] : []),
      ],
    };
  } else if (fullSisters > 0 && daughters > 0) {
    // SCHOLAR REVIEW: full sisters with daughters (and no son, father or brother) take what is left.
    residuary = { members: [{ heir: "fullSister", count: fullSisters, units: 1, note: "What is left after the fixed shares, because there are daughters and no son, father or brother." }] };
  }

  const totalFixed = fixed.reduce((sum, item) => add(sum, item.share), ZERO);
  const shares = new Map<HeirKey, { count: number; fraction: Frac; note: string }>();
  const put = (heir: HeirKey, count: number, fraction: Frac, note: string) => {
    const before = shares.get(heir);
    shares.set(heir, before ? { count, fraction: add(before.fraction, fraction), note: before.note || note } : { count, fraction, note });
  };

  let awl = false;
  let radd = false;
  if (cmp(totalFixed, ONE) > 0) {
    // Awl: every fixed share reduced in the same proportion; nothing is left for a residuary.
    awl = true;
    for (const item of fixed) put(item.heir, item.count, div(item.share, totalFixed), item.note);
    for (const member of residuary?.members ?? []) put(member.heir, member.count, ZERO, member.note || "Nothing is left after the fixed shares.");
  } else if (residuary) {
    for (const item of fixed) put(item.heir, item.count, item.share, item.note);
    const rest = sub(ONE, totalFixed);
    const units = residuary.members.reduce((sum, member) => sum + member.units * member.count, 0);
    for (const member of residuary.members) {
      const part = rest.n === 0n ? ZERO : mul(rest, frac(member.units * member.count, units));
      put(member.heir, member.count, part, rest.n === 0n && member.note ? "Nothing is left after the fixed shares." : member.note);
    }
  } else if (cmp(totalFixed, ONE) < 0) {
    // Radd: the rest goes back to the fixed-share heirs except the spouse, in proportion.
    radd = true;
    const others = sub(totalFixed, spouseShare);
    const scale = div(sub(ONE, spouseShare), others);
    for (const item of fixed) put(item.heir, item.count, item.heir === "husband" || item.heir === "wife" ? item.share : mul(item.share, scale), item.note);
  } else {
    for (const item of fixed) put(item.heir, item.count, item.share, item.note);
  }

  if (fullBrothers > 0 && siblingsBlocked) put("fullBrother", fullBrothers, ZERO, `No share, because ${blockedBy}.`);
  if (fullSisters > 0 && siblingsBlocked) put("fullSister", fullSisters, ZERO, `No share, because ${blockedBy}.`);

  const order: HeirKey[] = ["husband", "wife", "son", "daughter", "father", "mother", "fullBrother", "fullSister"];
  const groups = order.filter((heir) => shares.has(heir)).map((heir) => ({ heir, ...shares.get(heir)! }));
  return { groups, awl, radd };
}

// ---------------------------------------------------------------------------
// The whole calculation
// ---------------------------------------------------------------------------

export type ShareRow = {
  heir: HeirKey;
  count: number;
  fractionEach: string;
  fractionGroup: string;
  percentEach: number;
  percentGroup: number;
  /** Whole cents. Equal for every member unless one cent of rounding went to some of them. */
  amountEachMin: number;
  amountEachMax: number;
  amountGroup: number;
  note: string;
};

export type RefuseReason = QuestionId | "noHeir" | "onlySpouse" | "bequestToHeir";

export type FaraidResult =
  | { status: "invalid"; errors: string[] }
  | { status: "nothing"; netEstate: number }
  | { status: "unanswered"; questions: QuestionId[] }
  | { status: "refused"; reason: RefuseReason; message: string }
  | {
      status: "ok";
      netEstate: number;
      bequestUsed: number;
      bequestCapped: boolean;
      shared: number;
      awl: boolean;
      radd: boolean;
      shares: ShareRow[];
    };

const toCents = (value: number) => BigInt(Math.round(value * 100));
const fromCents = (value: bigint) => Number(value) / 100;

function validMoney(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= MONEY_MAX;
}

function validCount(value: number, max: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= max;
}

/** One message per broken rule; [] when the input is fine. */
export function faraidErrors(input: FaraidInput): string[] {
  const errors: string[] = [];
  const { heirs } = input;
  if (![input.estate, input.funeralCosts, input.debts, input.bequest].every(validMoney)) errors.push(FARAID_TEXT.errors.money);
  const countsOk =
    validCount(heirs.husband, 1) && validCount(heirs.wives, WIVES_MAX) && validCount(heirs.father, 1) && validCount(heirs.mother, 1) &&
    [heirs.sons, heirs.daughters, heirs.fullBrothers, heirs.fullSisters].every((count) => validCount(count, COUNT_MAX));
  if (!countsOk) errors.push(FARAID_TEXT.errors.counts);
  if ((input.deceased === "man" && heirs.husband) || (input.deceased === "woman" && heirs.wives)) errors.push(FARAID_TEXT.errors.spouse);
  return errors;
}

function refused(reason: RefuseReason): FaraidResult {
  return { status: "refused", reason, message: FARAID_TEXT.reasons[reason] };
}

/** Split the shared cents among every single heir by largest remainder (ties: table order). */
function allocate(shared: bigint, groups: ShareGroup[]): ShareRow[] {
  type One = { group: number; floor: bigint; rem: bigint; d: bigint; order: number };
  const people: One[] = [];
  groups.forEach((group, index) => {
    if (group.fraction.n === 0n) return;
    const each = div(group.fraction, frac(group.count));
    for (let k = 0; k < group.count; k += 1) {
      const top = shared * each.n;
      people.push({ group: index, floor: top / each.d, rem: top % each.d, d: each.d, order: people.length });
    }
  });
  let left = shared - people.reduce((sum, one) => sum + one.floor, 0n);
  const byRemainder = [...people].sort((a, b) => {
    const left2 = a.rem * b.d;
    const right2 = b.rem * a.d;
    return left2 === right2 ? a.order - b.order : left2 > right2 ? -1 : 1;
  });
  for (const one of byRemainder) {
    if (left <= 0n) break;
    one.floor += 1n;
    left -= 1n;
  }
  return groups.map((group, index) => {
    const mine = people.filter((one) => one.group === index).map((one) => one.floor);
    const each = group.fraction.n === 0n ? ZERO : div(group.fraction, frac(group.count));
    const total = mine.reduce((sum, value) => sum + value, 0n);
    return {
      heir: group.heir,
      count: group.count,
      fractionEach: fracText(each),
      fractionGroup: fracText(group.fraction),
      percentEach: fracPercent(each),
      percentGroup: fracPercent(group.fraction),
      amountEachMin: mine.length ? fromCents(mine.reduce((a, b) => (b < a ? b : a))) : 0,
      amountEachMax: mine.length ? fromCents(mine.reduce((a, b) => (b > a ? b : a))) : 0,
      amountGroup: fromCents(total),
      note: group.note,
    };
  });
}

/** The whole Faraid calculation. */
export function faraid(input: FaraidInput): FaraidResult {
  const errors = faraidErrors(input);
  if (errors.length) return { status: "invalid", errors };
  const net = toCents(input.estate) - toCents(input.funeralCosts) - toCents(input.debts);
  if (net <= 0n) return { status: "nothing", netEstate: fromCents(net < 0n ? 0n : net) };

  const { heirs } = input;
  const shown = shownQuestions(heirs);
  const unanswered = shown.filter((id) => input.answers[id] === undefined);
  if (unanswered.length) return { status: "unanswered", questions: unanswered };
  const yes = shown.find((id) => input.answers[id] === true);
  if (yes) return refused(yes);

  const others = heirs.sons + heirs.daughters + heirs.father + heirs.mother + heirs.fullBrothers + heirs.fullSisters;
  if (others === 0) return refused(heirs.husband + heirs.wives ? "onlySpouse" : "noHeir");

  const requested = toCents(input.bequest);
  if (requested > 0n && !input.bequestNotToHeir) return refused("bequestToHeir");
  const maxBequest = net / 3n;
  const bequestUsed = requested > maxBequest ? maxBequest : requested;
  const shared = net - bequestUsed;

  const { groups, awl, radd } = sharesFor(heirs);
  return {
    status: "ok",
    netEstate: fromCents(net),
    bequestUsed: fromCents(bequestUsed),
    bequestCapped: requested > maxBequest,
    shared: fromCents(shared),
    awl,
    radd,
    shares: allocate(shared, groups),
  };
}

/** Text for "Amount each": one amount, or "a to b" when a cent of rounding made them differ. */
export function amountEachText(row: Pick<ShareRow, "amountEachMin" | "amountEachMax">, format: (value: number) => string): string {
  return row.amountEachMin === row.amountEachMax ? format(row.amountEachMin) : `${format(row.amountEachMin)} to ${format(row.amountEachMax)}`;
}
