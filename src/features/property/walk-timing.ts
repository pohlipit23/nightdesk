// Timing and the mount rule of the Walk_In and Walk_Out (R05.9). Durations are read from the computed
// `--nd-dur-walk`, never from the fright level: the tokens make it 0s at Lights On and under reduced motion.
import { readHotelNavState } from "../../lib/handoff/hotel-nav-state";

/** The whole walk-in never takes longer than this (R05.9.1): turn plus push, and the hard cap timer. */
export const WALK_IN_MAX_MS = 1600;
/** The push through runs at this share of `--nd-dur-walk` (design.md "Walk-in and walk-out"). */
export const PUSH_SHARE = 0.6;

/** "1s" to 1000, "600ms" to 600, "calc(...)", "" or anything unreadable to 0 (a cut). */
export function parseDurationMs(value: string): number {
  const m = /^\s*(-?\d*\.?\d+)\s*(ms|s)\s*$/i.exec(value);
  if (!m) return 0;
  const n = Number(m[1]) * (m[2]!.toLowerCase() === "s" ? 1000 : 1);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A duration custom property from the computed style of `el` (the root by default), in ms. */
export function readDurationMs(name: string, el: Element | null = typeof document === "undefined" ? null : document.documentElement): number {
  if (el === null || typeof getComputedStyle !== "function") return 0;
  return parseDurationMs(getComputedStyle(el).getPropertyValue(name));
}

/** A plain custom property value from the computed style of the root ("" when unset). */
export function readCustomProperty(name: string, el: Element | null = typeof document === "undefined" ? null : document.documentElement): string {
  if (el === null || typeof getComputedStyle !== "function") return "";
  return getComputedStyle(el).getPropertyValue(name).trim();
}

export interface WalkPhases {
  turnMs: number;
  pushMs: number;
}

/**
 * The two phases from `--nd-dur-walk`: the turn takes the walk duration, the push 0.6 of it. If a theme
 * ever made that longer than WALK_IN_MAX_MS, both shrink in proportion, so the total never passes the cap.
 */
export function walkPhases(walkMs: number): WalkPhases {
  const walk = Number.isFinite(walkMs) && walkMs > 0 ? walkMs : 0;
  const total = walk * (1 + PUSH_SHARE);
  const scale = total > WALK_IN_MAX_MS ? WALK_IN_MAX_MS / total : 1;
  return { turnMs: walk * scale, pushMs: walk * PUSH_SHARE * scale };
}

export type NavigationKind = "PUSH" | "POP" | "REPLACE";

export interface WalkGateInput {
  /** react-router's navigation type for this location. */
  navigationType: NavigationKind | string;
  /** `location.state`, read with `readHotelNavState`. */
  navState: unknown;
  /** `location.key`. */
  locationKey: string;
  motion: "full" | "reduced";
}

// Location keys that have walked in this tab, so a revisit of the same entry is a cut (R05.9.5).
const walkedKeys = new Set<string>();

/**
 * The mount rule (R05.9.4, R05.9.5): a PUSH from the hall (a valid HotelNavState), an entry that has not
 * walked before, and full motion. A reload, a direct load and back or forward are POP, so they cut.
 */
export function shouldWalkIn(input: WalkGateInput, walked: ReadonlySet<string> = walkedKeys): boolean {
  return (
    input.navigationType === "PUSH" &&
    input.motion === "full" &&
    !walked.has(input.locationKey) &&
    readHotelNavState(input.navState) !== null
  );
}

/** Records that this history entry has walked in. */
export function markWalked(locationKey: string, walked: Set<string> = walkedKeys): void {
  walked.add(locationKey);
}
