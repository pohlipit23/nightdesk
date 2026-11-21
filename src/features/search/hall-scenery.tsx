// The hall's scenery: everything in the corridor that carries no data (night-desk-design.md "Scenery"),
// placed by scenery-plan.ts. Everything here sits inside the hall's aria-hidden view, is never focusable or
// interactive, never covers a door, sign or control, and is never rendered at Lights On (the page shows the
// list there). The one exception to "no data" is the wall tally, which counts the nights of the stay.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import Tally from "../../components/tally";
import { useFrightView } from "../../theme/fright";
import { mark } from "../../theme/tokens";
import { CELL_H, tallyBox } from "../../components/raked-strokes";
import { segmentDarkness } from "./doors";
import { DOORS_AHEAD, DOORS_BEHIND, DYING_LAMP_BEFORE, EYE_GLINT_R, EYE_LEFT_X, EYE_R, EYE_RIGHT_X, EYE_Y, FEET_TILE_H, SEGMENT_DEPTH, TAIL_SEGMENTS, WALL_SLOTS } from "./hall-geometry";
import type { WallItem } from "./hall-geometry";
import { MOUTH, SLUMP_SEGMENT, eyeOpacity, sceneryFor } from "./scenery-plan";
import type { HallLayout, SegmentScenery } from "./scenery-plan";

const TALLY_HEIGHT = Number.parseFloat(mark["--nd-mark-3"]);
const FEET_TILES = Math.ceil(SEGMENT_DEPTH / FEET_TILE_H);

const placed = (item: WallItem): CSSProperties =>
  ({
    "--x": `${item.x}px`,
    "--y": `${item.y}px`,
    "--r": `${item.rotateDeg}deg`,
    "--s": String(item.scale ?? 1),
  }) as CSSProperties;

/** The tally's mark height, lowered so a long stay's gates still end on the wall (Tally keeps its minimum). */
function tallyHeight(nights: number, x: number): number {
  const box = tallyBox(nights);
  if (box.width <= 0) return TALLY_HEIGHT;
  const room = SEGMENT_DEPTH - x;
  return Math.min(TALLY_HEIGHT, (room * CELL_H) / box.width);
}

export function handprint(): ReactNode {
  return (
    <svg viewBox="0 0 70 190" preserveAspectRatio="none" focusable="false">
      <g data-part="print">
        <ellipse cx="35" cy="40" rx="17" ry="19" />
        <rect x="14" y="6" width="8" height="30" rx="4" transform="rotate(-14 18 30)" />
        <rect x="25" y="0" width="8" height="34" rx="4" />
        <rect x="37" y="0" width="8" height="34" rx="4" transform="rotate(4 41 30)" />
        <rect x="48" y="7" width="8" height="29" rx="4" transform="rotate(16 52 30)" />
        <rect x="2" y="34" width="18" height="8" rx="4" transform="rotate(28 4 38)" />
      </g>
      <g data-part="smear">
        <rect x="20" y="50" width="7" height="120" rx="3" />
        <rect x="30" y="52" width="9" height="136" rx="4" />
        <rect x="42" y="50" width="6" height="96" rx="3" />
        <rect x="50" y="46" width="4" height="60" rx="2" />
      </g>
    </svg>
  );
}

function wallItem(item: WallItem, key: number, nights: number): ReactNode {
  if (item.kind === "tally") {
    return (
      <i key={key} data-part="tally" style={placed(item)}>
        <Tally count={nights} height={tallyHeight(nights, item.x)} />
      </i>
    );
  }
  if (item.kind === "tear") return <i key={key} data-part="tear" style={placed(item)} />;
  return (
    <i key={key} data-part="hand" style={placed(item)}>
      {handprint()}
    </i>
  );
}

/** The pieces on the wall opposite a door (mock `WALL`), or nothing. */
export function wallScenery(plan: SegmentScenery, nights: number): ReactNode {
  if (plan.wallSlot === null) return null;
  const items = WALL_SLOTS[plan.wallSlot] ?? [];
  return items.map((item, i) => wallItem(item, i, nights));
}

const FOOT = (
  <>
    <path d="M22 26c8-2 14 6 14 18 0 12-3 22-2 30 1 8-4 14-10 13-7-1-9-8-8-18 1-10-3-18-2-28 1-9 3-14 8-15Z" />
    <circle cx="15" cy="18" r="3.2" />
    <circle cx="21" cy="13" r="3.4" />
    <circle cx="28" cy="11" r="3.8" />
    <circle cx="35" cy="14" r="4.6" />
    <circle cx="10" cy="25" r="2.6" />
  </>
);

function footprints(opacity: number): ReactNode {
  return (
    <i data-part="feet" style={{ "--feet-o": String(opacity) } as CSSProperties}>
      <svg viewBox={`0 0 90 ${FEET_TILES * FEET_TILE_H}`} focusable="false">
        {Array.from({ length: FEET_TILES }, (_, tile) => (
          <g key={tile} transform={`translate(0 ${(tile + 1) * FEET_TILE_H}) scale(1 -1)`}>
            {FOOT}
            <g transform="translate(90 85) scale(-1 1)">{FOOT}</g>
          </g>
        ))}
      </svg>
    </i>
  );
}

function trail(): ReactNode {
  return (
    <i data-part="trail">
      <svg viewBox="0 0 100 200" preserveAspectRatio="none" focusable="false">
        <path data-part="trail-body" d="M50 -20C44 40 58 70 48 110 42 150 56 170 50 220" strokeWidth="44" />
        <path data-part="trail-edge" d="M36 -20C32 50 44 90 34 130 30 160 40 180 36 220" strokeWidth="9" />
        <path data-part="trail-edge" d="M64 -20C60 40 72 80 62 120 58 160 68 180 64 220" strokeWidth="8" />
        <path data-part="trail-drip" d="M22 30v50M80 96v70M16 150v40" strokeWidth="4" />
      </svg>
    </i>
  );
}

/** What lies on the carpet of a segment: footprints, the drag trail, the pool. */
export function floorScenery(plan: SegmentScenery): ReactNode {
  return (
    <>
      {plan.floor === "feet" && footprints(plan.feetOpacity)}
      {plan.floor === "trail" && trail()}
      {plan.pool && <i data-part="pool" />}
    </>
  );
}

/** The slumped shape against the wall: one flat silhouette with a soft shadow, no face and no detail. */
export function slumpScenery(plan: SegmentScenery): ReactNode {
  if (!plan.slump) return null;
  return (
    <i data-part="slump">
      <svg viewBox="0 0 170 150" preserveAspectRatio="none" focusable="false">
        <ellipse data-part="slump-shadow" cx="92" cy="142" rx="76" ry="8" />
        <g data-part="slump-body">
          <ellipse cx="34" cy="40" rx="13" ry="15" transform="rotate(28 34 40)" />
          <path d="M14 58c10-8 30-8 40 0l8 50 78 22c8 2 10 10 2 12H20C8 142 4 120 8 96Z" />
          <path d="M50 62c16 8 24 30 22 52l-10 2c0-18-6-34-18-44Z" />
        </g>
      </svg>
    </i>
  );
}

/** The wall sconce at the mouth: a bracket and a round glass, steady, not a Lamp and never counted. */
function sconce(): ReactNode {
  return (
    <i data-part="sconce">
      <i data-part="sconce-glow" />
      <i data-part="sconce-bracket" />
      <i data-part="sconce-glass" />
    </i>
  );
}

/**
 * A segment with no door: the mouth, the tail, or (Witching Hour) a gap where a door is not drawn because the
 * figure stands in front of it. A gap is dark, as an unlit door is, and has no Lamp, so it states no progress.
 */
function emptySegment(index: number, at: number, kind: "mouth" | "tail" | "gap", doorCount: number, nights: number): ReactNode {
  const plan = sceneryFor(index, doorCount, nights);
  const style = { "--i": index, "--seg-dark": segmentDarkness(kind === "mouth" ? MOUTH : index, at, false) } as CSSProperties;
  return (
    <div key={`${kind}${index}`} data-part="segment" data-kind={kind} style={style}>
      <div data-part="wall" data-side="left">
        {plan.sconce && sconce()}
      </div>
      <div data-part="wall" data-side="right" />
      <div data-part="floor">{floorScenery(plan)}</div>
      <div data-part="ceiling" />
      {slumpScenery(plan)}
    </div>
  );
}

const FIGURE = (
  <>
    <ellipse cx="41" cy="24" rx="12" ry="18" transform="rotate(9 41 24)" />
    <path d="M36 38h9l1 30 14 6-5 180-3 258H42l-2-200-3 200H27l-2-258L20 74l15-6Z" />
    <path d="M21 74 12 190l-3 150 6 2 8-150 5-110ZM59 74l9 116 3 150-6 2-8-150-5-110Z" />
  </>
);

export interface HallSceneryProps {
  doorCount: number;
  /** The current door, or -1 while the hall has no doors (the view is at the mouth). */
  at: number;
  nights: number;
  searchKey: string;
  /** Where the figure, the last drawn door and the fog stand (`hallLayout`, with the Witching Hour creep). */
  layout: HallLayout;
  /** The door segments, drawn by HallDoor. */
  children: ReactNode;
}

interface SlumpTrack {
  key: string;
  at: number;
  seen: boolean;
  gone: boolean;
}

/**
 * The mouth and the tail of the hall around the door segments, the fog at the end and the figure in it.
 * `data-scenery` carries the fright view's scenery so the CSS can switch the Witching Hour changes on.
 * At Witching Hour a bare lamp hangs just before the figure and dies once (amended 2026-11-21, owner UAT).
 * It is not a door's Lamp: no shade, its own colour, beyond the last drawn door, never counted as progress.
 */
export function HallScenery({ doorCount, at, nights, searchKey, layout, children }: HallSceneryProps) {
  const { scenery, motion } = useFrightView();

  // The slumped shape is gone once the guest has walked past door 6 and steps back (mock `is-gone`).
  // The same start for a mount and a new search: standing at or past door 6 counts as having seen it.
  const fresh = (): SlumpTrack => ({ key: searchKey, at, seen: at >= SLUMP_SEGMENT, gone: false });
  const [slump, setSlump] = useState<SlumpTrack>(fresh);
  if (slump.key !== searchKey) {
    setSlump(fresh());
  } else if (slump.at !== at) {
    setSlump({ key: searchKey, at, seen: slump.seen || at >= SLUMP_SEGMENT, gone: slump.gone || (slump.seen && at < slump.at) });
  }

  // The page never shows the hall at Lights On; if it did, the doors would stay and the scenery would not.
  if (scenery === "none") return <div data-part="scenery">{children}</div>;

  const hasDoors = doorCount > 0;
  const showMouth = !hasDoors || at - DOORS_BEHIND <= 0;
  const showTail = !hasDoors || doorCount - 1 <= at + DOORS_AHEAD;
  const { figure } = layout;
  // At Witching Hour the doors beyond a nearer figure are not drawn; the corridor runs on through their
  // segments, dark and doorless, to the end of the no-creep door window, behind the fog.
  const firstGap = at + layout.ahead + 1;
  // Drawn to the end of the no-creep window: the fog hides what lies beyond it, also while it moves in under a creep.
  const lastGap = hasDoors ? Math.min(doorCount - 1, at + DOORS_AHEAD) : -1;
  const gaps = Array.from({ length: Math.max(0, lastGap - firstGap + 1) }, (_, k) => firstGap + k);
  const figureStyle = {
    "--figure": String(figure),
    "--figure-eyes": eyeOpacity({ figure, current: at }).toFixed(2),
  } as CSSProperties;

  return (
    <div data-part="scenery" data-scenery={scenery} data-slump-gone={slump.gone ? "" : undefined}>
      {showMouth && emptySegment(MOUTH, at, "mouth", doorCount, nights)}
      {children}
      {gaps.map((index) => emptySegment(index, at, "gap", doorCount, nights))}
      {showTail && Array.from({ length: TAIL_SEGMENTS }, (_, k) => emptySegment(doorCount + k, at, "tail", doorCount, nights))}
      <div data-part="fog" style={{ "--fog": String(layout.fog) } as CSSProperties} />
      {scenery === "changing" && (
        <i
          data-part="dying-lamp"
          // Under reduced motion it is lit and still, also when that is switched on after it has died.
          data-still={motion === "reduced" ? "" : undefined}
          style={{ "--lamp-at": String(figure - DYING_LAMP_BEFORE) } as CSSProperties}
        >
          <i data-part="dying-bulb" />
        </i>
      )}
      <div data-part="figure" style={figureStyle}>
        <svg viewBox="0 0 80 515" preserveAspectRatio="none" focusable="false">
          <g data-part="figure-body">{FIGURE}</g>
          {scenery === "changing" && (
            <>
              <g data-part="figure-glint">
                <circle cx={EYE_LEFT_X} cy={EYE_Y} r={EYE_GLINT_R} />
                <circle cx={EYE_RIGHT_X} cy={EYE_Y} r={EYE_GLINT_R} />
              </g>
              <g data-part="figure-eyes">
                <circle cx={EYE_LEFT_X} cy={EYE_Y} r={EYE_R} />
                <circle cx={EYE_RIGHT_X} cy={EYE_Y} r={EYE_R} />
              </g>
            </>
          )}
        </svg>
      </div>
    </div>
  );
}

export interface CreepOptions {
  /** Witching Hour scenery, motion travel, the run complete. */
  enabled: boolean;
  /** Time between creeps while the guest is idle (a share of the ambient cycle, set by the Hall). */
  intervalMs: number;
  /** The dip fades over this (`durMs.walk`); the figure moves while the light is down. */
  walkMs: number;
  searchKey: string;
  /** The current door; any walk counts as activity and restarts the idle wait. */
  at: number;
  /** The hall root, watched so the figure only creeps while the hall is on screen. */
  rootRef: RefObject<HTMLElement | null>;
  /** Whether one more step from this creep count would bring the figure nearer; if not, no dip starts. */
  nearerFrom(creep: number): boolean;
}

/**
 * The Witching Hour creep: while the guest stands idle, the light dips, whatever is at the far end comes one
 * step nearer, and the light comes back. Slow fades both ways, never a flash. Resets per search.
 */
export function useCreep({ enabled, intervalMs, walkMs, searchKey, at, rootRef, nearerFrom }: CreepOptions): { creep: number; dip: boolean } {
  const [state, setState] = useState({ key: searchKey, creep: 0, dip: false });
  // Every new search key starts from zero, also a key seen before (search keys recur).
  if (state.key !== searchKey) setState({ key: searchKey, creep: 0, dip: false });
  const visible = useRef(true);
  // Read at each tick, so the last step does not cancel its own dip on the way out.
  const nearer = useRef(false);
  useLayoutEffect(() => {
    nearer.current = nearerFrom(state.key === searchKey ? state.creep : 0);
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      // Entries arrive in order; the last one for the hall is its current state.
      const last = entries.at(-1);
      if (last) visible.current = last.isIntersecting;
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [rootRef]);

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;
    const onScreen = () => visible.current && !document.hidden;
    const timers = new Set<number>();
    const later = (ms: number, run: () => void) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        run();
      }, ms);
      timers.add(id);
    };
    const interval = window.setInterval(() => {
      if (!nearer.current || !onScreen() || timers.size > 0) return;
      setState((s) => ({ ...s, dip: true }));
      // The figure moves only while the light is down and the hall is still in view.
      later(walkMs, () => {
        if (onScreen() && nearer.current) setState((s) => ({ ...s, creep: s.creep + 1 }));
      });
      later(walkMs * 2, () => setState((s) => ({ ...s, dip: false })));
    }, intervalMs);
    return () => {
      window.clearInterval(interval);
      for (const id of timers) window.clearTimeout(id);
      setState((s) => (s.dip ? { ...s, dip: false } : s));
    };
  }, [enabled, intervalMs, walkMs, searchKey, at]);

  const own = state.key === searchKey;
  return { creep: own ? state.creep : 0, dip: own && enabled && state.dip };
}
