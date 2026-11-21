// Where a turn's prints land (R07.7.2): pure and seeded, so a turn is the same on every run.

import { mulberry32 } from "./blood-engine";
import { MAX_PRINTS } from "./page-turn-timing";

export interface PrintPlan {
  /** Centre of the print, in percent of the screen. */
  x: number;
  y: number;
  /** Degrees. */
  rotate: number;
  /** A multiple of the print's base width (`--nd-space-8`). */
  size: number;
  /** A left hand is the mirror of the right. */
  mirrored: boolean;
}

/** The handprint drawing's own proportions (70 by 190 units, see handprint() in the hall scenery). */
export const PRINT_ASPECT = 190 / 70;
/** Where the palm ends, as a share of the print's height: the drips start there. */
export const PALM_BOTTOM = 59 / 190;

export function printPlan(turn: number, count: number = MAX_PRINTS): PrintPlan[] {
  const rng = mulberry32(Math.imul(turn, 7919) + 13);
  return Array.from({ length: Math.min(Math.max(count, 0), MAX_PRINTS) }, (_, i) => ({
    x: 16 + rng() * 68,
    y: 26 + rng() * 40,
    rotate: (rng() - 0.5) * 50,
    size: 1.7 + rng() * 0.9,
    mirrored: i % 2 === 1,
  }));
}
