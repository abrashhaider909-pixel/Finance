/**
 * lib/organizations: invite token, link and pending-invite helpers, friendly
 * error messages, the UI permission helpers, and the exact RPC calls.
 * supabaseClient is mocked for this file only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcResult: { data: null, error: null } as { data: unknown; error: unknown },
  queries: [] as Array<{ table: string; steps: Array<[string, unknown[]]> }>,
  queryResult: { data: [], error: null } as { data: unknown; error: unknown },
}));

vi.mock("../../lib/supabaseClient", () => {
  function query(table: string) {
    const record = { table, steps: [] as Array<[string, unknown[]]> };
    db.queries.push(record);
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "is", "gt", "order", "in"]) {
      builder[step] = (...args: unknown[]) => {
        record.steps.push([step, args]);
        return builder;
      };
    }
    builder.maybeSingle = async () => {
      record.steps.push(["maybeSingle", []]);
      return db.queryResult;
    };
    builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(db.queryResult).then(resolve, reject);
    return builder;
  }
  return {
    getSupabaseConfigurationError: () => null,
    supabase: {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        db.rpcCalls.push({ fn, args });
        return db.rpcResult;
      },
      from: (table: string) => query(table),
    },
  };
});

import {
  INVITE_STATUS_MESSAGES,
  ORG_ERROR_MESSAGES,
  OrgError,
  PENDING_INVITE_KEY,
  PENDING_INVITE_TTL_MS,
  ROLE_DESCRIPTIONS,
  acceptInvitation,
  buildInviteLink,
  changeMemberRole,
  cleanInviteEmail,
  cleanOrgName,
  clearPendingInvite,
  createInvitation,
  createOrganization,
  getOrgSeats,
  inviteRolesFor,
  listMembers,
  listMyOrganizations,
  listOpenInvitations,
  memberActionsFor,
  normaliseInviteToken,
  orgErrorMessage,
  previewInvitation,
  readInviteTokenFromHash,
  readPendingInvite,
  savePendingInvite,
  seatsFull,
  seatsUsed,
  toOrgError,
  transferOwnership,
} from "../../lib/organizations";

const TOKEN = "ab".repeat(32);
const NOW = Date.UTC(2026, 10, 28, 12, 0, 0);

afterEach(() => {
  db.rpcCalls = [];
  db.rpcResult = { data: null, error: null };
  db.queries = [];
  db.queryResult = { data: [], error: null };
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("invite tokens and links", () => {
  it("accepts only 64 hex characters and lower-cases them", () => {
    expect(normaliseInviteToken(TOKEN)).toBe(TOKEN);
    expect(normaliseInviteToken(` ${TOKEN.toUpperCase()} `)).toBe(TOKEN);
    expect(normaliseInviteToken(TOKEN.slice(1))).toBeNull();
    expect(normaliseInviteToken(`${TOKEN}0`)).toBeNull();
    expect(normaliseInviteToken("zz".repeat(32))).toBeNull();
    expect(normaliseInviteToken(null)).toBeNull();
    expect(normaliseInviteToken(42)).toBeNull();
  });

  it("puts the token in the #fragment, never in the path or query", () => {
    const link = buildInviteLink(TOKEN, "https://app.example.test");
    expect(link).toBe(`https://app.example.test/invite#t=${TOKEN}`);
    const url = new URL(link);
    expect(url.pathname).toBe("/invite");
    expect(url.search).toBe("");
    expect(url.hash).toBe(`#t=${TOKEN}`);
  });

  it("refuses to build a link from a bad token", () => {
    expect(() => buildInviteLink("not-a-token", "https://app.example.test")).toThrow(OrgError);
  });

  it("reads the token from the hash", () => {
    expect(readInviteTokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(readInviteTokenFromHash(`t=${TOKEN}`)).toBe(TOKEN);
    expect(readInviteTokenFromHash(`#other=1&t=${TOKEN.toUpperCase()}`)).toBe(TOKEN);
    expect(readInviteTokenFromHash("#t=short")).toBeNull();
    expect(readInviteTokenFromHash("#token=" + TOKEN)).toBeNull();
    expect(readInviteTokenFromHash("")).toBeNull();
    expect(readInviteTokenFromHash(undefined)).toBeNull();
  });
});

describe("pending invite store", () => {
  it("saves and reads a token until it expires", () => {
    expect(savePendingInvite(TOKEN, NOW)).toBe(true);
    expect(readPendingInvite(NOW)).toBe(TOKEN);
    expect(readPendingInvite(NOW + PENDING_INVITE_TTL_MS - 1)).toBe(TOKEN);
  });

  it("drops an expired entry", () => {
    savePendingInvite(TOKEN, NOW);
    expect(readPendingInvite(NOW + PENDING_INVITE_TTL_MS)).toBeNull();
    expect(window.localStorage.getItem(PENDING_INVITE_KEY)).toBeNull();
  });

  it("drops a damaged entry", () => {
    window.localStorage.setItem(PENDING_INVITE_KEY, "{not json");
    expect(readPendingInvite(NOW)).toBeNull();
    expect(window.localStorage.getItem(PENDING_INVITE_KEY)).toBeNull();

    window.localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({ token: "short", expiresAt: NOW + 1000 }));
    expect(readPendingInvite(NOW)).toBeNull();
  });

  it("never saves a bad token", () => {
    expect(savePendingInvite("bad", NOW)).toBe(false);
    expect(window.localStorage.getItem(PENDING_INVITE_KEY)).toBeNull();
  });

  it("clears", () => {
    savePendingInvite(TOKEN, NOW);
    clearPendingInvite();
    expect(readPendingInvite(NOW)).toBeNull();
  });

  it("copes with blocked storage", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(savePendingInvite(TOKEN, NOW)).toBe(false);
    expect(readPendingInvite(NOW)).toBeNull();
    expect(() => clearPendingInvite()).not.toThrow();
  });
});

describe("friendly errors", () => {
  const keys = [
    "not_signed_in", "email_not_confirmed", "not_allowed", "not_found", "not_member", "invalid_name",
    "invalid_email", "invalid_role", "org_limit", "invite_limit", "last_owner", "already_member",
    "invite_invalid", "invite_expired", "invite_used", "invite_revoked", "invite_wrong_email",
    "seat_limit",
  ] as const;

  it("has a message for every key the database sends", () => {
    for (const key of keys) {
      const error = toOrgError({ code: "P0001", hint: key, message: "server text" });
      expect(error.key).toBe(key);
      expect(error.message).toBe(ORG_ERROR_MESSAGES[key]);
    }
  });

  it("maps a plain permission error to not_allowed", () => {
    expect(toOrgError({ code: "42501", hint: "Grant the required privileges", message: "x" }).key).toBe("not_allowed");
  });

  it("never shows the server's own text", () => {
    expect(orgErrorMessage({ code: "XX000", message: "secret internal detail" })).toBe(ORG_ERROR_MESSAGES.unknown);
    expect(orgErrorMessage(new Error("secret internal detail"))).toBe(ORG_ERROR_MESSAGES.unknown);
    expect(orgErrorMessage({ hint: "toString" })).toBe(ORG_ERROR_MESSAGES.unknown);
  });

  it("explains seat_limit in plain words (the database sends only the key)", async () => {
    // Phase 116: raise_error has no text for seat_limit, so the server message is generic.
    const error = toOrgError({ code: "P0001", hint: "seat_limit", message: "Something went wrong." });
    expect(error.key).toBe("seat_limit");
    expect(error.message).toMatch(/used all its seats/);
    expect(error.message).toMatch(/removing a member or cancelling an open invitation/);
    db.rpcResult = { data: null, error: { code: "P0001", hint: "seat_limit", message: "Something went wrong." } };
    await expect(acceptInvitation(TOKEN)).rejects.toMatchObject({ key: "seat_limit" });
    await expect(createInvitation("org-1", "person@example.test", "member")).rejects.toMatchObject({ key: "seat_limit" });
  });

  it("has a message for every preview status except valid", () => {
    expect(Object.keys(INVITE_STATUS_MESSAGES).sort()).toEqual(
      ["already_member", "email_not_confirmed", "expired", "invalid", "revoked", "used", "wrong_email"],
    );
  });
});

describe("form checks and permissions", () => {
  it("cleans names and emails", () => {
    expect(cleanOrgName("  Acme  ")).toBe("Acme");
    expect(cleanOrgName("   ")).toBeNull();
    expect(cleanOrgName("x".repeat(101))).toBeNull();
    expect(cleanInviteEmail("  Person@Example.TEST ")).toBe("person@example.test");
    expect(cleanInviteEmail("no-at-sign")).toBeNull();
  });

  it("matches the database rules", () => {
    expect(inviteRolesFor("owner")).toEqual(["member", "admin"]);
    expect(inviteRolesFor("admin")).toEqual(["member"]);
    expect(inviteRolesFor("member")).toEqual([]);

    const me = "me";
    expect(memberActionsFor("owner", me, { userId: "x", role: "owner" })).toEqual({
      roleOptions: ["owner", "admin", "member"], canRemove: true,
    });
    expect(memberActionsFor("admin", me, { userId: "x", role: "owner" })).toEqual({ roleOptions: [], canRemove: false });
    // Phase 115: admins manage Members only, so no role choice and no removing admins.
    expect(memberActionsFor("admin", me, { userId: "x", role: "admin" })).toEqual({ roleOptions: [], canRemove: false });
    expect(memberActionsFor("admin", me, { userId: "x", role: "member" })).toEqual({ roleOptions: [], canRemove: true });
    expect(memberActionsFor("member", me, { userId: "x", role: "member" })).toEqual({ roleOptions: [], canRemove: false });
    expect(memberActionsFor("owner", me, { userId: me, role: "owner" })).toEqual({ roleOptions: [], canRemove: false });
  });
});

describe("database calls", () => {
  it("creates an organization through the RPC", async () => {
    db.rpcResult = { data: "org-1", error: null };
    await expect(createOrganization("Acme")).resolves.toBe("org-1");
    expect(db.rpcCalls).toEqual([{ fn: "create_organization", args: { p_name: "Acme" } }]);
  });

  it("turns an RPC error into the friendly message", async () => {
    db.rpcResult = { data: null, error: { code: "P0001", hint: "org_limit", message: "server" } };
    await expect(createOrganization("Acme")).rejects.toMatchObject({ key: "org_limit" });
  });

  it("creates an invitation and returns the token once", async () => {
    db.rpcResult = {
      data: [{ invitation_id: "inv-1", invite_token: TOKEN, invite_expires_at: "2026-12-05T12:00:00Z" }],
      error: null,
    };
    await expect(createInvitation("org-1", "person@example.test", "member")).resolves.toEqual({
      invitationId: "inv-1", token: TOKEN, expiresAt: "2026-12-05T12:00:00Z",
    });
    expect(db.rpcCalls).toEqual([
      { fn: "create_invitation", args: { p_org: "org-1", p_email: "person@example.test", p_role: "member" } },
    ]);
  });

  it("previews and accepts with the token", async () => {
    db.rpcResult = { data: [{ org_id: "org-1", org_name: "Acme", invite_role: "admin", invite_status: "valid" }], error: null };
    await expect(previewInvitation(TOKEN)).resolves.toEqual({ status: "valid", orgId: "org-1", orgName: "Acme", role: "admin" });
    db.rpcResult = { data: [{ invite_status: "something new" }], error: null };
    await expect(previewInvitation(TOKEN)).resolves.toMatchObject({ status: "invalid" });
    db.rpcResult = { data: "org-1", error: null };
    await expect(acceptInvitation(TOKEN)).resolves.toBe("org-1");
    expect(db.rpcCalls.map((call) => call.fn)).toEqual(["preview_invitation", "preview_invitation", "accept_invitation"]);
    expect(db.rpcCalls[2].args).toEqual({ p_token: TOKEN });
  });

  it("lists members from the RPC", async () => {
    db.rpcResult = {
      data: [
        { member_id: "u1", member_email: "a@example.test", member_name: " Amina ", member_role: "owner", joined_at: "t" },
        { member_id: "u2", member_email: "b@example.test", member_name: null, member_role: "weird", joined_at: "t" },
      ],
      error: null,
    };
    await expect(listMembers("org-1")).resolves.toEqual([
      { userId: "u1", email: "a@example.test", name: "Amina", role: "owner", joinedAt: "t" },
    ]);
  });

  it("reads my organizations from memberships, sorted by name", async () => {
    db.queryResult = {
      data: [
        { role: "member", organization: { id: "o2", name: "Zeta", created_at: null } },
        { role: "owner", organization: { id: "o1", name: "Acme", created_at: "t" } },
        { role: "owner", organization: null },
      ],
      error: null,
    };
    await expect(listMyOrganizations("user-1")).resolves.toEqual([
      { id: "o1", name: "Acme", role: "owner", createdAt: "t" },
      { id: "o2", name: "Zeta", role: "member", createdAt: null },
    ]);
    expect(db.queries[0].table).toBe("memberships");
    expect(db.queries[0].steps).toContainEqual(["eq", ["user_id", "user-1"]]);
  });

  it("transfers ownership through the RPC", async () => {
    await expect(transferOwnership("org-1", "user-3")).resolves.toBeUndefined();
    expect(db.rpcCalls).toEqual([{ fn: "transfer_ownership", args: { p_org: "org-1", p_user: "user-3" } }]);
  });

  it("explains that the other person owns too many organizations", async () => {
    db.rpcResult = { data: null, error: { code: "P0001", hint: "org_limit", message: "server" } };
    await expect(transferOwnership("org-1", "user-3")).rejects.toMatchObject({
      key: "target_org_limit", message: ORG_ERROR_MESSAGES.target_org_limit,
    });
    await expect(changeMemberRole("org-1", "user-3", "owner")).rejects.toMatchObject({ key: "target_org_limit" });
    db.rpcResult = { data: null, error: { code: "42501", hint: "not_allowed", message: "server" } };
    await expect(transferOwnership("org-1", "user-3")).rejects.toMatchObject({ key: "not_allowed" });
  });

  it("has one plain sentence for every role", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(ROLE_DESCRIPTIONS[role]).toMatch(/^[A-Z].+\.$/);
    }
  });

  it("reads seats through get_org_seats", async () => {
    db.rpcResult = { data: [{ seat_limit: 5, member_count: 3, open_invite_count: 1 }], error: null };
    await expect(getOrgSeats("org-1")).resolves.toEqual({ limit: 5, members: 3, open: 1 });
    expect(db.rpcCalls).toEqual([{ fn: "get_org_seats", args: { p_org: "org-1" } }]);

    db.rpcResult = { data: [{ seat_limit: null, member_count: 2, open_invite_count: 0 }], error: null };
    await expect(getOrgSeats("org-1")).resolves.toEqual({ limit: null, members: 2, open: 0 });
  });

  it("returns null instead of failing when seats cannot be read", async () => {
    // Function missing (frontend deployed before the migration).
    db.rpcResult = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    await expect(getOrgSeats("org-1")).resolves.toBeNull();
    // Not a member.
    db.rpcResult = { data: null, error: { code: "P0002", hint: "not_found", message: "x" } };
    await expect(getOrgSeats("org-1")).resolves.toBeNull();
    // Odd or empty answers.
    for (const data of [
      null,
      [],
      [{ seat_limit: 5 }],
      [{ seat_limit: "5", member_count: 1, open_invite_count: 0 }],
      [{ seat_limit: 0, member_count: 1, open_invite_count: 0 }],
      [{ seat_limit: 5, member_count: -1, open_invite_count: 0 }],
      [{ seat_limit: 5, member_count: 1.5, open_invite_count: 0 }],
      [{ member_count: 1, open_invite_count: 0 }],
    ]) {
      db.rpcResult = { data, error: null };
      await expect(getOrgSeats("org-1")).resolves.toBeNull();
    }
  });

  it("returns null when the client itself throws", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.spyOn(supabase!, "rpc").mockRejectedValueOnce(new Error("network down"));
    await expect(getOrgSeats("org-1")).resolves.toBeNull();
  });

  it("counts seats as members plus open invitations", () => {
    expect(seatsUsed({ limit: 5, members: 3, open: 1 })).toBe(4);
    expect(seatsFull({ limit: 5, members: 3, open: 1 })).toBe(false);
    expect(seatsFull({ limit: 5, members: 3, open: 2 })).toBe(true);
    expect(seatsFull({ limit: 3, members: 3, open: 2 })).toBe(true);
    expect(seatsFull({ limit: null, members: 99, open: 50 })).toBe(false);
    expect(seatsFull(null)).toBe(false);
  });

  it("reads open invitations without token_hash", async () => {
    db.queryResult = { data: [{ id: "i1", email: "a@example.test", role: "member", created_at: "t", expires_at: "e" }], error: null };
    await expect(listOpenInvitations("org-1", new Date(NOW))).resolves.toHaveLength(1);
    const select = db.queries[0].steps.find(([step]) => step === "select");
    expect(String(select?.[1][0])).not.toContain("token_hash");
    expect(String(select?.[1][0])).not.toContain("*");
    expect(db.queries[0].steps).toContainEqual(["is", ["accepted_at", null]]);
    expect(db.queries[0].steps).toContainEqual(["is", ["revoked_at", null]]);
  });
});
