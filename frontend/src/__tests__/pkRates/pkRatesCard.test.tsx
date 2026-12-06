/**
 * PK-1A: the "Pakistan rates (for reference)" card on its own, with SAMPLE values only.
 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PkRatesCard from "../../components/PkRatesCard";
import { PK_RATES_TEXT as T } from "../../lib/pkRates";
import type { PkRatesData } from "../../lib/pkRatesData";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { NO_STANDARD, SAMPLE_NONE_SET, SAMPLE_PK_RATES, SAMPLE_SOURCE } from "./samplePkRates";

const TODAY = "2026-01-15"; // policy 14 days old, KIBOR 5 days old
const text = () => document.body.textContent ?? "";
const useButtons = () => page().queryAllByRole("button", { name: T.use }) as HTMLButtonElement[];
const describedBy = (button: HTMLElement) => document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;
const count = (needle: string) => text().split(needle).length - 1;

function show(props: Partial<Parameters<typeof PkRatesCard>[0]> = {}) {
  return render(<PkRatesCard data={SAMPLE_PK_RATES} today={TODAY} {...props} />);
}

describe("the card with SAMPLE values", () => {
  it("shows every row with its value, offer and bid, as-of date, source and the notes", () => {
    show({ onUse: () => undefined });
    expect(page().getByRole("region", { name: T.heading })).toBeTruthy();
    expect(page().getByRole("heading", { level: 3, name: T.heading })).toBeTruthy();
    for (const words of [
      T.intro, "Policy rate", "1.11% a year", "As of 1 Jan 2026", T.policyNote,
      "KIBOR 3 months", "Offer: 2.22% a year", "Bid: 2.00% a year",
      "KIBOR 6 months", "Offer: 3.33% a year", "Bid: 3.00% a year",
      "KIBOR 12 months", "Offer: 4.44% a year", "Bid: 4.00% a year",
      "As of 10 Jan 2026", T.advice,
    ]) expect(text()).toContain(words);
    expect(count(`Source: ${SAMPLE_SOURCE}`)).toBe(4);
    expect(count("As of 10 Jan 2026")).toBe(3);
    expect(text()).not.toContain("days old");
    expect(text()).not.toMatch(BAD_TEXT);
    expect(text()).not.toMatch(NO_STANDARD);
  });

  it("three Use this rate buttons, one per KIBOR row, none for the policy rate; each passes the OFFER", () => {
    const onUse = vi.fn();
    show({ onUse });
    const buttons = useButtons();
    expect(buttons.map(describedBy)).toEqual(["KIBOR 3 months", "KIBOR 6 months", "KIBOR 12 months"]);
    fireEvent.click(buttons[1]);
    expect(onUse).toHaveBeenLastCalledWith("3.33");
    fireEvent.click(buttons[0]);
    expect(onUse).toHaveBeenLastCalledWith("2.22");
    fireEvent.click(buttons[2]);
    expect(onUse).toHaveBeenLastCalledWith("4.44");
    expect(onUse).toHaveBeenCalledTimes(3);
    for (const button of buttons) {
      expect(button.getAttribute("type")).toBe("button");
      expect(button.classList.contains("go")).toBe(false);
    }
  });

  it("without onUse it is a reference only: no buttons and no hint", () => {
    show({ place: "mortgage" });
    expect(useButtons()).toHaveLength(0);
    expect(text()).not.toContain(T.mortgageHint);
  });

  it("disabled: every button is disabled and does nothing", () => {
    const onUse = vi.fn();
    show({ onUse, disabled: true });
    expect(useButtons().map((button) => button.disabled)).toEqual([true, true, true]);
    fireEvent.click(useButtons()[0]);
    expect(onUse).not.toHaveBeenCalled();
  });

  it("the hint and the examples note follow the page", () => {
    show({ onUse: () => undefined, place: "mortgage" });
    expect(text()).toContain(T.mortgageHint);
    expect(text()).not.toContain(T.riskLabSampleNote);
    cleanup();
    show({ onUse: () => undefined, place: "riskLab" });
    expect(text()).toContain(T.riskLabHint);
    expect(text()).toContain(T.riskLabSampleNote);
    expect(T.riskLabSampleNote).toBe("The starting values on this tab are examples, not today's rates.");
    cleanup();
    show({ onUse: () => undefined });
    expect(text()).not.toContain(T.mortgageHint);
    expect(text()).not.toContain(T.riskLabSampleNote);
  });
});

describe("old rates", () => {
  it("KIBOR older than 14 days: a warning on each KIBOR row; the buttons stay", () => {
    show({ onUse: () => undefined, today: "2026-01-25" });
    expect(count("This rate is more than 14 days old. Look for a newer rate before you use it.")).toBe(3);
    expect(text()).not.toContain("more than 90 days old");
    expect(useButtons()).toHaveLength(3);
  });

  it("exactly 14 days is not old", () => {
    show({ onUse: () => undefined, today: "2026-01-24" });
    expect(text()).not.toContain("days old");
  });

  it("the policy rate is old only after 90 days", () => {
    show({ today: "2026-04-01" });
    expect(text()).not.toContain("more than 90 days old");
    cleanup();
    show({ today: "2026-04-02" });
    expect(count("This rate is more than 90 days old. Look for a newer rate before you use it.")).toBe(1);
  });
});

describe("missing or wrong data", () => {
  it("nothing set: one line, Not set yet on every row, no buttons, no dates", () => {
    show({ onUse: () => undefined, data: SAMPLE_NONE_SET });
    expect(text()).toContain(T.noneSet);
    expect(count(T.notSet)).toBe(4);
    expect(useButtons()).toHaveLength(0);
    expect(text()).not.toContain("As of");
    expect(text()).not.toContain("Source:");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("a date after today: the row explains and has no button; the others still work", () => {
    const data: PkRatesData = { ...SAMPLE_PK_RATES, kibor: SAMPLE_PK_RATES.kibor.map((row) => (row.months === 3 ? { ...row, asOf: "2026-02-01" } : row)) };
    show({ onUse: () => undefined, data });
    expect(count(T.badDate)).toBe(1);
    expect(useButtons().map(describedBy)).toEqual(["KIBOR 6 months", "KIBOR 12 months"]);
  });

  it("a bid above the offer: the row explains and has no button", () => {
    const data: PkRatesData = { ...SAMPLE_PK_RATES, kibor: SAMPLE_PK_RATES.kibor.map((row) => (row.months === 12 ? { ...row, bid: 5 } : row)) };
    show({ onUse: () => undefined, data });
    expect(count(T.badNumbers)).toBe(1);
    expect(useButtons().map(describedBy)).toEqual(["KIBOR 3 months", "KIBOR 6 months"]);
  });

  it("a bid not set still shows the offer and the button", () => {
    const data: PkRatesData = { ...SAMPLE_PK_RATES, kibor: SAMPLE_PK_RATES.kibor.map((row) => (row.months === 6 ? { ...row, bid: null } : row)) };
    show({ onUse: () => undefined, data });
    expect(text()).toContain("Bid: not set yet");
    expect(useButtons()).toHaveLength(3);
  });

  it("showCard false (the kill switch) shows nothing at all", () => {
    const { container } = show({ onUse: () => undefined, data: { ...SAMPLE_PK_RATES, showCard: false } });
    expect(container.innerHTML).toBe("");
  });
});

describe("plain markup that cannot clash with the pages' own fields and messages", () => {
  it("no form, label, aria-label, alert, status or note, article, table or list", () => {
    show({ onUse: () => undefined, place: "riskLab", today: "2026-01-25" });
    for (const role of ["alert", "status", "note", "table", "list", "article"]) expect(page().queryAllByRole(role)).toHaveLength(0);
    for (const selector of ["form", "label", "input", "[aria-label]", "article", "table", "ul", "ol", "dl", ".go", ".risk-card", ".risk-stale"]) {
      expect(document.querySelectorAll(selector)).toHaveLength(0);
    }
    expect(document.querySelectorAll("h2")).toHaveLength(0);
  });
});
