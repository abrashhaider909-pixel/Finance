import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { renderAll, pdfValueAfterLabel } from "../helpers/check";
import { expectAllMissing } from "../helpers/missing";
import { BAD_TEXT, csvSummaryValue } from "../helpers/readers";
import { clickVaultExports, dealCard, renderVault } from "../helpers/vault";

/**
 * Old saved deals (from before fields existed, or with damaged values) open on the
 * real Vault page and export without crashing: missing values show "-" in the PDF
 * and empty cells in CSV/Excel, and nothing shows NaN, undefined or [object Object].
 */

const TYPES = ["Murabaha", "Ijara", "Islamic Mortgage", "Mudaraba", "Musharaka", "Takaful", "Zakat"];

const deal = (calculator_type: string, inputs: Record<string, unknown>, results: Record<string, unknown>): VaultDeal => ({
  id: `old-${calculator_type}`,
  calculator_type,
  title: `${calculator_type} - old deal`,
  inputs,
  results,
  created_at: "2024-02-03T04:05:06.000Z",
});

// One known field per type, saved as a string the way some old deals were.
const ONE_FIELD: Record<string, [inputKey: string, inputLabel: string]> = {
  Murabaha: ["assetCost", "Asset cost"],
  Ijara: ["propertyPrice", "Property price"],
  "Islamic Mortgage": ["propertyPrice", "Property price"],
  Mudaraba: ["capital", "Invested capital"],
  Musharaka: ["totalProjectCost", "Total project cost"],
  Takaful: ["coverageAmount", "Coverage amount"],
  Zakat: ["cashSavings", "Cash savings"],
};

describe.each(TYPES)("%s old Vault deal", (type) => {
  it("with no inputs or results: exports '-' / empty cells, no crash", async () => {
    const old = deal(type, {}, {});
    renderVault([old]);
    expect(document.body.textContent).not.toMatch(BAD_TEXT);
    const exported = await clickVaultExports(old.title);
    expect(screen.queryByRole("alert")).toBeNull();
    await expectAllMissing(exported.pdf, exported.csv.calculator);
  });

  it("with one string field and damaged values: known value shown, the rest '-', no crash", async () => {
    const [key, label] = ONE_FIELD[type];
    const old = deal(
      type,
      { [key]: "12500", unknownOldField: { nested: true } },
      {
        amortizationSchedule: [null, 5, "row", { month: 1 }],
        ownershipSchedule: "not a list",
        totalPayable: "abc",
        eligible: "yes",
      },
    );
    renderVault([old]);
    expect(dealCard(old.title).getByRole("button", { name: "Export Excel" })).toBeTruthy();
    const exported = await clickVaultExports(old.title);
    expect(screen.queryByRole("alert")).toBeNull();
    const out = await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
    expect(pdfValueAfterLabel(out.pdf, label)).toBe("12,500.00");
    expect(csvSummaryValue(out.csv, "Inputs", label)).toBe("12500.00");
    for (const field of exported.pdf.results) expect(pdfValueAfterLabel(out.pdf, field.label), field.label).toBe("-");
    expect(out.pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
    for (const file of out.csv) expect(file.raw).not.toMatch(BAD_TEXT);
  });
});
