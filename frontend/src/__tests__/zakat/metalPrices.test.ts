import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pdfValueAfterLabel, renderAll } from "../helpers/check";
import { clickExports, exportsEnabled, runCalculator, saveToVault, screenMetric, spec } from "../helpers/calculators";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";
import { clickVaultExports, persisted, renderVault } from "../helpers/vault";

/** Live prices on the Zakat page. `fetch` is always fake here: an address not listed below fails the test. */

const NOW = "2026-12-04T12:00:00Z"; // a Friday
type Reply = object | "fail" | "hang";
const metal = (price: unknown, updatedAt = NOW) => ({ currency: "USD", price, updatedAt });
const frankfurter = (changes: Record<string, number> = {}, date = "2026-12-04") =>
  Object.entries({ PKR: 280, SAR: 3.75, AED: 3.6725, GBP: 0.77, XAU: 0.000625, XAG: 0.05, ...changes })
    .map(([quote, rate]) => ({ date, base: "USD", quote, rate }));

let replies: { gold: Reply; silver: Reply; rates: Reply };
let calls: { url: string; at: number }[];
let unexpected: string[];
const ADDRESSES: Record<string, keyof typeof replies> = {
  "https://api.gold-api.com/price/XAU": "gold",
  "https://api.gold-api.com/price/XAG": "silver",
  "https://api.frankfurter.dev/v2/rates?base=USD&quotes=PKR,SAR,AED,GBP,XAU,XAG": "rates",
};

beforeEach(() => {
  replies = { gold: metal(2000), silver: metal(25), rates: frankfurter() };
  calls = [];
  unexpected = [];
  vi.stubGlobal("fetch", (url: string, options?: { signal?: AbortSignal }) => {
    calls.push({ url, at: Date.now() });
    const name = ADDRESSES[url];
    if (!name) unexpected.push(url);
    const reply = name ? replies[name] : "fail";
    if (reply === "fail") return Promise.reject(new TypeError("Failed to fetch"));
    if (reply === "hang") {
      return new Promise((_, reject) => options?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    return Promise.resolve({ ok: true, json: async () => reply });
  });
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: new Date(NOW) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  expect(unexpected).toEqual([]);
});

const zakat = spec("Zakat");
const DEFAULTS = {
  goldPrice: "100", gold: "32892", silver: "9328", cash: "32942", inventory: "32438", receivables: "0", debts: "0",
};
const CASH_ONLY = { ...DEFAULTS, gold: "0", silver: "0", cash: "2000000", inventory: "0" };
const type = (label: RegExp, value: string) => fireEvent.change(page().getByLabelText(label), { target: { value } });
const shown = (label: RegExp) => (page().getByLabelText(label) as HTMLInputElement).value;
const prices = () => [shown(/^Gold price per gram/), shown(/^Silver price per gram/)];
const note = () => page().getByRole("status").textContent;
/** Lets every waiting request answer or time out, without really waiting. */
const wait = (ms = 20_000) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function turnOn() {
  type(/^Use live prices/, "on");
  await wait();
}

describe("Switch off", () => {
  it("is the default: no request, no note, and the same four results", async () => {
    await runCalculator(zakat, DEFAULTS);
    expect(shown(/^Use live prices/)).toBe("off");
    expect(screenMetric("Nisab threshold")).toBe("8,500.00");
    expect(screenMetric("Total zakatable wealth")).toBe("107,600.00");
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
    type(/^Year type/, "solar");
    expect(screenMetric("Zakat payable")).toBe("2,772.85");
    await wait();
    expect(note()).toBe("");
    expect(calls).toEqual([]);
  });
});

describe("Switch on", () => {
  it("fills both prices in PKR, with the Nisab and the note", async () => {
    await runCalculator(zakat, CASH_ONLY);
    await turnOn();
    expect(prices()).toEqual(["18004.4", "225.0551"]);
    expect(screenMetric("Nisab threshold")).toBe("1,530,374.00");
    expect(screenMetric("Zakat payable")).toBe("50,000.00");
    expect(note()).toBe("Source: gold-api.com and Frankfurter, 4 Dec 2026. World prices can differ from your local jeweller's price.");
    type(/^Nisab standard/, "silver");
    expect(screenMetric("Nisab threshold")).toBe("133,907.78");
  });

  it("makes 3 requests, at most one a second to gold-api.com, then none for 4 hours or for another currency", async () => {
    await runCalculator(zakat, CASH_ONLY);
    await turnOn();
    expect(calls).toHaveLength(3);
    const [first, second] = calls.filter(({ url }) => url.includes("gold-api"));
    expect(second.at - first.at).toBeGreaterThan(1000);

    type(/^Currency/, "USD");
    expect(prices()).toEqual(["64.3", "0.8038"]);
    expect(screenMetric("Nisab threshold")).toBe("5,465.50");
    expect(note()).toContain("Source: gold-api.com, 4 Dec 2026");

    type(/^Use live prices/, "off");
    vi.setSystemTime(new Date("2026-12-04T15:59:00Z"));
    await turnOn();
    expect(calls).toHaveLength(3);
    type(/^Use live prices/, "off");
    vi.setSystemTime(new Date("2026-12-04T16:01:00Z"));
    await turnOn();
    expect(calls).toHaveLength(6);
  });

  it("typing a price turns it off, removes the note and saves nothing about the source", async () => {
    await runCalculator(zakat, CASH_ONLY, { submit: true });
    await turnOn();
    type(/^Gold price per gram/, "18000");
    expect(shown(/^Use live prices/)).toBe("off");
    expect(prices()).toEqual(["18000", "225.0551"]);
    expect(note()).toBe("");
    vi.useRealTimers();
    expect((await clickExports()).pdf.inputs.map(({ label }) => label).join()).not.toMatch(/live/i);
    expect(Object.keys(persisted(await saveToVault()).inputs).join()).not.toMatch(/metalRate/);
  });

  it.each([
    ["typing a price", /^Gold price per gram/, "18000", "18000"],
    ["switching off", /^Use live prices/, "off", "17000"],
  ])(
    "after %s, a late reply is ignored",
    async (_, label, value, kept) => {
      await runCalculator(zakat, { ...CASH_ONLY, goldPrice: "17000" });
      type(/^Use live prices/, "on");
      expect(note()).toBe("Getting live prices...");
      type(label, value);
      await wait();
      expect(prices()).toEqual([kept, "0"]);
      expect(note()).toBe("");
    },
  );
});

describe("When a source fails", () => {
  it.each<[string, Partial<typeof replies>]>([
    ["gold-api.com is down", { gold: "fail" }],
    ["gold-api.com is too slow", { gold: "hang" }],
    ["only silver fails, so gold is not mixed", { silver: "fail" }],
    ["the price is not positive", { gold: metal(0) }],
    ["the price is not a number", { gold: metal("2000") }],
    ["the price is more than 3 days old", { gold: metal(2000, "2026-11-30T12:00:00Z") }],
    ["the date is missing", { gold: { currency: "USD", price: 2000 } }],
  ])("%s: both metals come from Frankfurter", async (_, changes) => {
    Object.assign(replies, changes);
    await runCalculator(zakat, CASH_ONLY);
    await turnOn();
    expect(prices()).toEqual(["14403.52", "180.044"]);
    expect(note()).toContain("Source: Frankfurter, 4 Dec 2026");
  });

  it("Friday's Frankfurter rates still work on Monday, but not on Tuesday", async () => {
    replies.gold = "fail";
    vi.setSystemTime(new Date("2026-12-07T15:00:00Z"));
    await runCalculator(zakat, CASH_ONLY);
    await turnOn();
    expect(note()).toContain("Source: Frankfurter, 4 Dec 2026");
    window.localStorage.clear();
    vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
    type(/^Use live prices/, "off");
    await turnOn();
    expect(note()).toContain("not available");
  });

  it("Frankfurter is down: US dollars still work; another currency asks for a typed price", async () => {
    replies.rates = "fail";
    await runCalculator(zakat, CASH_ONLY);
    type(/^Currency/, "USD");
    await turnOn();
    expect(prices()).toEqual(["64.3", "0.8038"]);
    // The dollar price must not stay under a rupee label.
    type(/^Currency/, "PKR");
    expect(prices()).toEqual(["0", "0"]);
    expect(note()).toBe("Live prices are not available now. Please type the price.");
    expect(exportsEnabled()).toBe(false);
  });

  it.each(["fail", "hang"] as const)("both %s: a clear message, the typed price is kept and the page works", async (reply) => {
    replies = { gold: reply, silver: reply, rates: reply };
    await runCalculator(zakat, DEFAULTS);
    await turnOn();
    expect(note()).toBe("Live prices are not available now. Please type the price.");
    expect(shown(/^Use live prices/)).toBe("off");
    expect(prices()).toEqual(["100", "0"]);
    expect(screenMetric("Zakat payable")).toBe("2,690.00");
    expect(exportsEnabled()).toBe(true);
  });

  it("each request stops after 8 seconds", async () => {
    replies = { gold: "hang", silver: "hang", rates: "hang" };
    await runCalculator(zakat, DEFAULTS);
    type(/^Use live prices/, "on");
    await wait(7_900);
    expect(note()).toBe("Getting live prices...");
    await wait(1_300); // the request can start up to 1.1 seconds late
    expect(note()).toContain("not available");
  });

  it("both fail: the last saved price is used for 7 days, with its date", async () => {
    await runCalculator(zakat, CASH_ONLY);
    await turnOn();
    replies = { gold: "fail", silver: "fail", rates: "fail" };
    type(/^Use live prices/, "off");
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    await turnOn();
    expect(prices()).toEqual(["18004.4", "225.0551"]);
    expect(note()).toMatch(/^Live prices are not available now\. These are the last saved prices\. Source: .*, 4 Dec 2026\./);
    type(/^Use live prices/, "off");
    vi.setSystemTime(new Date("2026-12-12T12:00:00Z"));
    await turnOn();
    expect(note()).toBe("Live prices are not available now. Please type the price.");
  });

  it("a damaged saved price is ignored", async () => {
    for (const bad of ["{", "5", '{"gold":-1}', '{"gold":1,"silver":1,"date":"2026-12-04"}']) {
      window.localStorage.setItem("noorfinance-metal-prices", bad);
      const { unmount } = await runCalculator(zakat, CASH_ONLY);
      await turnOn();
      expect(prices()).toEqual(["18004.4", "225.0551"]);
      unmount();
    }
  });
});

it("a live price is saved and exported with its source and date; the Vault export matches and has no new result", async () => {
  await runCalculator(zakat, CASH_ONLY, { submit: true });
  await turnOn();
  vi.useRealTimers();
  const live = await clickExports();
  const deal = persisted(await saveToVault());
  expect(deal.inputs).toMatchObject({
    goldPricePerGram: 18004.4, silverPricePerGram: 225.0551,
    metalRateSource: "gold-api.com and Frankfurter", metalRateDate: "4 Dec 2026",
  });
  expect(Object.keys(deal.results).sort()).toEqual(["eligible", "nisab", "totalProfit", "zakatPayable", "zakatableWealth"]);
  renderVault([deal]);
  const vault = await clickVaultExports(deal.title);
  expect(vault.pdf).toEqual(live.pdf);
  const out = await renderAll(vault.pdf, vault.csv.data, vault.csv.calculator, vault.xlsx.data);
  expect(pdfValueAfterLabel(out.pdf, "Live gold and silver prices from")).toBe("gold-api.com and Frankfurter, 4 Dec 2026");
  expect(out.pdf.pages.join("\n")).not.toMatch(BAD_TEXT);
});
