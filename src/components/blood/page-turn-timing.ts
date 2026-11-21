import { CUE_MIN_GAP_MS } from "../../sound/sound-state";

// The page turn's clock and plan (R07.7.2): pure, so the timeline and the prints can be tested without a browser.
// Hands on the glass, then a smear wipe, then the new page shows: about 1.4 s in all.
// (R07.7.2 allows up to four prints; the cue gap below is why this plan lands three.)

/** The whole turn, and the timer cap that ends it whatever the page does (R07.7.7). */
export const PAGE_TURN_MS = 1400;
/** The sound engine's least gap between two plays of one cue. */
export const CUE_GAP_MS = CUE_MIN_GAP_MS;
/**
 * When each print lands (R07.7.2 allows up to four, R07.7.4 one hand-slap per print at most one per CUE_GAP_MS). The
 * prints are CUE_GAP_MS apart, so the engine voices every one of them on an on-time turn instead of dropping each
 * second one; the last lands as the smear starts.
 */
export const PRINT_AT_MS: readonly number[] = [0, CUE_GAP_MS, CUE_GAP_MS * 2];
/** The most prints a turn may draw, whatever the spec's cap of four and this plan's length. */
export const MAX_PRINTS = Math.min(PRINT_AT_MS.length, 4);
/** The smear starts to cross; it takes --nd-dur-3 to cover the screen. */
export const SMEAR_AT_MS = 600;
/** The new page is under the cover by now; the cover fades by opacity over --nd-dur-2 and is gone by PAGE_TURN_MS. */
export const FADE_AT_MS = 1080;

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

