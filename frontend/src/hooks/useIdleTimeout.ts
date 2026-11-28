import { useCallback, useEffect, useRef, useState } from "react";
import {
  ACTIVITY_THROTTLE_MS,
  busySince,
  holdUntilFor,
  IDLE_CHECK_INTERVAL_MS,
  IDLE_LIMIT_MS,
  IDLE_WARNING_MS,
  idlePhase,
  readActivity,
  readHold,
  writeActivity,
  writeHold,
  type IdlePhase,
} from "../lib/idle";

/** Events that mean a person is using the page. Mouse movement alone does not count. */
export const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;

type Options = {
  /** One clock per Supabase session, shared by every tab of that session. */
  sessionKey: string;
  onExpire: () => void;
  limitMs?: number;
  warningMs?: number;
};

/**
 * Watches for inactivity across all tabs of a session. Returns the current phase
 * and `staySignedIn`, which is the only way to close the warning: activity on the
 * page while the warning is open does not count, so a stray key press cannot
 * dismiss it without the person seeing it.
 */
export function useIdleTimeout({ sessionKey, onExpire, limitMs = IDLE_LIMIT_MS, warningMs = IDLE_WARNING_MS }: Options) {
  const [phase, setPhase] = useState<IdlePhase>({ kind: "active" });
  const onExpireRef = useRef(onExpire);
  const lastWriteRef = useRef(0);
  const expiredRef = useRef(false);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  const evaluate = useCallback((now: number): IdlePhase => {
    const hold = holdUntilFor(now, busySince());
    if (hold !== null) writeHold(sessionKey, hold);
    let last = readActivity(sessionKey);
    if (last === null) {
      // First look at this session (fresh sign-in): start the clock now.
      writeActivity(sessionKey, now);
      last = now;
    }
    return idlePhase({ now, lastActivity: last, holdUntil: readHold(sessionKey), limitMs, warningMs });
  }, [sessionKey, limitMs, warningMs]);

  const check = useCallback(() => {
    if (expiredRef.current) return;
    const next = evaluate(Date.now());
    if (next.kind === "expired") {
      expiredRef.current = true;
      setPhase(next);
      onExpireRef.current();
      return;
    }
    setPhase((previous) => {
      if (previous.kind !== next.kind) return next;
      if (next.kind === "warning" && previous.kind === "warning" && previous.secondsLeft !== next.secondsLeft) return next;
      return previous;
    });
  }, [evaluate]);

  /**
   * Passive activity. The stored clock is checked first, so after a laptop wakes
   * from sleep the first key press cannot rescue a session that already ran out.
   */
  const recordActivity = useCallback(() => {
    if (expiredRef.current) return;
    const now = Date.now();
    if (evaluate(now).kind !== "active") {
      check();
      return;
    }
    if (now - lastWriteRef.current < ACTIVITY_THROTTLE_MS) return;
    lastWriteRef.current = now;
    writeActivity(sessionKey, now);
  }, [evaluate, check, sessionKey]);

  const staySignedIn = useCallback(() => {
    if (expiredRef.current) return;
    const now = Date.now();
    if (evaluate(now).kind === "expired") {
      check();
      return;
    }
    lastWriteRef.current = now;
    writeActivity(sessionKey, now);
    check();
  }, [evaluate, check, sessionKey]);

  useEffect(() => {
    expiredRef.current = false;
    lastWriteRef.current = 0;
    check();
    const interval = window.setInterval(check, IDLE_CHECK_INTERVAL_MS);
    const listenerOptions = { capture: true, passive: true } as const;
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, recordActivity, listenerOptions);
    // Becoming visible or focused is not activity; it only re-checks the clock (wake from sleep).
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    // Another tab recorded activity or pressed "Stay signed in".
    window.addEventListener("storage", check);
    return () => {
      window.clearInterval(interval);
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, recordActivity, listenerOptions);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("storage", check);
    };
  }, [check, recordActivity]);

  return { phase, staySignedIn };
}
