import { supabase } from "./supabaseClient";
import { ORG_ROLES, can, canChangeRole, manageAction, type OrgRole } from "./permissions";

/**
 * Organizations (Phase 114). Every change goes through the database functions
 * from supabase/migrations/20261128130000_phase114_organizations.sql; the
 * browser only reads its own organizations, co-members and (for owners and
 * admins) open invitations. The database enforces every rule; the checks here
 * only decide what to show.
 *
 * Invite tokens: shown once, carried only in the URL #fragment (never sent to
 * a server in a URL), kept briefly in localStorage while the person signs in,
 * and never logged.
 */

export type { OrgRole };
export type InviteRole = "admin" | "member";

export type Organization = { id: string; name: string; role: OrgRole; createdAt: string | null };
export type OrgMember = {
  userId: string;
  email: string | null;
  name: string | null;
  role: OrgRole;
  joinedAt: string | null;
};
export type OpenInvitation = {
  id: string;
  email: string;
  role: InviteRole;
  createdAt: string | null;
  expiresAt: string;
};
export type CreatedInvitation = { invitationId: string; token: string; expiresAt: string };
/** Seats (Phase 116): limit null means no limit. A seat is a member or an open invitation. */
export type OrgSeats = { limit: number | null; members: number; open: number };
export type InviteStatus =
  | "valid"
  | "invalid"
  | "wrong_email"
  | "revoked"
  | "used"
  | "expired"
  | "email_not_confirmed"
  | "already_member";
export type InvitePreview = {
  status: InviteStatus;
  orgId: string | null;
  orgName: string | null;
  role: InviteRole | null;
};

export const ORG_NAME_MAX = 100;
export const OWNED_ORG_LIMIT = 10;
export const INVITE_PATH = "/invite";
export const ROLE_LABELS: Record<OrgRole, string> = { owner: "Owner", admin: "Admin", member: "Member" };
export const ROLE_DESCRIPTIONS: Record<OrgRole, string> = {
  owner: "Owners can do everything, including choosing other owners and deleting the organization.",
  admin: "Admins can rename the organization, invite Members and remove Members.",
  member: "Members can see the organization and who is in it.",
};

// ---------------------------------------------------------------------------
// Friendly messages, one place. Keys match the HINT the database sends.
// ---------------------------------------------------------------------------
export const ORG_ERROR_MESSAGES = {
  not_signed_in: "Please sign in first.",
  email_not_confirmed: "Please confirm your email address first.",
  not_allowed: "You don't have permission to do that.",
  not_found: "Organization not found, or you are not a member.",
  not_member: "That person is no longer a member.",
  invalid_name: `Use a name of 1 to ${ORG_NAME_MAX} characters.`,
  invalid_email: "Enter a valid email address.",
  invalid_role: "That role is not available.",
  org_limit: `You can own up to ${OWNED_ORG_LIMIT} organizations.`,
  invite_limit: "This organization has too many open invitations. Cancel some first.",
  last_owner: "An organization needs at least one owner. Make someone else an owner first.",
  already_member: "This person is already a member.",
  invite_invalid: "This invitation link is not valid. Ask for a new one.",
  invite_expired: "This invitation has expired. Ask for a new one.",
  invite_used: "This invitation has already been used.",
  invite_revoked: "This invitation was cancelled. Ask for a new one.",
  invite_wrong_email: "This invitation is for a different email address. Sign in with the email it was sent to.",
  // Phase 116. The database sends only the key (hint), so this is the text people see.
  seat_limit:
    "This organization has used all its seats. An owner or admin can free a seat by removing a member or cancelling an open invitation. More seats will come with plans later.",
  // App-only: the database sends org_limit; when making someone else an owner it is about them.
  target_org_limit: `That person already owns ${OWNED_ORG_LIMIT} organizations, which is the most allowed.`,
  not_configured: "Organizations are not available right now.",
  unknown: "Something went wrong. Please try again.",
} as const;

export type OrgErrorKey = keyof typeof ORG_ERROR_MESSAGES;

/** What the accept page says for each preview status other than "valid". */
export const INVITE_STATUS_MESSAGES: Record<Exclude<InviteStatus, "valid">, string> = {
  invalid: ORG_ERROR_MESSAGES.invite_invalid,
  wrong_email: ORG_ERROR_MESSAGES.invite_wrong_email,
  revoked: ORG_ERROR_MESSAGES.invite_revoked,
  used: ORG_ERROR_MESSAGES.invite_used,
  expired: ORG_ERROR_MESSAGES.invite_expired,
  email_not_confirmed: ORG_ERROR_MESSAGES.email_not_confirmed,
  already_member: "You are already a member of this organization.",
};

export class OrgError extends Error {
  readonly key: OrgErrorKey;

  constructor(key: OrgErrorKey) {
    super(ORG_ERROR_MESSAGES[key]);
    this.name = "OrgError";
    this.key = key;
  }
}

function isOrgErrorKey(value: unknown): value is OrgErrorKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ORG_ERROR_MESSAGES, value);
}

/**
 * Turns anything thrown or returned by Supabase into an OrgError. Only fixed
 * messages are ever shown; the server's own text is not.
 */
export function toOrgError(cause: unknown): OrgError {
  if (cause instanceof OrgError) return cause;
  if (cause && typeof cause === "object") {
    const { hint, code } = cause as { hint?: unknown; code?: unknown };
    if (isOrgErrorKey(hint)) return new OrgError(hint);
    if (code === "42501") return new OrgError("not_allowed");
  }
  return new OrgError("unknown");
}

export function orgErrorMessage(cause: unknown): string {
  return toOrgError(cause).message;
}

// ---------------------------------------------------------------------------
// Small checks used by the forms (the database checks again).
// ---------------------------------------------------------------------------
export function cleanOrgName(name: string): string | null {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= ORG_NAME_MAX ? trimmed : null;
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function cleanInviteEmail(email: string): string | null {
  const cleaned = email.trim().toLowerCase();
  return cleaned.length >= 3 && cleaned.length <= 320 && EMAIL_PATTERN.test(cleaned) ? cleaned : null;
}

function asRole(value: unknown): OrgRole | null {
  return value === "owner" || value === "admin" || value === "member" ? value : null;
}

function asInviteRole(value: unknown): InviteRole | null {
  return value === "admin" || value === "member" ? value : null;
}

// The three helpers below are built on can() from lib/permissions.

/** Roles this person may give in a new invitation. */
export function inviteRolesFor(myRole: OrgRole | null): InviteRole[] {
  const roles: InviteRole[] = ["member", "admin"];
  return roles.filter((role) => can(myRole, manageAction(role)));
}

/** May this person invite people and see open invitations? */
export function canManageOrg(myRole: OrgRole | null): boolean {
  return can(myRole, "manage_member");
}

/**
 * What this person may do to another member's row. Your own row has no
 * actions here (use Leave or Transfer ownership). Mirrors the database rules.
 * roleOptions is empty unless there is a real choice (two or more roles).
 */
export function memberActionsFor(
  myRole: OrgRole | null,
  myUserId: string | null,
  target: Pick<OrgMember, "userId" | "role">,
): { roleOptions: OrgRole[]; canRemove: boolean } {
  const none = { roleOptions: [] as OrgRole[], canRemove: false };
  if (!myUserId || target.userId === myUserId) return none;
  if (!can(myRole, manageAction(target.role))) return none;
  const choices = ORG_ROLES.filter((role) => canChangeRole(myRole, target.role, role));
  return { roleOptions: choices.length > 1 ? choices : [], canRemove: true };
}

// ---------------------------------------------------------------------------
// Invite tokens and links
// ---------------------------------------------------------------------------
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function normaliseInviteToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim().toLowerCase();
  return TOKEN_PATTERN.test(token) ? token : null;
}

/** The copyable link. The token is in the #fragment, so it never reaches a server log. */
export function buildInviteLink(token: string, origin: string = window.location.origin): string {
  const clean = normaliseInviteToken(token);
  if (!clean) throw new OrgError("invite_invalid");
  return `${origin}${INVITE_PATH}#t=${clean}`;
}

/** Reads the token from a location hash such as "#t=…". */
export function readInviteTokenFromHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  return normaliseInviteToken(new URLSearchParams(hash.replace(/^#/, "")).get("t"));
}

// ---------------------------------------------------------------------------
// Pending invite: kept while the person signs in or confirms their email.
// ---------------------------------------------------------------------------
export const PENDING_INVITE_KEY = "noorfinance-pending-invite";
export const PENDING_INVITE_TTL_MS = 24 * 60 * 60 * 1000;

type PendingInvite = { token: string; expiresAt: number };

export function savePendingInvite(token: string, now: number = Date.now()): boolean {
  const clean = normaliseInviteToken(token);
  if (!clean) return false;
  const value: PendingInvite = { token: clean, expiresAt: now + PENDING_INVITE_TTL_MS };
  try {
    window.localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearPendingInvite(): void {
  try {
    window.localStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Storage blocked: nothing was saved either.
  }
}

/** The saved token, or null. Expired or damaged entries are removed. */
export function readPendingInvite(now: number = Date.now()): string | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(PENDING_INVITE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingInvite>;
    const token = normaliseInviteToken(parsed.token);
    if (token && typeof parsed.expiresAt === "number" && parsed.expiresAt > now) return token;
  } catch {
    // Damaged entry: removed below.
  }
  clearPendingInvite();
  return null;
}

export function hasPendingInvite(now: number = Date.now()): boolean {
  return readPendingInvite(now) !== null;
}

// ---------------------------------------------------------------------------
// Database calls
// ---------------------------------------------------------------------------
function client() {
  if (!supabase) throw new OrgError("not_configured");
  return supabase;
}

async function callRpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client().rpc(fn, args);
  } catch (cause) {
    throw toOrgError(cause);
  }
  if (result.error) throw toOrgError(result.error);
  return result.data;
}

function firstRow(data: unknown): Record<string, unknown> | null {
  const row = Array.isArray(data) ? data[0] : data;
  return row && typeof row === "object" ? (row as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export async function createOrganization(name: string): Promise<string> {
  const id = asString(await callRpc("create_organization", { p_name: name }));
  if (!id) throw new OrgError("unknown");
  return id;
}

export async function renameOrganization(orgId: string, name: string): Promise<void> {
  await callRpc("rename_organization", { p_org: orgId, p_name: name });
}

export async function deleteOrganization(orgId: string): Promise<void> {
  await callRpc("delete_organization", { p_org: orgId });
}

export async function createInvitation(orgId: string, email: string, role: InviteRole): Promise<CreatedInvitation> {
  const row = firstRow(await callRpc("create_invitation", { p_org: orgId, p_email: email, p_role: role }));
  const invitationId = asString(row?.invitation_id);
  const token = normaliseInviteToken(row?.invite_token);
  const expiresAt = asString(row?.invite_expires_at);
  if (!invitationId || !token || !expiresAt) throw new OrgError("unknown");
  return { invitationId, token, expiresAt };
}

export async function revokeInvitation(invitationId: string): Promise<void> {
  await callRpc("revoke_invitation", { p_invitation: invitationId });
}

const STATUSES: InviteStatus[] = [
  "valid", "invalid", "wrong_email", "revoked", "used", "expired", "email_not_confirmed", "already_member",
];

export async function previewInvitation(token: string): Promise<InvitePreview> {
  const row = firstRow(await callRpc("preview_invitation", { p_token: token }));
  const status = STATUSES.find((value) => value === row?.invite_status) ?? "invalid";
  return {
    status,
    orgId: asString(row?.org_id),
    orgName: asString(row?.org_name),
    role: asInviteRole(row?.invite_role),
  };
}

export async function acceptInvitation(token: string): Promise<string> {
  const orgId = asString(await callRpc("accept_invitation", { p_token: token }));
  if (!orgId) throw new OrgError("unknown");
  return orgId;
}

/** org_limit here is about the other person, so say that. */
function aboutThem(cause: unknown): OrgError {
  const error = toOrgError(cause);
  return error.key === "org_limit" ? new OrgError("target_org_limit") : error;
}

export async function changeMemberRole(orgId: string, userId: string, role: OrgRole): Promise<void> {
  try {
    await callRpc("change_member_role", { p_org: orgId, p_user: userId, p_role: role });
  } catch (cause) {
    throw aboutThem(cause);
  }
}

/** Owner only. The other member becomes an owner and I become an admin. */
export async function transferOwnership(orgId: string, userId: string): Promise<void> {
  try {
    await callRpc("transfer_ownership", { p_org: orgId, p_user: userId });
  } catch (cause) {
    throw aboutThem(cause);
  }
}

export async function removeMember(orgId: string, userId: string): Promise<void> {
  await callRpc("remove_member", { p_org: orgId, p_user: userId });
}

export async function leaveOrganization(orgId: string): Promise<void> {
  await callRpc("leave_organization", { p_org: orgId });
}

export async function listMembers(orgId: string): Promise<OrgMember[]> {
  const data = await callRpc("list_org_members", { p_org: orgId });
  const rows = Array.isArray(data) ? data : [];
  return rows.flatMap((raw) => {
    const row = raw as Record<string, unknown>;
    const userId = asString(row.member_id);
    const role = asRole(row.member_role);
    if (!userId || !role) return [];
    return [{
      userId,
      email: asString(row.member_email),
      name: asString(row.member_name)?.trim() || null,
      role,
      joinedAt: asString(row.joined_at),
    }];
  });
}

function asCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * Seats for one organization (any member may read them). Returns null on any
 * problem, including the database function not existing yet, so callers can
 * simply hide the seat line. Never throws.
 */
export async function getOrgSeats(orgId: string): Promise<OrgSeats | null> {
  try {
    const row = firstRow(await callRpc("get_org_seats", { p_org: orgId }));
    if (!row) return null;
    const members = asCount(row.member_count);
    const open = asCount(row.open_invite_count);
    const rawLimit = row.seat_limit;
    const limit = rawLimit === null ? null : asCount(rawLimit);
    if (members === null || open === null || (rawLimit !== null && (limit === null || limit < 1))) return null;
    return { limit, members, open };
  } catch {
    return null;
  }
}

/** Seats in use: members plus open invitations. */
export function seatsUsed(seats: OrgSeats): number {
  return seats.members + seats.open;
}

/** True only when there is a limit and every seat is taken (or more). */
export function seatsFull(seats: OrgSeats | null): boolean {
  return seats !== null && seats.limit !== null && seatsUsed(seats) >= seats.limit;
}

const MEMBERSHIP_COLUMNS ="role, organization:organizations(id, name, created_at)";

function toOrganization(raw: unknown): Organization | null {
  const row = raw as { role?: unknown; organization?: unknown } | null;
  const role = asRole(row?.role);
  const org = (Array.isArray(row?.organization) ? row?.organization[0] : row?.organization) as
    | Record<string, unknown>
    | null
    | undefined;
  const id = asString(org?.id);
  const name = asString(org?.name);
  if (!role || !id || !name) return null;
  return { id, name, role, createdAt: asString(org?.created_at) };
}

/** The signed-in person's organizations with their role in each, sorted by name. */
export async function listMyOrganizations(userId: string): Promise<Organization[]> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client().from("memberships").select(MEMBERSHIP_COLUMNS).eq("user_id", userId);
  } catch (cause) {
    throw toOrgError(cause);
  }
  if (result.error) throw toOrgError(result.error);
  const rows = Array.isArray(result.data) ? result.data : [];
  return rows
    .map(toOrganization)
    .filter((org): org is Organization => org !== null)
    .sort((left, right) => left.name.localeCompare(right.name));
}

/** One organization with the signed-in person's role. Throws not_found if they are not a member. */
export async function loadOrganization(orgId: string, userId: string): Promise<Organization> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client()
      .from("memberships")
      .select(MEMBERSHIP_COLUMNS)
      .eq("organization_id", orgId)
      .eq("user_id", userId)
      .maybeSingle();
  } catch (cause) {
    throw toOrgError(cause);
  }
  if (result.error) throw toOrgError(result.error);
  const org = toOrganization(result.data);
  if (!org) throw new OrgError("not_found");
  return org;
}

/** Open (not used, not cancelled, not expired) invitations. Never reads token_hash. */
export async function listOpenInvitations(orgId: string, now: Date = new Date()): Promise<OpenInvitation[]> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client()
      .from("invitations")
      .select("id, email, role, created_at, expires_at")
      .eq("organization_id", orgId)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", now.toISOString())
      .order("created_at", { ascending: false });
  } catch (cause) {
    throw toOrgError(cause);
  }
  if (result.error) throw toOrgError(result.error);
  const rows = Array.isArray(result.data) ? result.data : [];
  return rows.flatMap((raw) => {
    const row = raw as Record<string, unknown>;
    const id = asString(row.id);
    const email = asString(row.email);
    const role = asInviteRole(row.role);
    const expiresAt = asString(row.expires_at);
    if (!id || !email || !role || !expiresAt) return [];
    return [{ id, email, role, createdAt: asString(row.created_at), expiresAt }];
  });
}
