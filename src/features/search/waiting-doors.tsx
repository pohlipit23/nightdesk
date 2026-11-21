// The waiting hall (R07.4): while the search runs the hall shows six shut doors at once, each with a
// Threshold_Strip of light under it, and the Walker, a pair of feet shadows, passes along them. The doors are
// the hall's own HallDoor slots (hall.tsx hands a slot to its hotel with no unmount); this module holds the
// rules and the two small pieces of scenery: the strip and the Walker. All of it is aria-hidden scenery plus
// one piece of data, how many hotels have answered, which sets how many strips are warm.
import type { CSSProperties } from "react";
import { doorSideOf } from "../../lib/handoff/door-signal";
import type { WaitingDoor } from "./types";

/** Doors shown while the hall waits, three on each side (R07.4.1). */
export const WAITING_DOORS = 6;

/** Warm strips: one per hotel that has answered, never more than there are doors, never below none (P07.5). */
export function warmStrips(answered: number): number {
  if (!Number.isFinite(answered)) return 0;
  return Math.min(Math.max(Math.floor(answered), 0), WAITING_DOORS);
}

/** The waiting slots that follow `received` real doors: indexes `received` to the sixth, in the hall's own sides. */
export function waitingSlots(received: number): WaitingDoor[] {
  const first = Math.max(0, Math.floor(Number.isFinite(received) ? received : 0));
  return Array.from({ length: Math.max(0, WAITING_DOORS - first) }, (_, k) => {
    const index = first + k;
    return { index, side: doorSideOf(index), hotel: null, lampLit: false };
  });
}

/** The door the Walker stands at for a run's progress (0 to 1): `progress` mapped across the six doors. */
export function walkerStop(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(WAITING_DOORS - 1, Math.floor(Math.min(1, Math.max(0, progress)) * WAITING_DOORS));
}

export interface ThresholdStripProps {
  /** True once this door's hotel has arrived. A strip never goes cold again within a run. */
  warm: boolean;
}

/** The bar of light under a door's leaf: cold until its hotel has answered, then warm. */
export function ThresholdStrip({ warm }: ThresholdStripProps) {
  return <i data-part="strip" data-warm={warm ? "" : undefined} aria-hidden="true" />;
}

/** The light that a warm strip lays on the carpet in front of its door. */
export function ThresholdSpill({ warm, side }: { warm: boolean; side: "left" | "right" }) {
  return <i data-part="spill" data-side={side} data-warm={warm ? "" : undefined} aria-hidden="true" />;
}

export interface WaitingDoorsProps {
  /** Hotels received so far; strips warm to min(answered, 6). */
  answered: number;
  /** 0 to 1, from run.progress. Paces the walker. */
  progress: number;
  motion: "full" | "reduced";
}

/**
 * The Walker (R07.4.2): two feet shadows crossing the strips by `transform` only. With progress it stands at
 * the door that progress maps to and steps to the next in one walk duration; with none it loops at the
 * ambient pace, under `--nd-ambient-state` and `--nd-motion-travel`. At reduced motion there is no Walker
 * (R07.4.8): the strips alone show where the hotels are.
 */
export function WaitingDoors({ answered, progress, motion }: WaitingDoorsProps) {
  if (motion === "reduced") return null;
  const paced = Number.isFinite(progress) && progress > 0;
  const style = { "--walker-at": walkerStop(progress) } as CSSProperties;
  return (
    <div data-part="walker" data-paced={paced ? "" : undefined} data-warm-strips={warmStrips(answered)} style={style} aria-hidden="true">
      <i data-part="foot" data-foot="left" />
      <i data-part="foot" data-foot="right" />
    </div>
  );
}

export default WaitingDoors;
