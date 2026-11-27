import { describe, expect, it } from "vitest";
import { CALCULATORS, clickExports, exportsEnabled, runCalculator, type Inputs } from "./calculators";
import { renderAll } from "./check";
import { BAD_TEXT, excelDisplay } from "./readers";

/**
 * Empty inputs, zero values and very large values, typed into the real
 * calculators (one file per kind so they run in parallel). The screen and (when export is allowed) every PDF / CSV / Excel
 * output must never show "NaN", "undefined", "Infinity" or "[object Object]".
 */

const ZERO: Record<string, Inputs> = {
  "Bond & Sukuk": { face: "1000", coupon: "0", yield: "0", years: "5", freq: "1" },
  Murabaha: { assetCost: "1000", profitRate: "0", tenureMonths: "12", downPayment: "0" },
  "Islamic Mortgage": { price: "100000", down: "0", rate: "0", years: "1", type: "Murabaha" },
  Ijara: { price: "100000", down: "0", rate: "0", years: "1", residual: "0" },
  Mudaraba: { capital: "1000", profit: "0", share: "0" },
  Musharaka: { cost: "1000", bank: "0", customer: "100", profit: "0", bankShare: "0", customerShare: "100", years: "1" },
  Takaful: { age: "18", coverage: "1000", term: "1", model: "Wakalah", tabarru: "0" },
  Zakat: { goldPrice: "1", gold: "0", silver: "0", cash: "0", inventory: "0", receivables: "0", debts: "0" },
};

const LARGE: Record<string, Inputs> = {
  "Bond & Sukuk": { face: "1000000000000", coupon: "25", yield: "30", years: "10", freq: "12" },
  Murabaha: { assetCost: "1000000000000", profitRate: "99", tenureMonths: "12", downPayment: "0" },
  "Islamic Mortgage": { price: "1000000000000", down: "0", rate: "50", years: "1", type: "Ijara" },
  Ijara: { price: "1000000000000", down: "0", rate: "50", years: "1", residual: "100" },
  Mudaraba: { capital: "1000000000000", profit: "100000000000", share: "100" },
  Musharaka: { cost: "1000000000000", bank: "100", customer: "0", profit: "100", bankShare: "100", customerShare: "0", years: "1" },
  Takaful: { age: "100", coverage: "1000000000000", term: "50", model: "Mudarabah", tabarru: "100" },
  Zakat: { goldPrice: "1000000", gold: "1000000000000", silver: "1000000000000", cash: "1000000000000", inventory: "1000000000000", receivables: "1000000000000", debts: "0" },
};

function emptyInputs(fields: Record<string, RegExp>): Inputs {
  // Selects cannot be empty; every typed field is cleared.
  const selects = new Set(["freq", "type", "model"]);
  return Object.fromEntries(Object.keys(fields).filter((k) => !selects.has(k)).map((k) => [k, ""]));
}

async function expectCleanExports() {
  const exported = await clickExports();
  const out = await renderAll(exported.pdf, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
  expect(out.pdf.pages.join("\n"), "PDF text").not.toMatch(BAD_TEXT);
  for (const file of out.csv) {
    expect(file.raw, file.name).not.toMatch(BAD_TEXT);
    // Plain numbers, never exponent notation (1e+12).
    expect(file.raw, file.name).not.toMatch(/\d[eE][+-]?\d/);
  }
  out.xlsx.eachSheet((sheet) =>
    sheet.eachRow((row) => row.eachCell((cell) => expect(excelDisplay(cell), `${sheet.name}!${cell.address}`).not.toMatch(BAD_TEXT))),
  );
}

export function edgeSuite(kind: "empty" | "zero" | "large") {
  describe.each(CALCULATORS)(`$name: ${kind} inputs`, (calc) => {
    if (kind === "empty") {
      it("no bad text, and no export of an invalid result", async () => {
        await runCalculator(calc, emptyInputs(calc.fields), { submit: true });
        expect(document.body.textContent).not.toMatch(BAD_TEXT);
        expect(exportsEnabled(), "export buttons must be disabled for empty inputs").toBe(false);
      });
      return;
    }
    it("screen and all exports are clean", async () => {
      await runCalculator(calc, (kind === "zero" ? ZERO : LARGE)[calc.name]);
      expect(document.body.textContent).not.toMatch(BAD_TEXT);
      expect(exportsEnabled()).toBe(true);
      await expectCleanExports();
    });
  });
}
