/**
 * lib/shareLinks (Phase 118): the error map, the named columns, the RPC arguments,
 * the link and fragment helpers, and openShareLink's single "not available" answer.
 * Supabase is mocked for this file only.
 */
import { afterEach, describe, expect, it } from "vitest";
import { vi } from "vitest";

type Result = { data: unknown; error: unknown };
type Steps = Array<[string, unknown[]]>;

const db = vi.hoisted(() => ({
  queries: [] as Array<{ table: string; steps: Steps }>,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpc: {} as Record<string, (args: Record<string, unknown>) => Result | Promise<Result>>,
  rows: [] as unknown[],
  tableError: null as unknown,
}));

vi.mock("../../lib/supabaseClient", () => {
  function query(table: string) {
    const record = { table, steps: [] as Steps };
    db.queries.push(record);
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "is", "order", "range"]) {
      builder[step] = (...args: unknown[]) => {
        record.steps.push([step, args]);
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: db.rows, error: db.tableError }).then(resolve, reject);
    return builder;
  }
  return {
    getSupabaseConfigurationError: () => null,
    supabase: {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        db.rpcCalls.push({ fn, args });
        const handler = db.rpc[fn];
        return handler ? handler(args) : { data: null, error: null };
      },
      from: (table: string) => query(table),
    },
  };
});

import {
  LINK_NOT_AVAILABLE,
  SHARE_ERROR_MESSAGES,
  SHARE_LINK_COLUMNS,
  SHARED_PATH,
  ShareError,
  buildShareLink,
  createShareLink,
  listShareLinks,
  openShareLink,
  readShareTokenFromHash,
  revokeDealShareLinks,
  revokeShareLink,
  shareErrorMessage,
  shareLinkStatus,
  toShareError,
} from "../../lib/shareLinks";
import { normaliseInviteToken } from "../../lib/organizations";

const TOKEN = "a".repeat(32) + "0123456789abcdef".repeat(2);

afterEach(() => {
  db.queries.length = 0;
  db.rpcCalls.length = 0;
  db.rpc = {};
  db.rows = [];
  db.tableError = null;
});

describe("error map", () => {
  it("maps every database key from the migration to its own plain message", () => {
    for (const key of ["not_signed_in", "not_found", "not_allowed", "share_limit", "invalid_expiry", "invalid_title", "sharing_off"] as const) {
      expect(toShareError({ hint: key }).key).toBe(key);
      expect(shareErrorMessage({ hint: key, message: "raw server text" })).toBe(SHARE_ERROR_MESSAGES[key]);
    }
  });

  it("a plain permission denied (42501, no key) is not_allowed; anything else is unknown", () => {
    expect(toShareError({ code: "42501", message: "permission denied for table vault_share_links" }).key).toBe("not_allowed");
    expect(toShareError({ hint: "nonsense" }).key).toBe("unknown");
    expect(toShareError(new Error("boom")).key).toBe("unknown");
    expect(toShareError(null).key).toBe("unknown");
  });

  it("never shows the server's own text", () => {
    expect(shareErrorMessage({ message: "secret detail", hint: "share_limit" })).not.toContain("secret");
    expect(shareErrorMessage({ message: "secret detail" })).toBe(SHARE_ERROR_MESSAGES.unknown);
  });
});

describe("links and the #fragment", () => {
  it("buildShareLink puts the token in the fragment of /shared", () => {
    expect(SHARED_PATH).toBe("/shared");
    expect(buildShareLink(TOKEN, "https://app.example")).toBe(`https://app.example/shared#t=${TOKEN}`);
    expect(buildShareLink(` ${TOKEN.toUpperCase()} `, "https://app.example")).toBe(`https://app.example/shared#t=${TOKEN}`);
  });

  it("buildShareLink refuses something that is not a token", () => {
    expect(() => buildShareLink("not-a-token", "https://app.example")).toThrow(ShareError);
  });

  it("readShareTokenFromHash reads #t=, and nothing else counts", () => {
    expect(readShareTokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(readShareTokenFromHash(`#t=${TOKEN.toUpperCase()}`)).toBe(TOKEN);
    expect(readShareTokenFromHash(new URL(buildShareLink(TOKEN, "https://x.test")).hash)).toBe(TOKEN);
    for (const bad of ["", "#", "#t=", "#t=abc", `#token=${TOKEN}`, `#t=${TOKEN}0`, null, undefined]) {
      expect(readShareTokenFromHash(bad)).toBeNull();
    }
  });

  it("uses the same token rule as invites (organizations.ts is unchanged)", () => {
    expect(normaliseInviteToken(` ${TOKEN.toUpperCase()} `)).toBe(TOKEN);
    expect(normaliseInviteToken("abc")).toBeNull();
  });
});

describe("database calls", () => {
  it("listShareLinks reads named columns only (never token_hash or a snap_ column)", async () => {
    db.rows = [{
      id: "l-1", deal_id: "d-1", organization_id: null, created_by: "u-1", created_at: "2026-11-28T10:00:00Z",
      expires_at: "2026-12-05T10:00:00Z", revoked_at: null, view_count: 3, last_viewed_at: null,
    }];
    const links = await listShareLinks("d-1");
    const query = db.queries[0];
    expect(query.table).toBe("vault_share_links");
    const select = query.steps.find(([step]) => step === "select");
    expect(select?.[1][0]).toBe(SHARE_LINK_COLUMNS);
    expect(SHARE_LINK_COLUMNS).toBe("id, deal_id, organization_id, created_by, created_at, expires_at, revoked_at, view_count, last_viewed_at");
    expect(SHARE_LINK_COLUMNS).not.toMatch(/\*|token|snap_/);
    expect(query.steps).toEqual(expect.arrayContaining([["eq", ["deal_id", "d-1"]]]));
    expect(links).toEqual([{
      id: "l-1", dealId: "d-1", organizationId: null, createdBy: "u-1", createdAt: "2026-11-28T10:00:00Z",
      expiresAt: "2026-12-05T10:00:00Z", revokedAt: null, viewCount: 3, lastViewedAt: null,
    }]);
  });

  it("listShareLinks turns a refusal into a plain error", async () => {
    db.tableError = { code: "42501", message: "permission denied" };
    await expect(listShareLinks("d-1")).rejects.toMatchObject({ key: "not_allowed" });
  });

  it("createShareLink sends p_deal_id, p_days and the trimmed title (null when blank) and returns the token once", async () => {
    db.rpc.create_share_link = () => ({
      data: [{ link_id: "l-9", share_token: TOKEN, link_expires_at: "2026-12-05T10:00:00Z" }], error: null,
    });
    await expect(createShareLink("d-1")).resolves.toEqual({ linkId: "l-9", token: TOKEN, expiresAt: "2026-12-05T10:00:00Z" });
    await createShareLink("d-1", 30, "  General title  ");
    await createShareLink("d-1", 1, "   ");
    expect(db.rpcCalls.map((call) => call.args)).toEqual([
      { p_deal_id: "d-1", p_days: 7, p_title: null },
      { p_deal_id: "d-1", p_days: 30, p_title: "General title" },
      { p_deal_id: "d-1", p_days: 1, p_title: null },
    ]);
  });

  it("createShareLink passes the database refusal through as its key", async () => {
    db.rpc.create_share_link = () => ({ data: null, error: { hint: "share_limit", code: "P0001", message: "x" } });
    await expect(createShareLink("d-1")).rejects.toMatchObject({ key: "share_limit", message: SHARE_ERROR_MESSAGES.share_limit });
  });

  it("revokeShareLink and revokeDealShareLinks use the migration's argument names", async () => {
    db.rpc.revoke_deal_share_links = () => ({ data: 2, error: null });
    await revokeShareLink("l-1");
    await expect(revokeDealShareLinks("d-1")).resolves.toBe(2);
    expect(db.rpcCalls).toEqual([
      { fn: "revoke_share_link", args: { p_link_id: "l-1" } },
      { fn: "revoke_deal_share_links", args: { p_deal_id: "d-1" } },
    ]);
  });

  it("shareLinkStatus: revoked beats expired, expired beats active", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(shareLinkStatus({ revokedAt: null, expiresAt: "2026-12-02T00:00:00Z" }, now)).toBe("active");
    expect(shareLinkStatus({ revokedAt: null, expiresAt: "2026-11-30T00:00:00Z" }, now)).toBe("expired");
    expect(shareLinkStatus({ revokedAt: "2026-11-29T00:00:00Z", expiresAt: "2026-11-30T00:00:00Z" }, now)).toBe("revoked");
  });
});

describe("openShareLink", () => {
  const ROW = {
    calculator_type: "Murabaha", title: "Shared", inputs: { cost: 1 }, results: { profit: 2 },
    shared_at: "2026-11-28T10:00:00Z", expires_at: "2026-12-05T10:00:00Z",
  };

  it("returns the six fields and nothing else, sending only the clean token", async () => {
    db.rpc.open_share_link = () => ({ data: [{ ...ROW, created_by: "u-1", email: "me@x.test", organization_id: "o-1" }], error: null });
    const deal = await openShareLink(` ${TOKEN.toUpperCase()} `);
    expect(deal).toEqual({
      calculatorType: "Murabaha", title: "Shared", inputs: { cost: 1 }, results: { profit: 2 },
      sharedAt: "2026-11-28T10:00:00Z", expiresAt: "2026-12-05T10:00:00Z",
    });
    expect(JSON.stringify(deal)).not.toMatch(/u-1|me@x\.test|o-1/);
    expect(db.rpcCalls).toEqual([{ fn: "open_share_link", args: { p_token: TOKEN } }]);
  });

  it("every failure is the same null: bad token (no call), no rows, error, thrown, odd row", async () => {
    expect(await openShareLink("not-a-token")).toBeNull();
    expect(await openShareLink(null)).toBeNull();
    expect(db.rpcCalls).toHaveLength(0);

    const answers: Array<() => Result | Promise<Result>> = [
      () => ({ data: [], error: null }),
      () => ({ data: null, error: null }),
      () => ({ data: null, error: { code: "42501", message: "denied" } }),
      () => Promise.reject(new Error("network down")),
      () => ({ data: [{ ...ROW, inputs: "not an object" }], error: null }),
      () => ({ data: [{ title: "only a title" }], error: null }),
    ];
    for (const answer of answers) {
      db.rpc.open_share_link = answer;
      expect(await openShareLink(TOKEN)).toBeNull();
    }
    expect(LINK_NOT_AVAILABLE).toBe("This link is not available.");
  });
});
