/**
 * Sharing from the app (Phase 118): who sees the Share buttons, the Share dialog
 * (link shown once, copy, list, revoke, stop sharing), with the real useVault and
 * VaultProvider. useAuth and Supabase are mocked for this file only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";

type Result = { data: unknown; error: unknown };
type Steps = Array<[string, unknown[]]>;

const db = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  memberships: [] as unknown[],
  deals: (() => []) as (orgId: string | null) => unknown[],
  links: [] as unknown[],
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
      if (table === "vault_share_links") return { data: db.links, error: null };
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
import { VAULT_SCOPE_STORAGE_KEY, useVault } from "../../features/phase18/hooks/useVault";
import VaultPage from "../../features/phase18/pages/VaultPage";
import ActionBar from "../../features/phase18/components/ActionBar";
import ShareDialog, {
  SHARE_EXPLAINER,
  SHARE_SHOWN_ONCE,
  SHARE_SNAPSHOT_NOTE,
  SHARE_TITLE_HINT,
  STOP_SHARING_CONFIRM,
} from "../../features/phase18/components/ShareDialog";
import { SHARE_ORG_ONLY, SHARE_SIGN_IN } from "../../features/phase18/hooks/shareAccess";
import { SHARE_ERROR_MESSAGES } from "../../lib/shareLinks";

const ME = { id: "user-1", email: "me@example.test" };
const TOKEN = "fedcba9876543210".repeat(4);

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, organization_id: null, created_by: ME.id, calculator_type: "Bond", title: `Deal ${id}`,
    inputs: { face: 1000 }, results: { price: 950 }, tags: [], client_id: null,
    created_at: "2026-11-28T10:00:00Z", updated_at: "2026-11-28T10:00:00Z", ...overrides,
  };
}

function link(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, deal_id: "d-1", organization_id: null, created_by: ME.id, created_at: "2026-11-28T10:00:00Z",
    expires_at: "2999-01-01T00:00:00Z", revoked_at: null, view_count: 0, last_viewed_at: null, ...overrides,
  };
}

function membership(role: string) {
  return { role, organization: { id: "org-1", name: "Acme", created_at: "2026-11-01T00:00:00Z" } };
}

function show(ui: ReactNode) {
  return render(
    <MemoryRouter>
      <VaultProvider>{ui}</VaultProvider>
    </MemoryRouter>,
  );
}

function CalculatorLike() {
  const { deals } = useVault();
  return <ActionBar dealType="Bond" inputs={{ face: 1000 }} results={{ price: 950 }} vaultDealCount={deals.length} />;
}

function card(title: string) {
  return within(page().getByRole("heading", { name: title }).closest("article") as HTMLElement);
}

const dialog = () => within(page().getByRole("dialog"));
const shareButton = () => page().getByRole("button", { name: "Share Link" }) as HTMLButtonElement;
const calls = (fn: string) => db.rpcCalls.filter((call) => call.fn === fn);

const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  db.auth = { user: ME, loading: false, aalChecking: false, mfaRequired: false };
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  db.rpc.create_share_link = () => ({
    data: [{ link_id: "l-new", share_token: TOKEN, link_expires_at: "2026-12-05T10:00:00Z" }], error: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  writeText.mockClear();
  db.memberships = [];
  db.deals = () => [];
  db.links = [];
  db.queries.length = 0;
  db.rpcCalls.length = 0;
  db.rpc = {};
});

describe("ActionBar: who may press Share Link", () => {
  it("signed out: off, with \"Sign in to share deals.\"", async () => {
    db.auth = { user: null, loading: false, aalChecking: false, mfaRequired: false };
    show(<CalculatorLike />);
    await act(async () => undefined);
    expect(shareButton().disabled).toBe(true);
    expect(page().getByText(SHARE_SIGN_IN)).toBeTruthy();
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("a member choosing their organization: off, with the reason; Personal: on", async () => {
    db.memberships = [membership("member")];
    show(<CalculatorLike />);
    const select = await page().findByRole("combobox");
    await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(2));
    expect(shareButton().disabled).toBe(false);
    fireEvent.change(select, { target: { value: "org-1" } });
    expect(shareButton().disabled).toBe(true);
    expect(page().getByText(SHARE_ORG_ONLY)).toBeTruthy();
    expect(SHARE_ORG_ONLY).toBe("Only owners and admins can share organization deals.");
  });

  it("an admin choosing their organization: on", async () => {
    db.memberships = [membership("admin")];
    show(<CalculatorLike />);
    const select = await page().findByRole("combobox");
    await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(2));
    fireEvent.change(select, { target: { value: "org-1" } });
    expect(shareButton().disabled).toBe(false);
    expect(page().queryByText(SHARE_ORG_ONLY)).toBeNull();
  });

  it("saves the deal first, then opens the dialog for that deal", async () => {
    db.rpc.create_vault_deal = () => ({ data: row("saved-1", { title: "Bond - today" }), error: null });
    show(<CalculatorLike />);
    await page().findByText("0 deals in your vault (Personal).");
    await act(async () => {
      fireEvent.click(shareButton());
    });
    expect(calls("create_vault_deal")).toHaveLength(1);
    expect(await page().findByRole("dialog")).toBeTruthy();
    expect(dialog().getByRole("heading", { name: "Share “Bond - today”" })).toBeTruthy();
    const list = db.queries.find((query) => query.table === "vault_share_links");
    expect(list?.steps).toEqual(expect.arrayContaining([["eq", ["deal_id", "saved-1"]]]));

    await act(async () => {
      fireEvent.click(dialog().getByRole("button", { name: "Create link" }));
    });
    expect(calls("create_share_link")[0].args).toEqual({ p_deal_id: "saved-1", p_days: 7, p_title: null });

    // Closing and pressing Share Link again does not save a second copy.
    fireEvent.click(dialog().getByRole("button", { name: "Close" }));
    await act(async () => {
      fireEvent.click(shareButton());
    });
    expect(calls("create_vault_deal")).toHaveLength(1);
  });
});

describe("the Share dialog", () => {
  function showDialog(onClose = () => undefined) {
    return render(<ShareDialog deal={{ id: "d-1", title: "Client X refinancing" }} onClose={onClose} />);
  }

  it("explains what is shared, and offers 1, 7 or 30 days with 7 chosen", async () => {
    showDialog();
    await act(async () => undefined);
    expect(dialog().getByText(SHARE_EXPLAINER)).toBeTruthy();
    expect(SHARE_EXPLAINER).toBe(
      "Anyone with this link can see this deal's title, calculator, inputs and results as they are now. Not your name, organization or tags.",
    );
    expect(dialog().getByText(SHARE_SNAPSHOT_NOTE)).toBeTruthy();
    expect(SHARE_SNAPSHOT_NOTE).toContain("Create a new link to share changes.");
    expect(dialog().getByText(SHARE_TITLE_HINT)).toBeTruthy();
    const expiry = dialog().getByRole("combobox", { name: "Link works for" }) as HTMLSelectElement;
    expect(within(expiry).getAllByRole("option").map((option) => option.textContent)).toEqual(["1 day", "7 days", "30 days"]);
    expect(expiry.value).toBe("7");
  });

  it("shows the new link ONCE, copies it, and it is gone after closing", async () => {
    const view = showDialog();
    await act(async () => undefined);
    fireEvent.change(dialog().getByRole("combobox", { name: "Link works for" }), { target: { value: "30" } });
    fireEvent.change(dialog().getByRole("textbox", { name: /Title for the link/ }), { target: { value: "  Home finance example  " } });
    await act(async () => {
      fireEvent.click(dialog().getByRole("button", { name: "Create link" }));
    });
    expect(calls("create_share_link")[0].args).toEqual({ p_deal_id: "d-1", p_days: 30, p_title: "Home finance example" });
    const expected = `${window.location.origin}/shared#t=${TOKEN}`;
    expect((dialog().getByRole("textbox", { name: "Your new link" }) as HTMLInputElement).value).toBe(expected);
    expect(dialog().getByText(SHARE_SHOWN_ONCE)).toBeTruthy();

    await act(async () => {
      fireEvent.click(dialog().getByRole("button", { name: "Copy" }));
    });
    expect(writeText).toHaveBeenCalledWith(expected);
    expect(dialog().getByText("Copied.")).toBeTruthy();

    view.unmount();
    showDialog();
    await act(async () => undefined);
    expect(dialog().queryByRole("textbox", { name: "Your new link" })).toBeNull();
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it("lists this deal's links with dates, status and views, and revokes one", async () => {
    db.links = [
      link("l-active", { view_count: 3 }),
      link("l-expired", { expires_at: "2020-01-01T00:00:00Z", view_count: 1 }),
      link("l-revoked", { revoked_at: "2026-11-29T00:00:00Z" }),
    ];
    showDialog();
    const rows = await within(page().getByRole("region", { name: "Links for this deal" })).findAllByTestId("share-link-row");
    expect(rows.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Created .*Expires .*Active.*About 3 views.*Revoke/),
      expect.stringMatching(/Expired.*About 1 view$/),
      expect.stringMatching(/Revoked.*About 0 views$/),
    ]);
    await act(async () => {
      fireEvent.click(within(rows[0]).getByRole("button", { name: "Revoke" }));
    });
    expect(calls("revoke_share_link")[0].args).toEqual({ p_link_id: "l-active" });
    expect(dialog().getByText("Link revoked. It no longer opens.")).toBeTruthy();
  });

  it("Stop sharing this deal asks first, then revokes every link", async () => {
    db.links = [link("l-1"), link("l-2")];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    db.rpc.revoke_deal_share_links = () => ({ data: 2, error: null });
    showDialog();
    const stop = await dialog().findByRole("button", { name: "Stop sharing this deal" });
    await act(async () => {
      fireEvent.click(stop);
    });
    expect(confirm).toHaveBeenCalledWith(STOP_SHARING_CONFIRM);
    expect(calls("revoke_deal_share_links")[0].args).toEqual({ p_deal_id: "d-1" });
    expect(dialog().getByText("Stopped sharing: 2 links revoked.")).toBeTruthy();
  });

  it("a refusal from the database shows its plain message and no link", async () => {
    db.rpc.create_share_link = () => ({ data: null, error: { hint: "share_limit", code: "P0001", message: "raw" } });
    showDialog();
    await act(async () => undefined);
    await act(async () => {
      fireEvent.click(dialog().getByRole("button", { name: "Create link" }));
    });
    expect(dialog().getByRole("alert").textContent).toBe(SHARE_ERROR_MESSAGES.share_limit);
    expect(dialog().queryByRole("textbox", { name: "Your new link" })).toBeNull();
  });
});

describe("Vault page: the Share button on each deal", () => {
  it("is there for my personal deals and opens the dialog", async () => {
    db.deals = (orgId) => (orgId ? [] : [row("d-1", { title: "Mine" })]);
    show(<VaultPage />);
    await page().findByRole("heading", { name: "Mine" });
    fireEvent.click(card("Mine").getByRole("button", { name: "Share" }));
    expect(await page().findByRole("dialog")).toBeTruthy();
    expect(dialog().getByRole("heading", { name: "Share “Mine”" })).toBeTruthy();
  });

  it("a member does not see it on organization deals, even their own", async () => {
    window.localStorage.setItem(VAULT_SCOPE_STORAGE_KEY, "org-1");
    db.memberships = [membership("member")];
    db.deals = (orgId) => (orgId === "org-1" ? [row("o-1", { organization_id: "org-1", title: "Org deal" })] : []);
    show(<VaultPage />);
    await page().findByRole("heading", { name: "Org deal" });
    await waitFor(() => expect(card("Org deal").queryByRole("button", { name: "Delete" })).toBeTruthy());
    expect(card("Org deal").queryByRole("button", { name: "Share" })).toBeNull();
  });

  it("an owner sees it on organization deals", async () => {
    window.localStorage.setItem(VAULT_SCOPE_STORAGE_KEY, "org-1");
    db.memberships = [membership("owner")];
    db.deals = (orgId) => (orgId === "org-1" ? [row("o-1", { organization_id: "org-1", created_by: "user-2", title: "Org deal" })] : []);
    show(<VaultPage />);
    await page().findByRole("heading", { name: "Org deal" });
    await waitFor(() => expect(card("Org deal").queryByRole("button", { name: "Share" })).toBeTruthy());
  });

  it("signed out (browser-only Vault): no Share button", async () => {
    db.auth = { user: null, loading: false, aalChecking: false, mfaRequired: false };
    window.localStorage.setItem("noorfinance_deals", JSON.stringify([{
      id: "local-1", calculator_type: "Bond", title: "Local deal", inputs: {}, results: {}, created_at: "2026-01-01T00:00:00Z",
    }]));
    show(<VaultPage />);
    expect(page().getByRole("heading", { name: "Local deal" })).toBeTruthy();
    expect(card("Local deal").queryByRole("button", { name: "Share" })).toBeNull();
  });
});
