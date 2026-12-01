/** Vertical touch swipe distance (px) required on the corridor view to step forward or back. */
export const SWIPE_THRESHOLD_PX = 40;

export type SwipeStep = 1 | -1 | null;

/** Swipe up (dy < 0) walks deeper into the corridor; swipe down steps back. A mostly sideways or short move is no step. */
export function swipeStep(dx: number, dy: number): SwipeStep {
  if (Math.abs(dy) < SWIPE_THRESHOLD_PX || Math.abs(dy) <= Math.abs(dx)) return null;
  return dy < 0 ? 1 : -1;
}
