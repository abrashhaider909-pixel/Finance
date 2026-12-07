/**
 * CLIENTS-1: "Prepared for" in the PDF. Without preparedFor the bytes are the ones pinned before any
 * of this existed (the same 7 reports and hashes as pdfReportUnchanged.test.ts). With it: one line
 * under the title, or on the cover when there is a cover. SAMPLE values only.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildReport, type ReportData } from "../../lib/pdfReport";
import { BAD_TEXT } from "../helpers/readers";
import { GENERATED, PLAIN_HASHES, PLAIN_REPORTS, SAMPLE_LOGO, SAMPLE_NAME, pageTexts } from "../branding/sampleBranding";

async function render(data: ReportData) {
  const pdf = await buildReport({ ...data, generatedAt: GENERATED });
  pdf.setCreationDate(GENERATED);
  pdf.setFileId("00000000000000000000000000000000");
  const raw = pdf.output();
  return { hash: createHash("sha256").update(raw, "latin1").digest("hex"), pages: pageTexts(raw), count: pdf.getNumberOfPages() };
}

const murabaha = PLAIN_REPORTS[1][1];
const brand = { name: SAMPLE_NAME, line: "Licence SAMPLE-000", logo: SAMPLE_LOGO };
const CLIENT = "SAMPLE CLIENT - TEST ONLY";

describe("no preparedFor: unchanged", () => {
  it.each(PLAIN_REPORTS)("%s: the pinned plain hash", async (name, data) => {
    expect(data.preparedFor).toBeUndefined();
    expect((await render(data)).hash).toBe(PLAIN_HASHES[name]);
  });

  it("an empty preparedFor draws nothing (same bytes as without it)", async () => {
    expect((await render({ ...murabaha, preparedFor: "" })).hash).toBe(PLAIN_HASHES.Murabaha);
  });

  it("a BR-1 branded PDF without a client is the same as before CLIENTS-1 (no extra text, same pages)", async () => {
    const branded = await render({ ...murabaha, brand, cover: true, assumptions: ["SAMPLE note."] });
    expect(branded.pages.join("\n")).not.toContain("Prepared for");
    const again = await render({ ...murabaha, brand, cover: true, assumptions: ["SAMPLE note."], preparedFor: undefined });
    expect(again.hash).toBe(branded.hash);
  });
});

describe("with preparedFor (SAMPLE client)", () => {
  it("no cover: one line under the title on page 1; the page count is unchanged", async () => {
    const plain = await render(murabaha);
    const result = await render({ ...murabaha, preparedFor: CLIENT });
    expect(result.count).toBe(plain.count);
    expect(result.pages[0]).toContain(`Prepared for ${CLIENT}`);
    expect(result.pages.slice(1).join("\n")).not.toContain("Prepared for");
    const first = result.pages[0];
    expect(first.indexOf("Murabaha Financing Report")).toBeLessThan(first.indexOf(`Prepared for ${CLIENT}`));
    expect(first.indexOf(`Prepared for ${CLIENT}`)).toBeLessThan(first.indexOf("Inputs"));
  });

  it("with advisor branding and no cover: Prepared by in the header, Prepared for under the title", async () => {
    const result = await render({ ...murabaha, brand, preparedFor: CLIENT });
    expect(result.pages[0]).toContain(`Prepared by ${SAMPLE_NAME}`);
    expect(result.pages[0]).toContain(`Prepared for ${CLIENT}`);
  });

  it("with a cover: on the cover, not again under the title", async () => {
    const plain = await render(murabaha);
    const result = await render({ ...murabaha, brand, cover: true, preparedFor: CLIENT });
    expect(result.count).toBe(plain.count + 1);
    expect(result.pages[0]).toContain(`Prepared for ${CLIENT}`);
    expect(result.pages[0].indexOf(`Prepared by ${SAMPLE_NAME}`)).toBeLessThan(result.pages[0].indexOf(`Prepared for ${CLIENT}`));
    expect(result.pages.slice(1).join("\n")).not.toContain("Prepared for");
  });

  it("every report reads cleanly with a client", async () => {
    for (const [, data] of PLAIN_REPORTS) {
      const result = await render({ ...data, preparedFor: CLIENT });
      expect(result.pages.join("\n")).not.toMatch(BAD_TEXT);
      expect(result.pages.join("\n")).not.toMatch(/AAOIFI|\bstandard\b/i);
    }
  });
});
