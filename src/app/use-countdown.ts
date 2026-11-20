import { useEffect, useState } from "react";
import { secondsLeft } from "./api-error-kind";

// The clock is injected so tests do not depend on real time.
export function useCountdown(retryAfter: number, now: () => number = Date.now): number {
  const [startedAt] = useState(now);
  const [left, setLeft] = useState(() => secondsLeft(retryAfter, 0));
  useEffect(() => {
    if (left === 0) return;
    const id = setInterval(() => setLeft(secondsLeft(retryAfter, now() - startedAt)), 250);
    return () => clearInterval(id);
  }, [left, retryAfter, now, startedAt]);
  return left;
}
