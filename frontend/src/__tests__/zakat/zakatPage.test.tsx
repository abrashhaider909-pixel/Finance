import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import ComparePage from "../../features/phase18/pages/ComparePage";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { captured } from "../helpers/capture";
import { renderAll, pdfValueAfterLabel } from "../helpers/check";
import { CALCULATORS, clickExports, exportsEnabled, runCalculator, saveToVault, screenMetric, spec } from "../helpers/calculators";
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

const banner = () => document.querySelector(".zakat-result")!.textContent;
const setToday = (date: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${date}T12:00:00`) });

describe("Part 6: Hawl and year type", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("no start date: due at once, and nothing new is saved or exported", async () => {
    await runCalculator(zakat, DEFAULTS, { submit: true });
    expect(banner()).toBe("✓ZAKAT IS DUERs 2,690.00Estimated Zakat payable at 2.5% of zakatable wealth.");
    expect(page().queryByLabelText(/^Local Hijri date/)).toBeNull();
    const { pdf } = await clickExports();
    expect(pdf.inputs.map(({ label }) => label)).toEqual([
      "Currency", "Nisab standard", "Gold price per gram", "Gold value", "Silver value", "Cash savings",
      "Business inventory", "Debts owed to you", "Debts due within the next 12 months",
    ]);
    expect(pdf.results.at(-1)).toMatchObject({ label: "Zakat payable (2.5% when eligible)", value: 2690 });
    expect(Object.keys(persisted(await saveToVault()).inputs).join()).not.toMatch(/hawl|hijri|yearType/i);
  });

  it.each([
    ["the day before the due date", "2026-02-17", /^–ZAKAT NOT DUE YETZakat will be due on 1 Ramadan 1447 AH \(18 Feb 2026\)Estimated Zakat: Rs 2,690\.00/],
    ["on the due date", "2026-02-18", /^✓ZAKAT IS DUERs 2,690\.00/],
  ])("%s", async (_, today, expected) => {
    setToday(today);
    await runCalculator(zakat, DEFAULTS);
    type(/^Hawl start date/, "2025-03-01");
    expect(document.body.textContent).toContain("Hijri date: 1 Ramadan 1446 AH");
    expect(document.body.textContent).toContain("Hawl due date: 18 Feb 2026 (1 Ramadan 1447 AH)");
    expect(banner()).toMatch(expected);
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
  });

  it("wealth below Nisab: not due, whatever the date", async () => {
    setToday("2026-02-18");
    await runCalculator(zakat, { ...DEFAULTS, gold: "0", silver: "0", cash: "100", inventory: "0" });
    for (const start of ["2025-03-01", "2026-01-01"]) {
      type(/^Hawl start date/, start);
      expect(banner()).toBe("–NO ZAKAT DUENo Zakat due - below Nisab");
    }
  });

  it("the one-day adjustment moves the Hijri date, so the due date follows it", async () => {
    setToday("2026-03-01");
    await runCalculator(zakat, DEFAULTS);
    type(/^Hawl start date/, "2026-02-19");
    expect(banner()).toContain("2 Ramadan 1448 AH (9 Feb 2027)");
    expect(document.body.textContent).toContain("Local moon sighting can differ by a day.");
    type(/^Local Hijri date/, "behind");
    expect(document.body.textContent).toContain("Hijri date: 1 Ramadan 1447 AH");
    expect(banner()).toContain("1 Ramadan 1448 AH (9 Feb 2027)");
  });

  it("a start date in the future shows an error and blocks exports until it is fixed", async () => {
    setToday("2026-02-18");
    await runCalculator(zakat, DEFAULTS);
    type(/^Hawl start date/, "2026-02-19");
    const start = page().getByLabelText(/^Hawl start date/);
    expect(document.getElementById(start.getAttribute("aria-describedby")!)?.textContent).toContain("cannot be in the future");
    expect(exportsEnabled()).toBe(false);
    type(/^Hawl start date/, "");
    expect(exportsEnabled()).toBe(true);
    expect(banner()).toContain("ZAKAT IS DUE");
  });

  it("Solar: 2,772.85, due one solar year later, and 2.577% everywhere, also in exports and the Vault", async () => {
    setToday("2026-02-20");
    await runCalculator(zakat, DEFAULTS, { submit: true });
    type(/^Year type/, "solar");
    expect(screenMetric("Zakat payable")).toBe("2,772.85");
    expect(banner()).toContain("at 2.577% of zakatable wealth");
    type(/^Hawl start date/, "2025-03-01");
    expect(banner()).toContain("(1 Mar 2026)");
    expect(banner()).toContain("2,772.85, at 2.577% of zakatable wealth");
    const results = [...document.querySelectorAll(".zakat-metrics, .zakat-result")].map((el) => el.textContent).join();
    expect(results).toContain("2.577% when eligible");
    expect(results).not.toContain("2.5%");

    const live = await clickExports();
    const deal = persisted(await saveToVault());
    expect(deal.inputs).toMatchObject({
      yearType: "solar", hawlStartDate: "2025-03-01", hawlDueDate: "2026-03-01", localHijriDate: "same",
    });
    expect(Object.keys(deal.results).sort()).toEqual(["eligible", "nisab", "totalProfit", "zakatPayable", "zakatableWealth"]);
    renderVault([deal]);
    const vault = await clickVaultExports(deal.title);
    expect(vault.pdf).toEqual(live.pdf);
    const out = await renderAll(vault.pdf, vault.csv.data, vault.csv.calculator, vault.xlsx.data);
    expect(pdfValueAfterLabel(out.pdf, "Year type")).toBe("Solar (2.577%)");
    expect(pdfValueAfterLabel(out.pdf, "Hawl start date")).toBe("1 Mar 2025 (1 Ramadan 1446 AH)");
    expect(pdfValueAfterLabel(out.pdf, "Hawl due date")).toBe("1 Mar 2026 (12 Ramadan 1447 AH)");
    expect(pdfValueAfterLabel(out.pdf, "Local Hijri date")).toBe("Same as the calendar");
    expect(pdfValueAfterLabel(out.pdf, "Zakat payable (2.577% when eligible)")).toBe("2,772.85");
    for (const text of [out.pdf.pages.join("\n"), JSON.stringify(vault.csv.data), JSON.stringify(vault.xlsx.data)]) {
      expect(text).toContain("2.577%");
      expect(text).not.toContain("2.5%");
      expect(text).not.toMatch(BAD_TEXT);
    }
  });
});

/** The live export, and the deal's export from the Vault, which must be the same. */
async function saveAndExport() {
  const live = await clickExports();
  const deal = persisted(await saveToVault());
  renderVault([deal]);
  const vault = await clickVaultExports(deal.title);
  expect(vault.pdf).toEqual(live.pdf);
  const out = await renderAll(vault.pdf, vault.csv.data, vault.csv.calculator, vault.xlsx.data);
  expect(out.pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
  return { deal, pdf: out.pdf };
}

describe("Part 7: more assets", () => {
  it("all four are counted, saved and exported; the inventory note is shown", async () => {
    await runCalculator(zakat, DEFAULTS, { submit: true });
    expect(document.body.textContent).toContain("Value business inventory at its current selling (market) price.");
    type(/^Shares and investments/, "10000");
    expect(screenMetric("Zakat payable")).toBe("2,940.00");
    type(/^Foreign currency/, "5000");
    type(/^Crypto/, "3000");
    type(/^Saved rental income/, "2000");
    expect(screenMetric("Total zakatable wealth")).toBe("127,600.00");
    expect(screenMetric("Zakat payable")).toBe("3,190.00");
    const { deal, pdf } = await saveAndExport();
    expect(deal.inputs).toMatchObject({ shares: 10000, foreignCurrency: 5000, crypto: 3000, rentalIncome: 2000 });
    expect(pdfValueAfterLabel(pdf, "Shares and investments")).toBe("10,000.00");
    expect(pdfValueAfterLabel(pdf, "Saved rental income")).toBe("2,000.00");
  });
});

describe("Part 8: school of thought and jewellery", () => {
  it("Hanafi by default: no jewellery field and the usual wealth note", async () => {
    await runCalculator(zakat, DEFAULTS);
    expect((page().getByLabelText(/^School of thought/) as HTMLSelectElement).value).toBe("hanafi");
    expect(page().queryByLabelText(/^Personal jewellery/)).toBeNull();
    expect(document.querySelector(".zakat-metrics")!.textContent).toContain("assets less debts you owe");
    expect(document.body.textContent).toContain("should be checked by a qualified scholar");
  });

  it.each([["shafii", "Shafi'i"], ["maliki", "Maliki"], ["hanbali", "Hanbali"]])("%s: 12,000 of jewellery is left out, saved and exported", async (school, name) => {
    await runCalculator(zakat, DEFAULTS, { submit: true });
    type(/^School of thought/, school);
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
    type(/^Personal jewellery/, "12000");
    expect(screenMetric("Nisab threshold")).toBe("8,500.00");
    expect(screenMetric("Total zakatable wealth")).toBe("95,600.00");
    expect(screenMetric("Zakat payable")).toBe("2,390.00");
    const { deal, pdf } = await saveAndExport();
    expect(deal.inputs).toMatchObject({ school, jewellery: 12000 });
    expect(pdfValueAfterLabel(pdf, "School of thought")).toBe(name);
    expect(pdfValueAfterLabel(pdf, "Personal jewellery worn regularly (not counted)")).toBe("12,000.00");
    expect(pdfValueAfterLabel(pdf, "Total zakatable wealth (assets less jewellery you wear and debts you owe)")).toBe("95,600.00");
  });

  it("too much jewellery shows an error and blocks exports; back on Hanafi it is ignored", async () => {
    await runCalculator(zakat, DEFAULTS);
    type(/^School of thought/, "shafii");
    type(/^Personal jewellery/, "42220");
    expect(screenMetric("Zakat payable")).toBe("1,634.50");
    for (const wrong of ["42220.01", "-5"]) {
      type(/^School of thought/, "shafii");
      type(/^Personal jewellery/, wrong);
      expect(document.querySelectorAll(".zakat-field-error")).toHaveLength(1);
      expect(exportsEnabled()).toBe(false);
      type(/^School of thought/, "hanafi");
      expect(exportsEnabled()).toBe(true);
      expect(screenMetric("Zakat payable")).toBe("2,690.00");
    }
    expect((await clickExports()).pdf.inputs.map(({ label }) => label).join()).not.toMatch(/school|jewellery/i);
  });
});

describe("Part 9: bank deduction", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("the remaining card appears only with a deduction, and the banner shows what is left", async () => {
    await runCalculator(zakat, DEFAULTS);
    const cards = () => document.querySelectorAll(".zakat-metric").length;
    expect(cards()).toBe(4);
    expect(document.body.textContent).toContain("Enter your cash savings as they were before the bank took Zakat.");
    expect(document.body.textContent).toContain("ask your bank whether an exemption applies");
    type(/^Zakat already deducted/, "500");
    expect(cards()).toBe(5);
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
    expect(screenMetric("Remaining zakat to pay")).toBe("2,190.00");
    expect(banner()).toContain("ZAKAT IS DUERs 2,190.00");
    type(/^Year type/, "solar");
    expect(screenMetric("Remaining zakat to pay")).toBe("2,272.85");
    type(/^Year type/, "lunar");
    for (const all of ["2690", "5000"]) {
      type(/^Zakat already deducted/, all);
      expect(screenMetric("Remaining zakat to pay")).toBe("0.00");
      expect(banner()).toContain("Nothing left to pay");
    }
  });

  it("before the due date, the banner keeps the date and adds what is left", async () => {
    setToday("2026-02-17");
    await runCalculator(zakat, DEFAULTS);
    type(/^Hawl start date/, "2025-03-01");
    type(/^Zakat already deducted/, "500");
    expect(banner()).toMatch(/will be due on 1 Ramadan 1447 AH .*Left to pay after your bank's deduction: Rs 2,190\.00/);
  });

  it("is saved and exported, and Vault cards still show Zakat payable", async () => {
    await runCalculator(zakat, DEFAULTS, { submit: true });
    type(/^Zakat already deducted/, "500");
    const { deal, pdf } = await saveAndExport();
    expect(deal.inputs.bankDeduction).toBe(500);
    expect(deal.results).toMatchObject({ zakatPayable: 2690, remainingZakatToPay: 2190, totalProfit: 2690 });
    expect(pdfValueAfterLabel(pdf, "Zakat already deducted by your bank this year")).toBe("500.00");
    expect(pdfValueAfterLabel(pdf, "Remaining zakat to pay (after your bank's deduction)")).toBe("2,190.00");
    // Cards show the first four results: in saved order, or shortest name first when read from the database.
    const keys = Object.keys(deal.results);
    expect(keys.slice(0, 4)).toContain("zakatPayable");
    expect([...keys].sort((a, b) => a.length - b.length).slice(0, 4)).toContain("zakatPayable");
  });
});

describe("Business mode", () => {
  it("Personal by default; Business adds one field and the fixed assets note", async () => {
    await runCalculator(zakat, DEFAULTS);
    expect((page().getByLabelText(/^Zakat mode/) as HTMLSelectElement).value).toBe("personal");
    expect(page().queryByLabelText(/^Business receivables/)).toBeNull();
    const fields = document.querySelectorAll(".zakat-field").length;
    type(/^Zakat mode/, "business");
    expect(document.querySelectorAll(".zakat-field")).toHaveLength(fields + 1);
    expect(document.body.textContent).toContain("Enter each amount only once, not in both Debts owed to you and Business receivables.");
    expect(document.body.textContent).toContain("a qualified scholar should confirm it for your case");
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
  });

  it("receivables are counted, saved and exported, with no new result", async () => {
    await runCalculator(zakat, DEFAULTS, { submit: true });
    type(/^Zakat mode/, "business");
    type(/^Business receivables/, "15000");
    expect(screenMetric("Total zakatable wealth")).toBe("122,600.00");
    expect(screenMetric("Zakat payable")).toBe("3,065.00");
    expect(document.querySelectorAll(".zakat-metric")).toHaveLength(4);
    const { deal, pdf } = await saveAndExport();
    expect(deal.inputs).toMatchObject({ zakatMode: "business", businessReceivables: 15000 });
    expect(Object.keys(deal.results).sort()).toEqual(["eligible", "nisab", "totalProfit", "zakatPayable", "zakatableWealth"]);
    expect(pdfValueAfterLabel(pdf, "Zakat mode")).toBe("Business");
    expect(pdfValueAfterLabel(pdf, "Business receivables")).toBe("15,000.00");
  });

  it("receivables can bring wealth exactly to Nisab; Personal ignores them", async () => {
    await runCalculator(zakat, { ...DEFAULTS, gold: "0", silver: "0", cash: "8000", inventory: "0" });
    type(/^Zakat mode/, "business");
    type(/^Business receivables/, "500");
    expect(screenMetric("Zakat payable")).toBe("212.50");
    type(/^Zakat mode/, "personal");
    expect(screenMetric("Total zakatable wealth")).toBe("8,000.00");
    expect(banner()).toContain("NO ZAKAT DUE");
  });

  it("a negative amount shows an error and blocks exports; hidden in Personal, it does neither", async () => {
    await runCalculator(zakat, DEFAULTS);
    type(/^Zakat mode/, "business");
    type(/^Business receivables/, "-5");
    expect(document.querySelectorAll(".zakat-field-error")).toHaveLength(1);
    expect(exportsEnabled()).toBe(false);
    type(/^Zakat mode/, "personal");
    expect(exportsEnabled()).toBe(true);
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
    expect((await clickExports()).pdf.inputs.map(({ label }) => label).join()).not.toMatch(/mode|receivables/i);
  });
});

describe("Phase 140: asset shares", () => {
  const bars = () =>
    [...document.querySelectorAll(".zakat-breakdown li")].map((li) => [
      li.querySelector(".zakat-bar-name")!.textContent,
      li.querySelector(".zakat-bar-percent")!.textContent,
      (li.querySelector(".zakat-bar > span") as HTMLElement).style.width,
    ]);

  it("shows a bar with its percent as text for each asset above 0", async () => {
    await runCalculator(zakat, DEFAULTS);
    expect(bars()).toEqual([
      ["Gold", "30.6%", "30.6%"], ["Silver", "8.7%", "8.7%"], ["Cash savings", "30.6%", "30.6%"], ["Business inventory", "30.1%", "30.1%"],
    ]);
    type(/^Shares and investments/, "10000");
    expect(bars()).toContainEqual(["Shares and investments", "8.5%", "8.5%"]);
    type(/^Shares and investments/, "0");
    type(/^Zakat mode/, "business");
    type(/^Business receivables/, "15000");
    expect(bars()).toContainEqual(["Business receivables", "12.2%", "12.2%"]);
    expect(screenMetric("Zakat payable")).toBe("3,065.00");
  });

  it("shows nothing when every asset is 0", async () => {
    await runCalculator(zakat, { ...DEFAULTS, gold: "0", silver: "0", cash: "0", inventory: "0" });
    expect(document.querySelector(".zakat-breakdown")).toBeNull();
  });

  it("adds a table to the PDF only: CSV and Excel are as before, and the Vault export matches", async () => {
    await runCalculator(zakat, DEFAULTS, { submit: true });
    const live = await clickExports();
    const { deal, pdf } = await saveAndExport();
    expect(deal.inputs.assetBreakdown).toEqual([
      { asset: "Gold", amount: 32892, percent: 30.6 },
      { asset: "Silver", amount: 9328, percent: 8.7 },
      { asset: "Cash savings", amount: 32942, percent: 30.6 },
      { asset: "Business inventory", amount: 32438, percent: 30.1 },
    ]);
    expect(Object.keys(deal.results).sort()).toEqual(["eligible", "nisab", "totalProfit", "zakatPayable", "zakatableWealth"]);
    const text = pdf.pages.join("\n");
    expect(text).toContain("Your assets");
    expect(text).toMatch(/Gold\s+32,892\.00\s+30\.6%/);
    expect(text).toMatch(/Business inventory\s+32,438\.00\s+30\.1%/);

    expect(live.csv.data.tables).toBeUndefined();
    expect(live.xlsx.data.tables).toBeUndefined();
    const out = await renderAll(live.pdf, live.csv.data, live.csv.calculator, live.xlsx.data);
    expect(out.csv.map(({ name }) => name.replace(/\d{4}-\d\d-\d\d/, "DAY"))).toEqual(["zakat-DAY-data.csv", "zakat-DAY-summary.csv"]);
    expect(out.csv.map(({ raw }) => raw).join()).not.toContain("Your assets");
    expect(out.xlsx.worksheets.map(({ name }) => name)).toEqual(["Summary"]);
  });

  it.each(CALCULATORS.filter(({ name }) => name !== "Zakat").map(({ name }) => name))(
    "%s: its exports have no PDF-only table",
    async (name) => {
      const other = spec(name);
      await runCalculator(other, other.cases.normal, { submit: true });
      const live = await clickExports();
      for (const data of [live.pdf, live.csv.data, live.xlsx.data]) expect(data.pdfOnlyTables).toBeUndefined();
    },
  );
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

  it("a Phase 137 deal exports the rows it was saved with: no year type or Hawl rows", async () => {
    const inputs = { ...OLD_DEAL.inputs, nisabStandard: "gold", nisabUnits: "international", currency: "PKR" };
    renderVault([{ ...OLD_DEAL, inputs }]);
    const { pdf } = await clickVaultExports(OLD_DEAL.title);
    expect(page().queryByRole("alert")).toBeNull();
    expect(pdf.inputs.map(({ label, value }) => [label, value])).toEqual([
      ["Currency", "PKR"],
      ["Nisab standard", "Gold, International"],
      ["Gold price per gram", 100],
      ["Gold value", 32892],
      ["Silver value", 9328],
      ["Cash savings", 32942],
      ["Business inventory", 32438],
      ["Debts owed to you", 0],
      ["Debts due within the next 12 months", 20000],
    ]);
    expect(pdf.results.at(-1)).toMatchObject({ label: "Zakat payable (2.5% when eligible)", value: 2190 });
  });

  it("a Phase 138A deal exports the rows it was saved with: nothing from Phase 138B", async () => {
    const inputs = {
      ...OLD_DEAL.inputs, nisabStandard: "gold", nisabUnits: "international", currency: "PKR",
      yearType: "lunar", hawlStartDate: "2025-03-01", hawlDueDate: "2026-02-18", localHijriDate: "same",
    };
    renderVault([{ ...OLD_DEAL, inputs }]);
    const { pdf } = await clickVaultExports(OLD_DEAL.title);
    expect(page().queryByRole("alert")).toBeNull();
    expect(pdf.inputs.map(({ label, value }) => [label, value])).toEqual([
      ["Currency", "PKR"],
      ["Nisab standard", "Gold, International"],
      ["Year type", "Lunar (2.5%)"],
      ["Hawl start date", "1 Mar 2025 (1 Ramadan 1446 AH)"],
      ["Hawl due date", "18 Feb 2026 (1 Ramadan 1447 AH)"],
      ["Local Hijri date", "Same as the calendar"],
      ["Gold price per gram", 100],
      ["Gold value", 32892],
      ["Silver value", 9328],
      ["Cash savings", 32942],
      ["Business inventory", 32438],
      ["Debts owed to you", 0],
      ["Debts due within the next 12 months", 20000],
    ]);
    expect(pdf.results.map(({ label }) => label)).toEqual([
      "Nisab threshold (85 g gold)", "Total zakatable wealth (assets less debts you owe)", "Wealth meets nisab?",
      "Zakat payable (2.5% when eligible)",
    ]);
  });

  it("a Phase 138B deal exports the rows it was saved with: no business rows", async () => {
    const inputs = {
      ...OLD_DEAL.inputs, nisabStandard: "gold", nisabUnits: "international", currency: "PKR",
      shares: 10000, foreignCurrency: 5000, crypto: 3000, rentalIncome: 2000, school: "shafii", jewellery: 12000, bankDeduction: 500,
    };
    const results = { nisab: 8500, zakatableWealth: 95600, zakatPayable: 2390, eligible: true, remainingZakatToPay: 1890, totalProfit: 2390 };
    renderVault([{ ...OLD_DEAL, inputs, results }]);
    const { pdf } = await clickVaultExports(OLD_DEAL.title);
    expect(page().queryByRole("alert")).toBeNull();
    expect(pdf.inputs.map(({ label, value }) => [label, value])).toEqual([
      ["Currency", "PKR"],
      ["Nisab standard", "Gold, International"],
      ["School of thought", "Shafi'i"],
      ["Gold price per gram", 100],
      ["Gold value", 32892],
      ["Silver value", 9328],
      ["Cash savings", 32942],
      ["Business inventory", 32438],
      ["Debts owed to you", 0],
      ["Shares and investments", 10000],
      ["Foreign currency", 5000],
      ["Crypto", 3000],
      ["Saved rental income", 2000],
      ["Personal jewellery worn regularly (not counted)", 12000],
      ["Debts due within the next 12 months", 20000],
      ["Zakat already deducted by your bank this year", 500],
    ]);
    expect(pdf.results.map(({ value }) => value)).toEqual([8500, 95600, true, 2390, 1890]);
  });

  it("deals from every earlier phase export with no breakdown table", async () => {
    const phase137 = { ...OLD_DEAL.inputs, nisabStandard: "gold", nisabUnits: "international", currency: "PKR" };
    for (const inputs of [OLD_DEAL.inputs, phase137, { ...phase137, zakatMode: "business", metalRateSource: "Frankfurter", metalRateDate: "4 Dec 2026" }]) {
      cleanup();
      renderVault([{ ...OLD_DEAL, inputs }]);
      const vault = await clickVaultExports(OLD_DEAL.title);
      expect(vault.pdf.pdfOnlyTables).toBeUndefined();
      expect(vault.pdf.tables).toBeUndefined();
    }
  });

  it("a Phase 139A deal exports the rows it was saved with: no live price row", async () => {
    const inputs = {
      ...OLD_DEAL.inputs, nisabStandard: "gold", nisabUnits: "international", currency: "PKR",
      silverPricePerGram: 1.2, zakatMode: "business", businessReceivables: 15000,
    };
    renderVault([{ ...OLD_DEAL, inputs }]);
    const { pdf } = await clickVaultExports(OLD_DEAL.title);
    expect(page().queryByRole("alert")).toBeNull();
    expect(pdf.inputs.map(({ label, value }) => [label, value])).toEqual([
      ["Currency", "PKR"],
      ["Nisab standard", "Gold, International"],
      ["Zakat mode", "Business"],
      ["Silver price per gram", 1.2],
      ["Gold price per gram", 100],
      ["Gold value", 32892],
      ["Silver value", 9328],
      ["Cash savings", 32942],
      ["Business inventory", 32438],
      ["Debts owed to you", 0],
      ["Business receivables", 15000],
      ["Debts due within the next 12 months", 20000],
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
