/**
 * BR-1D: the Murabaha and Musharaka pages no longer name a standard. Each shows a plain note that
 * the calculator is for education, is not Shariah advice and that a contract should be reviewed by
 * a qualified Shariah scholar. The note is on the screen only: the exports never contained it.
 */
import { describe, expect, it } from "vitest";
import { clickExports, runCalculator, spec } from "../helpers/calculators";

const MURABAHA_NOTE =
  "Murabaha is a cost-plus sale, not an interest-based loan. This calculator is for education only and is not Shariah advice. Have any contract reviewed by a qualified Shariah scholar.";
const MUSHARAKA_NOTE =
  "Musharaka is a partnership: profit is shared as agreed and any loss by each partner's share of the capital. This calculator is for education only and is not Shariah advice. Have any contract reviewed by a qualified Shariah scholar.";

const text = () => document.body.textContent ?? "";

describe.each([
  ["Murabaha", ".murabaha-note", MURABAHA_NOTE],
  ["Musharaka", ".musharaka-note", MUSHARAKA_NOTE],
])("%s page", (name, selector, note) => {
  it("shows the new note in the same place and names no standard", async () => {
    await runCalculator(spec(name), spec(name).cases.normal);
    expect(document.querySelector(selector)?.textContent?.trim()).toBe(note);
    expect(text()).not.toMatch(/AAOIFI/i);
    expect(text()).not.toMatch(/\bstandard\b/i);
  });

  it("the exports do not carry the on-screen note", async () => {
    await runCalculator(spec(name), spec(name).cases.normal);
    const out = await clickExports();
    expect(JSON.stringify(out)).not.toContain("qualified Shariah scholar");
    expect(JSON.stringify(out)).not.toMatch(/AAOIFI/i);
  });
});
