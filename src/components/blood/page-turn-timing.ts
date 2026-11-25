import { CUE_MIN_GAP_MS } from "../../sound/sound-state";

// The page turn's clock and plan (R07.7.2, redesigned Alt A): pure, so the timeline and the prints can be tested
// without a browser. Backlit frosted glass fogs in (0..350 ms), three anatomical bloody hands slam and drag down the
// pane (350, 850, 1350 ms — visible for ~1.6 s), an organic crimson eclipse settles (1950..2350 ms), and the cover
// lifts cleanly over the new page (2350..2700 ms): 2.7 s in all.

/** The whole turn, and the timer cap that ends it whatever the page does (R07.7.7). */
export const PAGE_TURN_MS = 2700;
/** The sound engine's least gap between two plays of one cue. It measures actual play() calls, not planned deadlines. */
export const CUE_GAP_MS = CUE_MIN_GAP_MS;

/**
 * How long to wait before the next hand-slap may be played: none yet played (null) or the gap already kept is zero.
 * The stage plays its cues through this, so a first cue that ran late (a render, a busy thread) pushes the next one
 * out instead of letting the engine drop it for coming under CUE_GAP_MS after it.
 */
export function cueDelay(lastPlayedAtMs: number | null, nowMs: number): number {
  return lastPlayedAtMs === null ? 0 : Math.max(0, lastPlayedAtMs + CUE_GAP_MS - nowMs);
}
/**
 * When each print lands (R07.7.2 allows up to four, R07.7.4 one hand-slap per print at most one per CUE_GAP_MS).
 * Spaced 500 ms apart (well over CUE_GAP_MS) so every slam registers visually and audibly while the hands drag down
 * the backlit frosted pane.
 */
export const PRINT_AT_MS: readonly number[] = [350, 850, 1350];
/** The most prints a turn may draw, whatever the spec's cap of four and this plan's length. */
export const MAX_PRINTS = Math.min(PRINT_AT_MS.length, 4);
/** The organic crimson eclipse starts to settle over the glass; it takes 400 ms to cover before the fade lifts. */
export const SMEAR_AT_MS = 1950;
/** The new page is ready beneath the cover by now; the cover lifts smoothly by opacity over 350 ms to PAGE_TURN_MS. */
export const FADE_AT_MS = 2350;
/** How long the eclipse takes to cover the glass: from the smear's start to the fade's. */
export const WIPE_MS = FADE_AT_MS - SMEAR_AT_MS;
/** How late the eclipse may first show and still be called on time: timer and render jitter, not a stalled page. */
export const WIPE_START_SLACK_MS = 60;

/**
 * Whether an eclipse that first showed at `startedAtMs` can still cover before the fade starts at FADE_AT_MS. The cap
 * leaves no room to delay the fade, so a stage that shows its smear later than this (it was first drawn late, or its
 * timer ran past the boundaries) plays nothing: the page has cut already, and an eclipse and a fade started together
 * would never cover the screen before the layer goes.
 */
export function wipeCanFinish(startedAtMs: number): boolean {
  return startedAtMs <= SMEAR_AT_MS + WIPE_START_SLACK_MS;
}

export interface TurnPhase {
  /** How many prints have landed by this time. */
  prints: number;
  smear: boolean;
  fade: boolean;
  done: boolean;
}

/** Where the stage is, for its `data-phase`: the fade wins over the smear, which stays true while it fades. */
export type TurnStage = "cover" | "smear" | "fade";

export function stageOf(phase: TurnPhase): TurnStage {
  if (phase.fade) return "fade";
  if (phase.smear) return "smear";
  return "cover";
}

export function phaseAt(elapsedMs: number): TurnPhase {
  return {
    prints: PRINT_AT_MS.filter((at) => elapsedMs >= at).length,
    smear: elapsedMs >= SMEAR_AT_MS,
    fade: elapsedMs >= FADE_AT_MS,
    done: elapsedMs >= PAGE_TURN_MS,
  };
}

/** The next moment the phase changes after `elapsedMs`, or null when nothing more will change before the cap. */
export function nextChangeAfter(elapsedMs: number): number | null {
  const marks = [...PRINT_AT_MS, SMEAR_AT_MS, FADE_AT_MS, PAGE_TURN_MS].filter((at) => at > elapsedMs);
  return marks.length === 0 ? null : Math.min(...marks);
}
