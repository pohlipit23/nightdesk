// The soft tap of each hotel that answers while the hall waits (R07.4.7): one per arriving hotel, at most one per
// 300 ms. A frame that brings several hotels at once is several taps, paced out at that gap; hotels that come one
// at a time with the gap between them each tap, however many there are. The sound engine keeps its own 300 ms gate
// as well, so a tap the pacer plays early would be dropped there: the pacer is what makes the taps heard.

/** The gap between two taps (R07.4.7). */
export const TAP_GAP_MS = 300;

/**
 * The most taps waiting their turn. A frame of forty hotels is not twelve seconds of knocking: the queue holds at
 * most this many, and the rest of that burst is silent. Taps for hotels that come later are queued again.
 */
export const TAP_QUEUE_MAX = 6;

export interface TapPacer {
  /** `count` hotels have arrived: a tap for each, in turn. */
  add(count: number): void;
  /** Drops the taps waiting and the gap in progress (a new search, or the page leaves). */
  reset(): void;
}

export interface TapPacerOptions {
  tap(): void;
  gapMs?: number;
  queueMax?: number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(id: unknown): void;
}

export function createTapPacer({
  tap,
  gapMs = TAP_GAP_MS,
  queueMax = TAP_QUEUE_MAX,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}: TapPacerOptions): TapPacer {
  let waiting = 0;
  let cooling: unknown = null;
  const pump = () => {
    if (cooling !== null || waiting <= 0) return;
    waiting -= 1;
    tap();
    cooling = setTimer(() => {
      cooling = null;
      pump();
    }, gapMs);
  };
  return {
    add(count) {
      if (!Number.isFinite(count) || count <= 0) return;
      waiting = Math.min(Math.max(1, Math.floor(queueMax)), waiting + Math.floor(count));
      pump();
    },
    reset() {
      waiting = 0;
      if (cooling !== null) clearTimer(cooling);
      cooling = null;
    },
  };
}
