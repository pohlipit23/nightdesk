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
/** The drawing's width and height in its own units; the print turns and mirrors about the middle of this box. */
export const PRINT_VIEWBOX = { w: 70, h: 190 } as const;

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

/**
 * The two places a print drips from, in the drawing's own 70 by 190 units: each lies inside the palm (the ellipse at
 * 35,40 with radii 17 and 19) where the dragged fingers leave it, so the drip starts on drawn blood. They are scaled
 * to the print's size, then mirrored and turned with it.
 */
export const DRIP_POINTS: readonly { u: number; v: number }[] = [
  { u: 33, v: 58 },
  { u: 45, v: 54 },
];

export interface DripOrigin {
  x: number;
  y: number;
}

/**
 * Where a landed print drips from, in px on a screen `screen` wide and high: the points of DRIP_POINTS, scaled from the
 * drawing's units to the print's size, then moved by the same transform the stylesheet gives the hand (centred on the
 * print, mirrored when `mirrored`, rotated by `rotate`), so the drips start on the drawn palm of a turned or mirrored
 * hand and follow it when the screen is resized.
 * `printWidth` is the print's base width in px (`--nd-space-8`).
 */
export function dripOrigins(print: PrintPlan, screen: { w: number; h: number }, printWidth: number): DripOrigin[] {
  const scale = (printWidth * print.size) / PRINT_VIEWBOX.w;
  const cx = (print.x / 100) * screen.w;
  const cy = (print.y / 100) * screen.h;
  const radians = (print.rotate * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return DRIP_POINTS.map(({ u, v }) => {
    // The point's offset from the drawing's centre, in px. CSS applies scaleX first (the mirror), then the rotation,
    // about the print's centre.
    const dx = (u - PRINT_VIEWBOX.w / 2) * scale;
    const lx = print.mirrored ? -dx : dx;
    const ly = (v - PRINT_VIEWBOX.h / 2) * scale;
    return { x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos };
  });
}
