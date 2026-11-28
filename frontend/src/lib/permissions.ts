/**
 * What each organization role may do (Phase 115).
 *
 * This is the same table as private.role_permissions() in
 * supabase/migrations/20261128140000_phase115_roles.sql. A test reads that file
 * and fails if the two ever differ, so change both together.
 *
 * The database enforces every rule. This copy only decides what the app shows.
 *
 * Rule for people: to touch someone who holds role R (invite as R, remove an R,
 * change a role from X to Y) you need manage_R; for a change, manage_X and manage_Y.
 */

export const ORG_ROLES = ["owner", "admin", "member"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ACTIONS = [
  "view_org",
  "view_members",
  "leave_org",
  "view_invitations",
  "revoke_invitation",
  "manage_member",
  "manage_admin",
  "manage_owner",
  "rename_org",
  "delete_org",
  "view_vault",
  "edit_vault",
  "manage_vault",
  "create_share_link",
  "view_billing",
  "manage_billing",
] as const;
export type Action = (typeof ACTIONS)[number];

type Row = Readonly<Record<OrgRole, boolean>>;

/** action -> may an owner / admin / member do it. */
export const ROLE_TABLE: Readonly<Record<Action, Row>> = {
  view_org:          { owner: true, admin: true,  member: true  },
  view_members:      { owner: true, admin: true,  member: true  },
  leave_org:         { owner: true, admin: true,  member: true  },
  view_invitations:  { owner: true, admin: true,  member: false },
  revoke_invitation: { owner: true, admin: true,  member: false },
  manage_member:     { owner: true, admin: true,  member: false },
  manage_admin:      { owner: true, admin: false, member: false },
  manage_owner:      { owner: true, admin: false, member: false },
  rename_org:        { owner: true, admin: true,  member: false },
  delete_org:        { owner: true, admin: false, member: false },
  view_vault:        { owner: true, admin: true,  member: true  },
  edit_vault:        { owner: true, admin: true,  member: true  },
  manage_vault:      { owner: true, admin: true,  member: false },
  create_share_link: { owner: true, admin: true,  member: false },
  view_billing:      { owner: true, admin: true,  member: false },
  manage_billing:    { owner: true, admin: false, member: false },
};

function has(object: object, key: unknown): boolean {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(object, key);
}

/** May someone with this role do this? Unknown role, unknown action or no role: false. */
export function can(role: OrgRole | null | undefined, action: Action): boolean {
  if (!has(ROLE_TABLE, action)) return false;
  const row = ROLE_TABLE[action];
  return has(row, role) && row[role as OrgRole] === true;
}

/** The action needed to touch someone who holds this role. */
export function manageAction(role: OrgRole): Action {
  return `manage_${role}` as const;
}

/** May this person change someone from one role to another? (Same rule as change_member_role.) */
export function canChangeRole(myRole: OrgRole | null | undefined, from: OrgRole, to: OrgRole): boolean {
  return can(myRole, manageAction(from)) && can(myRole, manageAction(to));
}
