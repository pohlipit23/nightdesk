// The page turn's clock and plan (R07.7.2): pure, so the timeline and the prints can be tested without a browser.
// Hands on the glass, then a smear wipe, then the new page shows: about 1.4 s in all.

/** The whole turn, and the timer cap that ends it whatever the page does (R07.7.7). */
export const PAGE_TURN_MS = 1400;
/** When each of the up to four prints lands. Spaced by the sound engine's 300 ms cue gap or less on purpose: a print the engine will not voice is still drawn. */
export const PRINT_AT_MS: readonly number[] = [0, 200, 400, 600];
export const MAX_PRINTS = PRINT_AT_MS.length;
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

