import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import ComparePage from "../../features/phase18/pages/ComparePage";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { captured } from "../helpers/capture";
import { renderAll, pdfValueAfterLabel } from "../helpers/check";
import { clickExports, exportsEnabled, runCalculator, saveToVault, screenMetric, spec } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, persisted, renderVault } from "../helpers/vault";

/** The Zakat page with the spec's default inputs (Phase 137). */

const zakat = spec("Zakat");
const DEFAULTS = {
  goldPrice: "100", gold: "32892", silver: "9328", cash: "32942", inventory: "32438", receivables: "0", debts: "0",
};
const type = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });

describe("Part 1: validation and debts", () => {
  it("shows the same result as before for the default inputs", async () => {
    await runCalculator(zakat, DEFAULTS);
    expect(screenMetric("Total zakatable wealth")).toBe("107,600.00");
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
  });

  it("a negative amount shows a message under its own field and blocks exports", async () => {
    await runCalculator(zakat, DEFAULTS);
    const cash = page().getByLabelText(/^Cash savings/);
    expect(cash.getAttribute("aria-invalid")).toBeNull();
    type(/^Cash savings/, "-5");
    const message = document.getElementById(cash.getAttribute("aria-describedby")!);
    expect(message?.textContent).toMatch(/Negative amounts are not allowed/);
    expect(document.querySelectorAll(".zakat-field-error")).toHaveLength(1);
    expect(exportsEnabled()).toBe(false);
  });

  it("the debt field has its new name and help text", async () => {
    await runCalculator(zakat, DEFAULTS);
    const debts = page().getByLabelText(/^Debts due within the next 12 months/);
    expect(document.getElementById(debts.getAttribute("aria-describedby")!)?.textContent).toMatch(/not the full loan/);
    expect(page().queryByLabelText(/^Debts you owe/)).toBeNull();
  });
});

const nisabCard = () =>
  [...document.querySelectorAll(".zakat-metric")].find((card) => card.textContent?.startsWith("Nisab threshold"))!.textContent;

describe("Part 2: Nisab options", () => {
  it("starts on gold, 85 g, with silver only as a recommendation and no 'Hanafi standard' wording", async () => {
    await runCalculator(zakat, DEFAULTS);
    expect((page().getByLabelText(/^Nisab standard/) as HTMLSelectElement).value).toBe("gold");
    expect((page().getByLabelText(/^Nisab weights/) as HTMLSelectElement).value).toBe("international");
    expect(screenMetric("Nisab threshold")).toBe("8,500.00");
    expect(nisabCard()).toContain("85 g gold");
    expect(document.body.textContent).toContain("Recommendation: Many scholars and the Hanafi school use the silver Nisab");
    expect(document.body.textContent).not.toMatch(/Hanafi standard/i);
  });

  it("silver in tola: only the silver price is needed, and the card shows the weight used", async () => {
    await runCalculator(zakat, { ...DEFAULTS, goldPrice: "0" });
    expect(exportsEnabled()).toBe(false);
    type(/^Nisab standard/, "silver");
    expect(exportsEnabled()).toBe(false);
    expect(document.body.textContent).toContain("a silver price per gram greater than zero");
    type(/^Nisab weights/, "pakistan");
    type(/^Silver price per gram/, "1.2");
    expect(exportsEnabled()).toBe(true);
    expect(screenMetric("Nisab threshold")).toBe("734.83");
    expect(nisabCard()).toContain("52.5 tola = 612.36 g silver");
  });
});

describe("Part 3: gold and silver by weight", () => {
  it("10 g of 22k gold is worth 916.67, and a hidden wrong value does not block the result", async () => {
    await runCalculator(zakat, { ...DEFAULTS, gold: "-5", silver: "0", cash: "20000", inventory: "0" });
    expect(exportsEnabled()).toBe(false);
    type(/^How to enter gold/, "weight");
    type(/^Gold weight/, "10");
    type(/^Gold karat/, "22");
    expect(document.body.textContent).toContain("Worth Rs 916.67");
    expect(screenMetric("Total zakatable wealth")).toBe("20,916.67");
    type(/^Gold karat/, "24");
    expect(screenMetric("Total zakatable wealth")).toBe("21,000.00");
    type(/^Weight unit/, "tola");
    expect(screenMetric("Total zakatable wealth")).toBe("31,664.00");
  });

  it("silver by weight needs a silver price, even with the gold Nisab", async () => {
    await runCalculator(zakat, { ...DEFAULTS, gold: "0", cash: "20000", inventory: "0" });
    type(/^How to enter silver/, "weight");
    type(/^Silver weight/, "100");
    expect(exportsEnabled()).toBe(false);
    type(/^Silver price per gram/, "1.2");
    expect(screenMetric("Total zakatable wealth")).toBe("20,120.00");
  });
});

describe("Part 4: currency", () => {
  it("PKR by default; changing it changes the symbol, never the numbers", async () => {
    await runCalculator(zakat, DEFAULTS);
    const symbols = () => [...document.querySelectorAll(".zakat-currency")].map((el) => el.textContent);
    expect(symbols()).toEqual(["Rs", "Rs", "Rs", "Rs"]);
    expect(document.body.textContent).toContain("Changing the currency does not convert the amounts you typed.");
    for (const [code, symbol] of [["USD", "$"], ["SAR", "SAR"], ["AED", "AED"], ["GBP", "£"]]) {
      type(/^Currency/, code);
      expect(symbols()).toEqual([symbol, symbol, symbol, symbol]);
      expect(screenMetric("Zakat payable")).toBe("2,690.00");
      expect((page().getByLabelText(/^Cash savings/) as HTMLInputElement).value).toBe("32942");
    }
  });
});

// Exactly what the page saved before Phase 137.
const OLD_DEAL: VaultDeal = {
  id: "old-zakat",
  calculator_type: "Zakat",
  title: "Zakat - old",
  created_at: "2026-01-02T00:00:00.000Z",
  inputs: {
    goldValue: 32892, silverValue: 9328, cashSavings: 32942, inventory: 32438, receivables: 0, debtsOwed: 20000, goldPricePerGram: 100,
  },
  results: { nisab: 8500, zakatableWealth: 87600, zakatPayable: 2190, eligible: true, totalProfit: 2190 },
};

async function saveNewDeal() {
  await runCalculator(zakat, { ...DEFAULTS, gold: "0" }, { submit: true });
  type(/^Currency/, "GBP");
  type(/^Nisab standard/, "silver");
  type(/^Nisab weights/, "pakistan");
  type(/^Silver price per gram/, "1.2");
  type(/^How to enter gold/, "weight");
  type(/^Gold weight/, "10");
  type(/^Gold karat/, "22");
  return { live: await clickExports(), deal: persisted(await saveToVault()) };
}

describe("Saved deals", () => {
  it("a new deal keeps every choice, and its Vault export matches the page", async () => {
    const { live, deal } = await saveNewDeal();
    expect(deal.inputs).toMatchObject({
      currency: "GBP", nisabStandard: "silver", nisabUnits: "pakistan", silverPricePerGram: 1.2,
      goldWeight: 10, goldKarat: 22, weightUnit: "gram",
    });
    renderVault([deal]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);

    const out = await renderAll(vault.pdf, vault.csv.data, vault.csv.calculator, vault.xlsx.data);
    expect(pdfValueAfterLabel(out.pdf, "Currency")).toBe("GBP");
    expect(pdfValueAfterLabel(out.pdf, "Nisab standard")).toBe("Silver, Pakistan / tola");
    expect(pdfValueAfterLabel(out.pdf, "Gold weight")).toBe("10.000 g");
    expect(pdfValueAfterLabel(out.pdf, "Nisab threshold (52.5 tola = 612.36 g silver)")).toBe("734.83");
    expect(out.pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
  });

  it("an old deal exports the rows it was saved with: none added, and no 'Hanafi standard'", async () => {
    renderVault([OLD_DEAL]);
    const { pdf } = await clickVaultExports(OLD_DEAL.title);
    expect(page().queryByRole("alert")).toBeNull();
    expect(pdf.subtitle).toBe("Nisab based on 85 g gold. Consult a scholar.");
    expect(pdf.inputs.map(({ label, value }) => [label, value])).toEqual([
      ["Gold price per gram", 100],
      ["Gold value", 32892],
      ["Silver value", 9328],
      ["Cash savings", 32942],
      ["Business inventory", 32438],
      ["Debts owed to you", 0],
      ["Debts you owe", 20000],
    ]);
    expect(pdf.results.map(({ label, value }) => [label, value])).toEqual([
      ["Nisab threshold (85 g gold)", 8500],
      ["Total zakatable wealth (assets less debts you owe)", 87600],
      ["Wealth meets nisab?", true],
      ["Zakat payable (2.5% when eligible)", 2190],
    ]);
  });

  it.each(["Save to Vault", "Save to Dashboard"])("%s saves money rounded to 2 decimals; the page shows the same", async (button) => {
    await runCalculator(zakat, { ...DEFAULTS, silver: "0", cash: "65374", inventory: "0" }, { submit: true });
    type(/^How to enter gold/, "weight");
    type(/^Gold weight/, "10");
    type(/^Gold karat/, "22");
    expect(screenMetric("Total zakatable wealth")).toBe("66,290.67");
    expect(screenMetric("Zakat payable")).toBe("1,657.27");
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: button }));
    });
    const deal = captured.savedDeals.at(-1)!;
    expect(deal.inputs.goldValue).toBe(916.67);
    expect(deal.results).toMatchObject({ nisab: 8500, zakatableWealth: 66290.67, zakatPayable: 1657.27, eligible: true });
    if (button === "Save to Vault") expect(deal.results.totalProfit).toBe(1657.27);
  });

  it("a deal already saved with unrounded numbers still opens and exports them as saved", async () => {
    const results = { nisab: 8500, zakatableWealth: 66290.66666666666, zakatPayable: 1657.2666666666664, eligible: true };
    renderVault([{ ...OLD_DEAL, results }]);
    const { pdf } = await clickVaultExports(OLD_DEAL.title);
    expect(page().queryByRole("alert")).toBeNull();
    expect(pdf.results.map(({ value }) => value)).toEqual([8500, 66290.66666666666, true, 1657.2666666666664]);
  });

  it("an old and a new deal can be compared", async () => {
    const { deal } = await saveNewDeal();
    cleanup();
    captured.vaultDeals.push(OLD_DEAL, { ...deal, title: "Zakat - new" });
    render(
      <MemoryRouter initialEntries={[`/compare?ids=${OLD_DEAL.id},${deal.id}`]}>
        <ComparePage />
      </MemoryRouter>,
    );
    expect(page().getAllByRole("columnheader", { name: "Zakat - old" }).length).toBeGreaterThan(0);
    expect(page().getAllByRole("columnheader", { name: "Zakat - new" }).length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain("87,600");
    expect(document.body.textContent).not.toMatch(BAD_TEXT);
  });
});
