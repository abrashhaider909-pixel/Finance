import { supabase } from "./supabaseClient";
import type { VaultDeal } from "../features/phase18/hooks/localVault";

/**
 * The cloud Vault (Phase 117). Reads use the table public.vault_deals under RLS;
 * every change goes through the database functions in
 * supabase/migrations/20261128160000_phase117_vault.sql:
 *   create_vault_deal, update_vault_deal, delete_vault_deal, import_vault_deals.
 * The database enforces every rule (who may see or change what, the caps, the
 * size limit). The checks in the app only decide what to show.
 */

// Shown to people only. The real caps live in private.vault_limits in the database.
export const PERSONAL_DEAL_LIMIT = 500;
export const ORG_DEAL_LIMIT = 2000;
export const DEAL_SIZE_LIMIT_KB = 256;
/** The database refuses more than this many deals in one import call (import_too_big). */
export const IMPORT_BATCH_SIZE = 500;
export const CLIENT_ID_MAX = 100;

// ---------------------------------------------------------------------------
// Friendly messages, one place. Keys match the HINT the database sends.
// ---------------------------------------------------------------------------
export const VAULT_ERROR_MESSAGES = {
  not_signed_in: "Please sign in first.",
  not_allowed: "You don't have permission to change this deal.",
  not_found: "That deal or organization was not found. It may have been deleted, or you may no longer be a member.",
  invalid_deal:
    "This deal is missing a title, a calculator or its data, or has too many tags (up to 20, each up to 50 characters).",
  deal_too_big: `This deal is too large to save. The limit is ${DEAL_SIZE_LIMIT_KB} KB per deal.`,
  vault_full: `This vault is full (up to ${PERSONAL_DEAL_LIMIT} personal deals, or ${ORG_DEAL_LIMIT} per organization). Delete some deals first.`,
  import_too_big: `Import at most ${IMPORT_BATCH_SIZE} deals at a time.`,
  // App-only.
  not_configured: "The cloud Vault is not available right now.",
  unknown: "Something went wrong. Please try again.",
} as const;

export type VaultErrorKey = keyof typeof VAULT_ERROR_MESSAGES;

export class VaultError extends Error {
  readonly key: VaultErrorKey;

  constructor(key: VaultErrorKey) {
    super(VAULT_ERROR_MESSAGES[key]);
    this.name = "VaultError";
    this.key = key;
  }
}

function isVaultErrorKey(value: unknown): value is VaultErrorKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VAULT_ERROR_MESSAGES, value);
}

/** Turns anything thrown or returned by Supabase into a VaultError. The server's own text is never shown. */
export function toVaultError(cause: unknown): VaultError {
  if (cause instanceof VaultError) return cause;
  if (cause && typeof cause === "object") {
    const { hint, code } = cause as { hint?: unknown; code?: unknown };
    if (isVaultErrorKey(hint)) return new VaultError(hint);
    if (code === "42501") return new VaultError("not_allowed");
  }
  return new VaultError("unknown");
}

export function vaultErrorMessage(cause: unknown): string {
  return toVaultError(cause).message;
}

/** The message for a reason key from import_vault_deals (unknown reasons get the generic text). */
export function importReasonMessage(reason: unknown): string {
  return isVaultErrorKey(reason) ? VAULT_ERROR_MESSAGES[reason] : VAULT_ERROR_MESSAGES.unknown;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------
const COLUMNS =
  "id, organization_id, created_by, calculator_type, title, inputs, results, tags, client_id, created_at, updated_at";

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A database row as a VaultDeal, or null if the row is not usable. */
export function toVaultDeal(raw: unknown): VaultDeal | null {
  if (!isPlainObject(raw)) return null;
  const id = asString(raw.id);
  const calculatorType = asString(raw.calculator_type);
  const title = asString(raw.title);
  const createdAt = asString(raw.created_at);
  if (!id || !calculatorType || !title || !createdAt) return null;
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === "string") : [];
  return {
    id,
    organization_id: asString(raw.organization_id),
    created_by: asString(raw.created_by),
    calculator_type: calculatorType,
    title,
    inputs: isPlainObject(raw.inputs) ? raw.inputs : {},
    results: isPlainObject(raw.results) ? raw.results : {},
    tags,
    created_at: createdAt,
    updated_at: asString(raw.updated_at) ?? createdAt,
  };
}

function firstRow(data: unknown): unknown {
  return Array.isArray(data) ? data[0] : data;
}

// ---------------------------------------------------------------------------
// Database calls
// ---------------------------------------------------------------------------
function client() {
  if (!supabase) throw new VaultError("not_configured");
  return supabase;
}

async function callRpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client().rpc(fn, args);
  } catch (cause) {
    throw toVaultError(cause);
  }
  if (result.error) throw toVaultError(result.error);
  return result.data;
}

function dealFrom(data: unknown): VaultDeal {
  const deal = toVaultDeal(firstRow(data));
  if (!deal) throw new VaultError("unknown");
  return deal;
}

/** Rows per request; Supabase returns at most 1000 rows per request by default. */
const PAGE_SIZE = 1000;
/** Enough pages for the organization cap (2000) with room to spare. */
const MAX_PAGES = 5;

/**
 * Deals in one vault, newest first: the person's Personal vault (organizationId
 * null) or one organization's vault. RLS returns only what the person may see.
 */
export async function listVaultDeals(organizationId: string | null, userId: string): Promise<VaultDeal[]> {
  const deals: VaultDeal[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    let result: { data: unknown; error: unknown };
    try {
      const base = client().from("vault_deals").select(COLUMNS);
      const scoped = organizationId
        ? base.eq("organization_id", organizationId)
        : base.is("organization_id", null).eq("created_by", userId);
      result = await scoped
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
    } catch (cause) {
      throw toVaultError(cause);
    }
    if (result.error) throw toVaultError(result.error);
    const rows = Array.isArray(result.data) ? result.data : [];
    for (const row of rows) {
      const deal = toVaultDeal(row);
      if (deal) deals.push(deal);
    }
    if (rows.length < PAGE_SIZE) break;
  }
  return deals;
}

/** One deal by id, as RLS lets this person see it (Phase 140C: the latest copy before a change). */
export async function getVaultDeal(id: string): Promise<VaultDeal> {
  let result: { data: unknown; error: unknown };
  try {
    result = await client().from("vault_deals").select(COLUMNS).eq("id", id).maybeSingle();
  } catch (cause) {
    throw toVaultError(cause);
  }
  if (result.error) throw toVaultError(result.error);
  const deal = toVaultDeal(result.data);
  if (!deal) throw new VaultError("not_found");
  return deal;
}

export type NewVaultDeal = {
  organizationId: string | null;
  calculatorType: string;
  title: string;
  inputs: Record<string, unknown>;
  results: Record<string, unknown>;
  tags?: string[];
};

export async function createVaultDeal(deal: NewVaultDeal): Promise<VaultDeal> {
  return dealFrom(await callRpc("create_vault_deal", {
    p_organization_id: deal.organizationId,
    p_calculator_type: deal.calculatorType,
    p_title: deal.title,
    p_inputs: deal.inputs,
    p_results: deal.results,
    p_tags: deal.tags ?? [],
  }));
}

export type VaultDealChanges = {
  title?: string;
  tags?: string[];
  inputs?: Record<string, unknown>;
  results?: Record<string, unknown>;
};

/** Only the fields given are sent; the database keeps the others as they are. */
export async function updateVaultDeal(id: string, changes: VaultDealChanges): Promise<VaultDeal> {
  const args: Record<string, unknown> = { p_id: id };
  if (changes.title !== undefined) args.p_title = changes.title;
  if (changes.tags !== undefined) args.p_tags = changes.tags;
  if (changes.inputs !== undefined) args.p_inputs = changes.inputs;
  if (changes.results !== undefined) args.p_results = changes.results;
  return dealFrom(await callRpc("update_vault_deal", args));
}

export async function deleteVaultDeal(id: string): Promise<void> {
  await callRpc("delete_vault_deal", { p_id: id });
}

// ---------------------------------------------------------------------------
// Import from this browser
// ---------------------------------------------------------------------------
export type ImportFailure = {
  /** The deal's id in this browser, if it had one. */
  clientId: string | null;
  title: string | null;
  reason: VaultErrorKey;
  message: string;
};

export type ImportBatchResult = {
  imported: number;
  skipped: number;
  failed: number;
  failures: Array<{ index: number; clientId: string | null; reason: VaultErrorKey }>;
};

function asCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

/** One call to import_vault_deals (at most IMPORT_BATCH_SIZE deals). */
export async function importVaultDeals(deals: Record<string, unknown>[]): Promise<ImportBatchResult> {
  const row = firstRow(await callRpc("import_vault_deals", { p_deals: deals }));
  if (!isPlainObject(row)) throw new VaultError("unknown");
  const failures = (Array.isArray(row.failures) ? row.failures : []).flatMap((raw) => {
    if (!isPlainObject(raw)) return [];
    const index = typeof raw.index === "number" ? raw.index : -1;
    const reason = isVaultErrorKey(raw.reason) ? raw.reason : "unknown";
    return [{ index, clientId: asString(raw.client_id), reason }];
  });
  return {
    imported: asCount(row.imported_count),
    skipped: asCount(row.skipped_count),
    failed: asCount(row.failed_count),
    failures,
  };
}

/**
 * Turns what this browser stored into what import_vault_deals expects. The old
 * local id becomes client_id, so importing twice never makes a second copy.
 * share_token is dropped (Phase 118 makes real share links). Items without a
 * usable id are not sent: they are reported as failed instead.
 */
export function prepareLocalImport(raw: unknown[]): {
  items: Record<string, unknown>[];
  titles: Array<string | null>;
  malformed: ImportFailure[];
} {
  const items: Record<string, unknown>[] = [];
  const titles: Array<string | null> = [];
  const malformed: ImportFailure[] = [];
  for (const entry of raw) {
    const title = isPlainObject(entry) ? asString(entry.title) : null;
    const id = isPlainObject(entry) ? asString(entry.id)?.trim() ?? "" : "";
    if (!isPlainObject(entry) || !id || id.length > CLIENT_ID_MAX) {
      malformed.push({ clientId: id || null, title, reason: "invalid_deal", message: VAULT_ERROR_MESSAGES.invalid_deal });
      continue;
    }
    items.push({
      client_id: id,
      calculator_type: entry.calculator_type,
      title: entry.title,
      inputs: entry.inputs,
      results: entry.results,
      tags: entry.tags,
      created_at: entry.created_at,
    });
    titles.push(title);
  }
  return { items, titles, malformed };
}

export type ImportSummary = {
  /** Deals found in this browser. */
  found: number;
  imported: number;
  /** Already in the cloud Vault (imported before): nothing was added. */
  skipped: number;
  failed: number;
  failures: ImportFailure[];
  /** Set when a call failed part-way; deals after that point were not sent. */
  error: string | null;
  notSent: number;
};

/** True when everything found is now in the cloud Vault (imported now or before). */
export function importFullySucceeded(summary: ImportSummary): boolean {
  return summary.error === null && summary.failed === 0 && summary.notSent === 0
    && summary.imported + summary.skipped === summary.found;
}

/** Imports everything found in this browser into the Personal vault, in batches. Never deletes local data. */
export async function importLocalDeals(raw: unknown[]): Promise<ImportSummary> {
  const { items, titles, malformed } = prepareLocalImport(raw);
  const summary: ImportSummary = {
    found: raw.length,
    imported: 0,
    skipped: 0,
    failed: malformed.length,
    failures: [...malformed],
    error: null,
    notSent: 0,
  };
  for (let start = 0; start < items.length; start += IMPORT_BATCH_SIZE) {
    const batch = items.slice(start, start + IMPORT_BATCH_SIZE);
    try {
      const result = await importVaultDeals(batch);
      summary.imported += result.imported;
      summary.skipped += result.skipped;
      summary.failed += result.failed;
      for (const failure of result.failures) {
        const sent = batch[failure.index] as Record<string, unknown> | undefined;
        summary.failures.push({
          clientId: failure.clientId ?? asString(sent?.client_id),
          title: titles[start + failure.index] ?? null,
          reason: failure.reason,
          message: importReasonMessage(failure.reason),
        });
      }
    } catch (cause) {
      summary.error = vaultErrorMessage(cause);
      summary.notSent = items.length - start;
      break;
    }
  }
  return summary;
}
