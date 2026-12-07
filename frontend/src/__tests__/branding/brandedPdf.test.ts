/**
 * BR-1B: the PDF with and without branding. Without it, the bytes are exactly the ones pinned
 * before branding existed (the same 7 reports and hashes as pdfReportUnchanged.test.ts). With it,
 * the header, the cover, the assumptions page and Page X of Y. SAMPLE values only.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { brandReport, reportForDownload } from "../../lib/branding";
import { buildReport, type ReportData } from "../../lib/pdfReport";
import { BAD_TEXT } from "../helpers/readers";
import {
  GENERATED,
  NO_STANDARD,
  PLAIN_HASHES,
  PLAIN_REPORTS,
  SAMPLE_JPEG_16,
  SAMPLE_LOGO,
  SAMPLE_NAME,
  SAMPLE_SETTINGS,
  base64,
  imageCount,
  pageTexts,
  storeSample,
} from "./sampleBranding";

async function render(data: ReportData) {
  const pdf = await buildReport({ ...data, generatedAt: GENERATED });
  pdf.setCreationDate(GENERATED);
  pdf.setFileId("00000000000000000000000000000000");
  const raw = pdf.output();
  return { raw, hash: createHash("sha256").update(raw, "latin1").digest("hex"), pages: pageTexts(raw), count: pdf.getNumberOfPages() };
}

const murabaha = PLAIN_REPORTS[1][1];
const brand = { name: SAMPLE_NAME, line: "Licence SAMPLE-000", logo: SAMPLE_LOGO };
const labels = (pages: string[]) => pages.map((page) => /Page \d+ of \d+/.exec(page)?.[0]);

afterEach(() => window.localStorage.clear());

describe("no branding: byte-identical to before", () => {
  it.each(PLAIN_REPORTS)("%s through reportForDownload with nothing stored", async (name, data) => {
    expect(reportForDownload(data)).toBe(data);
    expect((await render(reportForDownload(data))).hash).toBe(PLAIN_HASHES[name]);
  });

  it.each(PLAIN_REPORTS)("%s with branding stored but switched off", async (name, data) => {
    storeSample({ enabled: false });
    expect((await render(reportForDownload(data))).hash).toBe(PLAIN_HASHES[name]);
    expect((await render(brandReport(data, null))).hash).toBe(PLAIN_HASHES[name]);
  });
});

describe("with branding (SAMPLE values)", () => {
  it("brand only: the same number of pages, Prepared by on every page, one logo image", async () => {
    const plain = await render(murabaha);
    const branded = await render({ ...murabaha, brand });
    expect(branded.count).toBe(plain.count);
    expect(branded.hash).not.toBe(plain.hash);
    for (const page of branded.pages) expect(page).toContain(`Prepared by ${SAMPLE_NAME}`);
    expect(imageCount(plain.raw)).toBe(0);
    expect(imageCount(branded.raw)).toBe(1);
    expect(labels(branded.pages)).toEqual(labels(plain.pages));
  });

  it("cover: one more page first, with the title, who prepared it, the line, the date and the disclaimer", async () => {
    const plain = await render(murabaha);
    const branded = await render({ ...murabaha, brand, cover: true });
    const n = plain.count;
    expect(branded.count).toBe(n + 1);
    const cover = branded.pages[0];
    for (const words of ["Murabaha Financing Report", `Prepared by ${SAMPLE_NAME}`, "Licence SAMPLE-000", "Date: Dec 05, 2026", "Educational estimate only."]) {
      expect(cover).toContain(words);
    }
    expect(cover).not.toContain("Inputs");
    expect(branded.pages[1]).toContain("Inputs");
    expect(labels(branded.pages)).toEqual(Array.from({ length: n + 1 }, (_, index) => `Page ${index + 1} of ${n + 1}`));
    // The logo is drawn on the cover and in every header, but stored once.
    expect(imageCount(branded.raw)).toBe(1);
  });

  it("assumptions: one more page at the end with every note and the closing line", async () => {
    const plain = await render(murabaha);
    const notes = ["Rates are the SAMPLE rates.", "Fees are not included."];
    const branded = await render({ ...murabaha, brand, assumptions: notes });
    expect(branded.count).toBe(plain.count + 1);
    const last = branded.pages.at(-1)!;
    expect(last).toContain("Assumptions and notes");
    for (const note of notes) expect(last).toContain(note);
    // The closing line wraps over two PDF lines.
    expect(last.replace(/\s+/g, " ")).toContain(`These notes were added by ${SAMPLE_NAME}, who prepared this report. They are not checked by NoorFinance.`);
    expect(branded.pages.slice(0, -1).join("\n")).not.toContain("Assumptions and notes");
  });

  it("cover and assumptions together: two more pages, numbered 1 to N+2", async () => {
    const plain = await render(murabaha);
    const n = plain.count;
    const branded = await render({ ...murabaha, brand, cover: true, assumptions: ["TEST ONLY note."] });
    expect(branded.count).toBe(n + 2);
    expect(labels(branded.pages)).toEqual(Array.from({ length: n + 2 }, (_, index) => `Page ${index + 1} of ${n + 2}`));
  });

  it("from stored settings: the same PDF as the fields set by hand", async () => {
    storeSample();
    const fromStorage = await render(reportForDownload(murabaha));
    const byHand = await render({ ...murabaha, brand, cover: true, assumptions: ["Rates are the SAMPLE rates.", "Fees are not included.", "TEST ONLY note."] });
    expect(fromStorage.hash).toBe(byHand.hash);
    expect(SAMPLE_SETTINGS.cover).toBe(true);
  });

  it("a JPEG logo is stored once too", async () => {
    const jpegBrand = { name: SAMPLE_NAME, logo: { dataUrl: `data:image/jpeg;base64,${base64(SAMPLE_JPEG_16)}`, format: "JPEG" as const, width: 16, height: 16 } };
    const branded = await render({ ...murabaha, brand: jpegBrand, cover: true });
    expect(imageCount(branded.raw)).toBe(1);
  });

  it("a logo that cannot be drawn is skipped; the rest still prints", async () => {
    const broken = { name: SAMPLE_NAME, logo: { dataUrl: "data:image/png;base64,AAAA", format: "PNG" as const, width: 16, height: 16 } };
    const branded = await render({ ...murabaha, brand: broken, cover: true });
    expect(imageCount(branded.raw)).toBe(0);
    expect(branded.pages[0]).toContain(`Prepared by ${SAMPLE_NAME}`);
  });

  it("a very long name is cut to one line in the header", async () => {
    const long = { name: "N".repeat(80) };
    const branded = await render({ ...murabaha, brand: long });
    expect(branded.pages[0]).toMatch(/Prepared by N+\.\.\./);
  });

  it("every branded report reads cleanly: no NaN, undefined or named standard", async () => {
    for (const [, data] of PLAIN_REPORTS) {
      const branded = await render({ ...data, brand, cover: true, assumptions: ["TEST ONLY note."] });
      const all = branded.pages.join("\n");
      expect(all).not.toMatch(BAD_TEXT);
      expect(all).not.toMatch(NO_STANDARD);
    }
  });
});
