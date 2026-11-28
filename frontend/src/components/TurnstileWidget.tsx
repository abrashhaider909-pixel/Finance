import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { CAPTCHA_FAILED } from "../lib/authErrors";
import { TURNSTILE_LOAD_FAILED, loadTurnstile, turnstileSiteKey, type TurnstileApi } from "../lib/turnstile";

export type TurnstileHandle = {
  /** Clears the used token and asks Turnstile for a fresh one. Call after every attempt. */
  reset: () => void;
};

type TurnstileWidgetProps = {
  /** Called with a new token, or null when the token expires or the check fails. */
  onToken: (token: string | null) => void;
};

/**
 * The Cloudflare Turnstile check. Renders nothing (and loads nothing) when
 * VITE_TURNSTILE_SITE_KEY is unset. The token goes only to onToken.
 */
const TurnstileWidget = forwardRef<TurnstileHandle, TurnstileWidgetProps>(function TurnstileWidget({ onToken }, ref) {
  const siteKey = turnstileSiteKey();
  const container = useRef<HTMLDivElement>(null);
  const api = useRef<TurnstileApi | null>(null);
  const widgetId = useRef<string | null>(null);
  const tokenCallback = useRef(onToken);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    tokenCallback.current = onToken;
  }, [onToken]);

  useImperativeHandle(ref, () => ({
    reset() {
      tokenCallback.current(null);
      if (api.current && widgetId.current) api.current.reset(widgetId.current);
    },
  }), []);

  useEffect(() => {
    if (!siteKey) return;
    let active = true;
    loadTurnstile()
      .then((turnstile) => {
        if (!active || !container.current) return;
        api.current = turnstile;
        widgetId.current = turnstile.render(container.current, {
          sitekey: siteKey,
          size: "flexible",
          callback: (token) => {
            setProblem(null);
            tokenCallback.current(token);
          },
          "expired-callback": () => tokenCallback.current(null),
          "timeout-callback": () => tokenCallback.current(null),
          "error-callback": () => {
            tokenCallback.current(null);
            setProblem(CAPTCHA_FAILED);
            return true; // handled here; Turnstile retries by itself
          },
        }) ?? null;
      })
      .catch(() => {
        if (active) setProblem(TURNSTILE_LOAD_FAILED);
      });
    return () => {
      active = false;
      if (api.current && widgetId.current) api.current.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey]);

  if (!siteKey) return null;
  return (
    <div className="turnstile-field">
      {problem ? <p className="auth-error" role="alert">{problem}</p> : null}
      <div ref={container} className="turnstile-widget" />
    </div>
  );
});

export default TurnstileWidget;
