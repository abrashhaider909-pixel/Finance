/**
 * lib/permissions: the role table, can(), every role pair, and a check that the
 * table is the same as private.role_permissions() in the Phase 115 migration.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  ORG_ROLES,
  ROLE_TABLE,
  can,
  canChangeRole,
  manageAction,
  type Action,
  type OrgRole,
} from "../../lib/permissions";
import { inviteRolesFor, memberActionsFor } from "../../lib/organizations";

const MIGRATION = "../../../../supabase/migrations/20261128140000_phase115_roles.sql";

// Written out by hand on purpose: owner / admin / member. Same as the database proof.
const EXPECTED: Array<[Action, boolean, boolean, boolean]> = [
  ["view_org",          true, true,  true ],
  ["view_members",      true, true,  true ],
  ["leave_org",         true, true,  true ],
  ["view_invitations",  true, true,  false],
  ["revoke_invitation", true, true,  false],
  ["manage_member",     true, true,  false],
  ["manage_admin",      true, false, false],
  ["manage_owner",      true, false, false],
  ["rename_org",        true, true,  false],
  ["delete_org",        true, false, false],
  ["view_vault",        true, true,  true ],
  ["edit_vault",        true, true,  true ],
  ["manage_vault",      true, true,  false],
  ["create_share_link", true, true,  false],
  ["view_billing",      true, true,  false],
  ["manage_billing",    true, false, false],
];

/** Reads the lines between ROLE TABLE START and END in the migration. */
function sqlRoleTable(): Array<[string, boolean, boolean, boolean]> {
  const sql = readFileSync(fileURLToPath(new URL(MIGRATION, import.meta.url)), "utf8");
  const start = sql.indexOf("-- ROLE TABLE START");
  const end = sql.indexOf("-- ROLE TABLE END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const rows: Array<[string, boolean, boolean, boolean]> = [];
  const line = /\(\s*'([a-z_]+)'\s*,\s*(true|false)\s*,\s*(true|false)\s*,\s*(true|false)\s*\)/g;
  for (const match of sql.slice(start, end).matchAll(line)) {
    rows.push([match[1], match[2] === "true", match[3] === "true", match[4] === "true"]);
  }
  return rows;
}

describe("the role table", () => {
  it("has the 16 expected actions, in order, with every cell as expected", () => {
    expect([...ACTIONS]).toEqual(EXPECTED.map(([action]) => action));
    expect(Object.keys(ROLE_TABLE)).toEqual([...ACTIONS]);
    for (const [action, owner, admin, member] of EXPECTED) {
      expect(ROLE_TABLE[action]).toEqual({ owner, admin, member });
    }
  });

  it("is the same as private.role_permissions() in the migration", () => {
    const fromSql = sqlRoleTable();
    expect(fromSql).toHaveLength(ACTIONS.length);
    const fromTs = ACTIONS.map((action) => [
      action, ROLE_TABLE[action].owner, ROLE_TABLE[action].admin, ROLE_TABLE[action].member,
    ]);
    expect(fromSql).toEqual(fromTs);
  });

  it("can() follows the table for every role and action", () => {
    for (const [action, owner, admin, member] of EXPECTED) {
      expect([can("owner", action), can("admin", action), can("member", action)]).toEqual([owner, admin, member]);
    }
  });

  it("can() says no to a missing or unknown role or action", () => {
    expect(can(null, "view_org")).toBe(false);
    expect(can(undefined, "view_org")).toBe(false);
    expect(can("superuser" as OrgRole, "view_org")).toBe(false);
    expect(can("OWNER" as OrgRole, "view_org")).toBe(false);
    expect(can("owner", "no_such_action" as Action)).toBe(false);
    expect(can("owner", "toString" as Action)).toBe(false);
    expect(can("toString" as OrgRole, "view_org")).toBe(false);
  });
});

describe("every role pair", () => {
  it("changing a role: owners any change, admins only Member to Member, members nothing", () => {
    for (const me of ORG_ROLES) {
      for (const from of ORG_ROLES) {
        for (const to of ORG_ROLES) {
          const expected = me === "owner" || (me === "admin" && from === "member" && to === "member");
          expect(canChangeRole(me, from, to), `${me}: ${from} -> ${to}`).toBe(expected);
        }
      }
    }
    expect(canChangeRole(null, "member", "member")).toBe(false);
  });

  it("member rows: what I may do to someone else, for every pair", () => {
    const expected: Record<OrgRole, Record<OrgRole, { roleOptions: OrgRole[]; canRemove: boolean }>> = {
      owner: {
        owner:  { roleOptions: ["owner", "admin", "member"], canRemove: true },
        admin:  { roleOptions: ["owner", "admin", "member"], canRemove: true },
        member: { roleOptions: ["owner", "admin", "member"], canRemove: true },
      },
      admin: {
        owner:  { roleOptions: [], canRemove: false },
        admin:  { roleOptions: [], canRemove: false },
        member: { roleOptions: [], canRemove: true },
      },
      member: {
        owner:  { roleOptions: [], canRemove: false },
        admin:  { roleOptions: [], canRemove: false },
        member: { roleOptions: [], canRemove: false },
      },
    };
    for (const me of ORG_ROLES) {
      for (const them of ORG_ROLES) {
        expect(memberActionsFor(me, "me", { userId: "them", role: them }), `${me} -> ${them}`).toEqual(expected[me][them]);
      }
    }
  });

  it("my own row never has actions, whatever my role", () => {
    for (const me of ORG_ROLES) {
      expect(memberActionsFor(me, "me", { userId: "me", role: me })).toEqual({ roleOptions: [], canRemove: false });
    }
    expect(memberActionsFor("owner", null, { userId: "them", role: "member" })).toEqual({ roleOptions: [], canRemove: false });
  });

  it("invites: owners invite Members and Admins, admins Members only, members nobody", () => {
    expect(inviteRolesFor("owner")).toEqual(["member", "admin"]);
    expect(inviteRolesFor("admin")).toEqual(["member"]);
    expect(inviteRolesFor("member")).toEqual([]);
    expect(inviteRolesFor(null)).toEqual([]);
  });

  it("manageAction names the action for each role", () => {
    expect(ORG_ROLES.map(manageAction)).toEqual(["manage_owner", "manage_admin", "manage_member"]);
  });
});
