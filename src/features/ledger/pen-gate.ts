// The pen-scratch gate (R06.4.4): the cue plays when a ledger line first becomes valid, at most once per line per
// page load and never twice within the gap. The sound engine's own mute, level and 300 ms gap still apply after.

export const PEN_GAP_MS = 500;

export interface PenGate {
  /** True when this line may scratch now; a true answer is recorded as a play. */
  allow(fieldKey: string, nowMs: number): boolean;
}

export function createPenGate(minGapMs: number = PEN_GAP_MS): PenGate {
  const played = new Set<string>();
  let last: number | null = null;
  return {
    allow(fieldKey, nowMs) {
      if (played.has(fieldKey)) return false;
      if (last !== null && nowMs - last < minGapMs) return false;
      played.add(fieldKey);
      last = nowMs;
      return true;
    },
  };
}
