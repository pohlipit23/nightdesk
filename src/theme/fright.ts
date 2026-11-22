import { useSyncExternalStore } from "react";
import { DEFAULT_FRIGHT_LEVEL, FRIGHT_LEVELS, motionByLevel } from "./tokens";
import type { FrightLevel, MotionProfile } from "./tokens";

export type Presentation = "plain" | "full";

export interface FrightView {
  presentation: Presentation;
  scenery: "none" | "changing";
  motion: "reduced" | "full";
}

export interface FrightProfile {
  durMs: MotionProfile["durMs"];
  ambientState: MotionProfile["ambientState"];
  travel: MotionProfile["travel"];
  cueGain: number;
  bedGain: number;
}

export const FRIGHT_STORAGE_KEY = "nd-fright";

export function isFrightLevel(value: unknown): value is FrightLevel {
  return typeof value === "string" && (FRIGHT_LEVELS as readonly string[]).includes(value);
}

/** A level name from an earlier release: `dusk` was removed in the November 2026 redesign. */
const RETIRED_LEVELS: Readonly<Record<string, FrightLevel>> = { dusk: "witching-hour" };

/** The stored value as a current level, or null when it is not one. A retired `dusk` becomes Witching Hour. */
export function migrateStoredLevel(stored: string | null): FrightLevel | null {
  if (isFrightLevel(stored)) return stored;
  if (stored !== null && Object.hasOwn(RETIRED_LEVELS, stored)) return RETIRED_LEVELS[stored] ?? null;
  return null;
}

/**
 * A valid stored level wins, else Witching Hour. Amended 2026-11-22 (owner ruling): the operating system's
 * reduced-motion setting is ignored, so a first visit always starts at Witching Hour with full motion. Lights On,
 * behind the brand lamp, is the documented way to stop the motion.
 */
export function resolveLevel(stored: string | null): FrightLevel {
  return migrateStoredLevel(stored) ?? DEFAULT_FRIGHT_LEVEL;
}

/** Presentation, scenery and motion all follow the level alone: Lights On is plain, still and motion-free. */
export function viewOf(level: FrightLevel): FrightView {
  return {
    presentation: level === "lights-on" ? "plain" : "full",
    scenery: level === "lights-on" ? "none" : "changing",
    motion: level === "lights-on" ? "reduced" : "full",
  };
}

const GAINS: Readonly<Record<FrightLevel, { cueGain: number; bedGain: number }>> = {
  "lights-on": { cueGain: 0, bedGain: 0 },
  "witching-hour": { cueGain: 1, bedGain: 0.4 },
};

export function profileOf(level: FrightLevel): FrightProfile {
  const motion = motionByLevel[level];
  return {
    durMs: motion.durMs,
    ambientState: motion.ambientState,
    travel: motion.travel,
    ...GAINS[level],
  };
}

export interface FrightEnv {
  root: Pick<HTMLElement, "setAttribute" | "removeAttribute"> | null;
  readStored: () => string | null;
  writeStored: (level: FrightLevel) => void;
  doc: Pick<Document, "hidden" | "addEventListener" | "removeEventListener"> | null;
}

export interface FrightStore {
  getLevel: () => FrightLevel;
  getView: () => FrightView;
  setLevel: (level: FrightLevel) => void;
  subscribe: (listener: () => void) => () => void;
  destroy: () => void;
}

export function createFrightStore(env: FrightEnv): FrightStore {
  const snapshots = new Map<FrightLevel, FrightView>();
  for (const level of FRIGHT_LEVELS) snapshots.set(level, Object.freeze(viewOf(level)));

  let level = resolveLevel(env.readStored());
  const listeners = new Set<() => void>();

  // data-motion="reduced" marks the motion-free profile, which only Lights On selects (the OS setting is ignored).
  const writeAttributes = () => {
    env.root?.setAttribute("data-fright", level);
    if (viewOf(level).motion === "reduced") env.root?.setAttribute("data-motion", "reduced");
    else env.root?.removeAttribute("data-motion");
  };
  const writeDoc = () => {
    env.root?.setAttribute("data-doc", env.doc?.hidden ? "hidden" : "visible");
  };
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  writeAttributes();
  writeDoc();
  env.doc?.addEventListener("visibilitychange", writeDoc);

  return {
    getLevel: () => level,
    getView: () => snapshots.get(level) as FrightView,
    setLevel(next) {
      level = next;
      writeAttributes();
      env.writeStored(next);
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      env.doc?.removeEventListener("visibilitychange", writeDoc);
      listeners.clear();
    },
  };
}

function browserEnv(): FrightEnv {
  if (typeof document === "undefined") {
    return { root: null, readStored: () => null, writeStored: () => {}, doc: null };
  }
  return {
    root: document.documentElement,
    readStored() {
      try {
        return window.localStorage.getItem(FRIGHT_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    writeStored(next) {
      try {
        window.localStorage.setItem(FRIGHT_STORAGE_KEY, next);
      } catch {
        // Blocked storage: the level lives in memory for the visit.
      }
    },
    doc: document,
  };
}

const store = createFrightStore(browserEnv());

export const getFrightLevel = store.getLevel;
export const setFrightLevel = store.setLevel;
export const subscribeFright = store.subscribe;
/** The current view, read from the store itself (not a React snapshot), for a continuation that runs after an await. */
export const getFrightView = store.getView;

export function useFrightView(): FrightView {
  return useSyncExternalStore(store.subscribe, store.getView, store.getView);
}

export function useFrightLevel(): FrightLevel {
  return useSyncExternalStore(store.subscribe, store.getLevel, store.getLevel);
}
