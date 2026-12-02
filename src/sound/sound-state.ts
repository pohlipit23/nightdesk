import { profileOf } from "../theme/fright";
import type { FrightLevel } from "../theme/tokens";

export type SoundCue =
  | "door-knock"
  | "key-jingle"
  | "pen-scratch"
  | "hand-slap"
  | "thumb-press"
  | "door-tap"
  | "coin-drop"
  | "roof-scrape"
  | "lift-jolt"
  | "scream"
  | "gate-rattle"
  | "ledger-stamp";
export type SoundChoice = "on" | "off";

export const MASTER_CAP = 0.5;
export const CUE_MIN_GAP_MS = 300;
export const BED_FADE_IN_S = 2;
export const MUTE_RAMP_S = 0.05;

export interface SoundState {
  on: boolean;
  audible: boolean;
  silentHere: boolean;
}

export function soundStateOf(level: FrightLevel, choice: SoundChoice | null): SoundState {
  const on = choice === null ? level === "witching-hour" : choice === "on";
  const silentHere = level === "lights-on";
  return { on, audible: on && !silentHere, silentHere };
}

export function effectiveGains(level: FrightLevel, audible: boolean): { master: number; cue: number; bed: number } {
  const master = audible ? MASTER_CAP : 0;
  const profile = profileOf(level);
  return { master, cue: master * profile.cueGain, bed: master * profile.bedGain };
}

export function createCueGate(minGapMs: number): { allow(cue: SoundCue, nowMs: number): boolean } {
  const last = new Map<SoundCue, number>();
  return {
    allow(cue, nowMs) {
      const previous = last.get(cue);
      if (previous !== undefined && nowMs - previous < minGapMs) return false;
      last.set(cue, nowMs);
      return true;
    },
  };
}
