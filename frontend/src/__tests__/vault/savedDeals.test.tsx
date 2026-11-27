import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { buildCsvFiles, csvZipFileName } from "../../lib/csvExport";
import { CALCULATORS, clickExports, runCalculator, saveToVault, spec } from "../helpers/calculators";
import { renderVault, clickVaultExports, dealCard, persisted } from "../helpers/vault";
import { captured } from "../helpers/capture";
import { calculatorReportFor, hasCalculatorReport } from "../../lib/calculatorReports";

/**
 * A deal saved with the calculator's real "Save to Vault" button, stored as JSON,
 * then exported from the real Vault page, gives exactly the same report as the
 * live calculator's own export buttons.
 */

const WITH_REPORT = CALCULATORS.filter((c) => c.vaultType !== null);

describe.each(WITH_REPORT)("$name: Vault export = live export", (calc) => {
  it("same report data, CSV files and Excel input", async () => {
    // Submit like a user: several calculators only show "Save to Vault" after it.
    await runCalculator(calc, calc.cases.normal, { submit: true });
    const live = await clickExports();
    const deal = persisted(await saveToVault());
    expect(deal.calculator_type).toBe(calc.vaultType);

    renderVault([deal]);
    const vault = await clickVaultExports(deal.title);
    expect(screen.queryByRole("alert")).toBeNull();

    expect(vault.pdf).toEqual(live.pdf);
    expect(vault.csv.data).toEqual(live.csv.data);
    expect(vault.xlsx.data).toEqual(live.xlsx.data);
    expect(vault.xlsx.filename).toBe(live.xlsx.filename);
    const at = new Date("2026-05-06T07:08:00Z");
    expect(csvZipFileName(vault.csv.calculator, at)).toBe(csvZipFileName(live.csv.calculator, at));
    expect(buildCsvFiles({ ...vault.csv.data, generatedAt: at }, vault.csv.calculator)).toEqual(
      buildCsvFiles({ ...live.csv.data, generatedAt: at }, live.csv.calculator),
    );
  });
});

describe("Bond & Sukuk in the Vault (no shared report builder)", () => {
  it.each(["Bond", "Ijara Sukuk"] as const)("%s deal: page renders, no CSV/Excel export, PDF falls back without crashing", async (kind) => {
    const calc = spec("Bond & Sukuk");
    await runCalculator(calc, calc.cases.normal, {
      before: () => {
        if (kind === "Ijara Sukuk") screen.getByRole("button", { name: "Ijara Sukuk" }).click();
      },
    });
    const deal = persisted(await saveToVault());
    expect(deal.calculator_type).toBe(kind);
    expect(hasCalculatorReport(kind)).toBe(false);
    expect(calculatorReportFor(kind, deal.inputs, deal.results)).toBeNull();

    renderVault([deal]);
    const card = dealCard(deal.title);
    expect(card.queryByRole("button", { name: "Export CSV" })).toBeNull();
    expect(card.queryByRole("button", { name: "Export Excel" })).toBeNull();
    // The Vault still offers its generic key/value PDF for these deals; it must not crash.
    card.getByRole("button", { name: "Export PDF" }).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(captured.genericPdf).toBe(1);
    expect(captured.pdf).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
