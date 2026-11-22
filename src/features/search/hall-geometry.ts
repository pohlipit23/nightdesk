// The hall's 3D geometry: the one home of these numbers (R04.11.15). Every value is the approved mock's
// (docs/design/residential-floor-mockup.html, `.lh`), in CSS pixels unless stated. They reach CSS only as
// `--hall-*` custom properties from `hallStyle()` or as inline placements; hall.css holds tokens and
// `var(--hall-*)` references only. Colours, spacing, fonts and durations are tokens, never here.
import type { CSSProperties } from "react";

/** `.h-view { perspective: 700px }` */
export const PERSPECTIVE = 700;
/** `.h-eye { transform: translateZ(700px) }`: the eye sits at the perspective point. */
export const EYE_Z = 700;
/** Height of the horizon in the view (`--oy`), wide and narrow. */
/** On a short wide stage the horizon keeps the current door's blade sign inside the stage. */
export const HORIZON_WIDE = "max(42%, 296px)";
/**
 * Between the narrow layout and 75rem the corridor is too narrow for the plate in the top corner to clear
 * the current door's blade sign, so the horizon drops until the sign (about 276 px above it) starts under
 * the plate (about 100 px tall). The mock overlaps them here; its brief asks for the sign to stay readable.
 */
export const HORIZON_MID = "max(42%, 392px)";
/**
 * On a short narrow stage the horizon sits 284 px into the view, below the mock's 255 px: the current door's
 * blade sign reaches about 276 px above the horizon (SIGN_Y at the sign's depth), so at 255 px its name went
 * under the plate strip, as it does in the mock's own phone view. The mock's note asks for it to stay readable.
 */
export const HORIZON_NARROW = "max(38%, 284px)";
/**
 * Block size of the hall: the mock's 800 px stage, and its narrow `clamp(560px, 100svh - 110px, 760px)`. The
 * mock's 7rem and 110 px are the chrome above its stage; here it is whatever sits above the hall (the app
 * header is two rows tall on a phone), measured into `--hall-top` by the Hall, so the bar stays on screen.
 */
export const HALL_BLOCK = "clamp(35rem, calc(100svh - var(--hall-top, 7rem)), 50rem)";
export const HALL_BLOCK_NARROW = "clamp(560px, calc(100svh - var(--hall-top, 110px)), 760px)";
/** Half the corridor width (`--hw`). The hall root is an inline-size container. */
export const HALF_WIDTH = "clamp(100px, 25cqi, 300px)";
/** Blade sign width (`--sw`). */
export const SIGN_WIDTH = "clamp(104px, 13cqi, 150px)";

/** One segment of the hall: its depth and the width of each wall. */
export const SEGMENT_DEPTH = 600;
/** The eye stands this far back from the start of the current segment. */
export const STAND_BACK = 300;
export const WALL_TOP = -240;
export const WALL_HEIGHT = 540;
export const FLOOR_Y = 300;
/** Skirting stops down the wall, from the top of the wall. */
export const SKIRT = [386, 390, 397] as const;

/** The door hole in the wall (`.h-hole` clip path) and the leaf that fills it. */
export const DOOR_X = 150;
export const DOOR_W = 300;
export const DOOR_TOP = 60;
export const DOOR_H = 480;
/** The frame round the hole (`.h-frame`). */
export const FRAME_X = 136;
export const FRAME_Y = 46;
export const FRAME_W = 328;
export const FRAME_H = 494;
export const FRAME_EDGE = 14;
/** The leaf's top and depth in its segment (`.h-leaf`): it fills the door hole of the wall. */
export const LEAF_Y = WALL_TOP + DOOR_TOP;
export const LEAF_Z = -(DOOR_X + DOOR_W);
/** The leaf stands this far in front of its wall, so it covers the hole without touching the wall plane. */
export const LEAF_INSET = 1;
/** Panel moulding inset on the leaf: block-start, inline, block-end (`.h-leaf::before`). */
export const PANEL_INSET = [70, 40, 56] as const;
/** The brass door number (`.h-no`): place and size on the leaf. */
export const PLATE_X = 123;
export const PLATE_Y = 22;
export const PLATE_W = 54;
export const PLATE_H = 32;
/** The knob (`.h-kn`): its top, and its inline start on a right and a left leaf. */
export const KNOB_Y = 250;
export const KNOB_X_RIGHT = 258;
export const KNOB_X_LEFT = 18;
export const KNOB_SIZE = 24;

/** The blade sign (`.h-sign`): top and depth in its segment. */
export const SIGN_Y = -236;
export const SIGN_Z = -300;

/** The ceiling lamp over each door (`.h-lamp`): place, size and cord length. */
export const LAMP_Y = -240;
export const LAMP_Z = -560;
export const LAMP_W = 90;
export const LAMP_H = 70;
export const LAMP_CORD = 22;
/** The lamp's conical shade (`.h-lamp::before`): inline start, width and height. */
export const LAMP_SHADE = [10, 70, 44] as const;
/** The lamp's glow square (`.h-lamp::after`) and its top above the lamp. */
export const GLOW_SIZE = 300;
export const GLOW_TOP = -70;

/**
 * The fog plane at the end of the hall (`.h-fog`): at most this far down the hall from the current door,
 * and never beyond the end of the tail.
 */
export const FOG_Z = -6000;
/** The carpet's diagonal weave, one band of the repeating stripe (`.h-floor`). */
export const WEAVE = 14;

/** The figure at the far end (`.h-thing`). */
export const FIGURE_W = 80;
export const FIGURE_H = 515;
export const FIGURE_TOP = -215;
/** Figure depths, in segments (`FAR`, `NEAR`, `creep()`), and how far it stays behind the last drawn door. */
export const FIGURE_FAR = 8.4;
export const FIGURE_NEAR = 1.6;
export const FIGURE_CLEAR = 0.5;
export const CREEP_STEP = 0.55;
/**
 * Witching Hour (amended 2026-11-21, owner UAT): the figure starts up to this many creep steps nearer than with no creep,
 * and creeping never brings it nearer than FIGURE_NEAREST segments ahead of the current door. The doors beyond
 * it are not drawn, so it never stands in front of a drawn door (P04.18).
 */
export const CREEP_HEAD_START = 8;
export const FIGURE_NEAREST = 3.6;
/** The bare lamp that dies at Witching Hour hangs this many segments in front of the figure. */
export const DYING_LAMP_BEFORE = 0.4;

/** Darkness laid over a segment (`light()` `--dk`). */
export const DARK_NEAR = 0.14;
export const DARK_STEP = 0.13;
export const DARK_LIT_MAX = 0.76;
export const DARK_UNLIT = 0.93;
/**
 * A waiting door (R07.4.1) darkens with its distance exactly as a lit door does (the two formulas are the same) until
 * the waiting cap applies. That cap is lower than DARK_LIT_MAX, so a far waiting door is LESS dark than a far lit one,
 * never so dark it cannot be seen. Tuning the two caps must keep that order.
 */
export const DARK_WAITING_MAX = 0.55;

/** Parallax tilt, in degrees, for a pointer at the edge of the hall (`pointermove`): rotateY, rotateX. */
export const TILT_Y_DEG = 5;
export const TILT_X_DEG = 3;

/** A placement on a door leaf or a wall: position in its own pixels, rotation and scale. */
export interface Placement {
  x: number;
  y: number;
  rotateDeg: number;
  scale?: number;
}

/** Claw marks on the leaves of doors 1 and 6 (`.ha-claw`). */
export const CLAW_DOOR_1: Placement = { x: 150, y: 270, rotateDeg: 12 };
export const CLAW_DOOR_6: Placement = { x: 60, y: 250, rotateDeg: -9 };

/** The slumped shape by door 6 (`.ha-slump`): size, and place on the floor against the opposite wall. */
export const SLUMP_W = 170;
export const SLUMP_H = 150;
/** Added to the negative half width: `translate3d(calc(6px - var(--hw)), 152px, -330px)`. */
export const SLUMP_X = 6;
export const SLUMP_Y = 152;
export const SLUMP_Z = -330;

/** Wall tallies (`.ha-tally` slots of `WALL`). */
export const TALLY_WALL: readonly [Placement, Placement] = [
  { x: 190, y: 150, rotateDeg: -2 },
  { x: 240, y: 120, rotateDeg: 3 },
];

/** One piece of scenery on a wall: what it is and where (`WALL` in the mock script). */
export interface WallItem extends Placement {
  kind: "tally" | "hand" | "tear";
}

/**
 * The mock's `WALL` list: what hangs on the wall opposite door i, cycled by segment index. Each slot is one
 * or more items; the slot's `WallPiece` name in scenery-plan.ts follows from its items.
 */
export const WALL_SLOTS: readonly (readonly WallItem[])[] = [
  [{ kind: "tally", ...TALLY_WALL[0] }],
  [{ kind: "hand", x: 250, y: 150, rotateDeg: -8 }],
  [
    { kind: "tear", x: 330, y: 40, rotateDeg: 0 },
    { kind: "hand", x: 150, y: 210, rotateDeg: 14, scale: 0.9 },
  ],
  [
    { kind: "hand", x: 180, y: 120, rotateDeg: -18 },
    { kind: "hand", x: 270, y: 170, rotateDeg: 6 },
    { kind: "hand", x: 360, y: 230, rotateDeg: 22, scale: 0.85 },
  ],
  [{ kind: "tally", ...TALLY_WALL[1] }],
  [{ kind: "tear", x: 140, y: 70, rotateDeg: 0 }],
  [{ kind: "hand", x: 300, y: 190, rotateDeg: -4 }],
];

/** Sizes of the wall pieces: a handprint with its dragged fingers, and a torn strip of paper. */
export const HAND_W = 70;
export const HAND_H = 190;
export const TEAR_W = 150;
export const TEAR_H = 240;

/** Floor marks: the footprint column (`.ha-feet`) and the drag trail (`.ha-drag`), as share of the runner. */
export const FEET_X = "40%";
export const FEET_W = 90;
export const FEET_TILE_H = 170;
export const DRAG_X = "34%";
export const DRAG_W = "30%";
/** The pool (`.ha-pool`) on the floor against the wall. */
export const POOL_TOP = 120;
export const POOL_W = "70%";
export const POOL_H = 400;

/** The wall sconce at the mouth: along the left wall, and its height in hall coordinates. */
export const SCONCE_X = 300;
export const SCONCE_Y = -150;

/**
 * The figure's eyes (`.h-thing` circles and `--ey`). Amended 2026-11-21 (owner UAT): at 1.5 and 0.15 to 0.4
 * they could not be seen, so they are larger and lit from the first door, with a soft glint round each.
 * Second UAT pass the same day: at 2.4 they still drew under a pixel at the figure's depth, so they are wider
 * apart and larger again, and hall.css gives them a glow.
 */
export const EYE_R = 4.5;
/** Under half the gap between the eyes, so the two glints stay two halos and never merge into one patch. */
export const EYE_GLINT_R = 7.5;
/** Eye centres in the figure's 80 by 515 viewBox: left and right x, and y. */
export const EYE_LEFT_X = 33;
export const EYE_RIGHT_X = 49;
export const EYE_Y = 24;
export const EYE_MIN = 0.8;
export const EYE_MAX = 1;
export const EYE_FADE = 6;

/** Doors drawn ahead of and behind the current door (R04.11.16), and empty segments after the last door. */
export const DOORS_AHEAD = 8;
export const DOORS_BEHIND = 1;
export const TAIL_SEGMENTS = 3;

/**
 * The waiting hall (R07.4). A Threshold_Strip is the bar of light under a door's leaf, STRIP_H tall with a glow
 * of STRIP_GLOW round it. The Walker is a pair of feet shadows on the carpet: each FOOT_W by FOOT_H, FOOT_GAP
 * apart, taking a stride of STEP_Z either way of its place.
 */
export const STRIP_H = 12;
export const STRIP_GLOW = 34;
export const FOOT_W = 60;
export const FOOT_H = 150;
export const FOOT_GAP = 120;
export const STEP_Z = 80;
/** How far the floor spill of a warm door reaches across the carpet, as a share of its width. */
export const SPILL_REACH = "100%";

/**
 * The camera walk-in (R07.5). The eye walks to the opened door (its middle is STAND_BACK plus half a segment
 * from the eye minus the half leaf), yaws CAMERA_YAW_DEG towards the door's side, then pushes through: the
 * wall's distance (`--hall-hw`) plus CAMERA_THROUGH into the room. The leaf swings CAMERA_SWING_DEG about its
 * far hinge. The two phases split as `walkPhases` does (walk-timing.ts): the turn takes the walk duration,
 * the push PUSH_SHARE of it, so the turn ends at 1 / (1 + PUSH_SHARE) of the move (62.5%, hall.css).
 */
export const CAMERA_WALK = STAND_BACK + (-LEAF_Z - DOOR_W / 2);
export const CAMERA_YAW_DEG = 90;
export const CAMERA_THROUGH = 140;
export const CAMERA_SWING_DEG = 100;

/** Width below which the narrow layout and the tap target apply (CSS media queries use `48rem`). */
export const NARROW_BELOW = 768;

const px = (n: number) => `${n}px`;

/** The `--hall-*` custom properties for the hall root. */
export function hallStyle(): CSSProperties {
  return {
    "--hall-perspective": px(PERSPECTIVE),
    "--hall-eye-z": px(EYE_Z),
    "--hall-horizon-wide": HORIZON_WIDE,
    "--hall-horizon-mid": HORIZON_MID,
    "--hall-horizon-narrow": HORIZON_NARROW,
    "--hall-block-wide": HALL_BLOCK,
    "--hall-block-narrow": HALL_BLOCK_NARROW,
    "--hall-hw": HALF_WIDTH,
    "--hall-sign-w": SIGN_WIDTH,
    "--hall-seg": px(SEGMENT_DEPTH),
    "--hall-stand": px(STAND_BACK),
    "--hall-wall-top": px(WALL_TOP),
    "--hall-wall-h": px(WALL_HEIGHT),
    "--hall-floor-y": px(FLOOR_Y),
    "--hall-skirt-1": px(SKIRT[0]),
    "--hall-skirt-2": px(SKIRT[1]),
    "--hall-skirt-3": px(SKIRT[2]),
    "--hall-door-x": px(DOOR_X),
    "--hall-door-x-end": px(DOOR_X + DOOR_W),
    "--hall-door-w": px(DOOR_W),
    "--hall-door-top": px(DOOR_TOP),
    "--hall-door-h": px(DOOR_H),
    "--hall-frame-x": px(FRAME_X),
    "--hall-frame-y": px(FRAME_Y),
    "--hall-frame-w": px(FRAME_W),
    "--hall-frame-h": px(FRAME_H),
    "--hall-frame-edge": px(FRAME_EDGE),
    "--hall-leaf-y": px(LEAF_Y),
    "--hall-leaf-z": px(LEAF_Z),
    "--hall-leaf-inset": px(LEAF_INSET),
    "--hall-panel-inset": PANEL_INSET.map(px).join(" "),
    "--hall-plate-x": px(PLATE_X),
    "--hall-plate-y": px(PLATE_Y),
    "--hall-plate-w": px(PLATE_W),
    "--hall-plate-h": px(PLATE_H),
    "--hall-knob-y": px(KNOB_Y),
    "--hall-knob-x-right": px(KNOB_X_RIGHT),
    "--hall-knob-x-left": px(KNOB_X_LEFT),
    "--hall-knob-size": px(KNOB_SIZE),
    "--hall-sign-y": px(SIGN_Y),
    "--hall-sign-z": px(SIGN_Z),
    "--hall-lamp-y": px(LAMP_Y),
    "--hall-lamp-z": px(LAMP_Z),
    "--hall-lamp-w": px(LAMP_W),
    "--hall-lamp-h": px(LAMP_H),
    "--hall-lamp-cord": px(LAMP_CORD),
    "--hall-lamp-at": `${(-LAMP_Z / SEGMENT_DEPTH) * 100}%`,
    "--hall-shade-x": px(LAMP_SHADE[0]),
    "--hall-shade-w": px(LAMP_SHADE[1]),
    "--hall-shade-h": px(LAMP_SHADE[2]),
    "--hall-glow": px(GLOW_SIZE),
    "--hall-glow-top": px(GLOW_TOP),
    "--hall-weave": px(WEAVE),
    "--hall-figure-w": px(FIGURE_W),
    "--hall-figure-h": px(FIGURE_H),
    "--hall-figure-top": px(FIGURE_TOP),
    "--hall-tilt-y-deg": `${TILT_Y_DEG}deg`,
    "--hall-tilt-x-deg": `${TILT_X_DEG}deg`,
    "--hall-slump-w": px(SLUMP_W),
    "--hall-slump-h": px(SLUMP_H),
    "--hall-slump-x": px(SLUMP_X),
    "--hall-slump-y": px(SLUMP_Y),
    "--hall-slump-z": px(SLUMP_Z),
    "--hall-hand-w": px(HAND_W),
    "--hall-hand-h": px(HAND_H),
    "--hall-tear-w": px(TEAR_W),
    "--hall-tear-h": px(TEAR_H),
    "--hall-feet-x": FEET_X,
    "--hall-feet-w": px(FEET_W),
    "--hall-drag-x": DRAG_X,
    "--hall-drag-w": DRAG_W,
    "--hall-pool-top": px(POOL_TOP),
    "--hall-pool-w": POOL_W,
    "--hall-pool-h": px(POOL_H),
    "--hall-sconce-x": px(SCONCE_X),
    "--hall-sconce-y": px(SCONCE_Y - WALL_TOP),
    "--hall-strip-h": px(STRIP_H),
    "--hall-strip-glow": px(STRIP_GLOW),
    "--hall-spill-reach": SPILL_REACH,
    "--hall-foot-w": px(FOOT_W),
    "--hall-foot-h": px(FOOT_H),
    "--hall-foot-gap": px(FOOT_GAP),
    "--hall-step-z": px(STEP_Z),
    "--hall-walk": px(CAMERA_WALK),
    "--hall-through": px(CAMERA_THROUGH),
    "--hall-swing": `${CAMERA_SWING_DEG}deg`,
  } as CSSProperties;
}

/**
 * The camera's own properties, set while a door is open (R07.5.3): the yaw turns towards the door's side
 * (left negative, right positive, from `doorSideOf`) and the push runs from 0 to 1 over the move.
 */
export function cameraStyle(side: "left" | "right"): CSSProperties {
  return {
    "--hall-yaw": `${side === "left" ? -CAMERA_YAW_DEG : CAMERA_YAW_DEG}deg`,
    "--hall-push": "1",
  } as CSSProperties;
}

/** Segments from the mouth to the fog plane: the end of the tail, or FOG_Z ahead of the current door. */
export function fogSegment(doorCount: number, current: number): number {
  return Math.min(doorCount + TAIL_SEGMENTS, current + -FOG_Z / SEGMENT_DEPTH);
}
