import { useCallback, useSyncExternalStore } from "react";
import { getFrightLevel, subscribeFright } from "../theme/fright";
import type { FrightLevel } from "../theme/tokens";
import { createSoundEngine } from "./engine";
import type { EngineStatus, SoundEngine } from "./engine";
import { soundStateOf } from "./sound-state";
import type { SoundChoice, SoundCue } from "./sound-state";

export const SOUND_STORAGE_KEY = "nd-sound";
const UNLOCK_GESTURES = ["pointerdown", "click", "keydown", "touchend"] as const;

export interface SoundSnapshot {
  status: EngineStatus;
  pressed: boolean;
  silentHere: boolean;
}

export interface SoundBridgeDeps {
  engine: SoundEngine;
  readChoice: () => string | null;
  writeChoice: (choice: SoundChoice) => void;
  getLevel: () => FrightLevel;
  subscribeLevel: (listener: () => void) => () => void;
  gestureTarget: Pick<EventTarget, "addEventListener" | "removeEventListener"> | null;
  storageTarget?: Pick<EventTarget, "addEventListener" | "removeEventListener"> | null;
}

export interface SoundBridge {
  engine: SoundEngine;
  getSnapshot: () => SoundSnapshot;
  subscribe: (listener: () => void) => () => void;
  toggle: () => void;
  dispose: () => void;
}

const parseChoice = (value: string | null): SoundChoice | null => (value === "on" || value === "off" ? value : null);

export function createSoundBridge(deps: SoundBridgeDeps): SoundBridge {
  const { engine } = deps;
  const listeners = new Set<() => void>();
  let snapshot: SoundSnapshot = { status: engine.getStatus(), pressed: false, silentHere: false };

  const compute = () => {
    const state = soundStateOf(deps.getLevel(), parseChoice(deps.readChoice()));
    return { state, status: engine.getStatus() };
  };

  const sync = () => {
    const { state, status } = compute();
    engine.setLevel(deps.getLevel());
    engine.setMuted(!state.audible);
    if (
      snapshot.status !== status ||
      snapshot.pressed !== state.audible ||
      snapshot.silentHere !== state.silentHere
    ) {
      snapshot = { status, pressed: state.audible, silentHere: state.silentHere };
    }
    for (const listener of [...listeners]) listener();
  };

  const removeGestureListeners = () => {
    for (const type of UNLOCK_GESTURES) deps.gestureTarget?.removeEventListener(type, unlock, true);
  };
  const unlock = (event?: Event) => {
    // A touch pointerdown is not user activation, so wait for touchend or click.
    if (event?.type === "pointerdown" && (event as PointerEvent).pointerType === "touch") return;
    removeGestureListeners();
    engine.unlock();
    sync();
  };
  for (const type of UNLOCK_GESTURES) deps.gestureTarget?.addEventListener(type, unlock, true);
  deps.storageTarget?.addEventListener("storage", sync);
  const offLevel = deps.subscribeLevel(sync);
  const offEngine = engine.subscribe(sync);
  sync();

  return {
    engine,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    toggle() {
      const { state, status } = compute();
      if (state.silentHere || status === "unavailable") return;
      try {
        deps.writeChoice(state.audible ? "off" : "on");
      } catch {
        return;
      }
      sync();
    },
    dispose() {
      removeGestureListeners();
      deps.storageTarget?.removeEventListener("storage", sync);
      offLevel();
      offEngine();
      listeners.clear();
    },
  };
}

type AudioContextConstructor = new () => unknown;

function audioConstructor(): AudioContextConstructor | null {
  const w = window as unknown as { AudioContext?: AudioContextConstructor; webkitAudioContext?: AudioContextConstructor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

let bridge: SoundBridge | null = null;

export function installSound(): SoundBridge {
  if (bridge) return bridge;
  const engine = createSoundEngine({
    createContext: () => {
      const Ctor = audioConstructor();
      return Ctor ? (new Ctor() as never) : null;
    },
    now: () => performance.now(),
    doc: document,
    isSupported: () => audioConstructor() !== null,
  });
  bridge = createSoundBridge({
    engine,
    readChoice() {
      try {
        return window.localStorage.getItem(SOUND_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    writeChoice(choice) {
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, choice);
      } catch {
        // Blocked storage: the choice is not remembered.
      }
    },
    getLevel: getFrightLevel,
    subscribeLevel: subscribeFright,
    gestureTarget: document,
    storageTarget: window,
  });
  return bridge;
}

export interface SoundApi extends SoundSnapshot {
  play: (cue: SoundCue) => void;
  setAmbient: (on: boolean) => void;
  toggle: () => void;
}

export function useSound(): SoundApi {
  const current = installSound();
  const snapshot = useSyncExternalStore(current.subscribe, current.getSnapshot, current.getSnapshot);
  // Stable across renders, so an effect that depends on them (the hall's ambient bed) runs only when its
  // own inputs change, not on every render.
  const play = useCallback((cue: SoundCue) => current.engine.play(cue), [current]);
  const setAmbient = useCallback((on: boolean) => current.engine.setAmbient(on), [current]);
  return { ...snapshot, play, setAmbient, toggle: current.toggle };
}

