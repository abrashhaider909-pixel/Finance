/**
 * The cloud Vault (Phase 117) end to end in the browser: the real useVault and
 * VaultProvider, the Vault page, the action bar and the import card, with useAuth
 * and Supabase (table reads and RPCs) mocked for this file only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";

type Result = { data: unknown; error: unknown };
type Steps = Array<[string, unknown[]]>;

const db = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  memberships: [] as unknown[],
  /** vault_deals rows for a query (personal or one organization). */
  deals: (() => []) as (orgId: string | null) => unknown[],
  queries: [] as Array<{ table: string; steps: Steps }>,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpc: {} as Record<string, (args: Record<string, unknown>) => Result>,
}));

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => db.auth,
}));

vi.mock("../../lib/supabaseClient", () => {
  function query(table: string) {
    const record = { table, steps: [] as Steps };
    db.queries.push(record);
    const result = (): Result => {
      if (table === "memberships") return { data: db.memberships, error: null };
      if (table === "vault_deals") {
        const orgStep = record.steps.find(([step, args]) => step === "eq" && args[0] === "organization_id");
        return { data: db.deals(orgStep ? (orgStep[1][1] as string) : null), error: null };
      }
      return { data: [], error: null };
    };
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "is", "gt", "order", "in", "range"]) {
      builder[step] = (...args: unknown[]) => {
        record.steps.push([step, args]);
        return builder;
      };
    }
    builder.maybeSingle = async () => result();
    builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(result()).then(resolve, reject);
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

// setup.ts replaces useVault with a browser-only fake; this file tests the real one.
vi.mock("../../features/phase18/hooks/useVault", async () => vi.importActual("../../features/phase18/hooks/useVault"));

import { VaultProvider } from "../../features/phase18/hooks/useCloudVault";
import {
  DEALS_STORAGE_KEY,
  PERSONAL_SCOPE,
  VAULT_BACKUP_STORAGE_KEY,
  VAULT_SCOPE_STORAGE_KEY,
  useVault,
} from "../../features/phase18/hooks/useVault";
import VaultPage, { VAULT_SIGN_IN_HINT, bulkDeleteMessage } from "../../features/phase18/pages/VaultPage";
import ActionBar from "../../features/phase18/components/ActionBar";
import { CLEAR_LOCAL_CONFIRM, IMPORT_CONFIRM, IMPORT_TITLE } from "../../features/phase18/components/VaultImportCard";
import { VAULT_ERROR_MESSAGES } from "../../lib/vault";

const ME = { id: "user-1", email: "me@example.test" };

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, organization_id: null, created_by: ME.id, calculator_type: "Bond", title: `Deal ${id}`,
    inputs: { face: 1000 }, results: { price: 950 }, tags: [], client_id: null,
    created_at: "2026-11-28T10:00:00Z", updated_at: "2026-11-28T10:00:00Z", ...overrides,
  };
}

function membership(role: string) {
  return { role, organization: { id: "org-1", name: "Acme", created_at: "2026-11-01T00:00:00Z" } };
}

function signIn() {
  db.auth = { user: ME, loading: false, aalChecking: false, mfaRequired: false };
}

function signOut() {
  db.auth = { user: null, loading: false, aalChecking: false, mfaRequired: false };
}

function show(ui: ReactNode) {
  return render(
    <MemoryRouter>
      <VaultProvider>{ui}</VaultProvider>
    </MemoryRouter>,
  );
}

/** What a calculator page renders: its own count plus the action bar (both use the Vault). */
function CalculatorLike() {
  const { deals } = useVault();
  return <ActionBar dealType="Bond" inputs={{ face: 1000 }} results={{ price: 950 }} vaultDealCount={deals.length} />;
}

function card(title: string) {
  return within(page().getByRole("heading", { name: title }).closest("article") as HTMLElement);
}

const vaultQueries = () => db.queries.filter((query) => query.table === "vault_deals");

afterEach(() => {
  vi.restoreAllMocks();
  db.memberships = [];
  db.deals = () => [];
  db.queries.length = 0;
  db.rpcCalls.length = 0;
  db.rpc = {};
});

describe("signed out: the browser-only Vault, unchanged", () => {
  it("lists the deals in this browser, offers to sign in, and never calls the database", async () => {
    signOut();
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify([{
      id: "local-1", calculator_type: "Bond", title: "Local deal", inputs: {}, results: {}, created_at: "2026-01-01T00:00:00Z",
    }]));
    show(<VaultPage />);
    expect(page().getByRole("heading", { name: "Local deal" })).toBeTruthy();
    expect(page().getByRole("link", { name: VAULT_SIGN_IN_HINT })).toBeTruthy();
    await act(async () => undefined);
    expect(db.queries).toHaveLength(0);
    expect(db.rpcCalls).toHaveLength(0);
  });
});

describe("signed in: the cloud Vault", () => {
  it("a calculator page loads the Vault once, and Share Link is on for a personal deal (Phase 118)", async () => {
    signIn();
    db.deals = (orgId) => (orgId ? [] : [row("d-1"), row("d-2")]);
    show(<CalculatorLike />);
    expect(await page().findByText("2 deals in your vault (Personal).")).toBeTruthy();
    expect(vaultQueries()).toHaveLength(1);
    expect(vaultQueries()[0].steps).toEqual(expect.arrayContaining([
      ["is", ["organization_id", null]],
      ["eq", ["created_by", ME.id]],
    ]));
    expect((page().getByRole("button", { name: "Share Link" }) as HTMLButtonElement).disabled).toBe(false);
    expect(page().queryByText("Share links are coming soon.")).toBeNull();
  });

  it("Save to Vault saves through create_vault_deal into the scope I choose", async () => {
    signIn();
    db.memberships = [membership("member")];
    db.rpc.create_vault_deal = (args) => ({ data: row("new", { organization_id: args.p_organization_id }), error: null });
    show(<CalculatorLike />);
    const select = await page().findByRole("combobox");
    await waitFor(() => expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["Personal", "Acme"]));
    fireEvent.change(select, { target: { value: "org-1" } });
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: "Save to Vault" }));
    });
    expect(await page().findByText("Saved to your vault (Acme).")).toBeTruthy();
    const call = db.rpcCalls.find((item) => item.fn === "create_vault_deal");
    expect(call?.args).toMatchObject({ p_organization_id: "org-1", p_calculator_type: "Bond", p_inputs: { face: 1000 } });
  });

  it("organization vault: a member sees every deal but may change only their own", async () => {
    signIn();
    window.localStorage.setItem(VAULT_SCOPE_STORAGE_KEY, "org-1");
    db.memberships = [membership("member")];
    db.deals = (orgId) => (orgId === "org-1"
      ? [row("mine", { organization_id: "org-1", title: "Mine" }), row("theirs", { organization_id: "org-1", created_by: "user-2", title: "Theirs" })]
      : []);
    show(<VaultPage />);
    expect(await page().findByRole("heading", { name: "Theirs" })).toBeTruthy();
    await waitFor(() => expect(card("Mine").queryByRole("button", { name: "Delete" })).toBeTruthy());
    expect(card("Theirs").queryByRole("button", { name: "Delete" })).toBeNull();
    expect(card("Theirs").queryByRole("button", { name: "Save tags" })).toBeNull();
    expect(card("Theirs").getByRole("button", { name: "Export PDF" })).toBeTruthy();
  });

  it("organization vault: an admin may change anyone's deal", async () => {
    signIn();
    window.localStorage.setItem(VAULT_SCOPE_STORAGE_KEY, "org-1");
    db.memberships = [membership("admin")];
    db.deals = (orgId) => (orgId === "org-1" ? [row("theirs", { organization_id: "org-1", created_by: "user-2", title: "Theirs" })] : []);
    show(<VaultPage />);
    expect(await page().findByRole("heading", { name: "Theirs" })).toBeTruthy();
    await waitFor(() => expect(card("Theirs").queryByRole("button", { name: "Delete" })).toBeTruthy());
  });

  it("a remembered organization I am no longer in falls back to Personal", async () => {
    signIn();
    window.localStorage.setItem(VAULT_SCOPE_STORAGE_KEY, "org-gone");
    db.deals = (orgId) => (orgId ? [] : [row("d-1", { title: "Personal deal" })]);
    show(<VaultPage />);
    expect(await page().findByRole("heading", { name: "Personal deal" })).toBeTruthy();
    expect(window.localStorage.getItem(VAULT_SCOPE_STORAGE_KEY)).toBe(PERSONAL_SCOPE);
  });

  it("a refusal from the server shows the plain message and keeps the deal", async () => {
    signIn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    db.deals = (orgId) => (orgId ? [] : [row("d-1", { title: "Keep me" })]);
    db.rpc.delete_vault_deal = () => ({ data: null, error: { hint: "not_allowed", code: "42501", message: "nope" } });
    show(<VaultPage />);
    await page().findByRole("heading", { name: "Keep me" });
    await act(async () => {
      fireEvent.click(card("Keep me").getByRole("button", { name: "Delete" }));
    });
    expect(await page().findByText(VAULT_ERROR_MESSAGES.not_allowed)).toBeTruthy();
    expect(page().getByRole("heading", { name: "Keep me" })).toBeTruthy();
  });

  it("bulk delete runs one by one and reports how many succeeded and failed", async () => {
    signIn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    db.deals = (orgId) => (orgId ? [] : [row("d-1", { title: "One" }), row("d-2", { title: "Two" })]);
    db.rpc.delete_vault_deal = (args) => (args.p_id === "d-2"
      ? { data: null, error: { hint: "not_found" } }
      : { data: null, error: null });
    show(<VaultPage />);
    await page().findByRole("heading", { name: "One" });
    fireEvent.click(card("One").getByRole("checkbox"));
    fireEvent.click(card("Two").getByRole("checkbox"));
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: "Delete selected" }));
    });
    expect(await page().findByText(bulkDeleteMessage(1, 1, VAULT_ERROR_MESSAGES.not_found))).toBeTruthy();
    expect(page().queryByRole("heading", { name: "One" })).toBeNull();
    expect(page().getByRole("heading", { name: "Two" })).toBeTruthy();
    expect(db.rpcCalls.filter((call) => call.fn === "delete_vault_deal").map((call) => call.args.p_id)).toEqual(["d-1", "d-2"]);
  });
});

describe("Import my saved deals to the cloud", () => {
  const LOCAL = [
    { id: "local-1", calculator_type: "Bond", title: "Old one", inputs: { face: 1 }, results: { price: 1 }, created_at: "2026-01-01T00:00:00Z", share_token: "old-token" },
    { id: "local-2", calculator_type: "Zakat", title: "Old two", inputs: { wealth: 1 }, results: { zakat: 0 }, created_at: "2026-01-02T00:00:00Z" },
  ];

  it("asks first, imports with the local id as client_id, never deletes on its own, then offers a confirmed clear", async () => {
    signIn();
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify(LOCAL));
    window.localStorage.setItem(VAULT_BACKUP_STORAGE_KEY, JSON.stringify(LOCAL));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    db.rpc.import_vault_deals = () => ({ data: [{ imported_count: 2, skipped_count: 0, failed_count: 0, failures: [] }], error: null });
    show(<VaultPage />);
    expect(await page().findByText(/2 deals are saved only in this browser/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(page().getByRole("button", { name: IMPORT_TITLE }));
    });
    expect(confirm).toHaveBeenCalledWith(IMPORT_CONFIRM);
    expect(await page().findByText("Imported 2, skipped 0 (already in your vault), failed 0.")).toBeTruthy();
    const sent = db.rpcCalls.find((call) => call.fn === "import_vault_deals")?.args.p_deals as Array<Record<string, unknown>>;
    expect(sent.map((deal) => deal.client_id)).toEqual(["local-1", "local-2"]);
    expect(JSON.stringify(sent)).not.toContain("old-token");
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).not.toBeNull();

    fireEvent.click(page().getByRole("button", { name: "Clear the local copy" }));
    expect(confirm).toHaveBeenLastCalledWith(CLEAR_LOCAL_CONFIRM);
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(VAULT_BACKUP_STORAGE_KEY)).toBeNull();
  });

  it("with a damaged entry it reports it, sends the rest, and offers no clear", async () => {
    signIn();
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify([...LOCAL, "not a deal"]));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    db.rpc.import_vault_deals = () => ({ data: [{ imported_count: 2, skipped_count: 0, failed_count: 0, failures: [] }], error: null });
    show(<VaultPage />);
    await act(async () => {
      fireEvent.click(await page().findByRole("button", { name: IMPORT_TITLE }));
    });
    expect(await page().findByText("Imported 2, skipped 0 (already in your vault), failed 1.")).toBeTruthy();
    expect(page().getByText(`A damaged entry: ${VAULT_ERROR_MESSAGES.invalid_deal}`)).toBeTruthy();
    expect(page().queryByRole("button", { name: "Clear the local copy" })).toBeNull();
    expect(page().getByText("Nothing was removed from this browser.")).toBeTruthy();
    expect(window.localStorage.getItem(DEALS_STORAGE_KEY)).not.toBeNull();
  });

  it("does nothing if I do not confirm", async () => {
    signIn();
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify(LOCAL));
    vi.spyOn(window, "confirm").mockReturnValue(false);
    show(<VaultPage />);
    fireEvent.click(await page().findByRole("button", { name: IMPORT_TITLE }));
    await act(async () => undefined);
    expect(db.rpcCalls.filter((call) => call.fn === "import_vault_deals")).toHaveLength(0);
  });
});
