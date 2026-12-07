/**
 * CLIENTS-1: the Clients page (Pro and a signed-in user from setup.ts, the Vault mock in its
 * browser-only mode). The only writes are updateDeal(id, { tags }); exports pass preparedFor.
 * SAMPLE deals only.
 */
import { act, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VaultDeal } from "../../features/phase18/hooks/useVault";
import { CLIENTS_TEXT as T } from "../../lib/clients";
import { ClientsPage } from "../../pages/ClientsPage";
import { captured } from "../helpers/capture";
import { page } from "../helpers/page";
import { BAD_TEXT } from "../helpers/readers";

function deal(id: string, title: string, tags: string[], type = "Murabaha"): VaultDeal {
  return {
    id,
    calculator_type: type,
    title,
    inputs: { assetCost: 100000, profitRate: 5, tenureMonths: 12, downPayment: 10000 },
    results: { totalPayable: 94500, monthlyInstallment: 7875, profitAmount: 4500, profitRatio: 5 },
    tags,
    created_at: "2026-01-15T10:00:00.000Z",
  } as unknown as VaultDeal;
}

const text = () => document.body.textContent ?? "";
const region = (name: string) => within(page().getByRole("region", { name }));
let fetchSpy: ReturnType<typeof vi.fn>;

function show() {
  return render(<MemoryRouter><ClientsPage /></MemoryRouter>);
}

async function click(button: HTMLElement) {
  await act(async () => {
    fireEvent.click(button);
  });
}

beforeEach(() => {
  fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("the Clients page", () => {
  it("no deals: the notes and 'save a calculation first'", () => {
    show();
    expect(page().getByRole("heading", { level: 1, name: T.title })).toBeTruthy();
    for (const words of [T.intro, T.privacy, T.scope("This browser"), T.branding, T.search, T.noDeals]) expect(text()).toContain(words);
    expect(text()).not.toMatch(BAD_TEXT);
    expect(text()).not.toMatch(/AAOIFI|\bstandard\b/i);
  });

  it("deals but no clients: the 'no clients yet' line and every deal without a client", () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE deal one", ["home"]), deal("d2", "SAMPLE deal two", []));
    show();
    expect(text()).toContain(T.noClients);
    expect(region(T.unassignedTitle).getAllByRole("listitem")).toHaveLength(2);
  });

  it("clients and their deals, sorted", () => {
    captured.vaultDeals.push(
      deal("d1", "SAMPLE one", ["Client: SAMPLE Beta"]),
      deal("d2", "SAMPLE two", ["Client: SAMPLE Alpha"]),
      deal("d3", "SAMPLE three", ["Client: SAMPLE Beta", "home"]),
      deal("d4", "SAMPLE four", []),
    );
    show();
    expect([...document.querySelectorAll(".clients-client h2")].map((h) => h.textContent)).toEqual([
      "SAMPLE Alpha 1 deal", "SAMPLE Beta 2 deals", T.unassignedTitle,
    ]);
    expect(region("SAMPLE Beta").getByText("SAMPLE three")).toBeTruthy();
    expect(region(T.unassignedTitle).getByText("SAMPLE four")).toBeTruthy();
  });

  it("Add to client: writes only the tags, replacing nothing else", async () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE one", ["home", "2026"]));
    show();
    fireEvent.change(region(T.unassignedTitle).getByLabelText(T.clientField), { target: { value: "  SAMPLE Client  " } });
    await click(region(T.unassignedTitle).getByRole("button", { name: T.buttons.add }));
    expect(captured.updatedDeals).toEqual([{ id: "d1", changes: { tags: ["home", "2026", "Client: SAMPLE Client"] } }]);
    expect(page().getByRole("status").textContent).toBe(T.messages.added("SAMPLE Client"));
    expect(region("SAMPLE Client").getByText("SAMPLE one")).toBeTruthy();
  });

  it("a broken name or a full tag list: a message and no write", async () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE one", []), deal("d2", "SAMPLE full", Array.from({ length: 20 }, (_, i) => `t${i}`)));
    show();
    const items = region(T.unassignedTitle).getAllByRole("listitem");
    fireEvent.change(within(items[0]).getByLabelText(T.clientField), { target: { value: "Khan, Ahmed" } });
    await click(within(items[0]).getByRole("button", { name: T.buttons.add }));
    expect(page().getByRole("alert").textContent).toBe(T.errors.comma);
    fireEvent.change(within(items[1]).getByLabelText(T.clientField), { target: { value: "SAMPLE" } });
    await click(within(items[1]).getByRole("button", { name: T.buttons.add }));
    expect(page().getByRole("alert").textContent).toBe(T.errors.tooManyTags);
    expect(captured.updatedDeals).toEqual([]);
  });

  it("Remove from client: keeps every other tag", async () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE one", ["home", "Client: SAMPLE A", "2026"]));
    show();
    await click(region("SAMPLE A").getByRole("button", { name: T.buttons.remove }));
    expect(captured.updatedDeals).toEqual([{ id: "d1", changes: { tags: ["home", "2026"] } }]);
    expect(page().getByRole("status").textContent).toBe(T.messages.removed);
  });

  it("Rename client: every deal of that client, nothing else", async () => {
    captured.vaultDeals.push(
      deal("d1", "SAMPLE one", ["Client: SAMPLE Old", "x"]),
      deal("d2", "SAMPLE two", ["Client: SAMPLE Old"]),
      deal("d3", "SAMPLE three", ["Client: SAMPLE Other"]),
    );
    show();
    fireEvent.change(region("SAMPLE Old").getByLabelText(T.renameField("SAMPLE Old")), { target: { value: "SAMPLE New" } });
    await click(region("SAMPLE Old").getByRole("button", { name: T.buttons.rename }));
    expect(captured.updatedDeals).toEqual([
      { id: "d1", changes: { tags: ["x", "Client: SAMPLE New"] } },
      { id: "d2", changes: { tags: ["Client: SAMPLE New"] } },
    ]);
    expect(page().getByRole("status").textContent).toBe(T.messages.renamed(2));
  });

  it("Rename reports the deals it could not change", async () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE one", ["Client: SAMPLE Old"]), deal("d2", "SAMPLE two", ["Client: SAMPLE Old"]));
    captured.readOnlyDeals.push("d2");
    show();
    fireEvent.change(region("SAMPLE Old").getByLabelText(T.renameField("SAMPLE Old")), { target: { value: "SAMPLE New" } });
    await click(region("SAMPLE Old").getByRole("button", { name: T.buttons.rename }));
    expect(captured.updatedDeals.map((change) => change.id)).toEqual(["d1"]);
    expect(page().getByRole("alert").textContent).toBe(T.messages.renamedSome(1, 1));
  });

  it("a deal I cannot edit: no Add or Remove buttons", () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE one", ["Client: SAMPLE A"]), deal("d2", "SAMPLE two", []));
    captured.readOnlyDeals.push("d1", "d2");
    show();
    expect(page().queryByRole("button", { name: T.buttons.remove })).toBeNull();
    expect(page().queryByRole("button", { name: T.buttons.add })).toBeNull();
    expect(text()).toContain(T.readOnly);
  });

  it("Download PDF for a client: the deal's own report plus preparedFor, and nothing saved", async () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE one", ["Client: SAMPLE Client"]));
    show();
    await click(region("SAMPLE Client").getByRole("button", { name: T.buttons.download("SAMPLE Client") }));
    expect(captured.pdf).toHaveLength(1);
    expect(captured.pdf[0].preparedFor).toBe("SAMPLE Client");
    expect(captured.pdf[0].title).toBe("Murabaha Financing Report");
    expect(captured.csv).toEqual([]);
    expect(captured.xlsx).toEqual([]);
    expect(captured.updatedDeals).toEqual([]);
  });

  it("a deal type without a report: a note instead of the download button", () => {
    captured.vaultDeals.push(deal("d1", "SAMPLE bond", ["Client: SAMPLE Client"], "Bond"));
    show();
    expect(page().queryByRole("button", { name: T.buttons.download("SAMPLE Client") })).toBeNull();
    expect(text()).toContain(T.noReport);
  });
});
