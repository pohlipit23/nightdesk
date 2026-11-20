// When the offers go stale (R05.7.1): on a 410 `search_expired`, or once the time since the search started
// exceeds the lifetime. Pure; the page passes `SEARCH_LIFETIME_MS` and the injected clock's now.
//
// A start time in the future (clock skew) counts as now. These functions are stateless, so the caller
// fixes the start once per load with `loadStartOf` and passes that same value to both; then the one timer
// set from `msUntilExpiry` fires exactly when `isExpired` turns true, and never later than the lifetime.

/** The start time to use for one load: the search start, or now when the start lies in the future. */
export function loadStartOf(nowMs: number, startedAtMs: number): number {
  // An unreadable start stays unreadable, so the checks below still treat it as expired.
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs)) return startedAtMs;
  return Math.min(startedAtMs, nowMs);
}

/** Time since the search started; null when either time cannot be read. */
function elapsed(nowMs: number, startedAtMs: number): number | null {
  if (!Number.isFinite(nowMs) || !Number.isFinite(startedAtMs)) return null;
  return nowMs - loadStartOf(nowMs, startedAtMs);
}

/** True after a 410, or once more than `lifetimeMs` has passed since the search started (P05.14). */
export function isExpired(nowMs: number, startedAtMs: number, saw410: boolean, lifetimeMs: number): boolean {
  if (saw410) return true;
  const e = elapsed(nowMs, startedAtMs);
  // A time that cannot be read cannot prove the prices are fresh.
  return e === null || e > lifetimeMs;
}

/**
 * Milliseconds until `isExpired` turns true by time, for the one expiry timer per load: never negative, and
 * 0 exactly when the offers are already expired by time. Expiry is strictly after the lifetime, so at the
 * lifetime itself one millisecond is left.
 */
export function msUntilExpiry(nowMs: number, startedAtMs: number, lifetimeMs: number): number {
  const e = elapsed(nowMs, startedAtMs);
  if (e === null || e > lifetimeMs) return 0;
  return lifetimeMs - e + 1;
}
