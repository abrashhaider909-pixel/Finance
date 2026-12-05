import { act, cleanup, fireEvent, renderHook, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { DEALS_STORAGE_KEY, readVaultDeals, useLocalVault } from "../../features/phase18/hooks/localVault";
import { calculatorReportFor } from "../../lib/calculatorReports";
import { localToday } from "../../lib/hijri";
import {
  MAX_PAYMENTS,
  paymentAmount,
  paymentError,
  paymentTotals,
  savedPayments,
  withPayment,
  withoutPayment,
  type ZakatPayment,
} from "../../lib/zakatPayments";
import { captured } from "../helpers/capture";
import { runCalculator, saveToVault, screenMetric, spec } from "../helpers/calculators";
import { pdfValueAfterLabel, renderAll } from "../helpers/check";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, dealCard, persisted, renderVault } from "../helpers/vault";

/** Zakat payments (Phase 140C): the person's own record, kept with one saved Zakat deal. */

const pay = (id: string, date: string, amount: number, category: ZakatPayment["category"] = "poor"): ZakatPayment =>
  ({ id, date, amount, category });

const SAVED: VaultDeal = {
  id: "zakat-2026",
  calculator_type: "Zakat",
  title: "Zakat - 2026",
  tags: ["family"],
  created_at: "2026-02-01T09:00:00.000Z",
  inputs: {
    currency: "PKR", nisabStandard: "gold", nisabUnits: "international", goldPricePerGram: 100, goldValue: 32892,
    silverValue: 9328, cashSavings: 32942, inventory: 32438, receivables: 0, debtsOwed: 0,
  },
  results: { nisab: 8500, zakatableWealth: 107600, eligible: true, zakatPayable: 2690 },
};
const withPayments = (deal: VaultDeal, payments: unknown[]): VaultDeal => ({ ...deal, inputs: { ...deal.inputs, zakatPayments: payments } });

const DEFAULTS = {
  goldPrice: "100", gold: "32892", silver: "9328", cash: "32942", inventory: "32438", receivables: "0", debts: "0",
};

/** The deal is in the Vault list and in this browser's storage (what the page re-reads before a change). */
function seed(...deals: VaultDeal[]) {
  captured.vaultDeals.push(...deals.map(persisted));
  window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify(deals));
}

async function openZakatPage(year = "2026") {
  await runCalculator(spec("Zakat"), DEFAULTS);
  fireEvent.click(page().getByRole("button", { name: `Payments for ${year}` }));
  return within(page().getByRole("region", { name: `Payments for ${year}` }));
}

async function addPayment(panel: ReturnType<typeof within>, amount: string, date: string, category: string) {
  act(() => {
    fireEvent.change(panel.getByLabelText("Amount paid"), { target: { value: amount } });
    fireEvent.change(panel.getByLabelText("Date paid"), { target: { value: date } });
    fireEvent.change(panel.getByLabelText("Category"), { target: { value: category } });
  });
  await act(async () => {
    fireEvent.click(panel.getByRole("button", { name: "Add payment" }));
  });
}

const lastInputs = () => captured.updatedDeals.at(-1)!.changes.inputs as Record<string, unknown>;
const regionText = () => page().getByRole("region", { name: "Payments for 2026" }).textContent ?? "";
const tomorrow = () => new Date(Date.parse(`${localToday()}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);

describe("the totals", () => {
  it("paid 1,000 and 500 on Zakat 2,690: paid 1,500.00, remaining 1,190.00", () => {
    const inputs = { zakatPayments: [pay("a", "2026-02-01", 1000), pay("b", "2026-03-01", 500)] };
    expect(paymentTotals(inputs, { zakatPayable: 2690 })).toEqual({ paid: 1500, remaining: 1190 });
  });

  it("with 500 already deducted by the bank, remaining is 690.00", () => {
    const inputs = { bankDeduction: 500, zakatPayments: [pay("a", "2026-02-01", 1000), pay("b", "2026-03-01", 500)] };
    expect(paymentTotals(inputs, { zakatPayable: 2690, remainingZakatToPay: 2190 })).toEqual({ paid: 1500, remaining: 690 });
  });

  it("paid 3,000 on Zakat 2,690: remaining is 0.00, never below 0", () => {
    expect(paymentTotals({ zakatPayments: [pay("a", "2026-02-01", 3000)] }, { zakatPayable: 2690 }))
      .toEqual({ paid: 3000, remaining: 0 });
  });

  it("damaged saved payments are ignored: never NaN", () => {
    const inputs = {
      zakatPayments: [
        pay("good", "2026-02-01", 100),
        null, "text", 5, [],
        { id: "nan", date: "2026-02-01", amount: Number.NaN, category: "poor" },
        { id: "string", date: "2026-02-01", amount: "100", category: "poor" },
        { id: "neg", date: "2026-02-01", amount: -1, category: "poor" },
        { id: "huge", date: "2026-02-01", amount: 1e13, category: "poor" },
        { id: "bad-date", date: "2026-02-30", amount: 1, category: "poor" },
        { id: "old", date: "1899-12-31", amount: 1, category: "poor" },
        { id: "cat", date: "2026-02-01", amount: 1, category: "friends" },
        { date: "2026-02-01", amount: 1, category: "poor" },
        { ...pay("extra", "2026-02-02", 50), name: "Someone", note: "free text" },
      ],
    };
    expect(savedPayments(inputs)).toEqual([pay("good", "2026-02-01", 100), pay("extra", "2026-02-02", 50)]);
    expect(paymentTotals(inputs, { zakatPayable: 2690 })).toEqual({ paid: 150, remaining: 2540 });
    expect(paymentTotals({ zakatPayments: "nope" }, {})).toEqual({ paid: 0, remaining: null });
    expect(JSON.stringify(paymentTotals(inputs, { zakatPayable: Number.NaN }))).not.toMatch(BAD_TEXT);
  });
});

describe("the checks", () => {
  const today = "2026-12-05";
  const ok = { amount: "100", date: "2026-02-01", category: "poor" };

  it.each([
    ["", "Enter the amount you paid."],
    ["abc", "Enter the amount you paid."],
    ["0", "Enter an amount above 0."],
    ["-5", "Enter an amount above 0."],
    ["0.004", "Enter an amount above 0."],
    ["1000000000000.01", "The amount can be at most 1,000,000,000,000."],
  ])("amount %j: %s", (amount, message) => {
    expect(paymentError({ ...ok, amount }, today)).toBe(message);
  });

  it.each([
    ["2026-12-06", "The payment date cannot be in the future."],
    ["1899-12-31", "Check the year of the payment date."],
    ["2026-02-30", "Enter the date you paid."],
    ["", "Enter the date you paid."],
  ])("date %j: %s", (date, message) => {
    expect(paymentError({ ...ok, date }, today)).toBe(message);
  });

  it("the category must be one of the 8", () => {
    expect(paymentError({ ...ok, category: "" }, today)).toBe("Choose who received it.");
    expect(paymentError({ ...ok, category: "friends" }, today)).toBe("Choose who received it.");
  });

  it("good payments pass, up to 1,000,000,000,000 and up to today", () => {
    expect(paymentError(ok, today)).toBeNull();
    expect(paymentError({ ...ok, amount: "1000000000000", date: today }, today)).toBeNull();
    expect(paymentError({ ...ok, date: "1900-01-01" }, today)).toBeNull();
  });

  it("100.006 is saved as 100.01", () => {
    expect(paymentAmount("100.006")).toBe(100.01);
  });
});

describe("merging into the latest saved inputs", () => {
  it("adds one payment and keeps every other input and every saved entry", () => {
    const latest = { ...SAVED.inputs, zakatPayments: [pay("a", "2026-02-01", 1000), { broken: true }] };
    const next = withPayment(latest, { ...pay("b", "2026-03-01", 500), name: "x" } as ZakatPayment);
    expect(next).toEqual({ ...SAVED.inputs, zakatPayments: [pay("a", "2026-02-01", 1000), { broken: true }, pay("b", "2026-03-01", 500)] });
    expect(withPayment(next, pay("b", "2026-03-01", 500))).toEqual(next);
  });

  it("deletes only the payment with that id", () => {
    const latest = { ...SAVED.inputs, zakatPayments: [pay("a", "2026-02-01", 1000), pay("b", "2026-03-01", 500)] };
    expect(withoutPayment(latest, "a")).toEqual({ ...SAVED.inputs, zakatPayments: [pay("b", "2026-03-01", 500)] });
  });
});

describe("on the Zakat page", () => {
  it("save a deal with Zakat 2,690, then add 1,000 and 500: paid 1,500.00, remaining 1,190.00", async () => {
    await runCalculator(spec("Zakat"), DEFAULTS, { submit: true });
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
    const deal = persisted(await saveToVault());
    expect(deal.results.zakatPayable).toBe(2690);
    expect(deal.inputs.zakatPayments).toBeUndefined();
    cleanup();
    seed(deal);

    const panel = await openZakatPage();
    expect(panel.getByText(/This is only your own record\. It does not send or pay money to anyone\./)).toBeTruthy();
    expect(regionText()).toContain("Payments belong to this saved calculation.");
    await addPayment(panel, "1000", "2026-02-01", "poor");
    await addPayment(panel, "500", "2026-03-01", "needy");

    expect(regionText()).toContain("Paid so far: Rs 1,500.00");
    expect(regionText()).toContain("Remaining after payments: Rs 1,190.00");
    expect(page().queryByRole("alert")).toBeNull();
    // Only the inputs were sent, each time with every other saved input kept.
    expect(captured.updatedDeals.map(({ id, changes }) => [id, Object.keys(changes)])).toEqual([
      [deal.id, ["inputs"]],
      [deal.id, ["inputs"]],
    ]);
    const { zakatPayments, ...rest } = lastInputs();
    expect(rest).toEqual(deal.inputs);
    const saved = zakatPayments as Record<string, unknown>[];
    expect(saved.map(({ date, amount, category }) => [date, amount, category])).toEqual([
      ["2026-02-01", 1000, "poor"],
      ["2026-03-01", 500, "needy"],
    ]);
    for (const payment of saved) expect(Object.keys(payment).sort()).toEqual(["amount", "category", "date", "id"]);
    // The saved results, title, tags and save time never change.
    const after = readVaultDeals().find(({ id }) => id === deal.id)!;
    expect(after).toEqual({ ...deal, inputs: lastInputs() });
    expect(after.results).toEqual(deal.results);
  });

  it("the year row shows the totals, and the four default results are unchanged", async () => {
    seed(withPayments(SAVED, [pay("a", "2026-02-01", 1000), pay("b", "2026-03-01", 500)]));
    await runCalculator(spec("Zakat"), DEFAULTS);
    const row = document.querySelector(".zakat-history li")!.textContent;
    expect(row).toContain("Zakat payable: Rs 2,690.00");
    expect(row).toContain("Paid so far: Rs 1,500.00 · Remaining after payments: Rs 1,190.00");
    expect(screenMetric("Nisab threshold")).toBe("8,500.00");
    expect(screenMetric("Total zakatable wealth")).toBe("107,600.00");
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
    const button = page().getByRole("button", { name: "Payments for 2026" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).not.toBeNull();
  });

  it("100.006 is saved as 100.01", async () => {
    seed(SAVED);
    const panel = await openZakatPage();
    await addPayment(panel, "100.006", "2026-02-01", "debtors");
    expect(savedPayments(lastInputs()).map(({ amount }) => amount)).toEqual([100.01]);
    expect(regionText()).toContain("Paid so far: Rs 100.01");
  });

  it("a bad amount or a future date is refused and nothing is saved", async () => {
    seed(SAVED);
    const panel = await openZakatPage();
    await addPayment(panel, "0", "2026-02-01", "poor");
    expect(panel.getByRole("alert").textContent).toBe("Enter an amount above 0.");
    await addPayment(panel, "100", tomorrow(), "poor");
    expect(panel.getByRole("alert").textContent).toBe("The payment date cannot be in the future.");
    await addPayment(panel, "100", "2026-02-01", "");
    expect(panel.getByRole("alert").textContent).toBe("Choose who received it.");
    expect(captured.updatedDeals).toEqual([]);
    expect(readVaultDeals()[0]).toEqual(SAVED);
  });

  it("at most 200 payments per deal", async () => {
    const full = Array.from({ length: MAX_PAYMENTS }, (_, i) => pay(`p${i}`, "2026-02-01", 1));
    seed(withPayments(SAVED, full));
    const panel = await openZakatPage();
    await addPayment(panel, "5", "2026-02-01", "poor");
    expect(panel.getByRole("alert").textContent).toBe("A saved calculation can hold at most 200 payments.");
    expect(captured.updatedDeals).toEqual([]);
  });

  it("a payment added in a second tab is not lost", async () => {
    seed(SAVED);
    const panel = await openZakatPage();
    // The other tab saves a payment after this page has loaded the deal.
    const otherTab = withPayments(SAVED, [pay("other-tab", "2026-02-10", 300, "travellers")]);
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify([otherTab]));
    await addPayment(panel, "1000", "2026-02-01", "poor");
    expect(savedPayments(lastInputs()).map(({ id, amount }) => [id, amount])).toEqual([
      [expect.any(String), 1000],
      ["other-tab", 300],
    ]);
    expect(readVaultDeals()[0].inputs.zakatPayments).toHaveLength(2);
    expect(regionText()).toContain("Paid so far: Rs 1,300.00");
    expect(regionText()).toContain("Remaining after payments: Rs 1,390.00");
  });

  it("delete asks first, keeps Zakat payable and every other input", async () => {
    const deal = withPayments(SAVED, [pay("a", "2026-02-01", 1000), pay("b", "2026-03-01", 500)]);
    seed(deal);
    const panel = await openZakatPage();
    fireEvent.click(panel.getByRole("button", { name: "Delete payment of Rs 1,000.00 on 1 Feb 2026" }));
    expect(regionText()).toContain("Delete this payment?");
    fireEvent.click(panel.getByRole("button", { name: "Cancel" }));
    expect(captured.updatedDeals).toEqual([]);

    fireEvent.click(panel.getByRole("button", { name: "Delete payment of Rs 1,000.00 on 1 Feb 2026" }));
    await act(async () => {
      fireEvent.click(panel.getByRole("button", { name: "Yes, delete" }));
    });
    expect(captured.updatedDeals).toEqual([
      { id: SAVED.id, changes: { inputs: { ...SAVED.inputs, zakatPayments: [pay("b", "2026-03-01", 500)] } } },
    ]);
    const after = readVaultDeals()[0];
    expect(after.results).toEqual(SAVED.results);
    expect(after.results.zakatPayable).toBe(2690);
    expect({ ...after, inputs: undefined }).toEqual({ ...deal, inputs: undefined });
    expect(regionText()).toContain("Paid so far: Rs 500.00");
    expect(regionText()).toContain("Remaining after payments: Rs 2,190.00");
  });

  it("an organization viewer sees the payments but cannot add or delete", async () => {
    seed(withPayments(SAVED, [pay("a", "2026-02-01", 1000)]));
    captured.readOnlyDeals.push(SAVED.id);
    const panel = await openZakatPage();
    expect(regionText()).toContain("Paid so far: Rs 1,000.00");
    expect(regionText()).toContain("You can view these payments but not change them.");
    expect(panel.queryByRole("button", { name: "Add payment" })).toBeNull();
    expect(panel.queryByRole("button", { name: /^Delete/ })).toBeNull();
    expect(panel.queryByLabelText("Amount paid")).toBeNull();
  });

  it.each([
    ["Zakat payable 0", { ...SAVED.results, eligible: false, zakatPayable: 0 }],
    ["no Zakat payable saved", { nisab: 8500 }],
  ])("%s: payments cannot be added", async (_, results) => {
    seed({ ...SAVED, results });
    const panel = await openZakatPage();
    expect(regionText()).toContain("This saved calculation has no Zakat payable, so payments cannot be added.");
    expect(panel.queryByRole("button", { name: "Add payment" })).toBeNull();
    expect(regionText()).not.toMatch(BAD_TEXT);
  });
});

describe("exports and the Vault", () => {
  it("a deal with payments: Paid so far and Remaining rows, and a Payments table in the PDF only", async () => {
    const deal = withPayments(SAVED, [pay("a", "2026-02-01", 1000), pay("b", "2026-03-01", 500, "travellers")]);
    renderVault([deal]);
    // The Vault card still shows the saved results, Zakat payable 2690 among them.
    expect(dealCard(deal.title).getByText("zakatPayable").nextSibling!.textContent).toMatch(/^2,?690/);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf.results.slice(-2).map(({ label, value }) => [label, value])).toEqual([
      ["Paid so far (payments you recorded for this saved calculation)", 1500],
      ["Remaining after payments (never below 0)", 1190],
    ]);
    expect(vault.pdf.pdfOnlyTables?.map(({ title }) => title)).toEqual(["Payments"]);
    expect(vault.pdf.pdfOnlyTables![0].rows).toEqual([
      { date: "1 Feb 2026", amount: 1000, category: "The poor" },
      { date: "1 Mar 2026", amount: 500, category: "Travellers" },
    ]);
    const out = await renderAll(vault.pdf, vault.csv.data, vault.csv.calculator, vault.xlsx.data);
    expect(pdfValueAfterLabel(out.pdf, "Paid so far (payments you recorded for this saved calculation)")).toBe("1,500.00");
    expect(pdfValueAfterLabel(out.pdf, "Remaining after payments (never below 0)")).toBe("1,190.00");
    const text = out.pdf.pages.join("\n");
    expect(text).toContain("Travellers");
    expect(text).not.toMatch(BAD_TEXT);
    expect(out.csv.map(({ raw }) => raw).join("\n")).not.toContain("Travellers");
    expect(out.xlsx.worksheets.map(({ name }) => name)).toEqual(["Summary"]);
  });

  it("a deal without payments exports exactly as before", () => {
    const before = calculatorReportFor("Zakat", SAVED.inputs, SAVED.results)!;
    expect(before.results.map(({ label }) => label)).not.toContain("Paid so far (payments you recorded for this saved calculation)");
    expect(before.pdfOnlyTables).toBeUndefined();
    expect(calculatorReportFor("Zakat", { ...SAVED.inputs, zakatPayments: [] }, SAVED.results)).toEqual(before);
    expect(calculatorReportFor("Zakat", { ...SAVED.inputs, zakatPayments: [{ broken: true }] }, SAVED.results)).toEqual(before);
  });

  it("another calculator's deal: Save title and Save tags send only the title or the tags, as before", async () => {
    const murabaha: VaultDeal = {
      id: "m-1", calculator_type: "Murabaha", title: "Murabaha - car", tags: ["car"], created_at: "2026-01-01T00:00:00.000Z",
      inputs: { costPrice: 100000 }, results: { totalPrice: 110000 },
    };
    renderVault([murabaha]);
    const card = dealCard(murabaha.title);
    fireEvent.change(card.getByLabelText("Title"), { target: { value: "Murabaha - new car" } });
    await act(async () => {
      fireEvent.click(card.getByRole("button", { name: "Save title" }));
    });
    fireEvent.change(card.getByLabelText("Edit tags (comma separated)"), { target: { value: "car, 2026" } });
    await act(async () => {
      fireEvent.click(card.getByRole("button", { name: "Save tags" }));
    });
    expect(captured.updatedDeals).toEqual([
      { id: "m-1", changes: { title: "Murabaha - new car" } },
      { id: "m-1", changes: { tags: ["car", "2026"] } },
    ]);
  });
});

describe("the browser Vault update (real code)", () => {
  const murabaha: VaultDeal = {
    id: "m-1", calculator_type: "Murabaha", title: "Murabaha - car", tags: ["car"], created_at: "2026-01-01T00:00:00.000Z",
    inputs: { costPrice: 100000 }, results: { totalPrice: 110000 },
  };

  it("a title or tags update changes only that, for any calculator", async () => {
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify([murabaha, SAVED]));
    const { result } = renderHook(() => useLocalVault());
    act(() => result.current.updateDeal("m-1", { title: "Murabaha - new car", tags: ["car", "2026"] }));
    expect(readVaultDeals()).toEqual([{ ...murabaha, title: "Murabaha - new car", tags: ["car", "2026"] }, SAVED]);
  });

  it("an inputs update changes only the inputs: results, title, tags and save time stay, and the newest deal of the year stays the same", async () => {
    const older: VaultDeal = { ...SAVED, id: "zakat-2026-old", created_at: "2026-01-05T09:00:00.000Z", results: { zakatPayable: 2500 } };
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify([murabaha, SAVED, older]));
    const { result } = renderHook(() => useLocalVault());
    const inputs = withPayment(older.inputs, pay("a", "2026-02-01", 100));
    act(() => result.current.updateDeal(older.id, { inputs }));
    expect(readVaultDeals()).toEqual([murabaha, SAVED, { ...older, inputs }]);
    // The yearly list picks the newest by save time, so a later change to an older deal does not move it.
    const { zakatYears } = await import("../../components/ZakatHistory");
    expect(zakatYears(readVaultDeals()).map(({ year, id }) => [year, id])).toEqual([["2026", SAVED.id]]);
  });
});
