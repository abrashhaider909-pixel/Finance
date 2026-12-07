/**
 * GROUP-3 Stage 2: the WhatsApp helper and its Dashboard card. SAMPLE token only (not a real link).
 * The card stores nothing and makes no request; the card order on the Dashboard is kept.
 */
import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WhatsAppShareCard from "../../components/WhatsAppShareCard";
import { WHATSAPP_TEXT as T, checkShareLink, whatsappHref } from "../../lib/whatsappShare";
import Dashboard from "../../pages/Dashboard";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";

const SAMPLE_TOKEN = "ab".repeat(32);
const ORIGIN = window.location.origin;
const GOOD = `${ORIGIN}/shared#t=${SAMPLE_TOKEN}`;

describe("checkShareLink", () => {
  it("accepts this site's /shared#t=<64 hex>, written the app's own way", () => {
    expect(checkShareLink(GOOD)).toBe(GOOD);
    expect(checkShareLink(`  ${ORIGIN}/shared#t=${SAMPLE_TOKEN.toUpperCase()}  `)).toBe(GOOD);
  });

  it("refuses other sites, paths, queries and token shapes", () => {
    for (const bad of [
      `https://example.com/shared#t=${SAMPLE_TOKEN}`,
      `${ORIGIN}/share/${SAMPLE_TOKEN}`,
      `${ORIGIN}/vault#t=${SAMPLE_TOKEN}`,
      `${ORIGIN}/shared?x=1#t=${SAMPLE_TOKEN}`,
      `${ORIGIN}/shared#t=${SAMPLE_TOKEN.slice(1)}`,
      `${ORIGIN}/shared#t=${"zz".repeat(32)}`,
      `${ORIGIN}/shared`,
      "not a link",
      "",
    ]) expect(checkShareLink(bad)).toBeNull();
  });

  it("the wa.me address: no phone number, the message encoded", () => {
    expect(whatsappHref(GOOD)).toBe(`https://wa.me/?text=${encodeURIComponent(`Here is a NoorFinance calculation I want to share with you: ${GOOD}`)}`);
  });
});

describe("the card", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let setItem: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    setItem = vi.spyOn(Storage.prototype, "setItem");
  });

  afterEach(() => {
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("empty: the field and the notes, no link, no error", () => {
    render(<MemoryRouter><WhatsAppShareCard /></MemoryRouter>);
    expect(page().getByRole("heading", { level: 2, name: T.heading })).toBeTruthy();
    expect(page().getByLabelText(T.field)).toBeTruthy();
    for (const words of [T.privacy, T.advice]) expect(document.body.textContent).toContain(words);
    expect(page().queryByRole("link", { name: T.button })).toBeNull();
    expect(page().queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toMatch(BAD_TEXT);
    expect(document.body.textContent).not.toMatch(/AAOIFI|\bstandard\b/i);
  });

  it("a valid link: Open WhatsApp in a new tab, safely; nothing stored", () => {
    render(<MemoryRouter><WhatsAppShareCard /></MemoryRouter>);
    fireEvent.change(page().getByLabelText(T.field), { target: { value: GOOD } });
    const link = page().getByRole("link", { name: T.button });
    expect(link.getAttribute("href")).toBe(whatsappHref(GOOD));
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(setItem).not.toHaveBeenCalled();
  });

  it("an invalid link: the message and no WhatsApp link", () => {
    render(<MemoryRouter><WhatsAppShareCard /></MemoryRouter>);
    fireEvent.change(page().getByLabelText(T.field), { target: { value: "https://example.com/shared#t=x" } });
    expect(page().getByRole("alert").textContent).toBe(T.error);
    expect(page().queryByRole("link", { name: T.button })).toBeNull();
  });

  it("on the Dashboard: rates card first, then branding, clients, WhatsApp", () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(document.querySelector(".page-heading")?.nextElementSibling?.classList.contains("rate-alerts")).toBe(true);
    const section = (name: string) => page().getByRole("heading", { level: 2, name }).closest("section")!;
    expect(section("PDF branding").nextElementSibling).toBe(section("Clients"));
    expect(section("Clients").nextElementSibling).toBe(section(T.heading));
  });
});
