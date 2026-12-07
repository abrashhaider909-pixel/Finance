/**
 * FD-1A: the Faraid page (Pro plan and a signed-in user from setup.ts): defaults, the school and
 * advice notes, the questions shown only when they matter, every message, saving and exports.
 */
import { act, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { FaraidCalculator } from "../../calculators/FaraidCalculator";
import { FARAID_TEXT as T } from "../../lib/faraid";
import { faraidReport } from "../../lib/faraidReport";
import { captured } from "../helpers/capture";
import { clickExports, saveToVault } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { persisted } from "../helpers/vault";

const text = () => document.body.textContent ?? "";
const field = (label: string) => page().getByLabelText(label) as HTMLInputElement;
const question = (id: keyof typeof T.questions) => page().queryByRole("group", { name: T.questions[id] });
const shownQuestions = () => [...document.querySelectorAll(".family-question legend")].map((legend) => legend.textContent);
const rows = () => [...document.querySelectorAll(".family-table tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

function show() {
  return render(<MemoryRouter><FaraidCalculator /></MemoryRouter>);
}

function answer(id: keyof typeof T.questions, yes: boolean) {
  act(() => {
    fireEvent.click(within(question(id)!).getByLabelText(yes ? T.yes : T.no));
  });
}

function change(label: string, value: string) {
  act(() => {
    fireEvent.change(field(label), { target: { value } });
  });
}

describe("the Faraid page", () => {
  it("starts with an example family, the school and order notes, the advice note and two questions", () => {
    show();
    for (const words of [T.school, T.order, T.advice]) expect(text()).toContain(words);
    expect(field(T.fields.estate).value).toBe("1250000");
    expect(field(T.fields.wives).value).toBe("1");
    expect(field(T.fields.sons).value).toBe("2");
    expect(page().queryByLabelText(T.fields.husband)).toBeNull();
    expect(shownQuestions()).toEqual([T.questions.grandparents, T.questions.specialCase]);
    expect(text()).toContain(T.answerQuestions);
    expect(document.querySelector(".family-table")).toBeNull();
    expect(text()).not.toMatch(BAD_TEXT);
    expect(text()).not.toMatch(/AAOIFI|\bstandard\b/i);
  });

  it("answering no shows the shares: wife 1/8, each son 7/20, daughter 7/40 of 1,200,000.00", () => {
    show();
    answer("grandparents", false);
    answer("specialCase", false);
    expect(text()).toContain("1,200,000.00");
    expect(rows()).toEqual([
      ["Wife", "1", "1/8", "12.50%", "150,000.00", "150,000.00", "One eighth, because the person who died had children."],
      ["Son", "2", "7/20", "35.00%", "420,000.00", "840,000.00", "What is left after the fixed shares; each son gets twice a daughter's share."],
      ["Daughter", "1", "7/40", "17.50%", "210,000.00", "210,000.00", "What is left after the fixed shares; each daughter gets half a son's share."],
    ]);
    expect(text()).toContain(T.rounding);
  });

  it("questions follow the family: a woman, husband and father hides the remote and grandparent questions as the rules say", () => {
    show();
    act(() => {
      fireEvent.change(field(T.fields.deceased), { target: { value: "woman" } });
    });
    expect(page().queryByLabelText(T.fields.wives)).toBeNull();
    change(T.fields.sons, "0");
    expect(shownQuestions()).toEqual([T.questions.sonsChildren, T.questions.grandparents, T.questions.remoteRelatives, T.questions.specialCase]);
    change(T.fields.father, "1");
    change(T.fields.mother, "1");
    expect(shownQuestions()).toEqual([T.questions.sonsChildren, T.questions.specialCase]);
  });

  it("a yes to a shown question: not supported, ask a scholar, no table", () => {
    show();
    answer("grandparents", true);
    answer("specialCase", false);
    expect(page().getByRole("alert").textContent).toBe(`${T.notSupported}${T.reasons.grandparents}`);
    expect(document.querySelector(".family-table")).toBeNull();
    expect((page().getByRole("button", { name: /^Export PDF$/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("only a spouse: not supported", () => {
    show();
    change(T.fields.sons, "0");
    change(T.fields.daughters, "0");
    for (const id of ["sonsChildren", "grandparents", "remoteRelatives", "specialCase"] as const) answer(id, false);
    expect(page().getByRole("alert").textContent).toContain(T.reasons.onlySpouse);
  });

  it("the bequest: refused without the box, capped above one third with a note", () => {
    show();
    answer("grandparents", false);
    answer("specialCase", false);
    change(T.fields.bequest, "500000");
    expect(page().getByRole("alert").textContent).toContain(T.reasons.bequestToHeir);
    act(() => {
      fireEvent.click(field(T.fields.bequestNotToHeir));
    });
    expect(text()).toContain(T.bequestCapped);
    expect(text()).toContain("400,000.00");
    expect(text()).toContain("800,000.00");
  });

  it("awl and radd notes", () => {
    show();
    change(T.fields.sons, "0");
    change(T.fields.daughters, "2");
    change(T.fields.father, "1");
    change(T.fields.mother, "1");
    for (const id of ["sonsChildren", "specialCase"] as const) answer(id, false);
    expect(text()).toContain(T.awl);
    expect(rows().map((row) => row[2])).toEqual(["1/9", "8/27", "4/27", "4/27"]);
    change(T.fields.father, "0");
    change(T.fields.daughters, "1");
    for (const id of ["grandparents", "remoteRelatives"] as const) answer(id, false);
    expect(text()).toContain(T.radd);
  });

  it("nothing to share and broken input", () => {
    show();
    change(T.fields.debts, "2000000");
    expect(text()).toContain(T.nothing);
    change(T.fields.debts, "40000");
    change(T.fields.wives, "5");
    expect(page().getByRole("alert").textContent).toContain(T.errors.counts);
  });

  it("Save to Vault saves the inputs and the summary results; the exports are the report of what was saved", async () => {
    show();
    answer("grandparents", false);
    answer("specialCase", false);
    const deal = persisted(await saveToVault());
    expect(deal.calculator_type).toBe("Faraid");
    expect(deal.inputs).toEqual({
      deceased: "man", estate: 1250000, funeralCosts: 10000, debts: 40000, bequest: 0, bequestNotToHeir: false,
      husband: 0, wives: 1, sons: 2, daughters: 1, father: 0, mother: 0, fullBrothers: 0, fullSisters: 0, school: "hanafi", rulesVersion: 1,
    });
    expect(Object.keys(deal.results)).toEqual(["netEstate", "bequestUsed", "shared", "bequestCapped", "awl", "radd", "shares"]);
    expect(deal.results).toMatchObject({ netEstate: 1200000, bequestUsed: 0, shared: 1200000, awl: false, radd: false });
    const out = await clickExports();
    const expected = faraidReport(deal.inputs, deal.results);
    expect({ ...out.pdf, fileName: undefined }).toEqual({ ...expected, fileName: undefined });
    expect(captured.csv.at(-1)?.calculator).toBe("faraid");
  });
});
