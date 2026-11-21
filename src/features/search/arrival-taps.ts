// The soft tap of each hotel that answers while the hall waits (R07.4.7): one per arriving hotel, at most one per
// 300 ms. A frame that brings several hotels at once is several taps, paced out at that gap; hotels that come one
// at a time with the gap between them each tap, however many there are. The sound engine keeps its own 300 ms gate
// as well, so a tap the pacer plays early would be dropped there: the pacer is what makes the taps heard. For
// that the pacer keeps the time of the last tap it played apart from its queue: dropping the queue (a new search,
// the list shown, sound muted) never forgets the gap, and neither does a results page that mounts again.
import { CUE_MIN_GAP_MS } from "../../sound/sound-state";

/** The gap between two taps (R07.4.7): the sound engine's own, so no tap the pacer plays is dropped at its gate. */
export const TAP_GAP_MS = CUE_MIN_GAP_MS;

/**
 * The most taps waiting their turn: 12, or 3.6 s of knocking at the gap. Every hotel of an ordinary frame taps
 * (a frame of eight is eight taps; the first poll of a search brings about as many), so the cap is no limit on
 * what R07.4.7 asks for; it only bounds a frame of forty hotels, which would be twelve seconds of knocking while
 * the hall has long since filled. Taps for hotels that come later are queued again.
 */
export const TAP_QUEUE_MAX = 12;

/** When the last tap was played, on the pacer's clock (`-Infinity` before the first). Shared, so it outlives a pacer. */
export interface TapClock {
  last: number;
}

/** The app's one clock of taps: the engine's gate is one too, and spans every results page. */
const appClock: TapClock = { last: Number.NEGATIVE_INFINITY };

/** For tests: the next tap of a pacer on the app's clock is not held for an earlier test's last tap. */
export function resetTapClock(): void {
  appClock.last = Number.NEGATIVE_INFINITY;
}

export interface TapPacer {
  /** `count` hotels have arrived: a tap for each, in turn. */
  add(count: number): void;
  /** Drops the taps waiting and the timer (a new search, the list shown, sound off, the page leaves); keeps the gap. */
  reset(): void;
}

export interface TapPacerOptions {
  tap(): void;
  gapMs?: number;
  queueMax?: number;
  /** The time of the last tap, kept by the caller so it spans pacers; the app's own by default. */
  clock?: TapClock;
  now?(): number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(id: unknown): void;
}

export function createTapPacer({
  tap,
  gapMs = TAP_GAP_MS,
  queueMax = TAP_QUEUE_MAX,
  clock = appClock,
  now = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}: TapPacerOptions): TapPacer {
  let waiting = 0;
  let timer: unknown = null;
  const later = (ms: number) => {
    timer = setTimer(() => {
      timer = null;
      pump();
    }, ms);
  };
  function pump() {
    if (timer !== null || waiting <= 0) return;
    // A tap inside the gap of the last one (this pacer's or an earlier one's) waits for the gap to be over.
    const remaining = clock.last + gapMs - now();
    if (remaining > 0) {
      later(remaining);
      return;
    }
    waiting -= 1;
    tap();
    clock.last = now();
    later(gapMs);
  }
  return {
    add(count) {
      if (!Number.isFinite(count) || count <= 0) return;
      waiting = Math.min(Math.max(1, Math.floor(queueMax)), waiting + Math.floor(count));
      pump();
    },
    reset() {
      waiting = 0;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
  };
}
