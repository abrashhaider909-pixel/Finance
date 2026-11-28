import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useAuth } from "../../../context/AuthContext";
import { useOrganizations } from "../../../hooks/useOrganizations";
import { supabase } from "../../../lib/supabaseClient";
import { can, type OrgRole } from "../../../lib/permissions";
import type { Organization } from "../../../lib/organizations";
import {
  createVaultDeal,
  deleteVaultDeal,
  listVaultDeals,
  updateVaultDeal,
  vaultErrorMessage,
  VaultError,
  type VaultDealChanges,
} from "../../../lib/vault";
import { CLOUD_COMPARE_STORAGE_KEY, type VaultDeal } from "./localVault";

/**
 * The cloud Vault for the signed-in person (Phase 117), shared by every page
 * through one provider, so a calculator page loads the Vault once even though
 * the calculator and its action bar both use it.
 *
 * Nothing is loaded until the first component calls useVault() (activate). Then
 * the deals of the chosen scope are loaded once per person and scope; saves,
 * edits and deletes update that list in place. The organizations list (for the
 * scope picker and the permissions) is loaded the same lazy way.
 */

export const PERSONAL_SCOPE = "personal";
export const VAULT_SCOPE_STORAGE_KEY = "noorfinance-vault-scope";

export type VaultScopeOption = {
  /** "personal" or an organization id. */
  id: string;
  label: string;
  /** My role there (null for Personal). */
  role: OrgRole | null;
  /** May I save deals there (edit_vault)? */
  canCreate: boolean;
};

export type CloudVaultContextValue = {
  /** "cloud" when someone is signed in, else "local" (the browser-only Vault). */
  mode: "local" | "cloud";
  authLoading: boolean;
  activate: () => void;
  scope: string;
  setScope: (scope: string) => void;
  scopes: VaultScopeOption[];
  organizationsLoading: boolean;
  deals: VaultDeal[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  saveDeal: (
    calculatorType: string,
    inputs: Record<string, unknown>,
    results: Record<string, unknown>,
    scope?: string,
  ) => Promise<VaultDeal>;
  updateDeal: (id: string, changes: VaultDealChanges) => Promise<VaultDeal>;
  deleteDeal: (id: string) => Promise<void>;
  duplicateDeal: (id: string) => Promise<VaultDeal>;
  canEdit: (deal: VaultDeal) => boolean;
  canCreateIn: (scope: string) => boolean;
  scopeLabel: (scope: string) => string;
};

export const VaultContext = createContext<CloudVaultContextValue | null>(null);

function readStoredScope(): string {
  try {
    const stored = window.localStorage.getItem(VAULT_SCOPE_STORAGE_KEY);
    return stored && stored.length <= 100 ? stored : PERSONAL_SCOPE;
  } catch {
    return PERSONAL_SCOPE;
  }
}

function storeScope(scope: string): void {
  try {
    window.localStorage.setItem(VAULT_SCOPE_STORAGE_KEY, scope);
  } catch {
    // Storage blocked: the choice simply is not remembered.
  }
}

function removeFromCloudCompare(id: string): void {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(CLOUD_COMPARE_STORAGE_KEY) ?? "[]");
    if (Array.isArray(stored)) {
      window.localStorage.setItem(
        CLOUD_COMPARE_STORAGE_KEY,
        JSON.stringify(stored.filter((value) => typeof value === "string" && value !== id)),
      );
    }
  } catch {
    // A damaged compare list is reset by the Compare page.
  }
}

/** Reports useOrganizations() up to the provider. Rendered only once the Vault is in use. */
function OrganizationsBridge({ onChange }: { onChange: (orgs: Organization[], loading: boolean) => void }) {
  const { organizations, loading } = useOrganizations();
  const signature = organizations.map((org) => `${org.id}:${org.role}:${org.name}`).join("|");
  const latest = useRef(organizations);
  latest.current = organizations;
  useEffect(() => {
    onChange(latest.current, loading);
  }, [signature, loading, onChange]);
  return null;
}

type LoadState = { key: string | null; deals: VaultDeal[]; error: string | null; loading: boolean };

export function VaultProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const cloud = Boolean(userId && supabase);
  const [active, setActive] = useState(false);
  const [scope, setScopeState] = useState(readStoredScope);
  const [orgs, setOrgs] = useState<{ for: string | null; list: Organization[]; loading: boolean }>(
    { for: null, list: [], loading: true },
  );
  const [state, setState] = useState<LoadState>({ key: null, deals: [], error: null, loading: false });
  const requestId = useRef(0);

  const key = cloud ? `${userId}:${scope}` : null;
  const activate = useCallback(() => setActive(true), []);

  const setScope = useCallback((next: string) => {
    setScopeState(next);
    storeScope(next);
  }, []);

  const onOrganizations = useCallback((list: Organization[], loading: boolean) => {
    setOrgs({ for: userId, list, loading });
  }, [userId]);

  const orgsReady = orgs.for === userId && !orgs.loading;
  const myOrgs = useMemo(() => (orgs.for === userId ? orgs.list : []), [orgs, userId]);

  // A remembered organization I no longer belong to falls back to Personal.
  useEffect(() => {
    if (!cloud || !orgsReady || scope === PERSONAL_SCOPE) return;
    if (!myOrgs.some((org) => org.id === scope)) setScope(PERSONAL_SCOPE);
  }, [cloud, orgsReady, scope, myOrgs, setScope]);

  const roleIn = useCallback(
    (orgId: string | null | undefined): OrgRole | null => myOrgs.find((org) => org.id === orgId)?.role ?? null,
    [myOrgs],
  );

  const load = useCallback(async () => {
    if (!cloud || !userId) return;
    const current = ++requestId.current;
    const loadKey = `${userId}:${scope}`;
    setState((previous) => ({
      key: loadKey,
      deals: previous.key === loadKey ? previous.deals : [],
      error: null,
      loading: true,
    }));
    try {
      const deals = await listVaultDeals(scope === PERSONAL_SCOPE ? null : scope, userId);
      if (current !== requestId.current) return;
      setState({ key: loadKey, deals, error: null, loading: false });
    } catch (cause) {
      if (current !== requestId.current) return;
      setState({ key: loadKey, deals: [], error: vaultErrorMessage(cause), loading: false });
    }
  }, [cloud, userId, scope]);

  useEffect(() => {
    if (active && cloud) void load();
    return () => {
      requestId.current += 1;
    };
  }, [active, cloud, load]);

  const fresh = key !== null && state.key === key;
  const deals = fresh ? state.deals : [];

  /** Apply a change to the loaded list, but only if it is still the list for that scope. */
  const patchList = useCallback((dealScope: string, change: (deals: VaultDeal[]) => VaultDeal[]) => {
    const target = `${userId}:${dealScope}`;
    setState((previous) => (previous.key === target ? { ...previous, deals: change(previous.deals) } : previous));
  }, [userId]);

  const scopeOf = (deal: Pick<VaultDeal, "organization_id">) => deal.organization_id ?? PERSONAL_SCOPE;

  const canCreateIn = useCallback(
    (target: string) => target === PERSONAL_SCOPE || can(roleIn(target), "edit_vault"),
    [roleIn],
  );

  const canEdit = useCallback((deal: VaultDeal) => {
    if (!userId) return false;
    if (!deal.organization_id) return deal.created_by === userId;
    const role = roleIn(deal.organization_id);
    return can(role, "manage_vault") || (deal.created_by === userId && can(role, "edit_vault"));
  }, [roleIn, userId]);

  const findDeal = useCallback((id: string) => deals.find((deal) => deal.id === id), [deals]);

  const saveDeal = useCallback<CloudVaultContextValue["saveDeal"]>(async (calculatorType, inputs, results, target) => {
    const into = target ?? scope;
    const deal = await createVaultDeal({
      organizationId: into === PERSONAL_SCOPE ? null : into,
      calculatorType,
      title: `${calculatorType} - ${new Date().toLocaleDateString()}`,
      inputs,
      results,
    });
    patchList(into, (current) => [deal, ...current.filter((item) => item.id !== deal.id)]);
    return deal;
  }, [scope, patchList]);

  const updateDeal = useCallback<CloudVaultContextValue["updateDeal"]>(async (id, changes) => {
    const deal = await updateVaultDeal(id, changes);
    patchList(scopeOf(deal), (current) => current.map((item) => (item.id === deal.id ? deal : item)));
    return deal;
  }, [patchList]);

  const deleteDeal = useCallback<CloudVaultContextValue["deleteDeal"]>(async (id) => {
    const known = findDeal(id);
    await deleteVaultDeal(id);
    removeFromCloudCompare(id);
    patchList(known ? scopeOf(known) : scope, (current) => current.filter((item) => item.id !== id));
  }, [findDeal, patchList, scope]);

  const duplicateDeal = useCallback<CloudVaultContextValue["duplicateDeal"]>(async (id) => {
    const original = findDeal(id);
    if (!original) throw new VaultError("not_found");
    const into = scopeOf(original);
    const copy = await createVaultDeal({
      organizationId: original.organization_id ?? null,
      calculatorType: original.calculator_type,
      title: `${original.title} (Copy)`.slice(0, 200),
      inputs: original.inputs,
      results: original.results,
      tags: original.tags ?? [],
    });
    patchList(into, (current) => [copy, ...current]);
    return copy;
  }, [findDeal, patchList]);

  const scopes = useMemo<VaultScopeOption[]>(() => [
    { id: PERSONAL_SCOPE, label: "Personal", role: null, canCreate: true },
    ...myOrgs.map((org) => ({ id: org.id, label: org.name, role: org.role, canCreate: can(org.role, "edit_vault") })),
  ], [myOrgs]);

  const scopeLabel = useCallback((target: string) => (
    target === PERSONAL_SCOPE ? "Personal" : myOrgs.find((org) => org.id === target)?.name ?? "Organization"
  ), [myOrgs]);

  const value = useMemo<CloudVaultContextValue>(() => ({
    mode: cloud ? "cloud" : "local",
    authLoading,
    activate,
    scope: cloud ? scope : PERSONAL_SCOPE,
    setScope,
    scopes,
    organizationsLoading: cloud && !orgsReady,
    deals,
    loading: authLoading || (cloud && active && (!fresh || state.loading)),
    error: fresh ? state.error : null,
    refresh: load,
    saveDeal,
    updateDeal,
    deleteDeal,
    duplicateDeal,
    canEdit,
    canCreateIn,
    scopeLabel,
  }), [
    cloud, authLoading, activate, scope, setScope, scopes, orgsReady, deals, active, fresh, state.loading,
    state.error, load, saveDeal, updateDeal, deleteDeal, duplicateDeal, canEdit, canCreateIn, scopeLabel,
  ]);

  return (
    <VaultContext.Provider value={value}>
      {active && cloud ? <OrganizationsBridge onChange={onOrganizations} /> : null}
      {children}
    </VaultContext.Provider>
  );
}
