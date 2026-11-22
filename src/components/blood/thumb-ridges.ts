// The ridges of a thumb pad (amended 2026-11-22, owner feedback: "can the press your thumb be an actual thumb press?"):
// pure and seeded, so a print is the same on every run and in every test. Drawn in a 100 by 120 box, the pad's own
// proportions. A whorl round a core a little above the middle, its outer ridges flattening into arches towards the
// joint, each ridge broken here and there where the skin is worn, with a few short islands and forks between them:
// what a thumb leaves on paper, not a symbol of one. No colour, no DOM: the caller strokes the paths.
import { mulberry32 } from "./blood-engine";

export const THUMB_BOX = { w: 100, h: 120 } as const;
/** The pad's outline: everything outside it is clipped, and its edge fades as a real press does. */
export const THUMB_PAD = { cx: 50, cy: 62, rx: 41, ry: 54 } as const;
/** The whorl's core, where blood first shows when the thumb is held. In the box's units. */
export const THUMB_CORE = { x: 49, y: 52 } as const;
/** The guest's thumb: one seed, so the print beside Sign, the press and the print left on the payment sheet all match. */
export const GUEST_THUMB = 7;

/** How far apart neighbouring ridges lie, in the box's units. */
const GAP = 4.6;
const RINGS = 11;
const STEPS = 72;

export interface ThumbRidges {
  /** One path per ridge, each made of one or more pieces (a ridge breaks where the skin is worn). */
  ridges: string[];
  /** Short islands and forks between ridges. */
  minutiae: string[];
}

const round = (n: number) => Math.round(n * 10) / 10;

function pathOf(points: readonly (readonly [number, number])[]): string {
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${round(x)} ${round(y)}`).join("");
}

/**
 * The thumb's ridges for `seed`. Ridge k lies about `3 + k * GAP` from the core; the same gentle wobble bends every
 * ridge, so neighbours stay parallel and never cross, as skin ridges do. The two innermost are loops open towards the
 * joint; the rest are near-closed spirals, flattened below the core more the further out they lie.
 */
export function thumbRidges(seed = 1): ThumbRidges {
  const rng = mulberry32(Math.imul(seed, 2654435761) ^ 0x5bd1e995);
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const wobble = (theta: number) => 1 + 0.055 * Math.sin(2 * theta + p1) + 0.028 * Math.sin(3 * theta + p2);
  // A point on ridge `k` (which may be fractional, between ridges) at angle `theta` (y grows downwards).
  const at = (k: number, theta: number): [number, number] => {
    const a = (3 + k * GAP) * wobble(theta);
    const below = Math.sin(theta) > 0 ? Math.sin(theta) : 0;
    // The further out, the flatter the ridge runs below the core, towards the joint.
    const flatten = 1 - 0.32 * Math.max(0, (k - 5) / (RINGS - 5)) * below;
    return [THUMB_CORE.x + a * 0.78 * Math.cos(theta), THUMB_CORE.y + a * Math.sin(theta) * flatten];
  };

  const ridges: string[] = [];
  for (let k = 0; k < RINGS; k++) {
    let from: number;
    let to: number;
    if (k < 2) {
      // A loop, open towards the joint: up one side, over the top and down the other.
      from = Math.PI - 0.45 + k * 0.1;
      to = Math.PI * 2 + 0.45 - k * 0.1;
    } else {
      // A near-closed turn of the whorl, starting anywhere, with a gap where it does not quite meet itself.
      from = rng() * Math.PI * 2;
      to = from + Math.PI * 2 - (0.35 + rng() * 0.4);
    }
    // Worn places: up to two short breaks along the ridge.
    const breaks = Array.from({ length: Math.floor(rng() * 3) }, () => {
      const centre = from + (0.15 + rng() * 0.7) * (to - from);
      const half = 0.05 + rng() * 0.07;
      return [centre - half, centre + half] as const;
    });
    const pieces: [number, number][][] = [[]];
    for (let s = 0; s <= STEPS; s++) {
      const theta = from + ((to - from) * s) / STEPS;
      // The whorl turns outwards a little as it goes round, so it is a spiral and not a set of rings.
      const ring = k < 2 ? k : k + (s / STEPS) * 0.55;
      if (breaks.some(([a, b]) => theta > a && theta < b)) {
        if ((pieces[pieces.length - 1]?.length ?? 0) > 0) pieces.push([]);
        continue;
      }
      pieces[pieces.length - 1]?.push(at(ring, theta));
    }
    if (k < 2) {
      // The loop's legs run on down towards the joint, a little apart.
      const first = pieces[0]?.[0];
      const lastPiece = pieces[pieces.length - 1];
      const last = lastPiece?.[lastPiece.length - 1];
      if (first !== undefined) pieces[0]?.unshift([first[0] - 1.2, first[1] + 7 - k]);
      if (last !== undefined) lastPiece?.push([last[0] + 1.2, last[1] + 7 - k]);
    }
    ridges.push(pieces.filter((piece) => piece.length > 1).map(pathOf).join(""));
  }

  // Below the whorl, towards the joint, the ridges run across the pad as shallow arches, following the flattened foot of
  // the outermost turn. The pad's outline clips their ends.
  const foot = at(RINGS - 1 + 0.55, Math.PI / 2)[1];
  for (let j = 1; j <= 6; j++) {
    const y0 = foot + j * GAP;
    const lift = 5 - j * 0.5;
    const points: [number, number][] = [];
    for (let s = 0; s <= 24; s++) {
      const x = 4 + (92 * s) / 24;
      const u = (x - THUMB_CORE.x) / 46;
      points.push([x, y0 - lift * (1 - u * u) + 0.6 * Math.sin(x * 0.11 + p1 + j)]);
    }
    // A worn place on some of them.
    const cut = rng() < 0.5 ? 6 + Math.floor(rng() * 12) : -1;
    ridges.push(cut < 0 ? pathOf(points) : pathOf(points.slice(0, cut)) + pathOf(points.slice(cut + 1)));
  }

  // Islands (a short ridge between two) and forks (a ridge that splits towards its neighbour).
  const minutiae: string[] = [];
  for (let i = 0; i < 6; i++) {
    const k = 2 + Math.floor(rng() * (RINGS - 4));
    const theta = rng() * Math.PI * 2;
    if (i % 2 === 0) {
      const length = 0.12 + rng() * 0.12;
      minutiae.push(pathOf([0, 0.5, 1].map((t) => at(k + 0.5, theta + t * length))));
    } else {
      minutiae.push(pathOf([at(k, theta), at(k + 0.5, theta + 0.09), at(k + 1, theta + 0.2)]));
    }
  }
  return { ridges, minutiae };
}

/** The pad's outline as a path, for a clip or a mask. */
export const THUMB_PAD_PATH = (() => {
  const { cx, cy, rx, ry } = THUMB_PAD;
  return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
})();
