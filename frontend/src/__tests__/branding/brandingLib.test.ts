/**
 * BR-1A: the branding rules, the browser storage (every call wrapped) and brandReport /
 * reportForDownload. SAMPLE values only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BRANDING_LOGO_KEY,
  BRANDING_SETTINGS_KEY,
  BRANDING_TEXT as T,
  LOGO_MAX_BYTES,
  assumptionLines,
  brandReport,
  brandingTextErrors,
  isPrintable,
  logoFromBytes,
  readBranding,
  readStoredLogo,
  readStoredSettings,
  removeAllBranding,
  removeBrandingLogo,
  reportForDownload,
  saveBrandingLogo,
  saveBrandingSettings,
  sniffImage,
} from "../../lib/branding";
import { BAD_TEXT } from "../helpers/readers";
import { NO_STANDARD, PLAIN_REPORTS, SAMPLE_JPEG_16, SAMPLE_LOGO, SAMPLE_NAME, SAMPLE_PNG_16, SAMPLE_SETTINGS, makePng, storeSample } from "./sampleBranding";

const report = PLAIN_REPORTS[1][1];
const text = (overrides: Partial<{ name: string; line: string; assumptions: string }> = {}) => ({ name: "A", line: "", assumptions: "", ...overrides });

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("text rules", () => {
  it("name 1 to 80 characters (trimmed); line up to 120", () => {
    expect(brandingTextErrors(text({ name: "" }))).toEqual([T.errors.name]);
    expect(brandingTextErrors(text({ name: "   " }))).toEqual([T.errors.name]);
    expect(brandingTextErrors(text({ name: "x".repeat(80) }))).toEqual([]);
    expect(brandingTextErrors(text({ name: "x".repeat(81) }))).toEqual([T.errors.name]);
    expect(brandingTextErrors(text({ line: "y".repeat(120) }))).toEqual([]);
    expect(brandingTextErrors(text({ line: "y".repeat(121) }))).toEqual([T.errors.line]);
  });

  it("assumptions: at most 15 non-blank lines and 1,000 characters", () => {
    expect(brandingTextErrors(text({ assumptions: Array.from({ length: 15 }, (_, i) => `n${i}`).join("\n") }))).toEqual([]);
    expect(brandingTextErrors(text({ assumptions: Array.from({ length: 16 }, (_, i) => `n${i}`).join("\n") }))).toEqual([T.errors.assumptions]);
    expect(brandingTextErrors(text({ assumptions: "a".repeat(1000) }))).toEqual([]);
    expect(brandingTextErrors(text({ assumptions: "a".repeat(1001) }))).toEqual([T.errors.assumptions]);
    expect(assumptionLines(SAMPLE_SETTINGS.assumptions)).toEqual(["Rates are the SAMPLE rates.", "Fees are not included.", "TEST ONLY note."]);
  });

  it("only letters the PDF font can print; several broken rules give several messages in order", () => {
    expect(isPrintable("Café Ltd, licence #12 (Karachi) - £5")).toBe(true);
    expect(isPrintable("نور")).toBe(false);
    expect(brandingTextErrors(text({ name: "نور فنانس" }))).toEqual([T.errors.letters]);
    expect(brandingTextErrors({ name: "", line: "y".repeat(121), assumptions: "€" })).toEqual([T.errors.name, T.errors.line, T.errors.letters]);
  });
});

describe("logo rules (read from the bytes)", () => {
  it("PNG and JPEG: format and pixel size from the bytes", () => {
    expect(sniffImage(SAMPLE_PNG_16)).toEqual({ format: "PNG", width: 16, height: 16 });
    expect(sniffImage(makePng(40, 20))).toEqual({ format: "PNG", width: 40, height: 20 });
    expect(sniffImage(SAMPLE_JPEG_16)).toEqual({ format: "JPEG", width: 16, height: 16 });
  });

  it("other files are refused: SVG, GIF, text, empty", () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>');
    const gif = new TextEncoder().encode("GIF89a\x10\x00\x10\x00");
    for (const bytes of [svg, gif, new TextEncoder().encode("hello"), new Uint8Array(0)]) {
      expect(sniffImage(bytes)).toBeNull();
      expect(logoFromBytes(bytes)).toEqual({ error: T.errors.logoType });
    }
  });

  it("the size limit is 150 KB exactly", () => {
    expect(LOGO_MAX_BYTES).toBe(153600);
    const padded = (size: number) => {
      const bytes = new Uint8Array(size);
      bytes.set(SAMPLE_PNG_16);
      return bytes;
    };
    expect("logo" in logoFromBytes(padded(153600))).toBe(true);
    expect(logoFromBytes(padded(153601))).toEqual({ error: T.errors.logoSize });
  });

  it("16 to 2,000 pixels on each side", () => {
    expect(logoFromBytes(makePng(15, 16))).toEqual({ error: T.errors.logoPixels });
    expect(logoFromBytes(makePng(2001, 16))).toEqual({ error: T.errors.logoPixels });
    expect(logoFromBytes(makePng(2000, 16))).toMatchObject({ logo: { format: "PNG", width: 2000, height: 16 } });
  });

  it("a good logo becomes a data URL of the same bytes", () => {
    expect(logoFromBytes(SAMPLE_PNG_16)).toEqual({ logo: SAMPLE_LOGO });
    const jpeg = logoFromBytes(SAMPLE_JPEG_16);
    expect(jpeg).toMatchObject({ logo: { format: "JPEG", width: 16, height: 16 } });
    expect("logo" in jpeg && jpeg.logo.dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);
  });
});

describe("storage", () => {
  it("save, read and remove round trips, each part under its own key", () => {
    expect(saveBrandingSettings(SAMPLE_SETTINGS)).toBe("ok");
    expect(saveBrandingLogo(SAMPLE_LOGO)).toBe("ok");
    expect(Object.keys(window.localStorage).sort()).toEqual([BRANDING_LOGO_KEY, BRANDING_SETTINGS_KEY].sort());
    expect(readStoredSettings()).toEqual(SAMPLE_SETTINGS);
    expect(readStoredLogo()).toEqual(SAMPLE_LOGO);
    expect(readBranding()).toEqual({ settings: SAMPLE_SETTINGS, logo: SAMPLE_LOGO });
    expect(removeBrandingLogo()).toBe(true);
    expect(readBranding()).toEqual({ settings: SAMPLE_SETTINGS, logo: null });
    expect(removeAllBranding()).toBe(true);
    expect(readBranding()).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it("damaged or rule-breaking stored values are ignored", () => {
    window.localStorage.setItem(BRANDING_SETTINGS_KEY, "{not json");
    expect(readBranding()).toBeNull();
    window.localStorage.setItem(BRANDING_SETTINGS_KEY, JSON.stringify({ ...SAMPLE_SETTINGS, version: 2 }));
    expect(readBranding()).toBeNull();
    window.localStorage.setItem(BRANDING_SETTINGS_KEY, JSON.stringify({ ...SAMPLE_SETTINGS, name: "" }));
    expect(readBranding()).toBeNull();
    window.localStorage.setItem(BRANDING_SETTINGS_KEY, JSON.stringify({ ...SAMPLE_SETTINGS, enabled: "yes" }));
    expect(readBranding()).toBeNull();
    storeSample({}, { ...SAMPLE_LOGO, dataUrl: "data:image/svg+xml;base64,AAAA" });
    expect(readBranding()).toEqual({ settings: SAMPLE_SETTINGS, logo: null });
    window.localStorage.setItem(BRANDING_LOGO_KEY, JSON.stringify({ ...SAMPLE_LOGO, width: 5000 }));
    expect(readStoredLogo()).toBeNull();
    window.localStorage.setItem(BRANDING_LOGO_KEY, JSON.stringify({ ...SAMPLE_LOGO, dataUrl: `data:image/png;base64,${"A".repeat(210000)}` }));
    expect(readStoredLogo()).toBeNull();
  });

  it("blocked storage: reads give nothing, writes say blocked, nothing throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readBranding()).toBeNull();
    expect(saveBrandingSettings(SAMPLE_SETTINGS)).toBe("blocked");
    expect(saveBrandingLogo(SAMPLE_LOGO)).toBe("blocked");
    expect(removeBrandingLogo()).toBe(false);
    expect(removeAllBranding()).toBe(false);
    expect(reportForDownload(report)).toBe(report);
  });

  it("full storage says full and changes no other key", () => {
    window.localStorage.setItem("other-key", "keep");
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === BRANDING_LOGO_KEY) throw new DOMException("full", "QuotaExceededError");
      real.call(this, key, value);
    });
    expect(saveBrandingLogo(SAMPLE_LOGO)).toBe("full");
    expect(window.localStorage.getItem("other-key")).toBe("keep");
    expect(window.localStorage.getItem(BRANDING_LOGO_KEY)).toBeNull();
  });
});

describe("brandReport and reportForDownload", () => {
  it("nothing stored, or switched off by the person: the SAME report object", () => {
    expect(reportForDownload(report)).toBe(report);
    expect(brandReport(report, null)).toBe(report);
    expect(brandReport(report, { settings: { ...SAMPLE_SETTINGS, enabled: false }, logo: SAMPLE_LOGO })).toBe(report);
    storeSample({ enabled: false });
    expect(reportForDownload(report)).toBe(report);
  });

  it("branding stored: brand, cover and assumptions added; the report itself is not changed", () => {
    const before = JSON.stringify(report);
    storeSample();
    const branded = reportForDownload(report);
    expect(branded).not.toBe(report);
    expect(branded.brand).toEqual({ name: SAMPLE_NAME, line: "Licence SAMPLE-000", logo: SAMPLE_LOGO });
    expect(branded.cover).toBe(true);
    expect(branded.assumptions).toEqual(["Rates are the SAMPLE rates.", "Fees are not included.", "TEST ONLY note."]);
    expect({ ...branded, brand: undefined, cover: undefined, assumptions: undefined }).toEqual({ ...report, brand: undefined, cover: undefined, assumptions: undefined });
    expect(JSON.stringify(report)).toBe(before);
  });

  it("no cover, no assumptions, no line, no logo: only the brand name", () => {
    storeSample({ cover: false, assumptions: " \n ", line: "" }, null);
    const branded = reportForDownload(report);
    expect(branded.brand).toEqual({ name: SAMPLE_NAME });
    expect("cover" in branded).toBe(false);
    expect("assumptions" in branded).toBe(false);
  });

  it("every page and card text is plain: no standard named, no NaN or undefined", () => {
    const texts = [T.title, T.intro, ...Object.values(T.fields), T.logoPreview, ...Object.values(T.buttons), T.scope, T.advice, T.saved, T.removed,
      T.logoRemoved, ...Object.values(T.errors), ...Object.values(T.card)];
    for (const value of texts) {
      expect(value).not.toMatch(BAD_TEXT);
      expect(value).not.toMatch(NO_STANDARD);
    }
  });
});
