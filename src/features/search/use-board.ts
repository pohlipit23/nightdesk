// Loads the talking board costume (R07.3.10): its own chunk, after first paint, and only at Witching Hour. The
// fields render and work without it; the costume joins them when it arrives. At Lights On nothing is requested.
// One load is shared by every field that dresses itself; a failed load is dropped, the door stays plain, and the
// next mount tries again.
import { useEffect, useSyncExternalStore } from "react";
import { useFrightView } from "../../theme/fright";

/** The costume module: the board, the moon calendar, the candelabra, the stars and the corner words. */
export type Board = typeof import("./board");

let loaded: Board | null = null;
let pending: Promise<Board | null> | null = null;
const listeners = new Set<() => void>();

/** Starts the one load, and resolves with the costume (null when the chunk could not be fetched). */
export function loadBoard(): Promise<Board | null> {
  pending ??= import("./board").then(
    (module) => {
      loaded = module;
      for (const listener of [...listeners]) listener();
      return module;
    },
    () => {
      pending = null;
      return null;
    },
  );
  return pending;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => loaded;
const server = () => null;

type Idle = { requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };

/** Runs `run` once the browser is idle (at the latest after a second), or on the next tick where it cannot tell. */
function whenIdle(run: () => void): () => void {
  const scope = globalThis as Idle;
  if (typeof scope.requestIdleCallback === "function") {
    const id = scope.requestIdleCallback(run, { timeout: 1000 });
    return () => scope.cancelIdleCallback?.(id);
  }
  const timer = setTimeout(run, 0);
  return () => clearTimeout(timer);
}

/** The costume once it has loaded, else null: always null at Lights On. */
export function useBoard(): Board | null {
  const { presentation } = useFrightView();
  const full = presentation === "full";
  useEffect(() => {
    if (!full) return;
    return whenIdle(() => void loadBoard());
  }, [full]);
  const board = useSyncExternalStore(subscribe, snapshot, server);
  return full ? board : null;
}
