// Where a turn's prints land (R07.7.2, redesigned Alt A): pure and seeded, so a turn is the same on every run.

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
  /** How heavily this print drags downward across the frosted glass (0.35 to 1.0). */
  drag: number;
}

/** The handprint drawing's own proportions (260 by 390 units, see handprint() in handprint.tsx). */
export const PRINT_ASPECT = 390 / 260;
/** The drawing's width and height in its own units; the print turns and mirrors about the middle of this box. */
export const PRINT_VIEWBOX = { w: 260, h: 390 } as const;

/**
 * Anchored composition zones across the backlit frosted pane (left-mid, upper-right, lower-centre) so the three hands
 * frame the corridor light without piling atop one another, jittered per turn by the seeded RNG.
 */
const ZONES: readonly { x: number; y: number; rot: number; drag: number; mirrored: boolean }[] = [
  { x: 28, y: 47, rot: -14, drag: 0.45, mirrored: false },
  { x: 67, y: 38, rot: 11, drag: 1.0, mirrored: true },
  { x: 45, y: 63, rot: -20, drag: 0.4, mirrored: false },
];

export function printPlan(turn: number, count: number = MAX_PRINTS): PrintPlan[] {
  const rng = mulberry32(Math.imul(turn, 7919) + 13);
  const total = Math.min(Math.max(count, 0), MAX_PRINTS);
  return Array.from({ length: total }, (_, i) => {
    const zone = ZONES[i % ZONES.length]!;
    return {
      x: Math.min(84, Math.max(16, zone.x + (rng() - 0.5) * 14)),
      y: Math.min(72, Math.max(26, zone.y + (rng() - 0.5) * 12)),
      rotate: zone.rot + (rng() - 0.5) * 14,
      size: 2.35 + rng() * 0.65,
      mirrored: zone.mirrored,
      drag: zone.drag,
    };
  });
}

/**
 * The two places a print drips from, in the drawing's own 260 by 390 units: each lies inside the anatomical palm heel
 * (the thenar and hypothenar pads where the dragged smears leave the hand), so every drip starts on drawn blood. They
 * are scaled to the print's size, then mirrored and turned with it.
 */
export const DRIP_POINTS: readonly { u: number; v: number }[] = [
  { u: 94, v: 244 },
  { u: 162, v: 242 },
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
