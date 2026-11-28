import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getSupabaseConfigurationError, supabase } from "../lib/supabaseClient";

/**
 * The single place the app reads "who am I".
 *
 * Identity (id, email, verified) comes from the Supabase session. The profile
 * row adds account details only. Plan, billing and role data are deliberately
 * NOT read here: plans come from useLicense today and from subscriptions later.
 */
export type AccountStatus = "active" | "suspended";

export type AccountProfile = {
  fullName: string | null;
  status: AccountStatus;
  createdAt: string | null;
  updatedAt: string | null;
};

export type Account = {
  userId: string | null;
  email: string | null;
  emailVerified: boolean;
  profile: AccountProfile | null;
  /** Full name when set, otherwise the email. */
  displayName: string | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

type ProfileRow = {
  id: string;
  full_name: string | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export const ACCOUNT_PROFILE_COLUMNS = "id,full_name,status,created_at,updated_at";

function toProfile(row: ProfileRow): AccountProfile {
  const fullName = typeof row.full_name === "string" && row.full_name.trim() ? row.full_name.trim() : null;
  return {
    fullName,
    // Anything unexpected is treated as suspended, never as active.
    status: row.status === "active" ? "active" : "suspended",
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export function useAccount(): Account {
  const { user, loading: authLoading } = useAuth();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const requestId = useRef(0);
  const userId = user?.id ?? null;

  const refresh = useCallback(async () => {
    const currentRequest = ++requestId.current;
    if (!userId) {
      setProfile(null);
      setError(null);
      setLoadedFor(null);
      setProfileLoading(false);
      return;
    }
    if (!supabase) {
      setProfile(null);
      setError(getSupabaseConfigurationError() ?? "Supabase is not configured.");
      setLoadedFor(userId);
      setProfileLoading(false);
      return;
    }

    setProfileLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from("profiles")
        .select(ACCOUNT_PROFILE_COLUMNS)
        .eq("id", userId)
        .maybeSingle();
      if (currentRequest !== requestId.current) return;
      if (fetchError) {
        setProfile(null);
        setError(fetchError.message || "Unable to load your account.");
      } else {
        // No row yet is not an error: the account still works from the session.
        setProfile(data ? toProfile(data as ProfileRow) : null);
      }
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setProfile(null);
      setError(cause instanceof Error ? cause.message : "Unable to load your account.");
    } finally {
      if (currentRequest === requestId.current) {
        setLoadedFor(userId);
        setProfileLoading(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    if (authLoading) return;
    void refresh();
    return () => {
      requestId.current += 1;
    };
  }, [authLoading, refresh]);

  const email = user?.email ?? null;
  // Only trust results fetched for the user who is signed in right now.
  const current = userId !== null && loadedFor === userId;
  const currentProfile = current ? profile : null;
  return {
    userId,
    email,
    emailVerified: Boolean(user?.email_confirmed_at),
    profile: currentProfile,
    displayName: currentProfile?.fullName ?? email,
    loading: authLoading || profileLoading || (userId !== null && !current),
    error: current ? error : null,
    refresh,
  };
}
