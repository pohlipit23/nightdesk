// Where the hall stood on screen when a door was opened, kept for the camera walk-in (R07.5.3). The results
// page unmounts the moment the route changes, so the Hall_Stage's frozen copy cannot measure the live hall; it
// takes the box remembered here, so the move starts exactly where the guest saw the hall and ends in the
// same place on the way back (R07.5.5). Memory only, never stored; a reload empties it, and without a box the
// copy fills the window. A box belongs to the entry it was taken for (the search and the hotel whose door was
// opened), so a room reached again from an older search never plays on a newer search's bounds, and it belongs
// to one window size: after a resize the pixels no longer fit and the move is a cut.

/** The search and hotel a box was taken for: the held run's key and the opened hotel's id. */
export interface HallEntry {
  key: string;
  propertyId: string;
}

export interface HallBox {
  /** Viewport pixels. */
  top: number;
  left: number;
  width: number;
  height: number;
  /** The window the pixels were measured in (`innerWidth`, `innerHeight`). */
  viewportWidth: number;
  viewportHeight: number;
  /** The pointer tilt (-0.5 to 0.5) the hall had, so the first frame of the move matches the last of the hall. */
  tiltX: string;
  tiltY: string;
  /**
   * How far (px along the corridor) the live track still had to travel to the opened door: the track slides to a
   * door over a walk, and a door can be opened inside that step. 0 when it had settled. The camera's first frame
   * starts that far back, so the scene does not jump forward before the move begins.
   */
  trackLag: number;
  /** The hall was showing waiting doors (searching with fewer than six hotels), so the copy keeps all six slots. */
  waiting: boolean;
  /** The creep count the live hall's corridor was laid out with (Witching Hour head start and steps). */
  creep: number;
}

/**
 * The boxes kept, newest last: one per held search key, as the held runs are (a held run replaces the run held
 * under its key, so the box of the hotel opened last for a key replaces that key's earlier one), and the same
 * bound. Keeping one per search and hotel pair instead would let three doors of one search push out the box of
 * another search that is still held. The box names its hotel, so a lookup for another hotel of that search
 * finds nothing.
 */
const KEPT = 3;

const kept = new Map<string, { propertyId: string; box: HallBox }>();
let latest: HallBox | null = null;

/** The z translation of a computed `matrix3d(...)` transform, or null when it is not one (or is unreadable). */
function matrix3dZ(transform: string): number | null {
  const match = /^matrix3d\(([^)]*)\)$/.exec(transform);
  if (match?.[1] === undefined) return null;
  const z = Number(match[1].split(",")[14]);
  return Number.isFinite(z) ? z : null;
}

/** The z translation of a computed `matrix3d(...)` transform; 0 for `none`, a 2D matrix or anything unreadable. */
export function translateZOf(transform: unknown): number {
  return typeof transform === "string" ? (matrix3dZ(transform.trim()) ?? 0) : 0;
}

const LENGTH = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px)?$/i;

/** A length in px (`1000px`, `-4.5px`, a bare `0`), or null. */
function pxOf(value: string | undefined): number | null {
  const text = value?.trim();
  if (text === undefined || !LENGTH.test(text)) return null;
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * The z translation of a transform as the browser reports it: the resolved `matrix3d(...)` of a computed style,
 * or the `translate3d(x, y, z)` / `translateZ(z)` a transition's keyframe can carry; `none` and a 2D matrix are
 * 0. Null when it is none of these, so a caller never mixes a readable value with an unreadable one.
 */
function zOfTransform(transform: unknown): number | null {
  if (typeof transform !== "string") return null;
  const text = transform.trim();
  if (text === "none" || /^matrix\([^)]*\)$/.test(text)) return 0;
  const matrix = matrix3dZ(text);
  if (matrix !== null) return matrix;
  const t3 = /^translate3d\(([^)]*)\)$/.exec(text);
  if (t3?.[1] !== undefined) return pxOf(t3[1].split(",")[2]);
  const tz = /^translateZ\(([^)]*)\)$/.exec(text);
  return tz?.[1] === undefined ? null : pxOf(tz[1]);
}

interface TransitionLike {
  transitionProperty?: string;
  playState?: string;
  effect?: { getKeyframes?: () => Record<string, unknown>[] } | null;
}

/**
 * The distance the hall's track still had to travel: its interpolated transform now, less the one the running
 * transition ends on. 0 when no step is under way, and where the browser has no way to say (jsdom).
 */
function trackLagOf(root: Element): number {
  try {
    const track = root.querySelector('[data-part="track"]');
    if (track === null || typeof track.getAnimations !== "function") return 0;
    const step = (track.getAnimations() as TransitionLike[]).find((a) => a.transitionProperty === "transform" && a.playState === "running");
    const target = step?.effect?.getKeyframes?.().at(-1)?.["transform"];
    if (target === undefined) return 0;
    // Either value may be the resolved matrix or a translate list; one that cannot be read gives no lag at all,
    // not the other value's whole offset.
    const now = zOfTransform(getComputedStyle(track).transform);
    const end = zOfTransform(target);
    return now === null || end === null ? 0 : now - end;
  } catch {
    return 0;
  }
}

function viewport(): { width: number; height: number } {
  return typeof window === "undefined" ? { width: 0, height: 0 } : { width: window.innerWidth, height: window.innerHeight };
}

/**
 * Remembers the box of the live hall element for `entry`, or forgets the last one when there is none to measure.
 * Without an entry the box is kept as the latest only.
 */
export function rememberHallBox(root: Element | null, entry?: HallEntry): void {
  const forget = () => {
    latest = null;
    // The search's held run is now the one for this door: whatever box the key had belonged to another hotel.
    if (entry !== undefined) kept.delete(entry.key);
  };
  if (root === null || typeof root.getBoundingClientRect !== "function") {
    forget();
    return;
  }
  const rect = root.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) {
    forget();
    return;
  }
  const style = root instanceof HTMLElement ? root.style : null;
  const eye = root.querySelector<HTMLElement>('[data-part="eye"]');
  const eyeStyle = eye?.style ?? null;
  const creep = Number(root.getAttribute("data-layout-creep"));
  const size = viewport();
  const box: HallBox = {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    viewportWidth: size.width,
    viewportHeight: size.height,
    tiltX: eyeStyle?.getPropertyValue("--hall-tilt-x") || style?.getPropertyValue("--hall-tilt-x") || "0",
    tiltY: eyeStyle?.getPropertyValue("--hall-tilt-y") || style?.getPropertyValue("--hall-tilt-y") || "0",
    trackLag: trackLagOf(root),
    waiting: root.hasAttribute("data-waiting"),
    creep: Number.isFinite(creep) ? creep : 0,
  };
  latest = box;
  if (entry === undefined) return;
  kept.delete(entry.key);
  kept.set(entry.key, { propertyId: entry.propertyId, box });
  while (kept.size > KEPT) {
    const oldest = kept.keys().next();
    if (oldest.done) break;
    kept.delete(oldest.value);
  }
}

/** The box remembered for `entry`, or null; with no entry, the box of the last open. */
export function peekHallBox(entry?: HallEntry): HallBox | null {
  if (entry === undefined) return latest;
  const stored = kept.get(entry.key);
  return stored !== undefined && stored.propertyId === entry.propertyId ? stored.box : null;
}

/** Whether the box's pixels are still the window's: false after a resize or a rotation. */
export function hallBoxFits(box: HallBox): boolean {
  const size = viewport();
  return box.viewportWidth === size.width && box.viewportHeight === size.height;
}

/** For tests. */
export function forgetHallBox(): void {
  latest = null;
  kept.clear();
}

