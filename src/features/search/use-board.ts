// Loads the talking board costume (R07.3.10): its own chunk, after first paint, and only at Witching Hour. The
// fields render and work without it; the costume joins them when it arrives. At Lights On nothing is requested.
// One load is shared by every field that dresses itself. A failed load is remembered until the page is reloaded
// and the door stays the plain form: asking again would import the same URL, which the browser's module loader
// may still hold as failed, so a retry could not promise a fresh request and is not attempted.
import { useEffect, useSyncExternalStore } from "react";
import { useFrightView } from "../../theme/fright";

/** The costume module: the board, the moon calendar, the candelabra, the stars and the corner words. */
export type Board = typeof import("./board");

/** Where the load stands: the costume once it has arrived, or that it could not be fetched. */
type Load = { board: Board | null; failed: boolean };

const NOT_LOADED: Load = { board: null, failed: false };
let current: Load = NOT_LOADED;
let pending: Promise<Board | null> | null = null;
const listeners = new Set<() => void>();

function settle(next: Load): void {
  current = next;
  for (const listener of [...listeners]) listener();
}

/** Starts the one load, and resolves with the costume (null when the chunk could not be fetched, until reload). */
export function loadBoard(): Promise<Board | null> {
  pending ??= import("./board").then(
    (module) => {
      settle({ board: module, failed: false });
      return module;
    },
    () => {
      settle({ board: null, failed: true });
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
const snapshot = () => current;
const server = (): Load => NOT_LOADED;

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

function useLoad(): { full: boolean; load: Load } {
  const { presentation } = useFrightView();
  const full = presentation === "full";
  useEffect(() => {
    if (!full) return;
    return whenIdle(() => void loadBoard());
  }, [full]);
  return { full, load: useSyncExternalStore(subscribe, snapshot, server) };
}

/**
 * The costume once it has loaded (null until then, and always null at Lights On), and whether it may still arrive
 * (Witching Hour, not loaded, not failed: a field reserves its room). One hook, so a field that needs both subscribes
 * and schedules its idle load once.
 */
export function useBoardStatus(): { board: Board | null; pending: boolean } {
  const { full, load } = useLoad();
  return { board: full ? load.board : null, pending: full && load.board === null && !load.failed };
}

/** The costume once it has loaded, else null: always null at Lights On. */
export function useBoard(): Board | null {
  return useBoardStatus().board;
}
