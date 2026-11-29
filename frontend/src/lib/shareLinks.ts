import { supabase } from "./supabaseClient";
import { normaliseInviteToken } from "./organizations";

/**
 * Share links for Vault deals (Phase 118). Everything goes through
 * supabase/migrations/20261128170000_phase118_share_links.sql:
 *   create_share_link, revoke_share_link, revoke_deal_share_links (signed in),
 *   open_share_link (anyone, signed in or not: the only function anon may call).
 * Signed-in people read their links from public.vault_share_links through RLS and
 * NAMED columns only: the token hash and the snapshot can never be read back.
 *
 * Tokens: 64 hex characters, shown once, carried only in the URL #fragment (never
 * sent to a server in a URL), never stored by the app and never logged. They use
 * the same format and normaliser as Phase 114 invite tokens.
 */

export const SHARED_PATH = "/shared";
export const SHARE_EXPIRY_DAYS = [1, 7, 30] as const;
export type ShareExpiryDays = (typeof SHARE_EXPIRY_DAYS)[number];
export const DEFAULT_SHARE_DAYS: ShareExpiryDays = 7;
export const SHARE_TITLE_MAX = 200;
// Shown to people only. The real caps live in private.share_limits in the database.
export const SHARE_LINKS_PER_DEAL = 5;
export const SHARE_OPEN_PERSONAL_LIMIT = 50;
export const SHARE_OPEN_ORG_LIMIT = 200;
export const SHARE_CREATED_PER_DAY = 100;

/** The only message a visitor ever sees when a link does not open, whatever the reason. */
export const LINK_NOT_AVAILABLE = "This link is not available.";

// ---------------------------------------------------------------------------
// Friendly messages, one place. Keys match the HINT the database sends.
// ---------------------------------------------------------------------------
export const SHARE_ERROR_MESSAGES = {
  not_signed_in: "Please sign in first.",
  not_found: "That deal or link was not found. It may have been deleted, or you may no longer have access.",
  not_allowed: "Only owners and admins can share organization deals or stop sharing them.",
  share_limit:
    `Too many share links. Revoke some first. The limits are ${SHARE_LINKS_PER_DEAL} open links per deal, ${SHARE_OPEN_PERSONAL_LIMIT} for your personal deals, ${SHARE_OPEN_ORG_LIMIT} per organization, and ${SHARE_CREATED_PER_DAY} new links a day.`,
  invalid_expiry: "Choose how long the link works: 1, 7 or 30 days.",
  invalid_title: `Shared titles must be 1 to ${SHARE_TITLE_MAX} characters.`,
  sharing_off: "Sharing is not available on your plan.",
  // App-only.
  not_configured: "Sharing is not available right now.",
  unknown: "Something went wrong. Please try again.",
} as const;

export type ShareErrorKey = keyof typeof SHARE_ERROR_MESSAGES;

export class ShareError extends Error {
  readonly key: ShareErrorKey;

  constructor(key: ShareErrorKey) {
    super(SHARE_ERROR_MESSAGES[key]);
    this.name = "ShareError";
    this.key = key;
  }
}

function isShareErrorKey(value: unknown): value is ShareErrorKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SHARE_ERROR_MESSAGES, value);
}

/** Turns anything thrown or returned by Supabase into a ShareError. The server's own text is never shown. */
export function toShareError(cause: unknown): ShareError {
  if (cause instanceof ShareError) return cause;
  if (cause && typeof cause === "object") {
    const { hint, code } = cause as { hint?: unknown; code?: unknown };
    if (isShareErrorKey(hint)) return new ShareError(hint);
    if (code === "42501") return new ShareError("not_allowed");
  }
  return new ShareError("unknown");
}

export function shareErrorMessage(cause: unknown): string {
  return toShareError(cause).message;
}

// ---------------------------------------------------------------------------
// Tokens and links
// ---------------------------------------------------------------------------
/** Same rule as invite tokens: 64 hex characters, trimmed, lower case. */
export function normaliseShareToken(value: unknown): string | null {
  return normaliseInviteToken(value);
}

/** The link to copy. The token is in the #fragment, so it never reaches a server log. */
export function buildShareLink(token: string, origin: string = window.location.origin): string {
  const clean = normaliseShareToken(token);
  if (!clean) throw new ShareError("unknown");
  return `${origin}${SHARED_PATH}#t=${clean}`;
}

/** Reads the token from a location hash such as "#t=…". */
export function readShareTokenFromHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  return normaliseShareToken(new URLSearchParams(hash.replace(/^#/, "")).get("t"));
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------
/** The ONLY columns the browser may read. token_hash and snap_* are refused by the database. */
export const SHARE_LINK_COLUMNS =
  "id, deal_id, organization_id, created_by, created_at, expires_at, revoked_at, view_count, last_viewed_at";

export type ShareLink = {
  id: string;
  dealId: string;
  organizationId: string | null;
  createdBy: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
};

export type ShareLinkStatus = "active" | "expired" | "revoked";

export type CreatedShareLink = { linkId: string; token: string; expiresAt: string };

/** What a visitor sees: the snapshot taken when the link was made, and nothing else. */
export type SharedDeal = {
  calculatorType: string;
  title: string;
  inputs: Record<string, unknown>;
  results: Record<string, unknown>;
  sharedAt: string;
  expiresAt: string;
};

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstRow(data: unknown): unknown {
  return Array.isArray(data) ? data[0] : data;
}

export function toShareLink(raw: unknown): ShareLink | null {
  if (!isPlainObject(raw)) return null;
  const id = asString(raw.id);
  const dealId = asString(raw.deal_id);
  const createdAt = asString(raw.created_at);
  const expiresAt = asString(raw.expires_at);
  if (!id || !dealId || !createdAt || !expiresAt) return null;
  return {
    id,
    dealId,
    organizationId: asString(raw.organization_id),
    createdBy: asString(raw.created_by),
    createdAt,
    expiresAt,
    revokedAt: asString(raw.revoked_at),
    viewCount: typeof raw.view_count === "number" && raw.view_count >= 0 ? raw.view_count : 0,
    lastViewedAt: asString(raw.last_viewed_at),
  };
}

export function shareLinkStatus(link: Pick<ShareLink, "revokedAt" | "expiresAt">, now: number = Date.now()): ShareLinkStatus {
  if (link.revokedAt) return "revoked";
  return new Date(link.expiresAt).getTime() > now ? "active" : "expired";
}

/** Builds the visitor's view from the open_share_link row, copying only the six known fields. */
export function toSharedDeal(raw: unknown): SharedDeal | null {
  if (!isPlainObject(raw)) return null;
  const calculatorType = asString(raw.calculator_type);
  const title = asString(raw.title);
  const sharedAt = asString(raw.shared_at);
  const expiresAt = asString(raw.expires_at);
  if (!calculatorType || !title || !sharedAt || !expiresAt) return null;
  if (!isPlainObject(raw.inputs) || !isPlainObject(raw.results)) return null;
  return { calculatorType, title, inputs: raw.inputs, results: raw.results, sharedAt, expiresAt };
}

// ---------------------------------------------------------------------------
// Database calls
// ---------------------------------------------------------------------------
function client() {
  if (!supabase) throw new ShareError("not_configured");
  return supabase;
}

async function callRpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client().rpc(fn, args);
  } catch (cause) {
    throw toShareError(cause);
  }
  if (result.error) throw toShareError(result.error);
  return result.data;
}

/**
 * Makes a link to one deal. title: a title for the snapshot only (the deal keeps
 * its own); blank or missing means the deal's own title. The token comes back once.
 */
export async function createShareLink(
  dealId: string,
  days: ShareExpiryDays = DEFAULT_SHARE_DAYS,
  title?: string | null,
): Promise<CreatedShareLink> {
  const override = typeof title === "string" && title.trim() ? title.trim() : null;
  const row = firstRow(await callRpc("create_share_link", { p_deal_id: dealId, p_days: days, p_title: override }));
  if (!isPlainObject(row)) throw new ShareError("unknown");
  const linkId = asString(row.link_id);
  const token = normaliseShareToken(row.share_token);
  const expiresAt = asString(row.link_expires_at);
  if (!linkId || !token || !expiresAt) throw new ShareError("unknown");
  return { linkId, token, expiresAt };
}

/** The links of one deal that I may see (RLS), newest first. Named columns only. */
export async function listShareLinks(dealId: string): Promise<ShareLink[]> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client()
      .from("vault_share_links")
      .select(SHARE_LINK_COLUMNS)
      .eq("deal_id", dealId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true });
  } catch (cause) {
    throw toShareError(cause);
  }
  if (result.error) throw toShareError(result.error);
  const rows = Array.isArray(result.data) ? result.data : [];
  return rows.flatMap((row) => {
    const link = toShareLink(row);
    return link ? [link] : [];
  });
}

export async function revokeShareLink(linkId: string): Promise<void> {
  await callRpc("revoke_share_link", { p_link_id: linkId });
}

/** Revokes every open link of a deal. Returns how many were revoked. */
export async function revokeDealShareLinks(dealId: string): Promise<number> {
  const data = await callRpc("revoke_deal_share_links", { p_deal_id: dealId });
  return typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : 0;
}

/**
 * Opens a link for anyone (works with the anon key, no sign-in needed). Returns
 * null for EVERY kind of failure (bad, unknown, expired, revoked or deleted link,
 * network or server error), so the page can show one message for all of them.
 */
export async function openShareLink(token: string | null | undefined): Promise<SharedDeal | null> {
  const clean = normaliseShareToken(token);
  if (!clean || !supabase) return null;
  try {
    const { data, error } = await supabase.rpc("open_share_link", { p_token: clean });
    if (error) return null;
    return toSharedDeal(firstRow(data));
  } catch {
    return null;
  }
}
