/**
 * lib/vault: friendly error messages, the exact RPC names and parameter names
 * from supabase/migrations/20261128160000_phase117_vault.sql, the import shape,
 * batching and reporting. supabaseClient is mocked for this file only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpc: null as null | ((fn: string, args: Record<string, unknown>) => { data: unknown; error: unknown }),
}));

vi.mock("../../lib/supabaseClient", () => ({
  getSupabaseConfigurationError: () => null,
  supabase: {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.rpcCalls.push({ fn, args });
      return db.rpc ? db.rpc(fn, args) : { data: null, error: null };
    },
    from: () => {
      throw new Error("not used here");
    },
  },
}));

import {
  IMPORT_BATCH_SIZE,
  VAULT_ERROR_MESSAGES,
  createVaultDeal,
  deleteVaultDeal,
  importFullySucceeded,
  importLocalDeals,
  prepareLocalImport,
  toVaultDeal,
  toVaultError,
  updateVaultDeal,
} from "../../lib/vault";

const ROW = {
  id: "d-1", organization_id: null, created_by: "user-1", calculator_type: "Bond", title: "Bond - 1",
  inputs: { face: 1000 }, results: { price: 950 }, tags: ["a"], client_id: null,
  created_at: "2026-11-28T10:00:00Z", updated_at: "2026-11-28T10:00:00Z",
};

afterEach(() => {
  db.rpcCalls.length = 0;
  db.rpc = null;
});

describe("error keys", () => {
  it.each(["not_allowed", "not_found", "vault_full", "deal_too_big", "invalid_deal", "import_too_big", "not_signed_in"] as const)(
    "%s from the database HINT becomes its plain message",
    (key) => {
      const error = toVaultError({ hint: key, code: "P0001", message: "server text" });
      expect(error.key).toBe(key);
      expect(error.message).toBe(VAULT_ERROR_MESSAGES[key]);
      expect(error.message).not.toContain("server text");
    },
  );

  it("a bare permission denied (42501) is not_allowed; anything else is unknown", () => {
    expect(toVaultError({ code: "42501", message: "permission denied for table vault_deals" }).key).toBe("not_allowed");
    expect(toVaultError(new Error("boom")).key).toBe("unknown");
    expect(toVaultError({ hint: "something_else" }).key).toBe("unknown");
  });
});

describe("rows", () => {
  it("maps a database row, and refuses rows without the basics", () => {
    expect(toVaultDeal(ROW)).toMatchObject({ id: "d-1", organization_id: null, created_by: "user-1", tags: ["a"] });
    expect(toVaultDeal({ ...ROW, id: null })).toBeNull();
    expect(toVaultDeal({ ...ROW, inputs: [1], tags: null })).toMatchObject({ inputs: {}, tags: [] });
  });
});

describe("RPC calls use the exact names from the migration", () => {
  it("create_vault_deal", async () => {
    db.rpc = () => ({ data: ROW, error: null });
    await createVaultDeal({ organizationId: "org-1", calculatorType: "Bond", title: "T", inputs: { a: 1 }, results: { b: 2 } });
    expect(db.rpcCalls).toEqual([{
      fn: "create_vault_deal",
      args: { p_organization_id: "org-1", p_calculator_type: "Bond", p_title: "T", p_inputs: { a: 1 }, p_results: { b: 2 }, p_tags: [] },
    }]);
  });

  it("update_vault_deal sends only the fields given", async () => {
    db.rpc = () => ({ data: ROW, error: null });
    await updateVaultDeal("d-1", { tags: ["x"] });
    expect(db.rpcCalls).toEqual([{ fn: "update_vault_deal", args: { p_id: "d-1", p_tags: ["x"] } }]);
  });

  it("delete_vault_deal, and a refusal comes back as the plain message", async () => {
    db.rpc = () => ({ data: null, error: { hint: "not_allowed", code: "42501", message: "x" } });
    await expect(deleteVaultDeal("d-1")).rejects.toThrow(VAULT_ERROR_MESSAGES.not_allowed);
    expect(db.rpcCalls).toEqual([{ fn: "delete_vault_deal", args: { p_id: "d-1" } }]);
  });
});

describe("import from this browser", () => {
  const local = (id: unknown, extra: Record<string, unknown> = {}) => ({
    id, calculator_type: "Bond", title: `Deal ${String(id)}`, inputs: { face: 1 }, results: { price: 1 },
    created_at: "2026-01-01T00:00:00Z", share_token: "secret-old-token", tags: ["t"], ...extra,
  });

  it("uses the local id as client_id, drops share_token, and reports items without an id", () => {
    const { items, malformed } = prepareLocalImport([local("a"), "junk", local(""), { title: "no id" }]);
    expect(items).toEqual([{
      client_id: "a", calculator_type: "Bond", title: "Deal a", inputs: { face: 1 }, results: { price: 1 },
      tags: ["t"], created_at: "2026-01-01T00:00:00Z",
    }]);
    expect(JSON.stringify(items)).not.toContain("secret-old-token");
    expect(malformed).toHaveLength(3);
    expect(malformed.every((failure) => failure.reason === "invalid_deal")).toBe(true);
  });

  it(`sends at most ${IMPORT_BATCH_SIZE} per call and adds up the results`, async () => {
    const raw = Array.from({ length: IMPORT_BATCH_SIZE + 1 }, (_, index) => local(`id-${index}`));
    db.rpc = (_fn, args) => {
      const batch = args.p_deals as unknown[];
      return {
        data: [{
          imported_count: batch.length - 1,
          skipped_count: batch.length === 1 ? 1 : 0,
          failed_count: batch.length === 1 ? 0 : 1,
          failures: batch.length === 1 ? [] : [{ index: 3, client_id: "id-3", reason: "deal_too_big" }],
        }],
        error: null,
      };
    };
    const summary = await importLocalDeals(raw);
    expect(db.rpcCalls.map((call) => (call.args.p_deals as unknown[]).length)).toEqual([IMPORT_BATCH_SIZE, 1]);
    expect(db.rpcCalls.every((call) => call.fn === "import_vault_deals")).toBe(true);
    expect(summary).toMatchObject({ found: IMPORT_BATCH_SIZE + 1, imported: IMPORT_BATCH_SIZE - 1, skipped: 1, failed: 1 });
    expect(summary.failures).toEqual([{
      clientId: "id-3", title: "Deal id-3", reason: "deal_too_big", message: VAULT_ERROR_MESSAGES.deal_too_big,
    }]);
    expect(importFullySucceeded(summary)).toBe(false);
  });

  it("a second run that skips everything counts as fully done", async () => {
    db.rpc = () => ({ data: [{ imported_count: 0, skipped_count: 2, failed_count: 0, failures: [] }], error: null });
    const summary = await importLocalDeals([local("a"), local("b")]);
    expect(importFullySucceeded(summary)).toBe(true);
  });

  it("stops at a failed call, says how many were not sent, and never throws", async () => {
    db.rpc = () => ({ data: null, error: { hint: "vault_full" } });
    const summary = await importLocalDeals([local("a"), local("b")]);
    expect(summary.error).toBe(VAULT_ERROR_MESSAGES.vault_full);
    expect(summary.notSent).toBe(2);
    expect(importFullySucceeded(summary)).toBe(false);
  });
});
