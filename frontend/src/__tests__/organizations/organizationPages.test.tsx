/**
 * Organization pages and cards with supabase.rpc and table reads mocked, and
 * useAuth mocked. These mocks replace the global ones from setup.ts for this file.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { page } from "../helpers/page";

type Result = { data: unknown; error: unknown };

const db = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  rpc: {} as Record<string, (args: Record<string, unknown>) => Result>,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  tables: {} as Record<string, Result>,
}));

vi.mock("../../context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => db.auth,
}));

vi.mock("../../lib/supabaseClient", () => {
  function query(table: string) {
    const result = () => db.tables[table] ?? { data: [], error: null };
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "is", "gt", "order", "in"]) builder[step] = () => builder;
    builder.maybeSingle = async () => {
      const { data, error } = result();
      return { data: Array.isArray(data) ? data[0] ?? null : data, error };
    };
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

import Organizations from "../../pages/Organizations";
import OrganizationDetail from "../../pages/OrganizationDetail";
import AcceptInvite, { INVITE_SIGN_IN_INTRO } from "../../pages/AcceptInvite";
import AuthConfirmed, { CONTINUE_TO_INVITE } from "../../pages/AuthConfirmed";
import OrganizationsCard from "../../components/OrganizationsCard";
import { INVITE_LINK_ONCE } from "../../components/InviteCard";
import { TRANSFER_WARNING } from "../../components/TransferOwnershipCard";
import {
  INVITE_STATUS_MESSAGES,
  ORG_ERROR_MESSAGES,
  PENDING_INVITE_KEY,
  ROLE_DESCRIPTIONS,
  readPendingInvite,
  savePendingInvite,
} from "../../lib/organizations";

const ME = { id: "user-1", email: "me@example.test" };
const TOKEN = "cd".repeat(32);
const ORG_ROW = (role: string) => ({ role, organization: { id: "org-1", name: "Acme", created_at: "2026-11-01T00:00:00Z" } });
const MEMBERS = [
  { member_id: "user-1", member_email: "me@example.test", member_name: "Me", member_role: "owner", joined_at: "t" },
  { member_id: "user-2", member_email: "bo@example.test", member_name: "Bo", member_role: "admin", joined_at: "t" },
  { member_id: "user-3", member_email: "cy@example.test", member_name: "Cy", member_role: "member", joined_at: "t" },
];

function signIn(overrides: Record<string, unknown> = {}) {
  db.auth = { user: ME, loading: false, aalChecking: false, mfaRequired: false, configurationError: null, ...overrides };
}

function Where() {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

function show(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/organizations" element={<Organizations />} />
        <Route path="/organizations/:orgId" element={<OrganizationDetail />} />
        <Route path="/invite" element={<AcceptInvite />} />
        <Route path="/auth/confirmed" element={<AuthConfirmed />} />
        <Route path="/card" element={<OrganizationsCard />} />
        <Route path="*" element={<p>elsewhere</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

const where = () => page().getByTestId("where").textContent;
const rpcNames = () => db.rpcCalls.map((call) => call.fn);

async function click(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(page().getByRole("button", { name }));
  });
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(page().getByLabelText(label), { target: { value } });
}

const consoleCalls: unknown[][] = [];

beforeEach(() => {
  signIn();
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleCalls.push(args);
    });
  }
});

afterEach(() => {
  db.rpc = {};
  db.rpcCalls = [];
  db.tables = {};
  consoleCalls.length = 0;
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("Organizations page", () => {
  it("lists my organizations with my role", async () => {
    db.tables.memberships = {
      data: [ORG_ROW("owner"), { role: "member", organization: { id: "org-2", name: "Beta", created_at: null } }],
      error: null,
    };
    show("/organizations");
    expect(await page().findByRole("link", { name: "Acme" })).toBeTruthy();
    expect(page().getByRole("link", { name: "Beta" }).getAttribute("href")).toBe("/organizations/org-2");
    expect(page().getByText("Owner")).toBeTruthy();
    expect(page().getByText("Member")).toBeTruthy();
  });

  it("creates an organization with a trimmed name and opens it", async () => {
    db.rpc.create_organization = () => ({ data: "org-new", error: null });
    show("/organizations");
    await page().findByText("You are not in any organization yet.");
    type("Organization name", "  Acme Ltd  ");
    await click("Create Organization");
    expect(db.rpcCalls).toEqual([{ fn: "create_organization", args: { p_name: "Acme Ltd" } }]);
    await waitFor(() => expect(where()).toBe("/organizations/org-new"));
  });

  it("shows the friendly message when the cap is reached", async () => {
    db.rpc.create_organization = () => ({ data: null, error: { code: "P0001", hint: "org_limit", message: "server text" } });
    show("/organizations");
    type("Organization name", "Eleventh");
    await click("Create Organization");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.org_limit);
    expect(document.body.textContent).not.toContain("server text");
  });
});

describe("Organization detail page", () => {
  it("gives the owner rename, members, invites and delete", async () => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    show("/organizations/org-1");
    expect(await page().findByRole("heading", { name: "Acme" })).toBeTruthy();
    expect(page().getByRole("heading", { name: "Name" })).toBeTruthy();
    expect(page().getByRole("heading", { name: "Invite a colleague" })).toBeTruthy();
    expect(page().getByRole("heading", { name: "Delete organization" })).toBeTruthy();
    await page().findByLabelText("Role for Bo");

    type("Organization name", "  Acme Group ");
    await click("Save Name");
    expect(db.rpcCalls).toContainEqual({ fn: "rename_organization", args: { p_org: "org-1", p_name: "Acme Group" } });
  });

  it("gives a member only the member list and Leave", async () => {
    db.tables.memberships = { data: [ORG_ROW("member")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    show("/organizations/org-1");
    await page().findAllByText("Bo");
    expect(page().queryByRole("heading", { name: "Name" })).toBeNull();
    expect(page().queryByRole("heading", { name: "Invite a colleague" })).toBeNull();
    expect(page().queryByRole("heading", { name: "Delete organization" })).toBeNull();
    expect(page().queryByRole("button", { name: "Remove" })).toBeNull();
    expect(page().queryByRole("combobox")).toBeNull();
    expect(page().getByRole("button", { name: "Leave organization" })).toBeTruthy();
    expect(page().queryByRole("heading", { name: "Transfer ownership" })).toBeNull();
    expect(page().getByText(ROLE_DESCRIPTIONS.member)).toBeTruthy();
  });

  it("describes my role in one line", async () => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Acme" });
    expect(page().getByText(ROLE_DESCRIPTIONS.owner)).toBeTruthy();
  });

  it("says not found to someone who is not a member", async () => {
    db.tables.memberships = { data: [], error: null };
    show("/organizations/org-9");
    expect((await page().findByRole("alert")).textContent).toBe(ORG_ERROR_MESSAGES.not_found);
  });

  it("deletes only after a second click, then goes back to the list", async () => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Acme" });
    await click("Delete Organization");
    expect(rpcNames()).not.toContain("delete_organization");
    await click("Yes, delete Acme");
    expect(db.rpcCalls).toContainEqual({ fn: "delete_organization", args: { p_org: "org-1" } });
    await waitFor(() => expect(where()).toBe("/organizations"));
  });
});

describe("Members card", () => {
  it("lets an admin remove Members only, with no role choices for anyone", async () => {
    db.tables.memberships = { data: [ORG_ROW("admin")], error: null };
    db.rpc.list_org_members = () => ({
      data: [
        { ...MEMBERS[0], member_id: "user-9", member_name: "Olu", member_email: "olu@example.test" },
        { ...MEMBERS[1], member_id: "user-1", member_name: "Me", member_email: "me@example.test" },
        { ...MEMBERS[1], member_id: "user-4", member_name: "Ana", member_email: "ana@example.test" },
        MEMBERS[2],
      ],
      error: null,
    });
    show("/organizations/org-1");
    await page().findByText("Olu");
    for (const name of ["Olu", "Me", "Ana", "Cy"]) {
      expect(page().queryByLabelText(`Role for ${name}`)).toBeNull();
    }
    expect(page().getAllByRole("button", { name: "Remove" })).toHaveLength(1);
    expect(page().queryByRole("heading", { name: "Transfer ownership" })).toBeNull();
    expect(page().queryByRole("heading", { name: "Delete organization" })).toBeNull();

    await click("Remove");
    await click("Yes, remove Cy");
    expect(db.rpcCalls).toContainEqual({ fn: "remove_member", args: { p_org: "org-1", p_user: "user-3" } });
  });

  it("asks before making someone an Owner", async () => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    show("/organizations/org-1");
    await page().findByLabelText("Role for Cy");
    const makeOwner = async () => {
      await act(async () => {
        fireEvent.change(page().getByLabelText("Role for Cy"), { target: { value: "owner" } });
      });
    };

    await makeOwner();
    expect(rpcNames()).not.toContain("change_member_role");
    expect(page().getByRole("group", { name: "Make Cy an Owner" }).textContent).toContain("Are you sure?");
    await click("Cancel");
    expect(page().queryByRole("group", { name: "Make Cy an Owner" })).toBeNull();
    expect(rpcNames()).not.toContain("change_member_role");

    await makeOwner();
    await click("Yes, make Cy an Owner");
    expect(db.rpcCalls).toContainEqual({ fn: "change_member_role", args: { p_org: "org-1", p_user: "user-3", p_role: "owner" } });
  });

  it("explains when the new owner already owns too many organizations", async () => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    db.rpc.change_member_role = () => ({ data: null, error: { code: "P0001", hint: "org_limit", message: "server text" } });
    show("/organizations/org-1");
    await page().findByLabelText("Role for Cy");
    await act(async () => {
      fireEvent.change(page().getByLabelText("Role for Cy"), { target: { value: "owner" } });
    });
    await click("Yes, make Cy an Owner");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.target_org_limit);
    expect(document.body.textContent).not.toContain("server text");
  });

  it("changes a role through the RPC", async () => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    show("/organizations/org-1");
    await page().findByLabelText("Role for Cy");
    await act(async () => {
      fireEvent.change(page().getByLabelText("Role for Cy"), { target: { value: "admin" } });
    });
    expect(db.rpcCalls).toContainEqual({ fn: "change_member_role", args: { p_org: "org-1", p_user: "user-3", p_role: "admin" } });
  });

  it("explains why the last owner cannot leave", async () => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    db.rpc.leave_organization = () => ({ data: null, error: { code: "P0001", hint: "last_owner", message: "x" } });
    show("/organizations/org-1");
    await page().findByLabelText("Role for Cy");
    await click("Leave organization");
    await click("Yes, leave");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.last_owner);
    expect(where()).toBe("/organizations/org-1");
  });
});

describe("Transfer ownership", () => {
  const WITH_CO_OWNER = [
    ...MEMBERS,
    { member_id: "user-9", member_email: "olu@example.test", member_name: "Olu", member_role: "owner", joined_at: "t" },
  ];

  beforeEach(() => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: WITH_CO_OWNER, error: null });
  });

  async function choose(userId: string) {
    await page().findByRole("heading", { name: "Transfer ownership" });
    const select = (await page().findByLabelText("New owner")) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(select, { target: { value: userId } });
    });
  }

  it("offers only members who are not owners, and never me", async () => {
    show("/organizations/org-1");
    await choose("");
    const select = page().getByLabelText("New owner") as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual(["", "user-2", "user-3"]);
    expect((page().getByRole("button", { name: "Transfer Ownership" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("transfers only after a confirm step, then shows me as an Admin", async () => {
    db.rpc.transfer_ownership = () => {
      db.tables.memberships = { data: [ORG_ROW("admin")], error: null };
      return { data: null, error: null };
    };
    show("/organizations/org-1");
    await choose("user-3");
    await click("Transfer Ownership");
    expect(rpcNames()).not.toContain("transfer_ownership");
    const confirm = page().getByRole("group", { name: "Confirm transfer" });
    expect(confirm.textContent).toContain("Make Cy the owner of Acme?");
    expect(confirm.textContent).toContain(TRANSFER_WARNING);

    await click("Yes, transfer to Cy");
    expect(db.rpcCalls).toContainEqual({ fn: "transfer_ownership", args: { p_org: "org-1", p_user: "user-3" } });
    expect(await page().findByText("Ownership transferred. You are now an Admin.")).toBeTruthy();
    await waitFor(() => expect(page().queryByRole("heading", { name: "Transfer ownership" })).toBeNull());
    expect(page().getByText(ROLE_DESCRIPTIONS.admin)).toBeTruthy();
    expect(page().queryByRole("heading", { name: "Delete organization" })).toBeNull();
  });

  it("does nothing when I cancel", async () => {
    show("/organizations/org-1");
    await choose("user-2");
    await click("Transfer Ownership");
    await click("Cancel");
    expect(page().queryByRole("group", { name: "Confirm transfer" })).toBeNull();
    expect(rpcNames()).not.toContain("transfer_ownership");
  });

  it("explains when the new owner already owns too many organizations", async () => {
    db.rpc.transfer_ownership = () => ({ data: null, error: { code: "P0001", hint: "org_limit", message: "server text" } });
    show("/organizations/org-1");
    await choose("user-3");
    await click("Transfer Ownership");
    await click("Yes, transfer to Cy");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.target_org_limit);
    expect(page().getByRole("heading", { name: "Transfer ownership" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("server text");
  });

  it("says there is no one to transfer to when I am alone", async () => {
    db.rpc.list_org_members = () => ({ data: [MEMBERS[0]], error: null });
    show("/organizations/org-1");
    expect(await page().findByText("There is no one to transfer to yet. Invite someone first.")).toBeTruthy();
    expect(page().queryByLabelText("New owner")).toBeNull();
  });
});

describe("Invite card", () => {
  beforeEach(() => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    db.rpc.create_invitation = () => ({
      data: [{ invitation_id: "inv-1", invite_token: TOKEN, invite_expires_at: "2026-12-05T12:00:00Z" }],
      error: null,
    });
  });

  it("shows the link once, with the token only in the #fragment, and copies it", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Invite a colleague" });

    type("Their email", "  New.Person@Example.TEST ");
    await click("Create Invite Link");
    expect(db.rpcCalls).toContainEqual({
      fn: "create_invitation",
      args: { p_org: "org-1", p_email: "new.person@example.test", p_role: "member" },
    });

    const input = page().getByLabelText("Invite link") as HTMLInputElement;
    const url = new URL(input.value);
    expect(url.pathname).toBe("/invite");
    expect(url.search).toBe("");
    expect(url.hash).toBe(`#t=${TOKEN}`);
    expect(page().getByText(INVITE_LINK_ONCE)).toBeTruthy();

    await click("Copy link");
    expect(writeText).toHaveBeenCalledWith(input.value);
    expect(page().getByText("Link copied.")).toBeTruthy();

    await click("Done");
    expect(page().queryByLabelText("Invite link")).toBeNull();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(JSON.stringify(consoleCalls)).not.toContain(TOKEN);
    expect(window.localStorage.getItem(PENDING_INVITE_KEY)).toBeNull();
  });

  it("offers an admin the Member role only", async () => {
    db.tables.memberships = { data: [ORG_ROW("admin")], error: null };
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Invite a colleague" });
    const role = page().getByLabelText("Role") as HTMLSelectElement;
    expect([...role.options].map((option) => option.value)).toEqual(["member"]);
  });

  it("describes the chosen role under the picker", async () => {
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Invite a colleague" });
    expect(page().getByTestId("invite-role-description").textContent).toBe(ROLE_DESCRIPTIONS.member);
    fireEvent.change(page().getByLabelText("Role"), { target: { value: "admin" } });
    expect(page().getByTestId("invite-role-description").textContent).toBe(ROLE_DESCRIPTIONS.admin);
  });

  it("checks the email before calling the database", async () => {
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Invite a colleague" });
    type("Their email", "not-an-email");
    await act(async () => {
      fireEvent.submit(page().getByLabelText("Their email").closest("form") as HTMLFormElement);
    });
    expect(rpcNames()).not.toContain("create_invitation");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.invalid_email);
  });

  it("lists open invitations and cancels one", async () => {
    db.tables.invitations = {
      data: [{ id: "inv-7", email: "wait@example.test", role: "member", created_at: "t", expires_at: "2026-12-05T12:00:00Z" }],
      error: null,
    };
    show("/organizations/org-1");
    await page().findByRole("button", { name: "Cancel invitation for wait@example.test" });
    expect(page().getByText(/wait@example\.test · Member · expires/)).toBeTruthy();
    await click("Cancel invitation for wait@example.test");
    expect(db.rpcCalls).toContainEqual({ fn: "revoke_invitation", args: { p_invitation: "inv-7" } });
  });
});

describe("Accept invite page", () => {
  it("saves the token, removes it from the address bar, and asks a signed-out visitor to sign in", async () => {
    db.auth = { user: null, loading: false, aalChecking: false, mfaRequired: false };
    show(`/invite#t=${TOKEN}`);
    expect(page().getByText(INVITE_SIGN_IN_INTRO)).toBeTruthy();
    await waitFor(() => expect(where()).toBe("/invite"));
    expect(readPendingInvite()).toBe(TOKEN);
    expect(page().getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Finvite");
    expect(page().getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe("/signup?next=%2Finvite");
    expect(db.rpcCalls).toEqual([]);
  });

  it("lets a signed-in person join, then clears the saved token", async () => {
    db.rpc.preview_invitation = () => ({
      data: [{ org_id: "org-1", org_name: "Acme", invite_role: "admin", invite_status: "valid" }],
      error: null,
    });
    db.rpc.accept_invitation = () => ({ data: "org-1", error: null });
    show(`/invite#t=${TOKEN}`);
    expect(await page().findByText("Acme")).toBeTruthy();
    expect(page().getByText("Admin")).toBeTruthy();
    await click("Join Organization");
    expect(db.rpcCalls).toEqual([
      { fn: "preview_invitation", args: { p_token: TOKEN } },
      { fn: "accept_invitation", args: { p_token: TOKEN } },
    ]);
    await waitFor(() => expect(where()).toBe("/organizations/org-1"));
    expect(readPendingInvite()).toBeNull();
    expect(JSON.stringify(consoleCalls)).not.toContain(TOKEN);
  });

  it("uses the saved token after the person comes back from signing in", async () => {
    savePendingInvite(TOKEN);
    db.rpc.preview_invitation = () => ({
      data: [{ org_id: "org-1", org_name: "Acme", invite_role: "member", invite_status: "valid" }],
      error: null,
    });
    show("/invite");
    expect(await page().findByText("Acme")).toBeTruthy();
    expect(db.rpcCalls[0]).toEqual({ fn: "preview_invitation", args: { p_token: TOKEN } });
  });

  it("explains a wrong email and keeps the token for the right account", async () => {
    db.rpc.preview_invitation = () => ({ data: [{ invite_status: "wrong_email" }], error: null });
    show(`/invite#t=${TOKEN}`);
    expect((await page().findByRole("alert")).textContent).toBe(INVITE_STATUS_MESSAGES.wrong_email);
    expect(page().queryByRole("button", { name: "Join Organization" })).toBeNull();
    expect(readPendingInvite()).toBe(TOKEN);
  });

  it("explains a used link and forgets it", async () => {
    db.rpc.preview_invitation = () => ({ data: [{ org_id: "org-1", org_name: "Acme", invite_role: "member", invite_status: "used" }], error: null });
    show(`/invite#t=${TOKEN}`);
    expect((await page().findByRole("alert")).textContent).toBe(INVITE_STATUS_MESSAGES.used);
    expect(readPendingInvite()).toBeNull();
  });

  it("shows the friendly message when joining fails", async () => {
    db.rpc.preview_invitation = () => ({ data: [{ org_id: "org-1", org_name: "Acme", invite_role: "member", invite_status: "valid" }], error: null });
    db.rpc.accept_invitation = () => ({ data: null, error: { code: "P0001", hint: "invite_expired", message: "x" } });
    show(`/invite#t=${TOKEN}`);
    await page().findByText("Acme");
    await click("Join Organization");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.invite_expired);
    expect(where()).toBe("/invite");
  });

  it("says the link is not valid when there is no token", async () => {
    show("/invite#t=nope");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.invite_invalid);
    expect(db.rpcCalls).toEqual([]);
    expect(readPendingInvite()).toBeNull();
  });

  it("asks for an authenticator code before joining when MFA is needed", async () => {
    signIn({ mfaRequired: true });
    db.rpc.preview_invitation = () => ({ data: [{ org_id: "org-1", org_name: "Acme", invite_role: "member", invite_status: "valid" }], error: null });
    show(`/invite#t=${TOKEN}`);
    await page().findByText("Acme");
    expect(page().queryByRole("button", { name: "Join Organization" })).toBeNull();
    expect(page().getByRole("link", { name: "Verify it’s you" }).getAttribute("href")).toContain(encodeURIComponent("/invite"));
  });
});

describe("Continue to invitation after confirming email", () => {
  it("links a signed-in person straight to the invitation", () => {
    savePendingInvite(TOKEN);
    show("/auth/confirmed");
    expect(page().getByRole("link", { name: CONTINUE_TO_INVITE }).getAttribute("href")).toBe("/invite");
  });

  it("sends a signed-out person through sign-in first", () => {
    db.auth = { user: null, loading: false };
    savePendingInvite(TOKEN);
    show("/auth/confirmed");
    expect(page().getByRole("link", { name: CONTINUE_TO_INVITE }).getAttribute("href")).toBe("/login?next=%2Finvite");
  });

  it("shows nothing extra without a saved invitation", () => {
    show("/auth/confirmed");
    expect(page().queryByRole("link", { name: CONTINUE_TO_INVITE })).toBeNull();
  });
});

describe("Dashboard organizations card", () => {
  it("shows my organizations and a link to manage them", async () => {
    db.tables.memberships = { data: [ORG_ROW("admin")], error: null };
    show("/card");
    expect(await page().findByRole("link", { name: "Acme" })).toBeTruthy();
    expect(page().getByRole("link", { name: "Manage organizations" }).getAttribute("href")).toBe("/organizations");
  });

  it("invites a person with none to create one", async () => {
    show("/card");
    expect(await page().findByRole("link", { name: "Create an organization" })).toBeTruthy();
  });
});
