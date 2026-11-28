import { useCallback, useContext, useEffect, useMemo } from "react";
import {
  CLOUD_COMPARE_STORAGE_KEY,
  COMPARE_STORAGE_KEY,
  useLocalVault,
  type VaultDeal,
} from "./localVault";
import { PERSONAL_SCOPE, VaultContext, type VaultScopeOption } from "./useCloudVault";
import type { VaultDealChanges } from "../../../lib/vault";

// The browser-only store and its keys stay importable from here, as before.
export {
  CLOUD_COMPARE_STORAGE_KEY,
  COMPARE_STORAGE_KEY,
  DEALS_STORAGE_KEY,
  VAULT_BACKUP_STORAGE_KEY,
  clearVaultFromDevice,
  readLocalDealsRaw,
  readVaultDeals,
  type VaultDeal,
} from "./localVault";
export { PERSONAL_SCOPE, VAULT_SCOPE_STORAGE_KEY, type VaultScopeOption } from "./useCloudVault";

export type VaultApi = {
  /** "cloud": signed in, deals live in the account. "local": signed out, deals live in this browser. */
  mode: "local" | "cloud";
  /** The deals of the chosen scope (cloud) or of this browser (local). */
  deals: VaultDeal[];
  /** True while the session or the deals are still loading. */
  loading: boolean;
  error: string | null;
  listDeals: () => VaultDeal[];
  /** Saves into the given scope, or the chosen one. Local mode: always this browser. */
  saveDeal: (
    calculatorType: string,
    inputs: Record<string, unknown>,
    results: Record<string, unknown>,
    scope?: string,
  ) => Promise<VaultDeal>;
  deleteDeal: (id: string) => Promise<void>;
  updateDeal: (id: string, changes: Pick<VaultDealChanges, "title" | "tags">) => Promise<void>;
  duplicateDeal: (id: string) => Promise<VaultDeal>;
  /** Browser-only Vault: the old local share token. Cloud: not available until Phase 118. */
  setShareToken: (id: string, token: string) => VaultDeal | undefined;
  /** "personal" or an organization id (always "personal" in local mode). */
  scope: string;
  setScope: (scope: string) => void;
  /** Personal plus my organizations (empty in local mode). */
  scopes: VaultScopeOption[];
  scopeLabel: (scope: string) => string;
  /** May I rename, re-tag or delete this deal? */
  canEdit: (deal: VaultDeal) => boolean;
  /** May I save new deals into this scope? */
  canCreateIn: (scope: string) => boolean;
  refresh: () => Promise<void>;
  /** The localStorage key holding the compare list for this mode. */
  compareKey: string;
};

const noScopes: VaultScopeOption[] = [];

/**
 * The Vault. Same names as in Phase 18, but every write now returns a Promise.
 * Signed in (inside <VaultProvider>): the cloud Vault. Signed out, or rendered
 * outside the provider: the browser-only Vault, unchanged.
 */
export function useVault(): VaultApi {
  const local = useLocalVault();
  const cloud = useContext(VaultContext);
  const activate = cloud?.activate;

  useEffect(() => {
    activate?.();
  }, [activate]);

  const localSave = local.saveDeal;
  const localDelete = local.deleteDeal;
  const localUpdate = local.updateDeal;
  const localDuplicate = local.duplicateDeal;

  const localApi = useMemo<VaultApi>(() => ({
    mode: "local",
    deals: local.deals,
    loading: cloud?.authLoading ?? false,
    error: local.error,
    listDeals: () => local.deals,
    saveDeal: async (calculatorType, inputs, results) => localSave(calculatorType, inputs, results),
    deleteDeal: async (id) => localDelete(id),
    updateDeal: async (id, changes) => localUpdate(id, changes),
    duplicateDeal: async (id) => localDuplicate(id),
    setShareToken: local.setShareToken,
    scope: PERSONAL_SCOPE,
    setScope: () => undefined,
    scopes: noScopes,
    scopeLabel: () => "This browser",
    canEdit: () => true,
    canCreateIn: () => true,
    refresh: async () => undefined,
    compareKey: COMPARE_STORAGE_KEY,
  }), [local.deals, local.error, local.setShareToken, cloud?.authLoading, localSave, localDelete, localUpdate, localDuplicate]);

  const cloudDeals = cloud?.deals;
  const listCloudDeals = useCallback(() => cloudDeals ?? [], [cloudDeals]);

  const cloudApi = useMemo<VaultApi | null>(() => {
    if (!cloud || cloud.mode !== "cloud") return null;
    return {
      mode: "cloud",
      deals: cloud.deals,
      loading: cloud.loading,
      error: cloud.error,
      listDeals: listCloudDeals,
      saveDeal: cloud.saveDeal,
      deleteDeal: cloud.deleteDeal,
      updateDeal: async (id, changes) => {
        await cloud.updateDeal(id, changes);
      },
      duplicateDeal: cloud.duplicateDeal,
      setShareToken: () => undefined,
      scope: cloud.scope,
      setScope: cloud.setScope,
      scopes: cloud.scopes,
      scopeLabel: cloud.scopeLabel,
      canEdit: cloud.canEdit,
      canCreateIn: cloud.canCreateIn,
      refresh: cloud.refresh,
      compareKey: CLOUD_COMPARE_STORAGE_KEY,
    };
  }, [cloud, listCloudDeals]);

  return cloudApi ?? localApi;
}
