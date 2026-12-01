// The lift on the confirmation page (spec lift-scare): where its floor needle stands, when the scare on a confirmed
// booking may play, and the scare's timeline. Pure: no React, no timers, no I/O.
import type { StayState } from "../../../shared/schemas/stay";
import type { SoundCue } from "../../sound/sound-state";

/** Where the floor needle stands: the stay's real state on the dial above the gate. */
export type NeedleStop = "paying" | "booking" | "ground" | "between";

export function needleFor(state: StayState): NeedleStop | null {
  switch (state) {
    case "paying":
      return "paying";
    case "booking":
      return "booking";
    case "confirmed":
      return "ground";
    case "booking_failed":
      return "between";
    default:
      return null;
  }
}

export interface ScareLatchState {
  previous: StayState | null;
  fired: boolean;
  /** The guest pressed Pay for this stay in this browser visit: that press was the start of the ride. */
  rode: boolean;
}

export function scareLatchStart(rode = false): ScareLatchState {
  return { previous: null, fired: false, rode };
}

export const SCARE_LATCH_START: ScareLatchState = scareLatchStart(false);

const isWaiting = (state: StayState | null) => state === "paying" || state === "booking";

/**
 * One step of the latch: `fire` is true once, for a `confirmed` seen right after `paying` or `booking`, or for the first
 * `confirmed` when the guest pressed Pay this visit (the booking may land before the page's first read). A stay that is
 * confirmed on the first read with no Pay press had no ride on this page, so it never fires.
 */
export function stepScareLatch(latch: ScareLatchState, state: StayState): { latch: ScareLatchState; fire: boolean } {
  const fire = !latch.fired && state === "confirmed" && (latch.rode || isWaiting(latch.previous));
  return { latch: { previous: state, fired: latch.fired || fire, rode: latch.rode }, fire };
}

export function createScareLatch(rode = false): { observe(state: StayState): boolean } {
  let latch = scareLatchStart(rode);
  return {
    observe(state) {
      const step = stepScareLatch(latch, state);
      latch = step.latch;
      return step.fire;
    },
  };
}

export type ScarePhase = "jolt" | "dark" | "face" | "gate" | "reveal" | "done";

export const SCARE_PHASES: readonly ScarePhase[] = ["jolt", "dark", "face", "gate", "reveal", "done"];

/**
 * When each phase starts, in ms from the start of the scare (amended 2026-12-01, owner): the needle drops to G and the
 * car jolts, the light goes out, the face rushes at the gate and holds there trembling, the gate tears open, the rest
 * fades.
 */
export const SCARE_PHASE_AT_MS: Readonly<Record<ScarePhase, number>> = { jolt: 0, dark: 300, face: 600, gate: 1700, reveal: 2000, done: 2400 };

/** The overlay leaves the document by then. */
export const SCARE_MS = 2400;

/** The owner's cap on any scare (amended 2026-12-01, owner; was 1.5 s). */
export const SCARE_CAP_MS = 2500;

/**
 * Every full-screen brightness change: the dark car covers the page, the light goes out, the face comes up, the face and
 * the dark go with the gate onto the page, the rest of the gate fades.
 * WCAG 2.3.1 allows no more than three flashes in one second; there are never more than three changes in one second.
 */
export const BRIGHTNESS_CHANGES_AT_MS: readonly number[] = [0, 300, 600, 1700, 2000];

export function scarePhaseAt(ms: number): ScarePhase {
  let phase: ScarePhase = "jolt";
  for (const p of SCARE_PHASES) if (ms >= SCARE_PHASE_AT_MS[p]) phase = p;
  return phase;
}

/** The start of the next phase after `ms`, or null once the scare is done. */
export function nextScareChangeAfter(ms: number): number | null {
  for (const p of SCARE_PHASES) if (SCARE_PHASE_AT_MS[p] > ms) return SCARE_PHASE_AT_MS[p];
  return null;
}

/** The cue played as a phase starts: the car stops, the face hits the gate, the gate opens. */
export const SCARE_CUES: Readonly<Partial<Record<ScarePhase, SoundCue>>> = { jolt: "lift-jolt", face: "scream", gate: "gate-rattle" };

/** Something scrapes across the roof of the car: first after 2 s of waiting, then every 30 s, at most six times. */
export const SCRAPE_FIRST_MS = 2_000;
export const SCRAPE_EVERY_MS = 30_000;
export const SCRAPE_MAX = 6;
