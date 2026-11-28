import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useIdleTimeout } from "../hooks/useIdleTimeout";
import { IDLE_LIMIT_MS, idleSessionKey, openIdleChannel, type IdleMessage } from "../lib/idle";
import { announceSignedOut } from "./DeviceDataNotice";

export const IDLE_LOGIN_PATH = "/login?reason=idle";

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

/**
 * Signs a person out of this device after IDLE_LIMIT_MS without activity in any
 * tab, with a warning one minute before. People who are signed out are not tracked.
 * Stays mounted while signed out so it can still send the person to /login.
 */
export default function IdleSessionGuard({ limitMs = IDLE_LIMIT_MS }: { limitMs?: number }) {
  const { user, session, signOut } = useAuth();
  const navigate = useNavigate();
  const sessionKey = user ? idleSessionKey(session?.access_token, user.id) : null;
  const sessionKeyRef = useRef(sessionKey);
  const leavingRef = useRef<string | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    if (sessionKey) sessionKeyRef.current = sessionKey;
  }, [sessionKey]);

  const endSession = useCallback(async (key: string, reason: "idle" | "manual", broadcast: boolean) => {
    if (leavingRef.current === key) return;
    leavingRef.current = key;
    if (broadcast) channelRef.current?.postMessage({ type: "idle-logout", sessionKey: key } satisfies IdleMessage);
    try {
      await signOut("local");
    } catch {
      // supabase-js removes the local session even when the server call fails.
    }
    navigate(reason === "idle" ? IDLE_LOGIN_PATH : "/login", { replace: true });
    announceSignedOut();
  }, [navigate, signOut]);

  // Another tab of the same session timed out first.
  useEffect(() => {
    const channel = openIdleChannel();
    channelRef.current = channel;
    if (!channel) return;
    channel.onmessage = (event: MessageEvent<IdleMessage>) => {
      const message = event.data;
      if (message?.type === "idle-logout" && message.sessionKey === sessionKeyRef.current) {
        void endSession(message.sessionKey, "idle", false);
      }
    };
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [endSession]);

  if (!sessionKey) return null;
  return (
    <IdleWatcher
      key={sessionKey}
      sessionKey={sessionKey}
      limitMs={limitMs}
      onExpire={() => void endSession(sessionKey, "idle", true)}
      onLogOutNow={() => void endSession(sessionKey, "manual", true)}
    />
  );
}

function IdleWatcher({ sessionKey, limitMs, onExpire, onLogOutNow }: {
  sessionKey: string;
  limitMs: number;
  onExpire: () => void;
  onLogOutNow: () => void;
}) {
  const { phase, staySignedIn } = useIdleTimeout({ sessionKey, limitMs, onExpire });
  if (phase.kind !== "warning") return null;
  const minutes = Math.round(limitMs / 60_000);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="idle-warning-title"
      aria-describedby="idle-warning-description"
      className="paywall-backdrop"
    >
      <section className="paywall-dialog">
        <p className="eyebrow">STILL THERE?</p>
        <h2 id="idle-warning-title">You will be signed out soon</h2>
        <p id="idle-warning-description">
          For your security, you are signed out after {minutes} minutes without activity.
        </p>
        <p role="timer" aria-live="off">
          Signing out in <strong>{formatCountdown(phase.secondsLeft)}</strong>
        </p>
        <div className="paywall-actions">
          <button className="button-primary" type="button" autoFocus onClick={staySignedIn}>Stay signed in</button>
          <button className="button-secondary" type="button" onClick={onLogOutNow}>Log out now</button>
        </div>
      </section>
    </div>
  );
}
