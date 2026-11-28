import { useCallback, useRef, useState } from "react";
import type { TurnstileHandle } from "../components/TurnstileWidget";
import { turnstileSiteKey } from "../lib/turnstile";

/**
 * State for one TurnstileWidget on a page. With no site key, `ready` is always
 * true and `token` always null, so nothing is blocked and no token is sent.
 */
export function useTurnstile() {
  const ref = useRef<TurnstileHandle>(null);
  const [token, setToken] = useState<string | null>(null);
  const enabled = Boolean(turnstileSiteKey());

  const reset = useCallback(() => {
    setToken(null);
    ref.current?.reset();
  }, []);

  return { ref, token, setToken, reset, ready: !enabled || Boolean(token) };
}
