import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import ComparePage from "../../features/phase18/pages/ComparePage";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { mortgageScheduleColumns } from "../../lib/glossary";
import {
  earlyPayoff,
  extraInputErrors,
  extraRequestedAt,
  homeFinanceExtrasSchedule,
  homeFinanceFloatingSchedule,
  homeFinanceLevelSchedule,
  homeFinanceSchedule,
  yearlyRentRates,
  type ExtraPayments,
  type PaymentMethod,
} from "../../lib/homeFinance";
import { captured } from "../helpers/capture";
import { clickExports, runCalculator, saveToVault, screenMetric, screenTableRows, spec, type Inputs } from "../helpers/calculators";
import { renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT, excelDisplay } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/**
 * Phase 144C: extra payments on the Islamic Mortgage page (Ijara and Diminishing Musharakah).
 * Every expected value was checked outside the app two ways (floating point in JavaScript, exact
 * fractions in Python) before these tests were written.
 */

const COMPARE_LINE = "Early payoff and extra payments are not included here.";
const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = () => document.body.textContent ?? "";
const rising = (years: number) => Array.from({ length: years }, (_, index) => 3 + 0.5 * index);
const fill = (years: number, rate: number) => Array.from({ length: years }, () => rate);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const once = (month: number, amount: number, mode: ExtraPayments["mode"] = "term"): ExtraPayments => ({ once: { month, amount }, yearly: 0, mode });
const yearly = (amount: number, mode: ExtraPayments["mode"] = "term"): ExtraPayments => ({ once: null, yearly: amount, mode });
const NONE: ExtraPayments = { once: null, yearly: 0, mode: "term" };

// ---------------- The maths ----------------

type Case = [string, number, number, number, number[] | "rising", PaymentMethod, ExtraPayments, (string | number)[]];
// name, price, down %, years, rates (or rising KIBOR + 1.5), method, extras,
// [months, payment after the extra (the regular payment of the month after it), last payment,
//  extras paid, total rent, rent saved, total paid]
const CASES: Case[] = [
  ["Defaults Equal, once 10,000 at m12, Reduce term", 300000, 20, 25, [5], "equal", once(12, 10000),
    [288, "1,718.33", "401.67", "10,000.00", "138,740.00", "11,760.00", "438,740.00"]],
  ["Defaults Equal, once 10,000 at m12, Reduce payment", 300000, 20, 25, [5], "equal", once(12, 10000, "payment"),
    [300, "1,683.61", "768.47", "10,000.00", "144,479.17", "6,020.83", "444,479.17"]],
  ["Defaults Level, once 10,000 at m12, Reduce term", 300000, 20, 25, [5], "level", once(12, 10000),
    [278, "1,403.02", "612.94", "10,000.00", "159,249.48", "21,654.14", "459,249.48"]],
  ["Defaults Level, once 10,000 at m12, Reduce payment", 300000, 20, 25, [5], "level", once(12, 10000, "payment"),
    [300, "1,343.33", "1,341.11", "10,000.00", "173,713.06", "7,190.56", "473,713.06"]],
  ["Defaults Equal, yearly 5,000, Reduce term", 300000, 20, 25, [5], "equal", yearly(5000),
    [200, "1,739.17", "803.33", "80,000.00", "101,000.00", "49,500.00", "401,000.00"]],
  ["Defaults Level, yearly 5,000, Reduce term", 300000, 20, 25, [5], "level", yearly(5000),
    [194, "1,403.02", "1,018.90", "80,000.00", "111,801.76", "69,101.86", "411,801.76"]],
  ["Defaults Level, yearly 5,000, Reduce payment", 300000, 20, 25, [5], "level", yearly(5000, "payment"),
    [276, "1,373.17", "198.15", "114,516.51", "138,297.63", "42,605.99", "438,297.63"]],
  ["Defaults Level, once 1,000,000 at m60 (more than owed)", 300000, 20, 25, [5], "level", once(60, 1000000),
    [60, "-", "1,403.02", "212,592.16", "56,773.36", "124,130.26", "356,773.36"]],
  ["0% rate Equal, once 10,000 at m12, Reduce term", 300000, 20, 25, [0], "equal", once(12, 10000),
    [288, "800.00", "400.00", "10,000.00", "0.00", "0.00", "300,000.00"]],
  ["50,000, 10% down, 3%, 1 yr Level, once 5,000 at m6, Reduce payment", 50000, 10, 1, [3], "level", once(6, 5000, "payment"),
    [12, "2,970.57", "2,970.58", "5,000.00", "690.75", "43.82", "50,690.75"]],
  ["Defaults Level rising KIBOR, yearly 5,000, Reduce term", 300000, 20, 25, "rising", "level", yearly(5000),
    [197, "1,396.62", "1,459.96", "80,000.00", "167,602.24", "192,543.32", "467,602.24"]],
  ["1e12, 0% down, 50%, 1 yr Level, once 1e11 at m6, Reduce term", 1e12, 0, 1, [50], "level", once(6, 1e11),
    [11, "107,585,118,538.98", "88,223,530,329.42", "100,000,000,000.00", "264,074,715,719.22", "26,946,706,748.55", "1,264,074,715,719.22"]],
];

const ratesFor = (rates: number[] | "rising", years: number) =>
  rates === "rising" ? yearlyRentRates(rising(years), 1.5) : fill(years, rates[0]);

describe("homeFinanceExtrasSchedule (the checked values)", () => {
  it.each(CASES)("%s", (_, price, down, years, rateSpec, method, extras, expected) => {
    const financed = price * (1 - down / 100);
    const downAmount = price * down / 100;
    const rates = ratesFor(rateSpec, years);
    const rows = homeFinanceExtrasSchedule(financed, rates, years, method, extras);
    const plain = homeFinanceFloatingSchedule(financed, rates, years, method);
    const regular = (index: number) => rows[index].payment - rows[index].extra;
    const afterIndex = extras.once ? extras.once.month : 12;
    const rent = sum(rows.map((row) => row.rent));
    expect([
      rows.length,
      afterIndex < rows.length ? money(regular(afterIndex)) : "-",
      money(regular(rows.length - 1)),
      money(sum(rows.map((row) => row.extra))),
      money(rent),
      money(sum(plain.map((row) => row.rent)) - rent),
      money(downAmount + financed + rent),
    ]).toEqual(expected);
    // The unit purchases (with the extras) add up to the financed amount; the last balance is 0.00.
    expect(money(sum(rows.map((row) => row.unit)))).toBe(money(financed));
    expect(money(rows.at(-1)!.balance)).toBe("0.00");
    // Every row adds up: payment = unit (with the extra) + rent; never a negative or broken value.
    for (const row of rows) {
      expect(money(row.payment)).toBe(money(row.unit + row.rent));
      expect(row.extra).toBeGreaterThanOrEqual(0);
      expect(row.balance).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.payment)).toBe(true);
    }
  });

  it("no extra payment is made in the last month, and never more than the remaining share", () => {
    const rows = homeFinanceExtrasSchedule(240000, fill(1, 5), 1, "equal", yearly(5000));
    expect(rows).toHaveLength(12);
    expect(rows.every((row) => row.extra === 0)).toBe(true);
    const cut = homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "equal", once(60, 1000000));
    expect(cut).toHaveLength(60);
    expect(money(cut[59].extra)).toBe("192,000.00");
    expect(cut[59].balance).toBe(0);
  });

  it("Reduce payment: Equal's unit becomes the remaining share / the months left; Level's term stays", () => {
    const equal = homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "equal", once(12, 10000, "payment"));
    expect(money(equal[12].unit)).toBe(money((240000 - 12 * 800 - 10000) / 288));
    const level = homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "level", once(12, 10000, "payment"));
    expect(level).toHaveLength(300);
  });

  it.each([
    ["Equal, fixed 5%", fill(25, 5), "equal"],
    ["Level, fixed 5%", fill(25, 5), "level"],
    ["Equal, rising KIBOR", yearlyRentRates(rising(25), 1.5), "equal"],
    ["Level, rising KIBOR", yearlyRentRates(rising(25), 1.5), "level"],
    ["Level, 0%", fill(25, 0), "level"],
  ] as const)("no extra payments: exactly the 144A schedule (%s)", (_, rates, method) => {
    const rows = homeFinanceExtrasSchedule(240000, [...rates], 25, method, NONE);
    const plain = homeFinanceFloatingSchedule(240000, [...rates], 25, method);
    expect(rows.map(({ extra: _e, ...row }) => row)).toEqual(plain);
    expect(rows.every((row) => row.extra === 0)).toBe(true);
  });

  it("no extra payments at a fixed rate: exactly today's Equal and Level schedules", () => {
    const strip = (rows: ReturnType<typeof homeFinanceExtrasSchedule>) => rows.map(({ extra: _e, ...row }) => row);
    expect(strip(homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "equal", NONE))).toEqual(homeFinanceSchedule(240000, 5, 25, "Ijara"));
    expect(strip(homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "level", NONE))).toEqual(homeFinanceLevelSchedule(240000, 5, 25));
    // An unusable extra (0, negative, NaN) is the same as none.
    for (const bad of [0, -5, Number.NaN]) {
      expect(strip(homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "level", once(12, bad)))).toEqual(homeFinanceLevelSchedule(240000, 5, 25));
    }
  });

  it("an unusable term or rate gives no rows", () => {
    expect(homeFinanceExtrasSchedule(240000, [], 25, "equal", once(12, 1000))).toEqual([]);
    expect(homeFinanceExtrasSchedule(240000, [Number.NaN], 1, "level", once(6, 1000))).toEqual([]);
    expect(homeFinanceExtrasSchedule(240000, [5], 0, "equal", once(6, 1000))).toEqual([]);
  });

  it("extraRequestedAt: the one-time month, months 12, 24 ..., never the last month", () => {
    const both: ExtraPayments = { once: { month: 24, amount: 1000 }, yearly: 500, mode: "term" };
    expect([1, 12, 23, 24, 36, 300].map((month) => extraRequestedAt(both, month, 300))).toEqual([0, 500, 0, 1500, 500, 0]);
    expect(extraRequestedAt(yearly(500), 12, 12)).toBe(0);
  });
});

describe("extraInputErrors", () => {
  const errors = (onceText: string, onceMonth: string, yearlyText: string, years = 25) =>
    extraInputErrors({ once: onceText, onceMonth, yearly: yearlyText }, years);
  it("usable values: no message", () => {
    expect(errors("10000", "12", "")).toEqual([]);
    expect(errors("", "", "5000")).toEqual([]);
    expect(errors("10000", "1", "5000")).toEqual([]);
    expect(errors("10000", "299", "")).toEqual([]);
    // A month typed with no one-time amount is ignored.
    expect(errors("", "999", "5000")).toEqual([]);
  });
  it.each([
    ["both blank", " ", "", "", 25, ["Enter a one-time or yearly extra payment."]],
    ["one-time 0", "0", "12", "", 25, ["An extra payment must be above 0."]],
    ["one-time negative", "-100", "12", "", 25, ["An extra payment must be above 0."]],
    ["yearly 0", "", "", "0", 25, ["An extra payment must be above 0."]],
    ["yearly negative", "", "", "-5", 25, ["An extra payment must be above 0."]],
    ["both 0: one message", "0", "12", "0", 25, ["An extra payment must be above 0."]],
    ["no month", "10000", "", "", 25, ["Enter the month of the one-time extra payment."]],
    ["month 0", "10000", "0", "", 25, ["The month of the one-time extra payment must be from 1 to 299."]],
    ["month 300 (the last month)", "10000", "300", "", 25, ["The month of the one-time extra payment must be from 1 to 299."]],
    ["month 12.5", "10000", "12.5", "", 25, ["The month of the one-time extra payment must be from 1 to 299."]],
    ["month 12 on a 1-year term", "10000", "12", "", 1, ["The month of the one-time extra payment must be from 1 to 11."]],
    ["0 and no month", "0", "", "", 25, ["An extra payment must be above 0.", "Enter the month of the one-time extra payment."]],
    ["the term not usable: no month range", "10000", "999", "", 50, []],
  ] as const)("%s", (_, onceText, onceMonth, yearlyText, years, expected) => {
    expect(errors(onceText, onceMonth, yearlyText, years)).toEqual(expected);
  });
});

// ---------------- On the page ----------------

const mortgage = (type: string, extra: Partial<Inputs> = {}): Inputs =>
  ({ price: "300000", down: "20", rate: "5", years: "25", type, ...extra });
const toggle = () => page().queryByRole("button", { name: "Extra payments" }) as HTMLButtonElement | null;
const field = (label: RegExp) => page().queryByLabelText(label) as HTMLInputElement | null;
const ONCE = /^One-time extra payment/;
const ONCE_MONTH = /^Month of one-time extra payment/;
const YEARLY = /^Yearly extra payment/;
const setField = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
type Extras = { once?: string; month?: string; yearly?: string; mode?: "Reduce term" | "Reduce payment" };
function useExtras({ once: onceText, month, yearly: yearlyText, mode }: Extras) {
  act(() => {
    fireEvent.click(toggle()!);
  });
  act(() => {
    if (onceText !== undefined) setField(ONCE, onceText);
    if (month !== undefined) setField(ONCE_MONTH, month);
    if (yearlyText !== undefined) setField(YEARLY, yearlyText);
  });
  if (mode) chooseMode(mode);
}
const chooseMode = (mode: "Reduce term" | "Reduce payment") => act(() => {
  fireEvent.click(within(page().getByRole("group", { name: "After an extra payment" })).getByRole("button", { name: mode }));
});
const chooseLevel = () => act(() => {
  fireEvent.click(within(page().getByRole("group", { name: "Payment method" })).getByRole("button", { name: "Level monthly payment" }));
});
function chooseRisingFloating() {
  act(() => {
    fireEvent.click(within(page().getByRole("group", { name: "Rent basis" })).getByRole("button", { name: "Floating (KIBOR + margin)" }));
  });
  act(() => {
    setField(/^Starting KIBOR/, "3");
    setField(/^Margin over KIBOR/, "1.5");
    rising(25).slice(1).forEach((value, index) => setField(new RegExp(`^KIBOR year ${index + 2} \\(`), String(value)));
  });
}
function payOffAt(month: string) {
  act(() => {
    fireEvent.click(page().getByRole("button", { name: "Early payoff" }));
  });
  act(() => {
    setField(/^Early payoff month/, month);
  });
}
const messages = () => [...document.querySelectorAll("ul.mortgage-validation-list li")].map((li) => li.textContent);
const section = () => page().queryByRole("region", { name: "Extra payments" });
const heading = () => document.querySelector(".mortgage-schedule-section .mortgage-schedule-heading span")!.textContent;
const columns = () => [...document.querySelectorAll("table.cashflow-table thead th")].map((th) => th.textContent);
const CARDS = ["First monthly payment", "Last monthly payment", "Total rent", "Total paid"];
const cut = (month: number, amount: string) =>
  `The extra payment in month ${month} was cut to ${amount}, the whole remaining share; the home is fully yours at month ${month}.`;

describe("the Extra payments toggle and fields", () => {
  it.each(["Diminishing Musharakah", "Ijara"])("%s: off by default; the page is exactly as before", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type));
    expect(toggle()!.getAttribute("aria-pressed")).toBe("false");
    expect(toggle()!.getAttribute("type")).toBe("button");
    expect(toggle()!.classList.contains("go")).toBe(false);
    for (const label of [ONCE, ONCE_MONTH, YEARLY]) expect(field(label)).toBeNull();
    expect(section()).toBeNull();
    expect(columns()).toHaveLength(5);
    expect(screenTableRows()[0]).toHaveLength(5);
    expect(document.querySelectorAll("button.go")).toHaveLength(1);
    expect(text()).not.toContain("Extra payments made");
    for (const label of Object.values(spec("Islamic Mortgage").fields)) expect(page().getAllByLabelText(label)).toHaveLength(1);
  });

  it("Murabaha: no toggle; a choice made on Diminishing Musharakah is kept and comes back", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useExtras({ once: "10000", month: "12" });
    expect(screenMetric("Total paid")).toBe("438,740.00");
    act(() => {
      setField(spec("Islamic Mortgage").fields.type, "Murabaha");
    });
    expect(toggle()).toBeNull();
    expect(field(ONCE)).toBeNull();
    expect(section()).toBeNull();
    expect(columns()).toHaveLength(5);
    expect(screenMetric("Total paid")).toBe("600,000.00");
    expect(heading()).toBe("300 monthly payments");
    act(() => {
      setField(spec("Islamic Mortgage").fields.type, "Diminishing Musharakah");
    });
    expect(toggle()!.getAttribute("aria-pressed")).toBe("true");
    expect(field(ONCE)!.value).toBe("10000");
    expect(screenMetric("Total paid")).toBe("438,740.00");
  });

  it("turning it on shows the fields and Reduce term (on); blank: one message, no results, Save off; off brings the page back", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    act(() => {
      fireEvent.click(toggle()!);
    });
    expect(toggle()!.getAttribute("aria-pressed")).toBe("true");
    for (const label of [ONCE, ONCE_MONTH, YEARLY]) expect(field(label)).not.toBeNull();
    const group = within(page().getByRole("group", { name: "After an extra payment" }));
    for (const [name, pressed] of [["Reduce term", "true"], ["Reduce payment", "false"]]) {
      const button = group.getByRole("button", { name });
      expect([button.getAttribute("aria-pressed"), button.getAttribute("type"), button.classList.contains("go")]).toEqual([pressed, "button", false]);
    }
    expect(text()).toContain("Paid at the end of months 12, 24 and so on, never in the last month.");
    expect(messages()).toEqual(["Enter a one-time or yearly extra payment."]);
    expect(document.querySelector(".special-calculator-summary")).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      fireEvent.click(toggle()!);
    });
    expect(field(ONCE)).toBeNull();
    expect(messages()).toEqual([]);
    expect(screenMetric("Total paid")).toBe("450,500.00");
  });

  it.each([
    ["one-time 0", { once: "0", month: "12" }, "25", ["An extra payment must be above 0."]],
    ["yearly negative", { yearly: "-5" }, "25", ["An extra payment must be above 0."]],
    ["no month", { once: "10000" }, "25", ["Enter the month of the one-time extra payment."]],
    ["month 300", { once: "10000", month: "300" }, "25", ["The month of the one-time extra payment must be from 1 to 299."]],
    ["month 12.5", { once: "10000", month: "12.5" }, "25", ["The month of the one-time extra payment must be from 1 to 299."]],
    ["month 12 on a 1-year term", { once: "10000", month: "12" }, "1", ["The month of the one-time extra payment must be from 1 to 11."]],
  ] as const)("%s: the message, no results", async (_, extras, years, expected) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { years }));
    useExtras(extras);
    expect(messages()).toEqual(expected);
    expect(section()).toBeNull();
    expect((document.querySelector("button.go") as HTMLButtonElement).disabled).toBe(true);
  });

  it("the 143A messages still come first, then the extra payment message", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useExtras({ once: "0", month: "12" });
    act(() => {
      setField(spec("Islamic Mortgage").fields.years, "50");
    });
    expect(messages()).toEqual(["The tenure must be a whole number of years, from 1 to 40.", "An extra payment must be above 0."]);
  });
});

describe("extra payments on the page", () => {
  it("defaults, Equal, once 10,000 at month 12, Reduce term: cards, section, column, heading", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useExtras({ once: "10000", month: "12" });
    expect(CARDS.map(screenMetric)).toEqual(["1,800.00", "401.67", "138,740.00", "438,740.00"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Term"].map(screenMetric)).toEqual(["10,000.00", "11,760.00", "288 months (12 fewer)"]);
    expect(text()).not.toContain("Monthly payment after the extra payment");
    expect(heading()).toBe("288 monthly payments");
    const c = mortgageScheduleColumns("Diminishing Musharakah");
    expect(columns()).toEqual([c.month, c.payment, "Extra payment", c.principal, c.profit, c.balance]);
    const rows = screenTableRows();
    expect(rows).toHaveLength(288);
    expect(rows[11].slice(1, 3)).toEqual(["11,763.33", "10,000.00"]);
    expect(rows[12].slice(1, 3)).toEqual(["1,718.33", "0.00"]);
    expect(rows.at(-1)!.at(-1)).toBe("0.00");
    // At a fixed rent the two rate cards stay exactly as before.
    expect(["Annual rate (monthly compounding)", "True effective annual rate"].map(screenMetric)).toEqual(["5.00%", "5.12%"]);
    expect(text()).toContain("Extra payments are included in that month's payment and unit purchase.");
    expect(text()).not.toContain("was cut to");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("defaults, Equal, Reduce payment: the payment after the extra payment, no Term card", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useExtras({ once: "10000", month: "12", mode: "Reduce payment" });
    expect(CARDS.map(screenMetric)).toEqual(["1,800.00", "768.47", "144,479.17", "444,479.17"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Monthly payment after the extra payment"].map(screenMetric))
      .toEqual(["10,000.00", "6,020.83", "1,683.61"]);
    expect(text()).not.toContain("months (");
    expect(heading()).toBe("300 monthly payments");
  });

  it.each([
    ["once, Reduce term", { once: "10000", month: "12" }, ["1,403.02", "612.94", "159,249.48", "459,249.48"], ["10,000.00", "21,654.14"], "278 months (22 fewer)", "1,403.02"],
    ["once, Reduce payment", { once: "10000", month: "12", mode: "Reduce payment" }, ["1,403.02", "1,341.11", "173,713.06", "473,713.06"], ["10,000.00", "7,190.56"], "1,343.33", "1,343.33"],
    ["yearly, Reduce term", { yearly: "5000" }, ["1,403.02", "1,018.90", "111,801.76", "411,801.76"], ["80,000.00", "69,101.86"], "194 months (106 fewer)", "1,403.02"],
  ] as const)("defaults, Level, %s", async (_, extras, cards, extraCards, third, rowThirteen) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    useExtras(extras);
    expect(CARDS.map(screenMetric)).toEqual(cards);
    expect(["Extra payments made", "Rent saved by extra payments"].map(screenMetric)).toEqual(extraCards);
    expect(screenMetric("mode" in extras ? "Monthly payment after the extra payment" : "Term")).toBe(third);
    expect(screenTableRows()[12][1]).toBe(rowThirteen);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("defaults, Level, yearly 5,000, Reduce payment: the year-23 extra is cut to 4,516.51 (276 months)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    useExtras({ yearly: "5000", mode: "Reduce payment" });
    expect(CARDS.map(screenMetric)).toEqual(["1,403.02", "198.15", "138,297.63", "438,297.63"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Monthly payment after the extra payment"].map(screenMetric))
      .toEqual(["114,516.51", "42,605.99", "1,373.17"]);
    expect(heading()).toBe("276 monthly payments");
    expect(text()).toContain(cut(276, "4,516.51"));
  });

  it("defaults, Level, once 1,000,000 at month 60: cut to 212,592.16, the whole remaining share", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    useExtras({ once: "1000000", month: "60" });
    expect(CARDS.map(screenMetric)).toEqual(["1,403.02", "1,403.02", "56,773.36", "356,773.36"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Term"].map(screenMetric)).toEqual(["212,592.16", "124,130.26", "60 months (240 fewer)"]);
    expect(text()).toContain(cut(60, "212,592.16"));
    const rows = screenTableRows();
    expect(rows).toHaveLength(60);
    expect(rows[59].slice(1, 3)).toEqual(["213,995.18", "212,592.16"]);
    expect(rows[59].at(-1)).toBe("0.00");
    // Diminishing Musharakah: the home is fully the customer's at month 60.
    expect(screenMetric("Ownership after 5 / 10 / 15 years")).toBe("100.00% / 100.00% (term ended) / 100.00% (term ended)");
  });

  it("0% rate, Equal, once 10,000 at month 12", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah", { rate: "0" }));
    useExtras({ once: "10000", month: "12" });
    expect(CARDS.map(screenMetric)).toEqual(["800.00", "400.00", "0.00", "300,000.00"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Term"].map(screenMetric)).toEqual(["10,000.00", "0.00", "288 months (12 fewer)"]);
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("50,000 / 10% / 3% / 1 year, Level, once 5,000 at month 6, Reduce payment", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara", { price: "50000", down: "10", rate: "3", years: "1" }));
    chooseLevel();
    useExtras({ once: "5000", month: "6", mode: "Reduce payment" });
    expect(CARDS.map(screenMetric)).toEqual(["3,811.22", "2,970.58", "690.75", "50,690.75"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Monthly payment after the extra payment"].map(screenMetric))
      .toEqual(["5,000.00", "43.82", "2,970.57"]);
  });

  it("1,000,000,000,000 at 50%, 1 year, Level, once 100,000,000,000 at month 6", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara", { price: "1000000000000", down: "0", rate: "50", years: "1" }));
    chooseLevel();
    useExtras({ once: "100000000000", month: "6" });
    expect(CARDS.slice(1).map(screenMetric)).toEqual(["88,223,530,329.42", "264,074,715,719.22", "1,264,074,715,719.22"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Term"].map(screenMetric))
      .toEqual(["100,000,000,000.00", "26,946,706,748.55", "11 months (1 fewer)"]);
    expect(screenTableRows()[6][1]).toBe("107,585,118,538.98");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  async function risingLevelYearly() {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    chooseRisingFloating();
    useExtras({ yearly: "5000" });
  }

  it("floating rent (rising KIBOR), Level, yearly 5,000, Reduce term: the cards", async () => {
    await risingLevelYearly();
    expect(CARDS.slice(1).map(screenMetric)).toEqual(["1,459.96", "167,602.24", "467,602.24"]);
    expect(["Extra payments made", "Rent saved by extra payments", "Term"].map(screenMetric))
      .toEqual(["80,000.00", "192,543.32", "197 months (103 fewer)"]);
  });

  it("floating rent (rising KIBOR), Level, yearly 5,000, Reduce term: the schedule and the rate range", async () => {
    await risingLevelYearly();
    expect(screenTableRows()[12][1]).toBe("1,396.62");
    expect(screenMetric("Rent rate range")).toBe("4.50% to 16.50%");
    expect(text()).not.toMatch(BAD_TEXT);
  });

  it("floating rent (rising KIBOR), Equal, once 10,000 at month 12: the same deal without extras is the baseline", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseRisingFloating();
    const plainRent = screenMetric("Total rent");
    useExtras({ once: "10000", month: "12" });
    const financed = 240000;
    const rates = yearlyRentRates(rising(25), 1.5);
    const rows = homeFinanceExtrasSchedule(financed, rates, 25, "equal", once(12, 10000));
    const rent = sum(rows.map((row) => row.rent));
    expect(screenMetric("Total rent")).toBe(money(rent));
    expect(screenMetric("Rent saved by extra payments")).toBe(money(sum(homeFinanceFloatingSchedule(financed, rates, 25, "equal").map((row) => row.rent)) - rent));
    expect(plainRent).toBe("253,650.00");
    expect(screenMetric("Term")).toBe(`${rows.length} months (${300 - rows.length} fewer)`);
  });

  it("one-time and yearly together", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useExtras({ once: "10000", month: "12", yearly: "5000" });
    const rows = homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "equal", { once: { month: 12, amount: 10000 }, yearly: 5000, mode: "term" });
    expect(screenTableRows()[11][2]).toBe("15,000.00");
    expect(screenMetric("Extra payments made")).toBe(money(sum(rows.map((row) => row.extra))));
    expect(heading()).toBe(`${rows.length} monthly payments`);
  });
});

describe("extra payments with early payoff", () => {
  it("payoff is worked out on the schedule with extras", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useExtras({ once: "10000", month: "12" });
    payOffAt("120");
    const rows = homeFinanceExtrasSchedule(240000, fill(25, 5), 25, "equal", once(12, 10000));
    const payoff = earlyPayoff(rows, 120, "Diminishing Musharakah", 60000)!;
    expect(screenMetric("Payoff amount at month 120")).toBe(money(payoff.payoffAmount));
    expect(screenMetric("Payoff amount at month 120")).toBe("134,000.00");
    expect(screenMetric("Rent saved")).toBe(money(payoff.saving!));
    expect(screenMetric("Total paid with payoff")).toBe(money(payoff.totalWithPayoff));
  });

  it("the schedule ends before the payoff month: the home is already fully yours by month 60", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    useExtras({ once: "1000000", month: "60" });
    payOffAt("120");
    expect(text()).toContain("The home is already fully yours by month 60.");
    expect(text()).not.toContain("Payoff amount at month 120");
    expect(messages()).toEqual([]);
  });
});

describe("Compare all with extra payments", () => {
  const showCompare = () => act(() => {
    fireEvent.click(page().getByRole("button", { name: "Compare all" }));
  });

  it("the line under the export note; the table is unchanged (no extras)", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    useExtras({ once: "10000", month: "12" });
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe(COMPARE_LINE);
    const totals = [...document.querySelectorAll(".mortgage-compare-total-row .mortgage-compare-value")].map((cell) => cell.textContent);
    expect(totals).toEqual(["600,000.00", "450,500.00", "450,500.00"]);
  });

  it("with Level and payoff: the Level line, then the one payoff and extras line", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    useExtras({ yearly: "5000" });
    payOffAt("60");
    showCompare();
    expect(document.querySelector(".mortgage-compare-method-note")!.textContent).toBe(
      `Ijara and Diminishing Musharakah use the Level monthly payment here. Murabaha is unchanged. ${COMPARE_LINE}`,
    );
  });
});

// ---------------- Saved deals, exports, the Vault and the Compare page ----------------

const BASE = { propertyPrice: 300000, downPaymentPercent: 20, profitRatePercent: 5, tenureYears: 25 };
const BEFORE_KEYS = ["monthlyPayment", "totalProfit", "totalPaid", "amortizationSchedule", "totalProfitOrRent", "yield"];

describe("saving", () => {
  it("DM, Equal, once at month 12: the extra keys after the old inputs; extraSaving after the old results; whole cents", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    useExtras({ once: "10000", month: "12" });
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toEqual({ ...BASE, type: "Diminishing Musharakah", extraOnce: 10000, extraOnceMonth: 12, extraMode: "term" });
    expect(Object.keys(deal.inputs)).toEqual(["propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "extraOnce", "extraOnceMonth", "extraMode"]);
    expect(Object.keys(deal.results)).toEqual([...BEFORE_KEYS, "extraSaving"]);
    expect([deal.results.monthlyPayment, deal.results.totalProfit, deal.results.totalPaid, deal.results.extraSaving]).toEqual([1800, 138740, 438740, 11760]);
    const schedule = deal.results.amortizationSchedule as Array<Record<string, number>>;
    expect(schedule).toHaveLength(288);
    // No new key in the schedule rows: the extra payment is inside payment and principal.
    expect(Object.keys(schedule[11])).toEqual(["month", "payment", "principal", "profit", "balance"]);
    expect(schedule[11]).toEqual({ month: 12, payment: 11763.33, principal: 10800, profit: 963.33, balance: 220400 });
    expect(JSON.stringify(deal.results)).not.toMatch(/\.\d{3,}/);
  });

  it("Level, yearly only, Reduce payment: extraYearly and extraMode; extraSaving 42605.99", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Ijara"), { submit: true });
    chooseLevel();
    useExtras({ yearly: "5000", mode: "Reduce payment" });
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "rentOnRemaining", "paymentMethod", "extraYearly", "extraMode",
    ]);
    expect([deal.inputs.extraYearly, deal.inputs.extraMode]).toEqual([5000, "payment"]);
    expect(deal.results.extraSaving).toBe(42605.99);
    expect(deal.results.totalPaid).toBe(438297.63);
  });

  it("floating, Level, payoff and extras together: payoffMonth then the extra keys; payoff results then extraSaving", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    chooseLevel();
    chooseRisingFloating();
    payOffAt("60");
    useExtras({ once: "10000", month: "12", yearly: "5000" });
    const deal = persisted(await saveToVault());
    expect(Object.keys(deal.inputs)).toEqual([
      "propertyPrice", "downPaymentPercent", "profitRatePercent", "tenureYears", "type", "paymentMethod",
      "rentBasis", "kiborByYear", "marginPercent", "payoffMonth", "extraOnce", "extraOnceMonth", "extraYearly", "extraMode",
    ]);
    expect(Object.keys(deal.results)).toEqual([...BEFORE_KEYS, "payoffAmount", "payoffSaving", "extraSaving"]);
    expect(JSON.stringify(deal.results)).not.toMatch(/\.\d{3,}/);
  });

  it.each(["Diminishing Musharakah", "Ijara"])("%s: turning extras on and off again saves exactly the deal without extras", async (type) => {
    await runCalculator(spec("Islamic Mortgage"), mortgage(type), { submit: true });
    const fresh = persisted(await saveToVault());
    useExtras({ once: "10000", month: "12" });
    act(() => {
      fireEvent.click(toggle()!);
    });
    const again = persisted(await saveToVault());
    expect(again.inputs).toEqual(fresh.inputs);
    expect(again.results).toEqual(fresh.results);
    expect(Object.keys(again.results)).toEqual(BEFORE_KEYS);
  });

  it("Murabaha with extras chosen on another type saves exactly a Murabaha deal", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Murabaha"), { submit: true });
    const fresh = persisted(await saveToVault());
    act(() => {
      setField(spec("Islamic Mortgage").fields.type, "Diminishing Musharakah");
    });
    useExtras({ once: "10000", month: "12" });
    act(() => {
      setField(spec("Islamic Mortgage").fields.type, "Murabaha");
    });
    const again = persisted(await saveToVault());
    expect(again.inputs).toEqual(fresh.inputs);
    expect(again.results).toEqual(fresh.results);
  });
});

async function exportedText() {
  const exported = await clickExports();
  const out = await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
  const excel: string[] = [];
  out.xlsx.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => excel.push(excelDisplay(cell)))));
  return { exported, pdf: out.pdf.pages.join(" "), csv: out.csv.map(({ raw }) => raw).join("\n"), excel: excel.join("\n") };
}

describe("exports", () => {
  it("DM, once 10,000 at month 12 and yearly 5,000: the input rows and Rent saved by extra payments; no Extra column", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    const before = await clickExports();
    useExtras({ once: "10000", month: "12", yearly: "5000" });
    const { exported, pdf, csv, excel } = await exportedText();
    expect(exported.pdf.inputs).toEqual([
      ...before.pdf.inputs,
      { label: "One-time extra payment", value: "10,000.00 in month 12", format: "text" },
      { label: "Yearly extra payment", value: 5000, format: "money" },
      { label: "After an extra payment", value: "Reduce term", format: "text" },
    ]);
    expect(exported.pdf.results.map((row) => row.label)).toEqual([...before.pdf.results.map((row) => row.label), "Rent saved by extra payments"]);
    expect(exported.pdf.results.at(-1)!.format).toBe("money");
    expect(typeof exported.pdf.results.at(-1)!.value).toBe("number");
    expect(exported.pdf.tables![0].columns).toEqual(before.pdf.tables![0].columns);
    expect(exported.pdf.pdfOnlyTables).toBeUndefined();
    for (const place of [pdf, csv, excel]) {
      for (const part of ["One-time extra payment", "10,000.00 in month 12", "Yearly extra payment", "After an extra payment", "Reduce term", "Rent saved by extra payments"]) {
        expect(place).toContain(part);
      }
      expect(place).not.toMatch(BAD_TEXT);
    }
  });

  it("Level, Reduce payment: the mode row says Reduce payment; Rent saved 7,190.56", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"));
    chooseLevel();
    useExtras({ once: "10000", month: "12", mode: "Reduce payment" });
    const { exported, pdf, csv, excel } = await exportedText();
    expect(exported.pdf.inputs.slice(-2)).toEqual([
      { label: "One-time extra payment", value: "10,000.00 in month 12", format: "text" },
      { label: "After an extra payment", value: "Reduce payment", format: "text" },
    ]);
    expect(exported.pdf.results.at(-1)).toEqual({ label: "Rent saved by extra payments", value: 7190.56, format: "money" });
    expect(pdf).toContain("7,190.56");
    expect(csv).toContain("7190.56");
    expect(excel).toContain("7,190.56");
  });

  it("deals without extras export exactly as before; old and damaged deals add nothing", () => {
    const old = { ...BASE, type: "Diminishing Musharakah" };
    const results = { monthlyPayment: 1800, totalProfit: 150500, totalPaid: 450500, amortizationSchedule: [] };
    const report = calculatorReportFor("Islamic Mortgage", old, results)!;
    for (const [inputs, extra] of [
      [{ ...old, extraOnce: 10000, extraOnceMonth: 12 }, {}],
      [old, { extraSaving: 11760 }],
      [{ ...old, extraMode: "sideways" }, { extraSaving: 11760 }],
      [{ ...old, extraYearly: 5000 }, { extraSaving: 11760 }],
    ] as const) {
      const other = calculatorReportFor("Islamic Mortgage", inputs, { ...results, ...extra })!;
      expect({ ...other, fileName: "" }).toEqual({ ...report, fileName: "" });
    }
    // A saved mode with a missing or damaged amount: only the mode row, never NaN.
    const damaged = calculatorReportFor("Islamic Mortgage", { ...old, extraMode: "term", extraOnce: "x" }, results)!;
    expect(damaged.inputs.slice(5)).toEqual([{ label: "After an extra payment", value: "Reduce term", format: "text" }]);
    expect(damaged.results).toHaveLength(3);
  });
});

describe("the Vault and the Compare page", () => {
  it("an extras deal: the Vault card shows the same four items; the Vault export equals the live export", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    useExtras({ once: "10000", month: "12" });
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    renderVault([deal]);
    const card = dealCard(deal.title);
    const shown = Object.fromEntries([...card.getByText("totalPaid").closest("dl")!.querySelectorAll("div")].map((div) => [
      div.querySelector("dt")!.textContent, div.querySelector("dd")!.textContent,
    ]));
    expect(Object.keys(shown)).toEqual(["monthlyPayment", "totalProfit", "totalPaid", "totalProfitOrRent"]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
  });

  it("the Compare page shows an extras deal next to one without", async () => {
    await runCalculator(spec("Islamic Mortgage"), mortgage("Diminishing Musharakah"), { submit: true });
    const plain = { ...persisted(await saveToVault()), id: "plain-deal", title: "Mortgage - no extras" };
    useExtras({ yearly: "5000" });
    const extra = { ...persisted(await saveToVault()), id: "extra-deal", title: "Mortgage - with extras" };
    cleanup();
    captured.vaultDeals.length = 0;
    captured.vaultDeals.push(plain, extra);
    render(
      <MemoryRouter initialEntries={[`/compare?ids=${plain.id},${extra.id}`]}>
        <ComparePage />
      </MemoryRouter>,
    );
    expect(page().getAllByRole("columnheader", { name: "Mortgage - with extras" }).length).toBeGreaterThan(0);
    expect(text()).toContain("401,000");
    expect(text()).not.toContain("[object Object]");
    expect(text()).not.toMatch(BAD_TEXT);
    captured.vaultDeals.length = 0;
  });
});
