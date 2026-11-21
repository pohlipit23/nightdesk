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

/** The handprint drawing's own proportions (70 by 190 units, see handprint() in handprint.tsx). */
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

/** The two places a print drips from, measured from the palm's centre line, in px, before the print's own turn. */
const DRIP_OFFSETS: readonly { dx: number; dy: number }[] = [
  { dx: -9, dy: 0 },
  { dx: 11, dy: -4 },
];

export interface DripOrigin {
  x: number;
  y: number;
}

/**
 * Where a landed print drips from, in px on a screen `screen` wide and high: the foot of the palm, moved by the same
 * transform the stylesheet gives the hand (centred on the print, rotated by `rotate`, mirrored when `mirrored`), so
 * the drips start on the drawn palm of a turned or mirrored hand and follow it when the screen is resized.
 * `printWidth` is the print's base width in px (`--nd-space-8`).
 */
export function dripOrigins(print: PrintPlan, screen: { w: number; h: number }, printWidth: number): DripOrigin[] {
  const height = printWidth * print.size * PRINT_ASPECT;
  const cx = (print.x / 100) * screen.w;
  const cy = (print.y / 100) * screen.h;
  const radians = (print.rotate * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const footY = height * PALM_BOTTOM - height / 2;
  return DRIP_OFFSETS.map(({ dx, dy }) => {
    // CSS applies scaleX first (the mirror), then the rotation, about the print's centre.
    const lx = print.mirrored ? -dx : dx;
    const ly = footY + dy;
    return { x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos };
  });
}
