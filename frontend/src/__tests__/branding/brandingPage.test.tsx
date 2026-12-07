/**
 * BR-1A: the /account/branding page (Pro plan and a signed-in user from setup.ts), the Dashboard
 * card and the route in the real App. The page only ever writes the two branding keys and never
 * makes a network request. SAMPLE values only.
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import BrandingCard from "../../components/BrandingCard";
import { BRANDING_LOGO_KEY, BRANDING_PATH, BRANDING_SETTINGS_KEY, BRANDING_TEXT as T, readStoredLogo, readStoredSettings } from "../../lib/branding";
import BrandingSettingsRoute, { BrandingSettings } from "../../pages/BrandingSettings";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { NO_STANDARD, SAMPLE_JPEG_16, SAMPLE_LOGO, SAMPLE_NAME, SAMPLE_PNG_16, makePng, storeSample } from "./sampleBranding";

const text = () => document.body.textContent ?? "";
const field = (label: string) => page().getByLabelText(label, { exact: false }) as HTMLInputElement;
const button = (name: string) => page().getByRole("button", { name }) as HTMLButtonElement;

function show() {
  return render(<MemoryRouter><BrandingSettings /></MemoryRouter>);
}

async function chooseFile(bytes: Uint8Array, name: string, type: string) {
  const input = field(T.fields.logo);
  const file = new File([bytes as unknown as BlobPart], name, { type });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    fireEvent.change(input);
  });
}

function submit() {
  act(() => {
    fireEvent.click(button(T.buttons.save));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("the page", () => {
  it("shows every field, the browser-only warning, the scope and advice notes; nothing stored yet", () => {
    show();
    expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy();
    for (const words of [T.intro, T.scope, T.advice]) expect(text()).toContain(words);
    expect(text()).toContain("Anyone who uses this browser can see it.");
    expect(field(T.fields.name).value).toBe("");
    expect(field(T.fields.line).value).toBe("");
    expect((page().getByLabelText(T.fields.cover) as HTMLInputElement).checked).toBe(false);
    expect((page().getByLabelText(T.fields.enabled) as HTMLInputElement).checked).toBe(true);
    expect(page().queryByRole("img")).toBeNull();
    expect(text()).not.toMatch(BAD_TEXT);
    expect(text()).not.toMatch(NO_STANDARD);
  });

  it("saving stores exactly the settings typed, trimmed", () => {
    show();
    fireEvent.change(field(T.fields.name), { target: { value: `  ${SAMPLE_NAME}  ` } });
    fireEvent.change(field(T.fields.line), { target: { value: "Licence SAMPLE-000" } });
    fireEvent.click(page().getByLabelText(T.fields.cover));
    fireEvent.change(field("Assumptions and notes"), { target: { value: "TEST ONLY note." } });
    submit();
    expect(page().getByRole("status").textContent).toBe(T.saved);
    expect(JSON.parse(window.localStorage.getItem(BRANDING_SETTINGS_KEY)!)).toEqual({
      version: 1, enabled: true, name: SAMPLE_NAME, line: "Licence SAMPLE-000", cover: true, assumptions: "TEST ONLY note.",
    });
    expect(window.localStorage.getItem(BRANDING_LOGO_KEY)).toBeNull();
  });

  it("broken rules: one message each, nothing saved", () => {
    show();
    fireEvent.change(field(T.fields.line), { target: { value: "y".repeat(121) } });
    submit();
    expect([...page().getByRole("alert").querySelectorAll("li")].map((li) => li.textContent)).toEqual([T.errors.name, T.errors.line]);
    expect(window.localStorage.length).toBe(0);
    fireEvent.change(field(T.fields.name), { target: { value: "نور" } });
    fireEvent.change(field(T.fields.line), { target: { value: "" } });
    submit();
    expect([...page().getByRole("alert").querySelectorAll("li")].map((li) => li.textContent)).toEqual([T.errors.letters]);
    expect(window.localStorage.length).toBe(0);
  });

  it("a PNG logo: preview, saved with the settings, Remove logo clears only the logo", async () => {
    show();
    fireEvent.change(field(T.fields.name), { target: { value: SAMPLE_NAME } });
    await chooseFile(SAMPLE_PNG_16, "logo.png", "image/png");
    await waitFor(() => expect(page().getByRole("img", { name: T.logoPreview })).toBeTruthy());
    expect(window.localStorage.getItem(BRANDING_LOGO_KEY)).toBeNull();
    submit();
    expect(readStoredLogo()).toEqual(SAMPLE_LOGO);
    expect(readStoredSettings()?.name).toBe(SAMPLE_NAME);
    fireEvent.click(button(T.buttons.removeLogo));
    expect(page().getByRole("status").textContent).toBe(T.logoRemoved);
    expect(window.localStorage.getItem(BRANDING_LOGO_KEY)).toBeNull();
    expect(readStoredSettings()?.name).toBe(SAMPLE_NAME);
    expect(page().queryByRole("img")).toBeNull();
  });

  it("a JPEG logo is accepted; a GIF, a renamed text file and a big or tiny image are refused", async () => {
    show();
    await chooseFile(SAMPLE_JPEG_16, "logo.jpg", "image/jpeg");
    await waitFor(() => expect(page().getByRole("img", { name: T.logoPreview })).toBeTruthy());
    await chooseFile(new TextEncoder().encode("GIF89a"), "logo.gif", "image/gif");
    await waitFor(() => expect(page().getByRole("alert").textContent).toBe(T.errors.logoType));
    await chooseFile(new TextEncoder().encode("hello"), "logo.png", "image/png");
    await waitFor(() => expect(page().getByRole("alert").textContent).toBe(T.errors.logoType));
    await chooseFile(new Uint8Array(153601), "big.png", "image/png");
    await waitFor(() => expect(page().getByRole("alert").textContent).toBe(T.errors.logoSize));
    await chooseFile(makePng(8, 8), "tiny.png", "image/png");
    await waitFor(() => expect(page().getByRole("alert").textContent).toBe(T.errors.logoPixels));
  });

  it("opens with what is stored; Remove all branding clears both keys and the form", () => {
    storeSample();
    show();
    expect(field(T.fields.name).value).toBe(SAMPLE_NAME);
    expect((page().getByLabelText(T.fields.cover) as HTMLInputElement).checked).toBe(true);
    expect(page().getByRole("img", { name: T.logoPreview })).toBeTruthy();
    fireEvent.click(button(T.buttons.removeAll));
    expect(page().getByRole("status").textContent).toBe(T.removed);
    expect(window.localStorage.getItem(BRANDING_SETTINGS_KEY)).toBeNull();
    expect(window.localStorage.getItem(BRANDING_LOGO_KEY)).toBeNull();
    expect(field(T.fields.name).value).toBe("");
    expect(page().queryByRole("img")).toBeNull();
  });

  it("blocked storage: a clear message, nothing thrown", () => {
    show();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    fireEvent.change(field(T.fields.name), { target: { value: SAMPLE_NAME } });
    submit();
    expect(page().getByRole("alert").textContent).toBe(T.errors.blocked);
  });

  it("a full browser when saving the logo: the full message; the other keys are untouched", async () => {
    window.localStorage.setItem("other-key", "keep");
    show();
    fireEvent.change(field(T.fields.name), { target: { value: SAMPLE_NAME } });
    await chooseFile(SAMPLE_PNG_16, "logo.png", "image/png");
    await waitFor(() => expect(page().getByRole("img", { name: T.logoPreview })).toBeTruthy());
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === BRANDING_LOGO_KEY) throw new DOMException("full", "QuotaExceededError");
      real.call(this, key, value);
    });
    submit();
    expect(page().getByRole("alert").textContent).toBe(T.errors.full);
    expect(window.localStorage.getItem("other-key")).toBe("keep");
  });
});

describe("storage and network: only the two branding keys, never a request", () => {
  let writes: string[];
  let fetchSpy: ReturnType<typeof vi.fn>;
  let xhrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    writes = [];
    const realSet = Storage.prototype.setItem;
    const realRemove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      writes.push(`set ${key}`);
      realSet.call(this, key, value);
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, key: string) {
      writes.push(`remove ${key}`);
      realRemove.call(this, key);
    });
    vi.spyOn(Storage.prototype, "clear").mockImplementation(() => {
      writes.push("clear");
    });
    fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    xhrSpy = vi.spyOn(XMLHttpRequest.prototype, "open");
  });

  it("a full session on the page (save, logo, remove logo, remove all) touches nothing else", async () => {
    // Seeded without the spies' record: other keys this browser already has.
    Storage.prototype.setItem.call(window.localStorage, "noorfinance-free-calculation-count", "1");
    Storage.prototype.setItem.call(window.localStorage, "unrelated-key", "keep");
    writes.length = 0;
    const before = { count: window.localStorage.getItem("noorfinance-free-calculation-count"), other: window.localStorage.getItem("unrelated-key") };

    render(<MemoryRouter initialEntries={[BRANDING_PATH]}><BrandingSettingsRoute /></MemoryRouter>);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy());
    fireEvent.change(field(T.fields.name), { target: { value: SAMPLE_NAME } });
    await chooseFile(SAMPLE_PNG_16, "logo.png", "image/png");
    await waitFor(() => expect(page().getByRole("img", { name: T.logoPreview })).toBeTruthy());
    submit();
    fireEvent.click(button(T.buttons.removeLogo));
    submit();
    fireEvent.click(button(T.buttons.removeAll));

    expect(writes.length).toBeGreaterThan(0);
    for (const entry of writes) expect(entry).toMatch(new RegExp(`^(set|remove) (${BRANDING_SETTINGS_KEY}|${BRANDING_LOGO_KEY})$`));
    expect(window.localStorage.getItem("noorfinance-free-calculation-count")).toBe(before.count);
    expect(window.localStorage.getItem("unrelated-key")).toBe(before.other);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
  });
});

describe("how the page is reached", () => {
  it("the Dashboard card links to /account/branding", () => {
    render(<MemoryRouter><BrandingCard /></MemoryRouter>);
    expect(page().getByRole("heading", { level: 2, name: T.card.title })).toBeTruthy();
    expect(text()).toContain(T.card.body);
    expect(page().getByRole("link", { name: T.card.link }).getAttribute("href")).toBe("/account/branding");
  });

  it("the real App serves the page at /account/branding (Pro)", async () => {
    window.history.pushState({}, "", BRANDING_PATH);
    render(<App />);
    await waitFor(() => expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy(), { timeout: 10000 });
    window.history.pushState({}, "", "/");
  });
});
