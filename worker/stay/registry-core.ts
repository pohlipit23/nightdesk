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
// Long enough to cover the slowest create (offer re-fetch with one retry, then a 20 s cart call), so a create that
// never finishes cannot block the session for long.
export const PROVISIONAL_HOLD_MS = 120_000;
export const ENTRY_TTL_MS = 24 * 60 * 60 * 1000;
export const MIN_RETRY_AFTER_SEC = 1;
export const MAX_RETRY_AFTER_SEC = 3600;

export function isOpen(entry: RegistryEntry, now: number): boolean {
  return !entry.closed && entry.expiresAt > now;
}

export function openEntries(entries: readonly RegistryEntry[], now: number): RegistryEntry[] {
  return entries.filter((e) => isOpen(e, now));
}

/** Drops entries created 24 hours ago or more. No stay holds longer than that. */
export function prune(entries: readonly RegistryEntry[], now: number): RegistryEntry[] {
  return entries.filter((e) => now - e.createdAt < ENTRY_TTL_MS);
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
  if (kept.some((e) => e.stayId === stayId)) return { entries: kept, result: { ok: true } };
  const open = openEntries(kept, now);
  if (open.length >= MAX_OPEN_STAYS) return { entries: kept, result: { ok: false, retryAfter: retryAfterFor(open, now) } };
  const entry: RegistryEntry = { stayId, createdAt: now, expiresAt: now + PROVISIONAL_HOLD_MS, closed: false };
  return { entries: [...kept, entry], result: { ok: true } };
}

/**
 * Records the real hold expiry after a successful create. A closed entry stays closed. An entry whose provisional
 * slot already lapsed is reopened only while the session is under the limit, so the count never exceeds it.
 */
export function setExpiry(entries: readonly RegistryEntry[], stayId: string, expiresAt: number, now: number): RegistryStep {
  const kept = prune(entries, now);
  if (!Number.isFinite(expiresAt)) return { entries: kept };
  const entry = kept.find((e) => e.stayId === stayId);
  if (!entry || entry.closed) return { entries: kept };
  if (!isOpen(entry, now) && openEntries(kept, now).length >= MAX_OPEN_STAYS) return { entries: kept };
  return { entries: kept.map((e) => (e === entry ? { ...e, expiresAt } : e)) };
}

/** Marks a stay as no longer open (failed, expired, or a create that did not finish). */
export function close(entries: readonly RegistryEntry[], stayId: string, now: number): RegistryStep {
  const kept = prune(entries, now);
  return { entries: kept.map((e) => (e.stayId === stayId ? { ...e, closed: true } : e)) };
}
