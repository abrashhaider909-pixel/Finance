import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSupabaseConfigurationError, supabase, updateRememberSession } from "../lib/supabaseClient";
import { AUTH_PATHS, authRedirectUrl } from "../lib/authRedirect";
import { clearIdleSession, idleSessionKey } from "../lib/idle";
import { clearPendingInvite } from "../lib/organizations";
import { clearLegacyLicenceStorage } from "../lib/legacyLicence";
import { clearPlanCache } from "../lib/plan";

/** The session's Authenticator Assurance Level, recorded for one user. */
type AalState = { userId: string; current: string | null; next: string | null };

/**
 * "local" ends this browser's session only, "others" ends every other device and
 * keeps this one, "global" ends all of them. supabase-js defaults to "global",
 * so the scope is always passed explicitly.
 */
export type SignOutScope = "local" | "others" | "global";

type AuthContextValue = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  authError: string | null;
  configurationError: string | null;
  /** True while the assurance level of a signed-in session is not known yet. */
  aalChecking: boolean;
  /** True only for a person with a verified authenticator who has not entered a code this session. */
  mfaRequired: boolean;
  refreshAal: () => Promise<void>;
  /**
   * captchaToken is the Turnstile token, passed only when a site key is set.
   * Without one, every call sends exactly what it sent before CAPTCHA existed.
   */
  signUp: (email: string, password: string, captchaToken?: string) => Promise<boolean>;
  signIn: (email: string, password: string, remember?: boolean, captchaToken?: string) => Promise<void>;
  /** Defaults to "local" (this device only). */
  signOut: (scope?: SignOutScope) => Promise<void>;
  resendConfirmation: (email: string, captchaToken?: string) => Promise<void>;
  requestPasswordReset: (email: string, captchaToken?: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  changeEmail: (newEmail: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Adds captchaToken to Supabase options only when there is one. */
function withCaptcha<T extends object>(options: T, captchaToken?: string): T & { captchaToken?: string } {
  return captchaToken ? { ...options, captchaToken } : options;
}

function hasVerifiedFactor(user: User): boolean {
  return (user.factors ?? []).some((factor) => factor.status === "verified");
}

/**
 * Reads the level from the stored session (no network in the usual case).
 * If Supabase cannot answer, a person with a verified factor is treated as
 * needing a code and everyone else as not, so people without MFA are never blocked.
 */
async function readAal(fallbackUser: User): Promise<AalState> {
  const fallback: AalState = {
    userId: fallbackUser.id,
    current: null,
    next: hasVerifiedFactor(fallbackUser) ? "aal2" : null,
  };
  if (!supabase) return fallback;
  try {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data) return fallback;
    return { userId: fallbackUser.id, current: data.currentLevel, next: data.nextLevel };
  } catch {
    return fallback;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [aal, setAal] = useState<AalState | null>(null);
  const configurationError = getSupabaseConfigurationError();

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setAuthError(null);
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setAuthError(error.message);
        setLoading(false);
        return;
      }
      setSession(data.session);
      setUser(data.session?.user ?? null);
      setLoading(false);
    }).catch((cause: unknown) => {
      if (!active) return;
      setAuthError(cause instanceof Error ? cause.message : "Unable to restore your Supabase session.");
      setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Re-read the level whenever the signed-in user or their access token changes
  // (sign-in, token refresh, MFA_CHALLENGE_VERIFIED). Runs outside the
  // onAuthStateChange callback, so it cannot deadlock the Supabase auth lock.
  const userId = user?.id ?? null;
  const accessToken = session?.access_token ?? null;
  useEffect(() => {
    if (!user) {
      setAal(null);
      return;
    }
    let active = true;
    void readAal(user).then((next) => {
      if (active) setAal(next);
    });
    return () => {
      active = false;
    };
  }, [userId, accessToken]);

  async function refreshAal(): Promise<void> {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    const current = data.session;
    if (!current) {
      setAal(null);
      return;
    }
    setSession(current);
    setUser(current.user);
    setAal(await readAal(current.user));
  }

  async function signUp(email: string, password: string, captchaToken?: string): Promise<boolean> {
    if (!supabase) throw new Error(configurationError ?? "Supabase is not configured.");
    setAuthError(null);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: withCaptcha({ emailRedirectTo: authRedirectUrl(AUTH_PATHS.confirmed) }, captchaToken),
    });
    if (error) throw error;
    if (data.session) {
      setSession(data.session);
      setUser(data.session.user);
      return true;
    }
    return false;
  }

  async function signIn(email: string, password: string, remember = true, captchaToken?: string): Promise<void> {
    if (!supabase) throw new Error(configurationError ?? "Supabase is not configured.");
    setAuthError(null);
    const persistenceChanged = updateRememberSession(remember);
    if (persistenceChanged) {
      const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
      if (signOutError) throw signOutError;
    }
    const { data, error } = await supabase.auth.signInWithPassword(
      captchaToken ? { email, password, options: { captchaToken } } : { email, password },
    );
    if (error) throw error;
    setSession(data.session);
    setUser(data.user);
  }

  async function signOut(scope: SignOutScope = "local"): Promise<void> {
    if (!supabase) throw new Error(configurationError ?? "Supabase is not configured.");
    setAuthError(null);
    const signedOutUser = user;
    const signedOutToken = session?.access_token;
    const { error } = await supabase.auth.signOut({ scope });
    // Except for "others", supabase-js removes this browser's session even when the
    // server call fails, so the app treats this device as signed out either way.
    if (scope !== "others") {
      if (signedOutUser) clearIdleSession(idleSessionKey(signedOutToken, signedOutUser.id));
      // A saved invite link must not be picked up by the next person on this browser.
      clearPendingInvite();
      // The retired licence keys and the last person's plan must not stay behind either.
      clearLegacyLicenceStorage();
      clearPlanCache();
      setSession(null);
      setUser(null);
    }
    if (error) throw error;
  }

  async function resendConfirmation(email: string, captchaToken?: string): Promise<void> {
    if (!supabase) throw new Error(configurationError ?? "Supabase is not configured.");
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: withCaptcha({ emailRedirectTo: authRedirectUrl(AUTH_PATHS.confirmed) }, captchaToken),
    });
    if (error) throw error;
  }

  async function requestPasswordReset(email: string, captchaToken?: string): Promise<void> {
    if (!supabase) throw new Error(configurationError ?? "Supabase is not configured.");
    const { error } = await supabase.auth.resetPasswordForEmail(
      email,
      withCaptcha({ redirectTo: authRedirectUrl(AUTH_PATHS.resetPassword) }, captchaToken),
    );
    if (error) throw error;
  }

  async function updatePassword(password: string): Promise<void> {
    if (!supabase) throw new Error(configurationError ?? "Supabase is not configured.");
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    if (data.user) setUser(data.user);
  }

  async function changeEmail(newEmail: string): Promise<void> {
    if (!supabase) throw new Error(configurationError ?? "Supabase is not configured.");
    const { data, error } = await supabase.auth.updateUser(
      { email: newEmail },
      { emailRedirectTo: authRedirectUrl(AUTH_PATHS.confirmed) },
    );
    if (error) throw error;
    if (data.user) setUser(data.user);
  }

  const aalKnown = Boolean(user && aal?.userId === user.id);
  const aalChecking = Boolean(user) && !aalKnown;
  const mfaRequired = aalKnown && aal?.next === "aal2" && aal.current !== "aal2";

  const value = useMemo(
    () => ({
      user,
      session,
      loading,
      authError,
      configurationError,
      aalChecking,
      mfaRequired,
      refreshAal,
      signUp,
      signIn,
      signOut,
      resendConfirmation,
      requestPasswordReset,
      updatePassword,
      changeEmail,
    }),
    [user, session, loading, authError, configurationError, aalChecking, mfaRequired],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider.");
  return context;
}
