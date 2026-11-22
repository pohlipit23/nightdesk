// The openings the hotel's photographs peek through on the house overview (owner review 2026-11-22: the scratched,
// peeking-through treatment of the room door's viewer, brought back to the mosaic). Shape data in
// objectBoundingBox units (0 to 1 across a tile), like gash-geometry.ts, not a token category. Pure and
// deterministic: the same tile always gets the same opening, so nothing shifts between renders.
//
// The claw-marked door (the owner's pick, 2026-11-22): the large photograph behind claw gashes, the small ones
// through holes torn in the wood. Each tile is the union of its paths. Every path stays inside the tile, so the
// opening never spills past the tile's own box (whose size the grid sets).
import { GASH_PATHS } from "./gash-geometry";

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

/**
 * The large photograph behind the room door's four claw gashes (gash-geometry.ts, the same shapes as the room's
 * viewer); the small ones through holes torn in the wood.
 */
export const PEEK_SHAPES: PeekShapes = {
  hero: GASH_PATHS,
  tiles: [[tearPath(7, 0.06, 0.06)], [tearPath(19, 0.05, 0.07)], [tearPath(31, 0.07, 0.05)]],
};

/** The opening of the photograph in mosaic slot `index` (0 is the large one). */
export function peekShapeOf(index: number): readonly string[] {
  if (index === 0) return PEEK_SHAPES.hero;
  return PEEK_SHAPES.tiles[(index - 1) % PEEK_SHAPES.tiles.length]!;
}

/** `useId()` gives ids with colons; a `url(#id)` reference needs them replaced. */
export function peekId(raw: string, index: number): string {
  return `nd-peek-${raw.replace(/[^A-Za-z0-9_-]/g, "")}-${index}`;
}
