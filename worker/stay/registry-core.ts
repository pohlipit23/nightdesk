// Pure open-stay counting for one browser session (R06.2.6, R06.10.8). The StayRegistry Durable Object stores the
// entry list and calls these functions; nothing here does I/O or reads a clock.
import type { ReserveResult } from "./api";

export interface RegistryEntry {
  stayId: string;
  createdAt: number;
  /** When the hold lapses. Provisional until the create finishes and setExpiry gives the real one. */
  expiresAt: number;
  closed: boolean;
}

export const MAX_OPEN_STAYS = 3;
// A slot whose create has not reported back stays counted this long. Far longer than the slowest create (offer
// re-fetch with one retry, then a 20 s cart call), so a hold is never placed after its slot lapsed; short enough
// that a create which never reports back does not block the session for long.
export const PROVISIONAL_HOLD_MS = 10 * 60 * 1000;
export const ENTRY_TTL_MS = 24 * 60 * 60 * 1000;
// Entries that no longer count are kept only so a late setExpiry can still find its slot; this bounds that history.
export const MAX_ENTRIES = 20;
export const MIN_RETRY_AFTER_SEC = 1;
export const MAX_RETRY_AFTER_SEC = 3600;

export function isOpen(entry: RegistryEntry, now: number): boolean {
  return !entry.closed && entry.expiresAt > now;
}

export function openEntries(entries: readonly RegistryEntry[], now: number): RegistryEntry[] {
  return entries.filter((e) => isOpen(e, now));
}

/**
 * Drops closed entries and lapsed entries created 24 hours ago or more, then trims the oldest lapsed entries to
 * MAX_ENTRIES. Open entries are never dropped: a hold can start after its reservation and last 24 hours from then.
 */
export function prune(entries: readonly RegistryEntry[], now: number): RegistryEntry[] {
  // Age alone never drops an open entry: a hold can be placed after its reservation and last 24 hours from then.
  const kept = entries.filter((e) => !e.closed && (isOpen(e, now) || now - e.createdAt < ENTRY_TTL_MS));
  let excess = kept.length - MAX_ENTRIES;
  if (excess <= 0) return kept;
  return kept.filter((e) => {
    if (excess > 0 && !isOpen(e, now)) {
      excess -= 1;
      return false;
    }
    return true;
  });
}

/** Whole seconds until the earliest open hold lapses, clamped to 1..3600. */
export function retryAfterFor(open: readonly RegistryEntry[], now: number): number {
  const earliest = Math.min(...open.map((e) => e.expiresAt));
  const seconds = Math.ceil((earliest - now) / 1000);
  return Math.min(MAX_RETRY_AFTER_SEC, Math.max(MIN_RETRY_AFTER_SEC, Number.isFinite(seconds) ? seconds : MAX_RETRY_AFTER_SEC));
}

export interface RegistryStep {
  entries: RegistryEntry[];
}

/** Takes a slot for a new stay, or refuses when the session already has MAX_OPEN_STAYS open. */
export function reserve(entries: readonly RegistryEntry[], stayId: string, now: number): RegistryStep & { result: ReserveResult } {
  const kept = prune(entries, now);
  // A repeated reserve is idempotent only while its slot still counts; a lapsed one competes for a slot again.
  if (kept.some((e) => e.stayId === stayId && isOpen(e, now))) return { entries: kept, result: { ok: true } };
  const others = kept.filter((e) => e.stayId !== stayId);
  const open = openEntries(others, now);
  if (open.length >= MAX_OPEN_STAYS) return { entries: kept, result: { ok: false, retryAfter: retryAfterFor(open, now) } };
  const entry: RegistryEntry = { stayId, createdAt: now, expiresAt: now + PROVISIONAL_HOLD_MS, closed: false };
  return { entries: prune([...others, entry], now), result: { ok: true } };
}

/**
 * Records the real hold expiry after a successful create. Answers whether the stay is now counted. An entry whose
 * provisional slot already lapsed is reopened only while the session is under the limit, so the count never exceeds
 * it; a closed or unknown entry is not reopened.
 */
export function setExpiry(
  entries: readonly RegistryEntry[],
  stayId: string,
  expiresAt: number,
  now: number,
): RegistryStep & { recorded: boolean } {
  const kept = prune(entries, now);
  const entry = kept.find((e) => e.stayId === stayId);
  if (!Number.isFinite(expiresAt) || !entry) return { entries: kept, recorded: false };
  // A hold known to have lapsed already does not count: free its slot now rather than at the provisional deadline.
  if (expiresAt <= now) return { entries: close(kept, stayId, now).entries, recorded: false };
  if (!isOpen(entry, now) && openEntries(kept, now).length >= MAX_OPEN_STAYS) return { entries: kept, recorded: false };
  return { entries: kept.map((e) => (e === entry ? { ...e, expiresAt } : e)), recorded: true };
}

/** Marks a stay as no longer open (failed, expired, or a create that did not finish). */
export function close(entries: readonly RegistryEntry[], stayId: string, now: number): RegistryStep {
  return { entries: prune(entries.map((e) => (e.stayId === stayId ? { ...e, closed: true } : e)), now) };
}
