/**
 * BR-1: PDF branding, stored in this browser only (localStorage). Nothing is uploaded.
 *
 * Two keys, so a broken or large logo never loses the text settings:
 * - "noorfinance-branding": the name, the short line, the cover and assumptions choices.
 * - "noorfinance-branding-logo": the logo (PNG or JPEG, at most 150 KB).
 *
 * Every storage call is wrapped in try/catch: blocked or full storage never breaks a page or an
 * export. reportForDownload() is the only way branding reaches a PDF: it returns the SAME report
 * object when nothing usable is stored, so a plain PDF is byte-for-byte unchanged. Branding is
 * never saved with a deal and never reaches CSV, Excel or share links.
 */

import type { ReportBrand, ReportData } from "./pdfReport";
import { BRANDING_FEATURE_ON } from "./brandingSwitch";

export const BRANDING_PATH = "/account/branding";
export const BRANDING_SETTINGS_KEY = "noorfinance-branding";
export const BRANDING_LOGO_KEY = "noorfinance-branding-logo";

export const NAME_MAX = 80;
export const LINE_MAX = 120;
export const ASSUMPTIONS_MAX_CHARS = 1000;
export const ASSUMPTIONS_MAX_LINES = 15;
/** 150 KB. */
export const LOGO_MAX_BYTES = 150 * 1024;
export const LOGO_MIN_PX = 16;
export const LOGO_MAX_PX = 2000;

export type BrandingSettings = {
  version: 1;
  /** "Use my branding on PDF downloads". */
  enabled: boolean;
  name: string;
  line: string;
  cover: boolean;
  assumptions: string;
};

export type LogoFormat = "PNG" | "JPEG";

export type BrandingLogo = { dataUrl: string; format: LogoFormat; width: number; height: number };

export type StoredBranding = { settings: BrandingSettings; logo: BrandingLogo | null };

export type StorageOutcome = "ok" | "blocked" | "full";

/** Every visible word of the settings page and the Dashboard card, in plain English. */
export const BRANDING_TEXT = {
  title: "PDF branding",
  intro:
    "Add your name or company, a short line and a logo to the PDF reports you download. It is saved in this browser only and nothing is uploaded. Anyone who uses this browser can see it.",
  fields: {
    name: "Name or company (shown on your PDFs)",
    line: "Short line (optional), for example a licence number or contact details",
    logo: "Logo (optional): PNG or JPEG, up to 150 KB",
    cover: "Add a cover page",
    assumptions: "Assumptions and notes (optional, one per line). They are printed on an extra page at the end of each PDF.",
    enabled: "Use my branding on PDF downloads",
  },
  logoPreview: "Your logo",
  buttons: { save: "Save branding", removeLogo: "Remove logo", removeAll: "Remove all branding" },
  scope:
    "Branding is added to PDF downloads only. It is not added to CSV or Excel files or to shared links, and it never changes a number.",
  advice: "Your PDFs still say they are educational estimates and not financial or Shariah advice.",
  saved: "Saved. Your next PDF download will use it.",
  removed: "Removed. Your PDFs are back to the plain layout.",
  logoRemoved: "Logo removed.",
  errors: {
    name: `Enter a name or company of 1 to ${NAME_MAX} characters.`,
    line: `Keep the short line to ${LINE_MAX} characters or fewer.`,
    assumptions: `Keep assumptions to ${ASSUMPTIONS_MAX_LINES} lines and 1,000 characters.`,
    letters: "Use English letters, numbers and common punctuation only. The PDF font cannot print other letters yet.",
    logoType: "The logo must be a PNG or JPEG file.",
    logoSize: "The logo must be 150 KB or smaller.",
    logoPixels: `The logo must be between ${LOGO_MIN_PX} and 2,000 pixels wide and high.`,
    logoRead: "The logo could not be read. Try another PNG or JPEG file.",
    blocked: "This browser is blocking storage, so branding cannot be saved here.",
    full: "There is not enough space in this browser to save the logo. Try a smaller file.",
  },
  card: {
    title: "PDF branding",
    body: "Add your name and logo to the PDF reports you download (Pro plan).",
    link: "Set up PDF branding",
  },
} as const;

// ---------------------------------------------------------------------------
// Text rules
// ---------------------------------------------------------------------------

/** Only what the PDF font can print: tab, new lines and Latin-1 printable characters. */
export function isPrintable(text: string): boolean {
  return /^[\t\n\r\x20-\x7E\xA0-\xFF]*$/.test(text);
}

/** The non-blank lines of the assumptions text, trimmed. */
export function assumptionLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

/** One message per broken rule, in a fixed order; [] when the text is fine. */
export function brandingTextErrors(input: { name: string; line: string; assumptions: string }): string[] {
  const errors: string[] = [];
  const name = input.name.trim();
  if (!name || name.length > NAME_MAX) errors.push(BRANDING_TEXT.errors.name);
  if (input.line.trim().length > LINE_MAX) errors.push(BRANDING_TEXT.errors.line);
  if (input.assumptions.length > ASSUMPTIONS_MAX_CHARS || assumptionLines(input.assumptions).length > ASSUMPTIONS_MAX_LINES) {
    errors.push(BRANDING_TEXT.errors.assumptions);
  }
  if (![input.name, input.line, input.assumptions].every(isPrintable)) errors.push(BRANDING_TEXT.errors.letters);
  return errors;
}

// ---------------------------------------------------------------------------
// Logo rules (read from the file's own bytes; no image is decoded)
// ---------------------------------------------------------------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The format and pixel size from the first bytes of a PNG or JPEG file, or null. */
export function sniffImage(bytes: Uint8Array): { format: LogoFormat; width: number; height: number } | null {
  if (bytes.length >= 24 && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
    const read32 = (at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    // The first chunk must be IHDR: width at 16, height at 20.
    if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== "IHDR") return null;
    return { format: "PNG", width: read32(16), height: read32(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1];
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2;
        continue;
      }
      const length = (bytes[at + 2] << 8) | bytes[at + 3];
      // Start of frame (SOF0-SOF15 except DHT C4, JPG C8 and DAC CC): height then width.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { format: "JPEG", height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] };
      }
      if (marker === 0xda || length < 2) return null;
      at += 2 + length;
    }
    return null;
  }
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/** A logo from a file's bytes, or the message to show. */
export function logoFromBytes(bytes: Uint8Array): { logo: BrandingLogo } | { error: string } {
  if (bytes.length > LOGO_MAX_BYTES) return { error: BRANDING_TEXT.errors.logoSize };
  const sniffed = sniffImage(bytes);
  if (!sniffed) return { error: BRANDING_TEXT.errors.logoType };
  const { format, width, height } = sniffed;
  if (![width, height].every((value) => Number.isInteger(value) && value >= LOGO_MIN_PX && value <= LOGO_MAX_PX)) {
    return { error: BRANDING_TEXT.errors.logoPixels };
  }
  const mime = format === "PNG" ? "image/png" : "image/jpeg";
  return { logo: { dataUrl: `data:${mime};base64,${toBase64(bytes)}`, format, width, height } };
}

// ---------------------------------------------------------------------------
// Storage (every call wrapped)
// ---------------------------------------------------------------------------

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): StorageOutcome {
  try {
    window.localStorage.setItem(key, value);
    return "ok";
  } catch (cause) {
    const name = cause instanceof Error ? cause.name : "";
    const code = (cause as { code?: unknown } | null)?.code;
    return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014 ? "full" : "blocked";
  }
}

function storageRemove(key: string): boolean {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function parse(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** The stored text settings, or null when missing, damaged or breaking a rule. */
export function readStoredSettings(): BrandingSettings | null {
  const value = parse(storageGet(BRANDING_SETTINGS_KEY)) as Partial<BrandingSettings> | null;
  if (!value || typeof value !== "object" || value.version !== 1) return null;
  const { enabled, name, line, cover, assumptions } = value;
  if (typeof enabled !== "boolean" || typeof cover !== "boolean") return null;
  if (typeof name !== "string" || typeof line !== "string" || typeof assumptions !== "string") return null;
  if (brandingTextErrors({ name, line, assumptions }).length) return null;
  return { version: 1, enabled, name: name.trim(), line: line.trim(), cover, assumptions };
}

/** The stored logo, or null when missing, damaged or breaking a rule. */
export function readStoredLogo(): BrandingLogo | null {
  const value = parse(storageGet(BRANDING_LOGO_KEY)) as Partial<BrandingLogo> | null;
  if (!value || typeof value !== "object") return null;
  const { dataUrl, format, width, height } = value;
  if ((format !== "PNG" && format !== "JPEG") || typeof dataUrl !== "string") return null;
  const prefix = format === "PNG" ? "data:image/png;base64," : "data:image/jpeg;base64,";
  if (!dataUrl.startsWith(prefix)) return null;
  // Base64 is 4 characters for every 3 bytes.
  if (Math.floor(((dataUrl.length - prefix.length) * 3) / 4) > LOGO_MAX_BYTES + 2) return null;
  if (![width, height].every((side) => typeof side === "number" && Number.isInteger(side) && side >= LOGO_MIN_PX && side <= LOGO_MAX_PX)) {
    return null;
  }
  return { dataUrl, format, width: width as number, height: height as number };
}

/** Both parts, or null when there are no usable text settings (a logo alone is not branding). */
export function readBranding(): StoredBranding | null {
  if (!BRANDING_FEATURE_ON) return null;
  const settings = readStoredSettings();
  if (!settings) return null;
  return { settings, logo: readStoredLogo() };
}

export function saveBrandingSettings(settings: BrandingSettings): StorageOutcome {
  return storageSet(BRANDING_SETTINGS_KEY, JSON.stringify(settings));
}

export function saveBrandingLogo(logo: BrandingLogo): StorageOutcome {
  return storageSet(BRANDING_LOGO_KEY, JSON.stringify(logo));
}

export function removeBrandingLogo(): boolean {
  return storageRemove(BRANDING_LOGO_KEY);
}

export function removeAllBranding(): boolean {
  const settings = storageRemove(BRANDING_SETTINGS_KEY);
  const logo = storageRemove(BRANDING_LOGO_KEY);
  return settings && logo;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

/**
 * The report with branding added, or the SAME report object when there is nothing to add (no
 * settings, branding switched off by the person, or the kill switch off).
 */
export function brandReport(data: ReportData, stored: StoredBranding | null): ReportData {
  if (!BRANDING_FEATURE_ON || !stored || !stored.settings.enabled) return data;
  const { settings, logo } = stored;
  const brand: ReportBrand = { name: settings.name };
  if (settings.line) brand.line = settings.line;
  if (logo) brand.logo = logo;
  const assumptions = assumptionLines(settings.assumptions);
  return {
    ...data,
    brand,
    ...(settings.cover ? { cover: true } : {}),
    ...(assumptions.length ? { assumptions } : {}),
  };
}

/** What a PDF download prints: the report with this browser's branding, if any. */
export function reportForDownload(data: ReportData): ReportData {
  return brandReport(data, readBranding());
}
