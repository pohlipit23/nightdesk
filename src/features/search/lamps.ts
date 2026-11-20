// Lit lamps: one per door found (R04.5.1, R04.5.8). A Lamp is progress, so it never falls within a search
// (P04.2) and never exceeds the hotels received (P04.7).

/**
 * For any `previous` not above `received` (within one search `received` never falls) this is at least
 * `previous`, at most `received` and at least 0; for a `previous` above `received` it is `received`.
 */
export function litLamps(received: number, previous: number): number {
  const r = Number.isFinite(received) ? Math.max(0, Math.floor(received)) : 0;
  const p = Number.isFinite(previous) ? previous : 0;
  return Math.min(r, Math.max(p, r));
}
