import { useCallback, useEffect, useRef, useState } from "react";

/** A flag that turns on with start() and off again after `ms`. Used to pause a button. */
export function useCooldown(ms: number): { coolingDown: boolean; start: () => void } {
  const [coolingDown, setCoolingDown] = useState(false);
  const timer = useRef<number | null>(null);

  const start = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    setCoolingDown(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setCoolingDown(false);
    }, ms);
  }, [ms]);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  return { coolingDown, start };
}
