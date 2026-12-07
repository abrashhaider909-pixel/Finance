/**
 * CLIENTS-1: clients are Vault tags of the form "Client: {name}", one client per deal. Nothing new is
 * stored: the only writes are the existing updateDeal(id, { tags }) through useVault, so the saved
 * deal format and the database are unchanged. Share links never carry tags.
 */

import { isPrintable } from "./branding";

export const CLIENT_TAG_PREFIX = "Client: ";
export const CLIENT_NAME_MAX = 42;
/** The Vault's own limit (private.vault_tags_ok). */
export const TAGS_MAX = 20;

export type TaggedDeal = { id: string; tags?: string[] | null };

export const CLIENTS_TEXT = {
  title: "Clients",
  intro: "Group your saved Vault deals by client and download a PDF prepared for each client.",
  privacy:
    "Client names are saved with your deals in your NoorFinance account. Anyone in your organization who can see a deal can see its client name. Use a name only: never type ID numbers, phone numbers or other private details.",
  scope: (label: string) => `Showing deals in: ${label}. Change this in the Vault.`,
  branding: "If you have set up PDF branding, it is added to these PDFs too.",
  search: "Tip: type a client's name in the Vault search to see only their deals.",
  loading: "Loading your deals...",
  noDeals: "Save a calculation to the Vault first.",
  noClients: "No clients yet. Choose a saved deal below and type a client name to start.",
  clientDeals: (count: number) => `${count} ${count === 1 ? "deal" : "deals"}`,
  unassignedTitle: "Deals without a client",
  allAssigned: "Every deal has a client.",
  clientField: "Client name",
  renameField: (name: string) => `New name for ${name}`,
  buttons: {
    download: (name: string) => `Download PDF for ${name}`,
    remove: "Remove from client",
    add: "Add to client",
    rename: "Rename client",
  },
  noReport: "This deal type has no PDF report yet.",
  readOnly: "You cannot change this deal.",
  messages: {
    added: (name: string) => `Added to ${name}.`,
    removed: "Removed from the client.",
    renamed: (count: number) => `Renamed on ${count} ${count === 1 ? "deal" : "deals"}.`,
    renamedSome: (done: number, failed: number) => `Renamed on ${done} ${done === 1 ? "deal" : "deals"}. ${failed} could not be changed; try again.`,
    downloaded: "PDF downloaded.",
  },
  errors: {
    name: `Enter a client name of 1 to ${CLIENT_NAME_MAX} characters.`,
    comma: "A client name cannot contain a comma.",
    letters: "Use English letters, numbers and common punctuation only. The PDF font cannot print other letters yet.",
    tooManyTags: `This deal already has ${TAGS_MAX} tags. Remove one in the Vault first.`,
    save: "The change could not be saved. Try again.",
    download: "The PDF could not be made. Try again.",
  },
  card: {
    title: "Clients",
    body: "Group your saved deals by client and download PDFs prepared for each one (Pro plan).",
    link: "Open clients",
  },
} as const;

/** One message per broken rule; [] when the name is fine. */
export function clientNameErrors(name: string): string[] {
  const errors: string[] = [];
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > CLIENT_NAME_MAX) errors.push(CLIENTS_TEXT.errors.name);
  if (trimmed.includes(",")) errors.push(CLIENTS_TEXT.errors.comma);
  if (!isPrintable(trimmed) || /[\t\n\r]/.test(trimmed)) errors.push(CLIENTS_TEXT.errors.letters);
  return errors;
}

export function clientTag(name: string): string {
  return `${CLIENT_TAG_PREFIX}${name.trim()}`;
}

function isClientTag(tag: string): boolean {
  return tag.startsWith(CLIENT_TAG_PREFIX);
}

/** The deal's client name, or null. A malformed client tag counts as none. */
export function clientOf(deal: TaggedDeal): string | null {
  for (const tag of deal.tags ?? []) {
    if (!isClientTag(tag)) continue;
    const name = tag.slice(CLIENT_TAG_PREFIX.length).trim();
    if (name && clientNameErrors(name).length === 0) return name;
  }
  return null;
}

/** The tags with the client set to `name` (any old client tag replaced; every other tag kept, in order). */
export function withClient(tags: readonly string[] | null | undefined, name: string): { tags: string[] } | { error: string } {
  const errors = clientNameErrors(name);
  if (errors.length) return { error: errors[0] };
  const others = (tags ?? []).filter((tag) => !isClientTag(tag));
  if (others.length + 1 > TAGS_MAX) return { error: CLIENTS_TEXT.errors.tooManyTags };
  return { tags: [...others, clientTag(name)] };
}

/** The tags without any client tag (every other tag kept, in order). */
export function withoutClient(tags: readonly string[] | null | undefined): string[] {
  return (tags ?? []).filter((tag) => !isClientTag(tag));
}

/** Deals grouped by client (names sorted, case ignored), plus the deals without a client. */
export function groupByClient<T extends TaggedDeal>(deals: readonly T[]): { clients: Array<{ name: string; deals: T[] }>; unassigned: T[] } {
  const map = new Map<string, T[]>();
  const unassigned: T[] = [];
  for (const deal of deals) {
    const name = clientOf(deal);
    if (name === null) {
      unassigned.push(deal);
      continue;
    }
    map.set(name, [...(map.get(name) ?? []), deal]);
  }
  const clients = [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "en", { sensitivity: "base" }) || a.localeCompare(b))
    .map(([name, list]) => ({ name, deals: list }));
  return { clients, unassigned };
}
