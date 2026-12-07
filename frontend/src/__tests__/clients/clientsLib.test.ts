/**
 * CLIENTS-1: the client-tag rules. SAMPLE names only.
 */
import { describe, expect, it } from "vitest";
import {
  CLIENTS_TEXT as T,
  CLIENT_TAG_PREFIX,
  TAGS_MAX,
  clientNameErrors,
  clientOf,
  clientTag,
  groupByClient,
  withClient,
  withoutClient,
} from "../../lib/clients";
import { BAD_TEXT } from "../helpers/readers";

describe("client names", () => {
  it("1 to 42 characters after trimming", () => {
    expect(clientNameErrors("A")).toEqual([]);
    expect(clientNameErrors("x".repeat(42))).toEqual([]);
    expect(clientNameErrors("x".repeat(43))).toEqual([T.errors.name]);
    expect(clientNameErrors("   ")).toEqual([T.errors.name]);
    expect(clientNameErrors(`  ${"x".repeat(42)}  `)).toEqual([]);
  });

  it("no comma (the Vault splits tags on commas) and only letters the PDF font can print", () => {
    expect(clientNameErrors("Khan, Ahmed")).toEqual([T.errors.comma]);
    expect(clientNameErrors("احمد")).toEqual([T.errors.letters]);
    expect(clientNameErrors("Zoë & Sons (Pvt) Ltd.")).toEqual([]);
  });

  it("the tag always fits the Vault's 50-character limit", () => {
    expect(clientTag("  SAMPLE CLIENT  ")).toBe("Client: SAMPLE CLIENT");
    expect(clientTag("x".repeat(42)).length).toBe(50);
    expect(CLIENT_TAG_PREFIX).toBe("Client: ");
  });
});

describe("reading and setting the client of a deal", () => {
  it("clientOf: the first well-formed client tag, or null", () => {
    expect(clientOf({ id: "a", tags: ["home", "Client: SAMPLE A"] })).toBe("SAMPLE A");
    expect(clientOf({ id: "a", tags: ["home"] })).toBeNull();
    expect(clientOf({ id: "a", tags: null })).toBeNull();
    expect(clientOf({ id: "a", tags: ["Client: ", "Client: SAMPLE B"] })).toBe("SAMPLE B");
    expect(clientOf({ id: "a", tags: ["client: lower"] })).toBeNull();
  });

  it("withClient replaces any old client tag and keeps every other tag, in order", () => {
    expect(withClient(["home", "Client: OLD", "2026"], "NEW")).toEqual({ tags: ["home", "2026", "Client: NEW"] });
    expect(withClient(undefined, "NEW")).toEqual({ tags: ["Client: NEW"] });
    expect(withClient(["a"], "x".repeat(43))).toEqual({ error: T.errors.name });
  });

  it("the Vault's 20-tag limit", () => {
    const nineteen = Array.from({ length: 19 }, (_, i) => `t${i}`);
    expect(withClient(nineteen, "NEW")).toEqual({ tags: [...nineteen, "Client: NEW"] });
    const twenty = Array.from({ length: TAGS_MAX }, (_, i) => `t${i}`);
    expect(withClient(twenty, "NEW")).toEqual({ error: T.errors.tooManyTags });
    expect(withClient([...nineteen, "Client: OLD"], "NEW")).toEqual({ tags: [...nineteen, "Client: NEW"] });
  });

  it("withoutClient removes only client tags", () => {
    expect(withoutClient(["home", "Client: OLD", "2026", "Client: OTHER"])).toEqual(["home", "2026"]);
    expect(withoutClient(null)).toEqual([]);
  });
});

describe("grouping", () => {
  it("clients sorted ignoring case, each with its deals; the rest unassigned", () => {
    const deals = [
      { id: "1", tags: ["Client: beta"] },
      { id: "2", tags: [] },
      { id: "3", tags: ["x", "Client: Alpha"] },
      { id: "4", tags: ["Client: beta"] },
      { id: "5" },
    ];
    const { clients, unassigned } = groupByClient(deals);
    expect(clients.map((client) => [client.name, client.deals.map((deal) => deal.id)])).toEqual([["Alpha", ["3"]], ["beta", ["1", "4"]]]);
    expect(unassigned.map((deal) => deal.id)).toEqual(["2", "5"]);
  });
});

describe("wording", () => {
  it("plain: no standard named, no NaN or undefined; the privacy note as planned", () => {
    expect(T.privacy).toBe(
      "Client names are saved with your deals in your NoorFinance account. Anyone in your organization who can see a deal can see its client name. Use a name only: never type ID numbers, phone numbers or other private details.",
    );
    const all = JSON.stringify(T) + T.scope("x") + T.clientDeals(2) + T.buttons.download("x") + T.messages.renamedSome(1, 2);
    expect(all).not.toMatch(BAD_TEXT);
    expect(all).not.toMatch(/AAOIFI|IFSB|IFRS|\bstandard\b/i);
  });
});
