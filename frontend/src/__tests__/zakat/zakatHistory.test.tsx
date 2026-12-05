import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ZakatHistory, { zakatYears } from "../../components/ZakatHistory";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { captured } from "../helpers/capture";
import { runCalculator, screenMetric, spec } from "../helpers/calculators";
import { page } from "../helpers/page";

/** "Your Zakat by year" (Phase 140B): read-only, built from the Vault deals the page already has. */

const deal = (id: string, created_at: string, inputs: Record<string, unknown>, results: Record<string, unknown>): VaultDeal =>
  ({ id, calculator_type: "Zakat", title: `Zakat ${id}`, created_at, inputs, results });

const DEALS: VaultDeal[] = [
  deal("y2025", "2025-03-01T09:00:00.000Z", { currency: "PKR", nisabStandard: "gold", hawlDueDate: "2025-11-20" }, { zakatPayable: 2190 }),
  deal("y2026-old", "2026-01-10T09:00:00.000Z", { currency: "PKR", nisabStandard: "gold", hawlDueDate: "2026-02-18" }, { zakatPayable: 2500 }),
  // No Hawl date: the day it was saved gives the year.
  deal("y2026-new", "2026-02-01T09:00:00.000Z", { currency: "PKR", nisabStandard: "gold" }, { zakatPayable: 2690 }),
];
const DEFAULTS = {
  goldPrice: "100", gold: "32892", silver: "9328", cash: "32942", inventory: "32438", receivables: "0", debts: "0",
};
const rows = () => [...document.querySelectorAll(".zakat-history li")].map((li) => li.textContent);

describe("the list", () => {
  it("shows the newest saved deal of each year, newest year first", async () => {
    captured.vaultDeals.push(...DEALS);
    await runCalculator(spec("Zakat"), DEFAULTS);
    expect(rows()).toEqual([
      "2026Zakat payable: Rs 2,690.00Saved 1 Feb 2026",
      "2025Zakat payable: Rs 2,190.00Due 20 Nov 2025",
    ]);
  });

  it("the Hawl due date decides the year, even when the deal was saved in another year", () => {
    const early = deal("early", "2026-12-20T09:00:00.000Z", { currency: "USD", hawlDueDate: "2027-12-10" }, { zakatPayable: 100 });
    expect(zakatYears([early])).toEqual([{ year: "2027", zakat: "$ 100.00", when: "Due 10 Dec 2027", id: "early" }]);
  });

  it("old or damaged deals show their Zakat or a dash, never NaN or undefined", () => {
    const old = deal("old", "2024-05-01T09:00:00.000Z", { goldValue: 32892, goldPricePerGram: 100 }, { zakatPayable: 2190, eligible: true });
    const years = zakatYears([
      old,
      deal("a", "2023-05-01T09:00:00.000Z", {}, {}),
      deal("b", "2022-05-01T09:00:00.000Z", { currency: "XYZ" }, { zakatPayable: Number.NaN }),
      deal("c", "2021-05-01T09:00:00.000Z", { hawlDueDate: "not a date" }, { zakatPayable: "2690" }),
      deal("d", "not a date", {}, { zakatPayable: 1 }),
      { ...deal("e", "2020-05-01T09:00:00.000Z", {}, {}), inputs: undefined, results: undefined } as unknown as VaultDeal,
      { ...deal("f", "2026-05-01T09:00:00.000Z", {}, { zakatPayable: 5 }), calculator_type: "Murabaha" },
    ]);
    expect(years.map(({ year, zakat, when }) => [year, zakat, when])).toEqual([
      ["2024", "2,190.00", "Saved 1 May 2024"],
      ["2023", "-", "Saved 1 May 2023"],
      ["2022", "-", "Saved 1 May 2022"],
      ["2021", "-", "Saved 1 May 2021"],
      ["2020", "-", "Saved 1 May 2020"],
    ]);
    expect(JSON.stringify(years)).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("only reads the deals: nothing is saved, changed or deleted", async () => {
    captured.vaultDeals.push(...DEALS);
    const before = structuredClone(DEALS);
    await runCalculator(spec("Zakat"), DEFAULTS, { submit: true });
    expect(captured.vaultDeals).toEqual(before);
    expect(captured.savedDeals).toEqual([]);
  });
});

describe("when there is nothing to show", () => {
  it("no saved Zakat: a short message, and the calculator still gives the default results", async () => {
    captured.vaultDeals.push({ ...DEALS[0], calculator_type: "Murabaha" });
    await runCalculator(spec("Zakat"), DEFAULTS);
    expect(document.querySelector(".zakat-history")!.textContent).toContain("No saved Zakat yet.");
    expect(screenMetric("Nisab threshold")).toBe("8,500.00");
    expect(screenMetric("Total zakatable wealth")).toBe("107,600.00");
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
  });

  it.each([
    ["is loading", { loading: true, error: null }],
    ["could not be read", { loading: false, error: "Something went wrong." }],
  ])("the Vault %s: nothing is shown and nothing breaks", (_, state) => {
    const { container } = render(<ZakatHistory deals={DEALS} {...state} />);
    expect(container.innerHTML).toBe("");
    expect(page().queryByRole("alert")).toBeNull();
  });
});
