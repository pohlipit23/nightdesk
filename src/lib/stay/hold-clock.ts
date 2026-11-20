// The hold clock: the time the hold lapses, in the guest's own clock (R06.8.2). The server alarm is the authority;
// the SPA uses these to show the time and to lapse the page on time.

/** Milliseconds from `now` until `expiresAt`; negative once it has passed, 0 when the time cannot be read. */
export function msUntil(expiresAt: string, now: number): number {
  const at = Date.parse(expiresAt);
  return Number.isFinite(at) ? at - now : 0;
}

/** "21:40": the local clock time, 24-hour. `timeZone` is for tests; the page uses the browser's own. */
export function clockTime(expiresAt: string, locale = "en-GB", timeZone?: string): string {
  const at = new Date(expiresAt);
  if (!Number.isFinite(at.getTime())) return "--:--";
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(timeZone === undefined ? {} : { timeZone }),
  }).format(at);
}

/** "Held until 21:40". */
export function heldUntil(expiresAt: string, locale?: string, timeZone?: string): string {
  return `Held until ${clockTime(expiresAt, locale, timeZone)}`;
}

export const SHORT_HOLD_MS = 5 * 60 * 1000;

/** Whole minutes left, rounded up, never below 0. */
export function minutesLeft(expiresAt: string, now: number): number {
  return Math.max(0, Math.ceil(msUntil(expiresAt, now) / 60_000));
}

/**
 * The hold badge text: "Held until 21:40", and under 5 minutes left "Held until 21:40, 4 minutes left". A count the
 * data contains, no ticking seconds.
 */
export function holdBadgeText(expiresAt: string, now: number, locale?: string, timeZone?: string): string {
  const base = heldUntil(expiresAt, locale, timeZone);
  const ms = msUntil(expiresAt, now);
  if (ms <= 0 || ms >= SHORT_HOLD_MS) return base;
  const left = minutesLeft(expiresAt, now);
  return `${base}, ${left} ${left === 1 ? "minute" : "minutes"} left`;
}
