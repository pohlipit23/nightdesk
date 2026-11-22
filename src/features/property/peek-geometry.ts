// The openings the hotel's photographs peek through on the house overview (owner review 2026-11-22: the scratched,
// peeking-through treatment of the room door's viewer, brought back to the mosaic). Shape data in
// objectBoundingBox units (0 to 1 across a tile), like gash-geometry.ts, not a token category. Pure and
// deterministic: the same tile always gets the same opening, so nothing shifts between renders.
//
// Three families, one per look: claw gashes and torn holes in the door, torn wallpaper, and paper scratched
// through. Each tile is the union of its paths. Every path stays inside the tile, so the opening never spills
// past the tile's own box (whose size the grid sets).
import { GASH_PATHS } from "./gash-geometry";

export type PeekFrame = "gashes" | "tears" | "scratches";

export interface PeekShapes {
  /** The large photograph's opening. */
  hero: readonly string[];
  /** The small photographs' openings, used in turn. */
  tiles: readonly (readonly string[])[];
}

/** A small linear congruential generator: the same seed always gives the same jagged edge. */
function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** A coordinate with at most three decimals and no leading zero (".25"), clamped into the tile. */
function n(value: number): string {
  const clamped = Math.min(1, Math.max(0, value));
  return Number(clamped.toFixed(3)).toString().replace(/^0\./, ".");
}

/**
 * A torn hole: the edge of a rectangle inset by `inset` on every side, walked in `points` steps, each step
 * pulled in towards the middle by up to `jag` (now and then twice that, a deeper rip). Always inside the tile.
 */
export function tearPath(seed: number, inset: number, jag: number, points = 28): string {
  const random = seeded(seed);
  const span = 1 - inset * 2;
  const parts: string[] = [];
  for (let i = 0; i < points; i += 1) {
    const t = (i / points) * 4;
    const side = Math.floor(t);
    const u = t - side;
    let depth = random() * jag;
    if (random() < 0.18) depth += jag;
    // The corners are torn away too, in both directions, so no hole keeps a square corner or a spike at one.
    const corner = u < 0.1 ? jag * 1.5 : 0;
    depth += corner;
    const along = (random() - 0.5) * (span / points) * 0.3 + corner;
    let x: number;
    let y: number;
    if (side === 0) [x, y] = [inset + u * span + along, inset + depth];
    else if (side === 1) [x, y] = [1 - inset - depth, inset + u * span + along];
    else if (side === 2) [x, y] = [1 - inset - u * span - along, 1 - inset - depth];
    else [x, y] = [inset + depth, 1 - inset - u * span - along];
    parts.push(`${n(x)} ${n(y)}`);
  }
  return `M${parts.join("L")}Z`;
}

/** A claw slit from one point to another: a lens `width` wide at its middle, pointed at both ends. */
export function slitPath(x0: number, y0: number, x1: number, y1: number, width: number): string {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = Math.hypot(dx, dy) || 1;
  // The control points sit `width` off the middle on each side: a quadratic curve reaches half of that.
  const nx = (-dy / length) * width;
  const ny = (dx / length) * width;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return `M${n(x0)} ${n(y0)}Q${n(mx + nx)} ${n(my + ny)} ${n(x1)} ${n(y1)}Q${n(mx - nx)} ${n(my - ny)} ${n(x0)} ${n(y0)}Z`;
}

/** Parallel rakes across a tile, top right to bottom left, as a hand drags them: `count` slits `width` wide. */
function rakes(count: number, width: number, lean: number, from: number, to: number): string[] {
  const step = (to - from) / Math.max(1, count - 1);
  return Array.from({ length: count }, (_, i) => {
    const x = from + step * i;
    return slitPath(x + lean / 2, 0.02 + (i % 2) * 0.03, x - lean / 2, 0.98 - (i % 3) * 0.03, width);
  });
}

export const PEEK_SHAPES: Readonly<Record<PeekFrame, PeekShapes>> = {
  // The door: the large photograph behind the room door's four claw gashes (gash-geometry.ts, the same shapes as
  // the room's viewer); the small ones through holes torn in the wood.
  gashes: {
    hero: GASH_PATHS,
    tiles: [
      [tearPath(7, 0.06, 0.06)],
      [tearPath(19, 0.05, 0.07)],
      [tearPath(31, 0.07, 0.05)],
    ],
  },
  // The papered wall: every photograph behind a rip in the wallpaper.
  tears: {
    hero: [tearPath(41, 0.04, 0.06, 40)],
    tiles: [[tearPath(53, 0.05, 0.1)], [tearPath(67, 0.04, 0.11)], [tearPath(79, 0.06, 0.09)]],
  },
  // The register: the sheet scratched through to the photograph pasted under it, in parallel rakes.
  scratches: {
    hero: rakes(5, 0.13, 0.22, 0.16, 0.86),
    tiles: [rakes(3, 0.2, 0.24, 0.22, 0.8), rakes(3, 0.21, 0.2, 0.2, 0.78), rakes(4, 0.16, 0.26, 0.17, 0.83)],
  },
};

/** The opening of the photograph in mosaic slot `index` (0 is the large one). */
export function peekShapeOf(frame: PeekFrame, index: number): readonly string[] {
  const shapes = PEEK_SHAPES[frame];
  if (index === 0) return shapes.hero;
  return shapes.tiles[(index - 1) % shapes.tiles.length]!;
}

/** `useId()` gives ids with colons; a `url(#id)` reference needs them replaced. */
export function peekId(raw: string, index: number): string {
  return `nd-peek-${raw.replace(/[^A-Za-z0-9_-]/g, "")}-${index}`;
}
