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
import { INVITE_LINK_ONCE, NEW_LINK_NOTE, SEATS_FULL_MESSAGE } from "../../components/InviteCard";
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

describe("Team seats, member count and New link (Phase 116)", () => {
  const OPEN = [
    { id: "inv-m", email: "mem@example.test", role: "member", created_at: "t", expires_at: "2026-12-05T12:00:00Z" },
    { id: "inv-a", email: "adm@example.test", role: "admin", created_at: "t", expires_at: "2026-12-05T12:00:00Z" },
  ];
  const seatsRow = (limit: number | null, members: number, open: number) => ({
    data: [{ seat_limit: limit, member_count: members, open_invite_count: open }],
    error: null,
  });
  const seatCalls = () => rpcNames().filter((name) => name === "get_org_seats").length;
  const emailInput = () => page().getByLabelText("Their email") as HTMLInputElement;
  const createButton = () => page().getByRole("button", { name: "Create Invite Link" }) as HTMLButtonElement;

  beforeEach(() => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
    db.rpc.create_invitation = () => ({
      data: [{ invitation_id: "inv-new", invite_token: TOKEN, invite_expires_at: "2026-12-05T12:00:00Z" }],
      error: null,
    });
  });

  it("shows how many members there are and when each joined, keeping the Members heading", async () => {
    db.rpc.list_org_members = () => ({
      data: [
        { ...MEMBERS[0], joined_at: "2026-11-03T10:00:00Z" },
        { ...MEMBERS[1], joined_at: "2026-11-20T10:00:00Z" },
        { ...MEMBERS[2], joined_at: "not a date" },
      ],
      error: null,
    });
    show("/organizations/org-1");
    expect((await page().findByTestId("member-count")).textContent).toBe("3 members");
    expect(page().getByRole("heading", { name: "Members" })).toBeTruthy();
    expect(page().getByText(/joined 3 Nov 2026/)).toBeTruthy();
    expect(page().getByText(/joined 20 Nov 2026/)).toBeTruthy();
    expect(page().getAllByText(/joined/)).toHaveLength(2);
  });

  it("says 1 member for one person", async () => {
    db.rpc.list_org_members = () => ({ data: [MEMBERS[0]], error: null });
    show("/organizations/org-1");
    expect((await page().findByTestId("member-count")).textContent).toBe("1 member");
  });

  it("shows the seat line when there is a limit", async () => {
    db.rpc.get_org_seats = () => seatsRow(5, 3, 1);
    show("/organizations/org-1");
    const line = await page().findByTestId("seats-line");
    expect(line.textContent).toContain("4 of 5 seats used");
    expect(line.textContent).toContain("3 members, 1 open invitation");
    expect(db.rpcCalls).toContainEqual({ fn: "get_org_seats", args: { p_org: "org-1" } });
    expect(emailInput().disabled).toBe(false);
    expect(createButton().disabled).toBe(false);
    expect(page().queryByTestId("seats-full")).toBeNull();
  });

  it("hides the seat line when there is no limit", async () => {
    db.rpc.get_org_seats = () => seatsRow(null, 3, 1);
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Invite a colleague" });
    await waitFor(() => expect(seatCalls()).toBe(1));
    expect(page().queryByTestId("seats-line")).toBeNull();
    expect(createButton().disabled).toBe(false);
  });

  it("hides the seat line and keeps inviting when seats cannot be read (migration not run yet)", async () => {
    db.rpc.get_org_seats = () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    show("/organizations/org-1");
    await page().findByRole("heading", { name: "Invite a colleague" });
    await waitFor(() => expect(seatCalls()).toBe(1));
    expect(page().queryByTestId("seats-line")).toBeNull();
    expect(page().queryByRole("alert")).toBeNull();
    type("Their email", "new@example.test");
    await click("Create Invite Link");
    expect(db.rpcCalls).toContainEqual({
      fn: "create_invitation",
      args: { p_org: "org-1", p_email: "new@example.test", p_role: "member" },
    });
    expect(page().getByLabelText("Invite link")).toBeTruthy();
  });

  it("disables the invite form with a clear message when every seat is used", async () => {
    db.rpc.get_org_seats = () => seatsRow(4, 3, 1);
    show("/organizations/org-1");
    expect((await page().findByTestId("seats-line")).textContent).toContain("4 of 4 seats used");
    expect(page().getByTestId("seats-full").textContent).toBe(SEATS_FULL_MESSAGE);
    expect(emailInput().disabled).toBe(true);
    expect((page().getByLabelText("Role") as HTMLSelectElement).disabled).toBe(true);
    expect(createButton().disabled).toBe(true);
    await act(async () => {
      fireEvent.submit(emailInput().closest("form") as HTMLFormElement);
    });
    expect(rpcNames()).not.toContain("create_invitation");
  });

  it("shows the plain seat_limit message when the database refuses an invitation", async () => {
    db.rpc.get_org_seats = () => seatsRow(5, 3, 1);
    db.rpc.create_invitation = () => ({ data: null, error: { code: "P0001", hint: "seat_limit", message: "Something went wrong." } });
    show("/organizations/org-1");
    await page().findByTestId("seats-line");
    type("Their email", "new@example.test");
    await click("Create Invite Link");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.seat_limit);
    expect(document.body.textContent).not.toContain("Something went wrong.");
  });

  it("reads the seat line again after create and cancel", async () => {
    let open = 1;
    db.rpc.get_org_seats = () => seatsRow(5, 3, open);
    db.rpc.create_invitation = () => {
      open += 1;
      return { data: [{ invitation_id: "inv-new", invite_token: TOKEN, invite_expires_at: "2026-12-05T12:00:00Z" }], error: null };
    };
    db.rpc.revoke_invitation = () => {
      open -= 1;
      return { data: null, error: null };
    };
    db.tables.invitations = { data: [OPEN[0]], error: null };
    show("/organizations/org-1");
    expect((await page().findByTestId("seats-line")).textContent).toContain("4 of 5 seats used");

    type("Their email", "new@example.test");
    await click("Create Invite Link");
    await waitFor(() => expect(page().getByTestId("seats-line").textContent).toContain("5 of 5 seats used"));
    expect(page().getByTestId("seats-full")).toBeTruthy();

    await click("Cancel invitation for mem@example.test");
    await waitFor(() => expect(page().getByTestId("seats-line").textContent).toContain("4 of 5 seats used"));
    expect(page().queryByTestId("seats-full")).toBeNull();
  });

  it("reads the seat line again after a member is removed", async () => {
    // As an admin, whose only Remove button is for Cy (a Member).
    db.tables.memberships = { data: [ORG_ROW("admin")], error: null };
    let members = 3;
    db.rpc.get_org_seats = () => seatsRow(3, members, 0);
    db.rpc.remove_member = () => {
      members -= 1;
      return { data: null, error: null };
    };
    show("/organizations/org-1");
    await page().findByTestId("seats-full");
    await page().findByText("Cy");
    const before = seatCalls();
    await click("Remove");
    await click("Yes, remove Cy");
    await waitFor(() => expect(seatCalls()).toBeGreaterThan(before));
    await waitFor(() => expect(page().getByTestId("seats-line").textContent).toContain("2 of 3 seats used"));
    expect(page().queryByTestId("seats-full")).toBeNull();
  });

  it("gives an owner New link on every open invitation", async () => {
    db.tables.invitations = { data: OPEN, error: null };
    show("/organizations/org-1");
    expect(await page().findByRole("button", { name: "New link for mem@example.test" })).toBeTruthy();
    expect(page().getByRole("button", { name: "New link for adm@example.test" })).toBeTruthy();
  });

  it("gives an admin New link on Member invitations only", async () => {
    db.tables.memberships = { data: [ORG_ROW("admin")], error: null };
    db.tables.invitations = { data: OPEN, error: null };
    show("/organizations/org-1");
    expect(await page().findByRole("button", { name: "New link for mem@example.test" })).toBeTruthy();
    expect(page().queryByRole("button", { name: "New link for adm@example.test" })).toBeNull();
    // Cancelling stays available on both, as before (decision D5).
    expect(page().getByRole("button", { name: "Cancel invitation for adm@example.test" })).toBeTruthy();
  });

  it("makes a new link for the same email and role, shows it once, and reads seats again", async () => {
    db.tables.invitations = { data: OPEN, error: null };
    db.rpc.get_org_seats = () => seatsRow(10, 3, 2);
    show("/organizations/org-1");
    await page().findByRole("button", { name: "New link for adm@example.test" });
    await page().findByTestId("seats-line");
    const before = seatCalls();

    await click("New link for adm@example.test");
    expect(db.rpcCalls).toContainEqual({
      fn: "create_invitation",
      args: { p_org: "org-1", p_email: "adm@example.test", p_role: "admin" },
    });
    const input = page().getByLabelText("Invite link") as HTMLInputElement;
    expect(new URL(input.value).hash).toBe(`#t=${TOKEN}`);
    expect(page().getByText(/New invite link for/)).toBeTruthy();
    expect(page().getByText(NEW_LINK_NOTE)).toBeTruthy();
    expect(page().getByText(INVITE_LINK_ONCE)).toBeTruthy();
    expect(seatCalls()).toBeGreaterThan(before);

    await click("Done");
    expect(page().queryByLabelText("Invite link")).toBeNull();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(JSON.stringify(consoleCalls)).not.toContain(TOKEN);
  });

  it("explains seat_limit when a new link is refused", async () => {
    db.tables.invitations = { data: [OPEN[0]], error: null };
    db.rpc.create_invitation = () => ({ data: null, error: { code: "P0001", hint: "seat_limit", message: "Something went wrong." } });
    show("/organizations/org-1");
    await clickWhenReady("New link for mem@example.test");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.seat_limit);
    expect(page().queryByLabelText("Invite link")).toBeNull();
  });

  it("explains seat_limit to an invitee whose join is refused", async () => {
    db.rpc.preview_invitation = () => ({ data: [{ org_id: "org-1", org_name: "Acme", invite_role: "member", invite_status: "valid" }], error: null });
    db.rpc.accept_invitation = () => ({ data: null, error: { code: "P0001", hint: "seat_limit", message: "Something went wrong." } });
    show(`/invite#t=${TOKEN}`);
    await page().findByText("Acme");
    await click("Join Organization");
    expect(page().getByRole("alert").textContent).toBe(ORG_ERROR_MESSAGES.seat_limit);
    expect(document.body.textContent).not.toContain("Something went wrong.");
    expect(where()).toBe("/invite");
  });
});

async function clickWhenReady(name: string) {
  await page().findByRole("button", { name });
  await click(name);
}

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

describe("Clean-up after Block B", () => {
  beforeEach(() => {
    db.tables.memberships = { data: [ORG_ROW("owner")], error: null };
    db.rpc.list_org_members = () => ({ data: MEMBERS, error: null });
  });

  it("shows the Members card once for an owner, with no duplicate React keys", async () => {
    show("/organizations/org-1");
    await page().findByLabelText("Role for Bo");
    await page().findByRole("heading", { name: "Transfer ownership" });
    expect(page().getAllByRole("heading", { name: "Members" })).toHaveLength(1);
    expect(page().getAllByRole("button", { name: "Leave organization" })).toHaveLength(1);
    expect(consoleCalls.some((call) => call.map(String).join(" ").includes("same key"))).toBe(false);
  });

  it("shows no 'Name saved.' on first load, and shows it only after a successful save", async () => {
    db.rpc.rename_organization = () => ({ data: null, error: null });
    show("/organizations/org-1");
    await page().findByLabelText("Role for Bo");
    expect(page().queryByText("Name saved.")).toBeNull();

    type("Organization name", "Acme Group");
    await click("Save Name");
    expect(await page().findByText("Name saved.")).toBeTruthy();

    // Editing the name again clears the old message.
    type("Organization name", "Acme Group 2");
    expect(page().queryByText("Name saved.")).toBeNull();
  });

  it("does not show 'Name saved.' when the save fails", async () => {
    db.rpc.rename_organization = () => ({ data: null, error: { code: "P0001", hint: "not_allowed", message: "x" } });
    show("/organizations/org-1");
    await page().findByLabelText("Role for Bo");
    type("Organization name", "Acme Group");
    await click("Save Name");
    expect(await page().findByRole("alert")).toBeTruthy();
    expect(page().queryByText("Name saved.")).toBeNull();
  });

  it("does not list an invitation for someone who is already a member", async () => {
    db.tables.invitations = {
      data: [
        // Bo is already a member (joined another way): this one is not open any more.
        { id: "inv-bo", email: "BO@example.test", role: "admin", created_at: "t", expires_at: "2026-12-05T12:00:00Z" },
        { id: "inv-new", email: "new@example.test", role: "member", created_at: "t", expires_at: "2026-12-05T12:00:00Z" },
      ],
      error: null,
    };
    show("/organizations/org-1");
    await page().findByRole("button", { name: "Cancel invitation for new@example.test" });
    expect(page().queryByRole("button", { name: /Cancel invitation for BO@example\.test/i })).toBeNull();
    expect(page().queryByText(/BO@example\.test · Admin/)).toBeNull();
  });
});
