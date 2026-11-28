/**
 * Inactivity sign-out: the settings, the activity clock shared by every tab,
 * and the "busy" rule.
 *
 * Everything is decided from timestamps (Date.now() compared with stored times),
 * never from how long a timer has run. Timers stop while a laptop sleeps and are
 * slowed down in background tabs, so a timestamp is the only reliable clock.
 */

export const DEFAULT_IDLE_MINUTES = 30;
export const MIN_IDLE_MINUTES = 5;
/** The warning dialog opens this long before the sign-out. */
export const IDLE_WARNING_MS = 60_000;
/** A running calculation or export postpones the sign-out for at most this long. */
export const BUSY_CAP_MS = 5 * 60_000;
/** A busy tab renews its hold this far ahead; if the tab dies, the hold lapses quickly. */
export const BUSY_HEARTBEAT_MS = 15_000;
/** Passive activity (keys, clicks, scrolling) is recorded at most this often per tab. */
export const ACTIVITY_THROTTLE_MS = 5_000;
export const IDLE_CHECK_INTERVAL_MS = 1_000;
export const IDLE_CHANNEL_NAME = "noorfinance-idle";

const ACTIVITY_KEY_PREFIX = "noorfinance-idle-activity:";
const HOLD_KEY_PREFIX = "noorfinance-idle-hold:";

/** Minutes from VITE_IDLE_TIMEOUT_MINUTES: 30 when unset or invalid, never below 5. */
export function resolveIdleLimitMs(raw: unknown): number {
  const minutes =
    typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
  const value = Number.isFinite(minutes) && minutes > 0 ? Math.max(minutes, MIN_IDLE_MINUTES) : DEFAULT_IDLE_MINUTES;
  return Math.round(value * 60_000);
}

export const IDLE_LIMIT_MS = resolveIdleLimitMs(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES);

/** Shown on /login after an idle sign-out. */
export function idleSignedOutMessage(limitMs: number): string {
  return `For your security, you were signed out after ${Math.round(limitMs / 60_000)} minutes without activity. Sign in again to continue.`;
}

export type IdlePhase =
  | { kind: "active" }
  | { kind: "warning"; secondsLeft: number }
  | { kind: "expired" };

/**
 * The sign-out time is the later of "last activity + limit" and "end of a busy
 * hold + warning", so a person always gets the full warning after a long job ends.
 */
export function idlePhase(input: {
  now: number;
  lastActivity: number;
  holdUntil?: number | null;
  limitMs: number;
  warningMs?: number;
}): IdlePhase {
  const warningMs = input.warningMs ?? IDLE_WARNING_MS;
  const deadline = Math.max(input.lastActivity + input.limitMs, (input.holdUntil ?? 0) + warningMs);
  const left = deadline - input.now;
  if (left <= 0) return { kind: "expired" };
  if (left <= warningMs) return { kind: "warning", secondsLeft: Math.ceil(left / 1000) };
  return { kind: "active" };
}

// ---- Busy rule: calculations and exports that are still running ----

const running = new Map<number, number>();
let nextBusyId = 0;

/** Marks work as running; call the returned function when it ends (safe to call twice). */
export function beginBusy(now: number = Date.now()): () => void {
  const id = ++nextBusyId;
  running.set(id, now);
  return () => {
    running.delete(id);
  };
}

/** Keeps the idle sign-out from cutting off `work` while it runs (up to BUSY_CAP_MS). */
export async function trackBusy<T>(work: Promise<T>): Promise<T> {
  const end = beginBusy();
  try {
    return await work;
  } finally {
    end();
  }
}

/** Start time of the oldest job still running in this tab, or null. */
export function busySince(): number | null {
  let oldest: number | null = null;
  for (const started of running.values()) if (oldest === null || started < oldest) oldest = started;
  return oldest;
}

/** How far a busy tab should hold off the sign-out right now, or null for no hold. */
export function holdUntilFor(now: number, since: number | null): number | null {
  if (since === null) return null;
  const cap = since + BUSY_CAP_MS;
  if (now >= cap) return null;
  return Math.min(cap, now + BUSY_HEARTBEAT_MS);
}

export function resetBusyForTests(): void {
  running.clear();
}

// ---- Shared clock in localStorage (one key per Supabase session) ----

/**
 * Identifies the Supabase session from the access token's `session_id` claim.
 * A new sign-in gets a new key, so an old timestamp never signs out a fresh session.
 */
export function idleSessionKey(accessToken: string | null | undefined, userId: string): string {
  try {
    const part = accessToken?.split(".")[1];
    if (part) {
      const payload: unknown = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
      const sessionId = (payload as { session_id?: unknown }).session_id;
      if (typeof sessionId === "string" && sessionId) return sessionId;
    }
  } catch {
    // Fall back to the user id below.
  }
  return `user:${userId}`;
}

function readNumber(key: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Only ever moves forward, so the newest activity in any tab wins. */
function writeLater(key: string, value: number): void {
  try {
    const current = readNumber(key);
    if (current === null || value > current) window.localStorage.setItem(key, String(value));
  } catch {
    // Storage blocked: this tab still works from its own checks.
  }
}

export const readActivity = (sessionKey: string) => readNumber(ACTIVITY_KEY_PREFIX + sessionKey);
export const writeActivity = (sessionKey: string, at: number) => writeLater(ACTIVITY_KEY_PREFIX + sessionKey, at);
export const readHold = (sessionKey: string) => readNumber(HOLD_KEY_PREFIX + sessionKey);
export const writeHold = (sessionKey: string, until: number) => writeLater(HOLD_KEY_PREFIX + sessionKey, until);

export function clearIdleSession(sessionKey: string): void {
  try {
    window.localStorage.removeItem(ACTIVITY_KEY_PREFIX + sessionKey);
    window.localStorage.removeItem(HOLD_KEY_PREFIX + sessionKey);
  } catch {
    // Nothing to clear.
  }
}

export type IdleMessage = { type: "idle-logout"; sessionKey: string };

/** BroadcastChannel when the browser has it; otherwise null (the shared clock still works). */
export function openIdleChannel(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(IDLE_CHANNEL_NAME);
  } catch {
    return null;
  }
}
