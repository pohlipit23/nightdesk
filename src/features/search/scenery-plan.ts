// Which scenery sits in which segment of the hall, and where the figure stands. Pure, so the rules of the
// design's "Scenery plan" are testable without a browser. Scenery carries no data, except the wall tallies,
// which count the nights of the stay (Requirement 11.21). Every piece can be switched off here alone.
import { MAX_TALLY_MARKS } from "../../components/raked-strokes";
import {
  CLAW_DOOR_1,
  CLAW_DOOR_6,
  DOORS_AHEAD,
  EYE_FADE,
  EYE_MAX,
  EYE_MIN,
  CREEP_STEP,
  FIGURE_CLEAR,
  FIGURE_FAR,
  FIGURE_NEAR,
  TAIL_SEGMENTS,
  WALL_SLOTS,
} from "./hall-geometry";
import type { Placement } from "./hall-geometry";

export type WallPiece = "tally" | "hand" | "hands" | "tear" | "tear-hand";
export type ClawPlacement = Placement;

export interface SegmentScenery {
  /** What hangs on the wall opposite the door; null on the mouth, the tail and an empty tally slot. */
  wall: WallPiece | null;
  /** Index into WALL_SLOTS for `wall`; null when `wall` is null. */
  wallSlot: number | null;
  /** Claw marks on this segment's leaf (doors 1 and 6 only). */
  claw: ClawPlacement | null;
  floor: "feet" | "trail" | null;
  /** Opacity of the footprints; 0 without them. */
  feetOpacity: number;
  slump: boolean;
  pool: boolean;
  sconce: boolean;
}

/** The mouth of the hall: the segment before door 1. */
export const MOUTH = -1;
/** Segments of doors 1 and 6, which carry claw marks. */
const CLAW_SEGMENTS: ReadonlyMap<number, ClawPlacement> = new Map([
  [0, CLAW_DOOR_1],
  [5, CLAW_DOOR_6],
]);
/** Doors 1 to 4 have footprints; the drag trail starts at door 5. */
const FEET_SEGMENTS = 4;
/** The slumped shape sits by door 6 (segment 5); the hall fades it once the guest has walked past it. */
export const SLUMP_SEGMENT = 5;

function pieceOf(slot: number): WallPiece | null {
  const kinds = (WALL_SLOTS[slot] ?? []).map((item) => item.kind);
  if (kinds.length === 0) return null;
  if (kinds.includes("tear")) return kinds.includes("hand") ? "tear-hand" : "tear";
  if (kinds.includes("tally")) return "tally";
  return kinds.length > 1 ? "hands" : "hand";
}

function wallOf(segment: number, doorCount: number, nights: number): { wall: WallPiece | null; wallSlot: number | null } {
  // Only a door segment has a wall opposite its door (the mock's `d ? WALL[i] : ""`).
  if (segment < 0 || segment >= doorCount) return { wall: null, wallSlot: null };
  const slot = segment % WALL_SLOTS.length;
  const wall = pieceOf(slot);
  if (wall === null) return { wall: null, wallSlot: null };
  // A tally counts the nights; with no countable night count the slot stays empty, never a typeset number.
  if (wall === "tally" && !(Number.isInteger(nights) && nights >= 1 && nights <= MAX_TALLY_MARKS)) {
    return { wall: null, wallSlot: null };
  }
  return { wall, wallSlot: slot };
}

/** The scenery of one segment: -1 is the mouth, 0 to doorCount - 1 are doors, the rest is the tail. */
export function sceneryFor(segment: number, doorCount: number, nights: number): SegmentScenery {
  const doors = Math.max(0, Math.floor(doorCount));
  const isDoor = segment >= 0 && segment < doors;
  const firstTail = doors;
  const slumpAt = doors >= SLUMP_SEGMENT + 1 ? SLUMP_SEGMENT : firstTail;
  const feet = isDoor && segment < FEET_SEGMENTS;
  let floor: SegmentScenery["floor"] = null;
  if (feet) floor = "feet";
  else if (segment >= 0) floor = "trail";
  return {
    ...wallOf(segment, doors, nights),
    claw: isDoor ? (CLAW_SEGMENTS.get(segment) ?? null) : null,
    floor,
    feetOpacity: feet ? Math.min(0.9, 0.3 + segment * 0.28) : 0,
    slump: segment === slumpAt,
    pool: segment === firstTail,
    sconce: segment === MOUTH,
  };
}

/**
 * How deep the figure stands, in segments from the mouth: far down the hall, coming one step nearer per
 * creep, but never nearer than FIGURE_NEAR to the eye and always behind the last drawn door (P04.18).
 * Its far place is kept inside the end of the hall, so the fog at the end never hides it in a short hall,
 * and it creeps from there; the clearance behind the last drawn door always wins.
 */
export function figureDepth({ doorCount, current, creep }: { doorCount: number; current: number; creep: number }): number {
  const lastDrawnDoor = Math.min(doorCount - 1, current + DOORS_AHEAD);
  const endOfHall = Math.max(0, doorCount) + TAIL_SEGMENTS - FIGURE_CLEAR;
  const far = Math.min(current + FIGURE_FAR, endOfHall) - creep * CREEP_STEP;
  return Math.max(current + FIGURE_NEAR, lastDrawnDoor + 1 + FIGURE_CLEAR, far);
}

/** Opacity of the figure's two points of light: faint far away, a little brighter as it comes nearer. */
export function eyeOpacity({ figure, current }: { figure: number; current: number }): number {
  const raw = 1 - (figure - current - FIGURE_NEAR) / EYE_FADE;
  return Math.min(EYE_MAX, Math.max(EYE_MIN, Number.isFinite(raw) ? raw : EYE_MIN));
}
