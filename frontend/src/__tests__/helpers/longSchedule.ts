import { expect } from "vitest";
import type { ReportData } from "../../lib/pdfReport";
import { clickExports, screenTableRows } from "./calculators";
import { checkTable, pdfFormattedRows, renderAll, type Rendered } from "./check";

export type LongSchedule = { months: number; title: RegExp };

/**
 * After a calculator has been rendered with a long monthly term: the schedule has
 * `months` rows in the report data, CSV and Excel; the PDF spans several pages, each
 * page is numbered, and every page the table runs over repeats its header row.
 */
export async function checkLongSchedule(months: number, tableTitle: RegExp, fromScreen: boolean) {
  const exported = await clickExports();
  const data = exported.pdf;
  const out = await renderAll(data, exported.csv.data, exported.csv.calculator, exported.xlsx.data);
  const index = data.tables!.findIndex((t) => tableTitle.test(t.title));
  expect(index, `table ${tableTitle}`).toBeGreaterThanOrEqual(0);
  // Row counts and every cell value: report = PDF = CSV = Excel (and = screen when shown).
  checkTable(out, data, index, fromScreen ? screenTableRows() : pdfFormattedRows(data, index));
  checkLongSchedulePages(out, data, { months, title: tableTitle });
}

/** Row count plus the multi-page PDF checks, on already-built outputs. */
export function checkLongSchedulePages(out: Rendered, data: ReportData, long: LongSchedule) {
  const index = data.tables!.findIndex((t) => long.title.test(t.title));
  expect(index, `table ${long.title}`).toBeGreaterThanOrEqual(0);
  const table = data.tables![index];
  expect(table.rows, "report rows").toHaveLength(long.months);
  expect(out.csv.filter((f) => !f.name.endsWith("-summary.csv"))[data.tables!.length === 1 ? 0 : index].rows.length - 1, "CSV rows").toBe(long.months);

  const { pdf } = out;
  expect(pdf.pageCount, "PDF pages").toBeGreaterThanOrEqual(5);
  expect(pdf.declaredPages, "page count written in the PDF").toBe(pdf.pageCount);
  expect(pdf.pages, "one text stream per page").toHaveLength(pdf.pageCount);
  pdf.pages.forEach((text, i) => expect(text, `page ${i + 1} footer`).toContain(`Page ${i + 1} of ${pdf.pageCount}`));

  const labels = table.columns.map((c) => c.label);
  const hasHeader = (text: string) => {
    const lines = text.split("\n");
    return lines.some((_, i) => labels.every((label, j) => lines[i + j] === label));
  };
  const first = pdf.pages.findIndex((text) => text.split("\n").includes(table.title));
  expect(first, "table title page").toBeGreaterThanOrEqual(0);
  // The table runs from its title page to the page holding its last row.
  const lastRowText = pdfFormattedRows(data, index).at(-1)!;
  // (Last match; the project targets ES2022, which has no findLastIndex.)
  const last = pdf.pages.reduce((found, text, p) => {
    const lines = text.split("\n");
    return lines.some((_, i) => lastRowText.every((cell, j) => lines[i + j] === cell)) ? p : found;
  }, -1);
  expect(last - first + 1, "table spans several pages").toBeGreaterThanOrEqual(4);
  for (let p = first; p <= last; p++) expect(hasHeader(pdf.pages[p]), `header row repeated on page ${p + 1}`).toBe(true);
}
