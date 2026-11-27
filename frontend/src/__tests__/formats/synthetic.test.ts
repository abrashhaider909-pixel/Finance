import { describe, expect, it } from "vitest";
import type { ReportData } from "../../lib/pdfReport";
import { buildZip } from "../../lib/csvExport";
import { sheetName } from "../../lib/xlsxExport";
import { checkCsvFormat, checkXlsxFormat } from "../helpers/formatChecks";
import { csvSummaryValue, readCsvExport, readXlsx, readZip, referenceCrc32, xlsxSummaryCell, xlsxTable } from "../helpers/readers";

/** Targeted format cases the calculators do not produce by themselves. */

const RISKY = ["=1+2", "+SUM(A1)", "-cmd", "@HYPERLINK(1)", "\tTAB", "\rCR"];

const risky: ReportData = {
  title: "=HYPERLINK(\"http://x\")",
  generatedAt: new Date("2026-03-04T05:06:00Z"),
  inputs: [
    ...RISKY.map((value, i) => ({ label: `Text ${i + 1}`, value })),
    { label: "Quoted", value: 'He said "a, b"' },
    { label: "Negative money", value: -1234.5, format: "money" as const },
    { label: "Negative percent", value: -2.25, format: "percent" as const },
  ],
  results: [{ label: "Plain", value: "safe text" }],
  tables: [
    {
      title: "Payment schedule",
      columns: [
        { key: "note", label: "Note" },
        { key: "amount", label: "Amount", format: "money" },
      ],
      rows: RISKY.map((note, i) => ({ note, amount: -(i + 1) * 1000.125 })),
    },
  ],
};

describe("CSV formula protection", () => {
  it("text starting with = + - @ tab or CR gets an apostrophe; real numbers never do", () => {
    const csv = readCsvExport(risky, "risky");
    RISKY.forEach((value, i) => expect(csvSummaryValue(csv, "Inputs", `Text ${i + 1}`)).toBe(`'${value}`));
    expect(csvSummaryValue(csv, "Report", "Title")).toBe(`'${risky.title}`);
    expect(csvSummaryValue(csv, "Inputs", "Quoted")).toBe('He said "a, b"');
    expect(csvSummaryValue(csv, "Inputs", "Negative money")).toBe("-1234.50");
    expect(csvSummaryValue(csv, "Inputs", "Negative percent")).toBe("-2.25");
    const schedule = csv.find((f) => !f.name.endsWith("-summary.csv"))!;
    schedule.rows.slice(1).forEach((row, i) => {
      expect(row[0]).toBe(`'${RISKY[i]}`);
      expect(row[1]).toMatch(/^-\d+\.\d{2}$/);
    });
    checkCsvFormat(risky, "risky");
  });

  it("Excel stores risky text as plain text, never as a formula", async () => {
    const wb = await readXlsx(risky);
    checkXlsxFormat(wb);
    // XML turns a raw CR into LF when the file is read back; compare with that rule applied.
    const xml = (s: string) => s.replace(/\r/g, "\n");
    RISKY.forEach((value, i) => {
      const cell = xlsxSummaryCell(wb, "Inputs", `Text ${i + 1}`)!;
      expect(cell.value).toBe(xml(value));
      expect(cell.formula).toBeUndefined();
    });
    expect(wb.getWorksheet("Summary")!.getCell("A1").value).toBe(risky.title);
    const { rows } = xlsxTable(wb, 1, ["Note", "Amount"]);
    rows.forEach((cells, i) => {
      expect(cells[0].value).toBe(xml(RISKY[i]));
      expect(cells[1].value).toBeCloseTo(-(i + 1) * 1000.125, 10);
    });
  });
});

describe("ZIP structure", () => {
  it("valid headers, CRC-32 and sizes for empty, ASCII and UTF-8 entries", () => {
    const enc = new TextEncoder();
    const files = [
      { name: "empty.csv", data: new Uint8Array(0) },
      { name: "ascii.csv", data: enc.encode("a,b\r\n1,2\r\n") },
      { name: "unicode-é.csv", data: enc.encode("﻿Débit,ü,中文\r\n") },
      { name: "big.csv", data: enc.encode("x,".repeat(50000)) },
    ];
    const entries = readZip(buildZip(files, new Date(2026, 0, 2, 3, 4, 6)));
    expect(entries.map((e) => e.name)).toEqual(files.map((f) => f.name));
    entries.forEach((e, i) => {
      expect([...e.data]).toEqual([...files[i].data]);
      expect(e.crc).toBe(referenceCrc32(files[i].data));
    });
    // Known CRC-32 check value for "123456789".
    expect(referenceCrc32(enc.encode("123456789"))).toBe(0xcbf43926);
  });

  it("a corrupted byte is caught by the CRC-32 check", () => {
    const zip = buildZip([{ name: "a.csv", data: new TextEncoder().encode("hello,world\r\n") }]);
    zip[30 + "a.csv".length + 2] ^= 0xff;
    expect(() => readZip(zip)).toThrow(/CRC-32/);
  });
});

describe("Excel sheet names and column widths", () => {
  it("awkward, duplicate and long table titles become valid unique names", async () => {
    const titles = [
      "Cash-flow schedule",
      "Payment schedule",
      "Payment schedule",
      "Rates: [2026] / Q1 * ?",
      "'Quoted title'",
      "A very long schedule title that goes well past the thirty-one character limit",
      "Yield sensitivity (parallel shocks)",
      "Year-by-year ownership schedule",
    ];
    const used = new Set<string>(["summary"]);
    const names = titles.map((t) => sheetName(t, used));
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    const data: ReportData = {
      title: "Sheets",
      inputs: [],
      results: [],
      tables: titles.map((title) => ({ title, columns: [{ key: "v", label: "Value", format: "number" as const }], rows: [{ v: 1 }] })),
    };
    const wb = await readXlsx(data);
    expect(wb.worksheets.map((s) => s.name)).toEqual(["Summary", ...names]);
    checkXlsxFormat(wb);
  });

  it("very large numbers, long decimals, percents and dates fit their columns (no ####)", async () => {
    const data: ReportData = {
      title: "Widths",
      generatedAt: new Date("2026-12-31T23:59:00Z"),
      inputs: [{ label: "Huge", value: 987654321098765.43, format: "money" }],
      results: [
        { label: "Big percent", value: 123456789.123, format: "percent", decimals: 3 },
        { label: "Six decimals", value: -12345.123456, format: "number", decimals: 6 },
        { label: "When", value: new Date(2026, 5, 30), format: "date" },
      ],
      tables: [
        {
          title: "Wide schedule",
          columns: [
            { key: "m", label: "M", format: "money" },
            { key: "p", label: "P", format: "percent" },
            { key: "d", label: "D", format: "date" },
            { key: "n", label: "N", format: "number", decimals: 0 },
          ],
          rows: [
            { m: 1, p: 1, d: new Date(2026, 0, 1), n: 1 },
            { m: -999999999999.99, p: -100000.5, d: "2040-02-29", n: 123456789012 },
          ],
        },
      ],
    };
    checkXlsxFormat(await readXlsx(data));
  });
});
