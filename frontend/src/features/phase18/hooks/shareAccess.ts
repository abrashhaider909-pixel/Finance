import { can } from "../../../lib/permissions";
import { PERSONAL_SCOPE, type VaultScopeOption } from "./useCloudVault";
import type { VaultDeal } from "./localVault";

/**
 * Who may share (Phase 118). The database decides; this only decides what to show.
 *   Personal: signed in (the cloud Vault only ever lists my own personal deals).
 *   Organization: my role there has create_share_link (owners and admins).
 * Browser-only (signed-out) deals cannot be shared.
 */

export const SHARE_SIGN_IN = "Sign in to share deals.";
export const SHARE_ORG_ONLY = "Only owners and admins can share organization deals.";

export function canShareInScope(mode: "local" | "cloud", scope: string, scopes: VaultScopeOption[]): boolean {
  if (mode !== "cloud") return false;
  if (scope === PERSONAL_SCOPE) return true;
  return can(scopes.find((option) => option.id === scope)?.role ?? null, "create_share_link");
}

export function canShareDeal(
  mode: "local" | "cloud",
  deal: Pick<VaultDeal, "organization_id">,
  scopes: VaultScopeOption[],
): boolean {
  return canShareInScope(mode, deal.organization_id ?? PERSONAL_SCOPE, scopes);
}

/** Why sharing is off here, or null when it is allowed. */
export function shareBlockedReason(mode: "local" | "cloud", scope: string, scopes: VaultScopeOption[]): string | null {
  if (mode !== "cloud") return SHARE_SIGN_IN;
  return canShareInScope(mode, scope, scopes) ? null : SHARE_ORG_ONLY;
}
