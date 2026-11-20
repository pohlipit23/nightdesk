// When the offers go stale (R05.7.1): on a 410 `search_expired`, or once the time since the search started
// exceeds the lifetime. Pure; the page passes `SEARCH_LIFETIME_MS` and the injected clock's now.

/**
 * Time since the search started. A start time in the future (clock skew) counts as now, so the page never
 * waits longer than the lifetime. Not finite when an input is not.
 */
function elapsed(nowMs: number, startedAtMs: number): number {
  return nowMs - Math.min(startedAtMs, nowMs);
}

/** True after a 410, or once more than `lifetimeMs` has passed since the search started (P05.14). */
export function isExpired(nowMs: number, startedAtMs: number, saw410: boolean, lifetimeMs: number): boolean {
  if (saw410) return true;
  const e = elapsed(nowMs, startedAtMs);
  // An unreadable time cannot prove the prices are fresh.
  return !Number.isFinite(e) || e > lifetimeMs;
}

/**
 * Milliseconds until `isExpired` turns true by time, for the one expiry timer per load: never negative, and
 * 0 exactly when the offers are already expired by time. Expiry is strictly after the lifetime, so at the
 * lifetime itself one millisecond is left.
 */
export function msUntilExpiry(nowMs: number, startedAtMs: number, lifetimeMs: number): number {
  const e = elapsed(nowMs, startedAtMs);
  if (!Number.isFinite(e) || e > lifetimeMs) return 0;
  return lifetimeMs - e + 1;
}
