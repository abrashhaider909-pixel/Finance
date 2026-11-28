import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { listMyOrganizations, orgErrorMessage, type Organization } from "../lib/organizations";

export type OrganizationsState = {
  organizations: Organization[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

/** The signed-in person's organizations. Separate from useAccount on purpose. */
export function useOrganizations(): OrganizationsState {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++requestId.current;
    if (!userId) {
      setOrganizations([]);
      setError(null);
      setLoadedFor(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await listMyOrganizations(userId);
      if (current !== requestId.current) return;
      setOrganizations(next);
    } catch (cause) {
      if (current !== requestId.current) return;
      setOrganizations([]);
      setError(orgErrorMessage(cause));
    } finally {
      if (current === requestId.current) {
        setLoadedFor(userId);
        setLoading(false);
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

  // Only trust results fetched for the person signed in right now.
  const fresh = userId !== null && loadedFor === userId;
  return {
    organizations: fresh ? organizations : [],
    loading: authLoading || loading || (userId !== null && !fresh),
    error: fresh ? error : null,
    refresh,
  };
}
