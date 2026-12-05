/**
 * Phase 140C: getVaultDeal (read one cloud deal by id, under RLS) and the Zakat payments panel
 * in cloud mode, which re-reads the deal just before it saves. supabaseClient is mocked here only.
 */
import { act, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  reads: [] as Array<{ table: string; columns: string; column: string; value: unknown }>,
  rpcCalls: [] as unknown[],
  result: { data: null as unknown, error: null as unknown },
}));

vi.mock("../../lib/supabaseClient", () => ({
  getSupabaseConfigurationError: () => null,
  supabase: {
    rpc: async (fn: string, args: unknown) => {
      db.rpcCalls.push({ fn, args });
      return { data: null, error: null };
    },
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (column: string, value: unknown) => ({
          maybeSingle: async () => {
            db.reads.push({ table, columns, column, value });
            return db.result;
          },
        }),
      }),
    }),
  },
}));

import ZakatPayments from "../../components/ZakatPayments";
import { VAULT_ERROR_MESSAGES, getVaultDeal } from "../../lib/vault";

const ROW = {
  id: "z-1", organization_id: "org-1", created_by: "user-1", calculator_type: "Zakat", title: "Zakat - 2026",
  inputs: { currency: "PKR", goldValue: 32892, zakatPayments: [{ id: "other-tab", date: "2026-02-10", amount: 300, category: "travellers" }] },
  results: { nisab: 8500, zakatableWealth: 107600, eligible: true, zakatPayable: 2690 },
  tags: ["family"], client_id: null, created_at: "2026-02-01T09:00:00Z", updated_at: "2026-02-11T09:00:00Z",
};

afterEach(() => {
  db.reads.length = 0;
  db.rpcCalls.length = 0;
  db.result = { data: null, error: null };
});

describe("getVaultDeal", () => {
  it("reads one row by id from vault_deals, with the usual columns", async () => {
    db.result = { data: ROW, error: null };
    const deal = await getVaultDeal("z-1");
    expect(deal).toMatchObject({ id: "z-1", inputs: ROW.inputs, results: ROW.results, title: ROW.title, tags: ["family"] });
    expect(db.reads).toEqual([{
      table: "vault_deals",
      columns: "id, organization_id, created_by, calculator_type, title, inputs, results, tags, client_id, created_at, updated_at",
      column: "id",
      value: "z-1",
    }]);
    expect(db.rpcCalls).toEqual([]);
  });

  it("no row (deleted, or not visible under RLS): the not-found message", async () => {
    await expect(getVaultDeal("gone")).rejects.toThrow(VAULT_ERROR_MESSAGES.not_found);
  });

  it("a database refusal comes back as its plain message, never the server text", async () => {
    db.result = { data: null, error: { hint: "not_allowed", code: "42501", message: "server text" } };
    await expect(getVaultDeal("z-1")).rejects.toThrow(VAULT_ERROR_MESSAGES.not_allowed);
  });
});

describe("the payments panel in cloud mode", () => {
  it("re-reads the deal before saving, so a payment from another tab is kept; only the inputs are sent", async () => {
    db.result = { data: ROW, error: null };
    const updates: Array<{ id: string; changes: Record<string, unknown> }> = [];
    // What this tab loaded earlier: before the other tab's payment.
    const stale = { ...ROW, inputs: { currency: "PKR", goldValue: 32892 } };
    render(
      <ZakatPayments
        deal={stale}
        year="2026"
        canEdit
        mode="cloud"
        updateDeal={async (id, changes) => {
          updates.push({ id, changes });
        }}
      />,
    );
    const panel = within(document.body);
    act(() => {
      fireEvent.change(panel.getByLabelText("Amount paid"), { target: { value: "1000" } });
      fireEvent.change(panel.getByLabelText("Date paid"), { target: { value: "2026-02-01" } });
      fireEvent.change(panel.getByLabelText("Category"), { target: { value: "poor" } });
    });
    await act(async () => {
      fireEvent.click(panel.getByRole("button", { name: "Add payment" }));
    });
    expect(db.reads.map(({ value }) => value)).toEqual(["z-1"]);
    expect(updates).toHaveLength(1);
    expect(Object.keys(updates[0].changes)).toEqual(["inputs"]);
    const inputs = updates[0].changes.inputs as Record<string, unknown>;
    expect(inputs).toEqual({
      currency: "PKR",
      goldValue: 32892,
      zakatPayments: [ROW.inputs.zakatPayments[0], { id: expect.any(String), date: "2026-02-01", amount: 1000, category: "poor" }],
    });
    expect(panel.getByRole("region", { name: "Payments for 2026" }).textContent).toContain("Paid so far: Rs 1,300.00");
  });

  it("a refusal from the database is shown in plain words and nothing changes on the page", async () => {
    db.result = { data: null, error: { hint: "not_allowed", code: "42501", message: "server text" } };
    const updates: unknown[] = [];
    render(
      <ZakatPayments deal={ROW} year="2026" canEdit mode="cloud" updateDeal={async (...args) => void updates.push(args)} />,
    );
    const panel = within(document.body);
    act(() => {
      fireEvent.change(panel.getByLabelText("Amount paid"), { target: { value: "50" } });
      fireEvent.change(panel.getByLabelText("Category"), { target: { value: "needy" } });
    });
    await act(async () => {
      fireEvent.click(panel.getByRole("button", { name: "Add payment" }));
    });
    expect(panel.getByRole("alert").textContent).toBe(VAULT_ERROR_MESSAGES.not_allowed);
    expect(updates).toEqual([]);
    expect(panel.getByRole("region", { name: "Payments for 2026" }).textContent).toContain("Paid so far: Rs 300.00");
  });
});
