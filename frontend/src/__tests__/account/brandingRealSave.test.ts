/**
 * BR-1B: the REAL download path (downloadReport -> saveReport -> buildReport -> pdf.save), not the
 * test mock of downloadReport from setup.ts. jsPDF is wrapped here only so that save() records the
 * document instead of starting a browser download. SAMPLE values only.
 *
 * - Nothing stored: the saved bytes equal the plain buildReport bytes and the hash pinned before
 *   branding existed.
 * - Branding stored: the logo, "Prepared by", the cover and the assumptions page are in the file.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

type SavedDoc = { name: string; doc: { setCreationDate: (d: Date) => void; setFileId: (id: string) => void; output: () => string; getNumberOfPages: () => number } };
const saved = vi.hoisted(() => ({ docs: [] as SavedDoc[] }));

vi.mock("jspdf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("jspdf")>();
  const Real = actual.jsPDF as unknown as new (...args: unknown[]) => Record<string, unknown>;
  function SpyPDF(...args: unknown[]) {
    const doc = new Real(...args);
    doc.save = (name: string) => {
      saved.docs.push({ name, doc: doc as unknown as SavedDoc["doc"] });
      return doc;
    };
    return doc;
  }
  Object.setPrototypeOf(SpyPDF, Real);
  SpyPDF.prototype = (Real as unknown as { prototype: object }).prototype;
  return { ...actual, jsPDF: SpyPDF, default: SpyPDF };
});

import type * as PdfReportModule from "../../lib/pdfReport";
import { GENERATED, PLAIN_HASHES, PLAIN_REPORTS, SAMPLE_NAME, imageCount, pageTexts, storeSample } from "../branding/sampleBranding";

const ZERO_ID = "00000000000000000000000000000000";

/** The real module (setup.ts replaces downloadReport for every other test). */
async function realPdfReport(): Promise<typeof PdfReportModule> {
  return vi.importActual<typeof PdfReportModule>("../../lib/pdfReport");
}

function fixed(doc: SavedDoc["doc"]): string {
  doc.setCreationDate(GENERATED);
  doc.setFileId(ZERO_ID);
  return doc.output();
}

const sha = (raw: string) => createHash("sha256").update(raw, "latin1").digest("hex");

afterEach(() => {
  saved.docs.length = 0;
  window.localStorage.clear();
});

describe("the real saveReport", () => {
  it.each(PLAIN_REPORTS)("%s, nothing stored: the saved file equals the plain buildReport output and the pinned hash", async (name, data) => {
    const { buildReport, downloadReport } = await realPdfReport();
    const report = { ...data, generatedAt: GENERATED };
    await downloadReport(report);
    expect(saved.docs).toHaveLength(1);
    const savedRaw = fixed(saved.docs[0].doc);
    const plainRaw = fixed((await buildReport(report)) as unknown as SavedDoc["doc"]);
    expect(savedRaw).toBe(plainRaw);
    expect(sha(savedRaw)).toBe(PLAIN_HASHES[name]);
    expect(saved.docs[0].name.endsWith(".pdf")).toBe(true);
  });

  it("branding stored: the saved file has the logo, Prepared by on every page, the cover and the assumptions page", async () => {
    const { buildReport, downloadReport } = await realPdfReport();
    const report = { ...PLAIN_REPORTS[1][1], generatedAt: GENERATED };
    const plainCount = (await buildReport(report)).getNumberOfPages();
    await downloadReport(report);
    storeSample();
    await downloadReport(report);
    expect(saved.docs).toHaveLength(2);
    // The file name is the same as without branding.
    expect(saved.docs[1].name).toBe(saved.docs[0].name);
    const raw = fixed(saved.docs[1].doc);
    const pages = pageTexts(raw);
    expect(saved.docs[1].doc.getNumberOfPages()).toBe(plainCount + 2);
    expect(imageCount(raw)).toBe(1);
    for (const text of pages) expect(text).toContain(`Prepared by ${SAMPLE_NAME}`);
    expect(pages[0]).toContain("Murabaha Financing Report");
    expect(pages[0]).toContain("Licence SAMPLE-000");
    expect(pages[1]).toContain("Inputs");
    expect(pages.at(-1)).toContain("Assumptions and notes");
    expect(pages.at(-1)).toContain("Fees are not included.");
    expect(pages.at(-1)).toContain(`Page ${plainCount + 2} of ${plainCount + 2}`);
  });
});
