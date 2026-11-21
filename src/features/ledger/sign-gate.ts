// The hold-to-sign gate (R07.8.4, R07.8.5): when does a press count as a signature? Pure, with the clock passed in.
//
// A pointer or touch hold signs once it has lasted SIGN_HOLD_MS, and an early release signs nothing. A key (Enter or
// Space) and a click that did not come from a pointer (assistive technology: `detail` 0) sign at once, so the keyboard
// path is as fast as a plain button.

/** How long a thumb is held to sign. */
export const SIGN_HOLD_MS = 900;

export interface SignGate {
  /** A pointer or touch went down at `nowMs`. */
  down(nowMs: number): void;
  /** The pointer came up (or left or was cancelled) at `nowMs`: true when the hold had lasted long enough to sign. */
  up(nowMs: number): boolean;
  /** True once, when the hold now in progress has lasted long enough (the timer at the end of the fill asks this). */
  held(nowMs: number): boolean;
  /** Gives the hold up without signing. */
  cancel(): void;
  /** Enter or Space: always signs. */
  key(): boolean;
  /** A click: signs only when it did not come from a pointer (`detail` 0). */
  click(detail: number): boolean;
}

export function createSignGate(holdMs: number = SIGN_HOLD_MS): SignGate {
  let downAt: number | null = null;
  return {
    down(nowMs) {
      downAt = nowMs;
    },
    up(nowMs) {
      const at = downAt;
      downAt = null;
      return at !== null && nowMs - at >= holdMs;
    },
    held(nowMs) {
      if (downAt === null || nowMs - downAt < holdMs) return false;
      // Signed: the release that follows signs nothing a second time.
      downAt = null;
      return true;
    },
    cancel() {
      downAt = null;
    },
    key: () => true,
    click: (detail) => detail === 0,
  };
}
