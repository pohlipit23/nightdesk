// Hands on the glass (R07.7): the cover that plays while the route changes between the room, the guests, payment and
// the confirmation. This file is the small front door the pages and the Shell load; the stage that draws the prints
// and the smear is its own chunk (page-turn-stage.tsx) and loads when the first turn plays.
//
// `turn(go)` calls `go` at once, the same moment the step took without a cover (R07.7.3), and only then asks the
// layer to cover. With no layer mounted (a test, an error page), at Lights On or at reduced motion it is only `go`.

import { Component, lazy, Suspense, useCallback, useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useFrightView } from "../../theme/fright";
import { PAGE_TURN_MS } from "./page-turn-timing";

export { PAGE_TURN_MS };

export interface TurnState {
  /** The turn's own number, which seeds where its prints land. */
  id: number;
  /** The store's clock when it began. */
  startedAt: number;
}

export interface PageTurnClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PageTurnStore {
  getSnapshot(): TurnState | null;
  subscribe(listener: () => void): () => void;
  /** A layer says it is mounted; returns the way to say it has gone. */
  mount(): () => void;
  /** Begins a turn when a layer is mounted and none is playing. True when one began. */
  start(): boolean;
  /** Ends the turn early, as the cap timer does. */
  end(id: number): void;
  now(): number;
}

const browserClock: PageTurnClock = {
  now: () => (typeof performance === "undefined" ? Date.now() : performance.now()),
  setTimeout: (cb, ms) => setTimeout(cb, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createPageTurnStore(clock: PageTurnClock = browserClock): PageTurnStore {
  const listeners = new Set<() => void>();
  let layers = 0;
  let counter = 0;
  let current: TurnState | null = null;
  let cap: unknown = null;

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const end = (id: number) => {
    if (current === null || current.id !== id) return;
    current = null;
    if (cap !== null) clock.clearTimeout(cap);
    cap = null;
    notify();
  };

  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    mount() {
      layers += 1;
      return () => {
        layers -= 1;
        if (layers === 0 && current !== null) end(current.id);
      };
    },
    start() {
      // One turn at a time: a second step while one plays only changes the route, as it always did.
      if (layers === 0 || current !== null) return false;
      counter += 1;
      const id = counter;
      current = { id, startedAt: clock.now() };
      // The cap holds whatever the page, the chunk or the stage does (R07.7.7).
      cap = clock.setTimeout(() => end(id), PAGE_TURN_MS);
      notify();
      return true;
    },
    end,
    now: () => clock.now(),
  };
}

export const pageTurns = createPageTurnStore();

export interface PageTurn {
  /**
   * Runs `go` now and plays the cover where it applies. Returns what `go` returns. `worthIt` may say, from the
   * result, that nothing happened (a hand-off that was not followed), and then there is no cover.
   */
  turn<T>(go: () => T, worthIt?: (result: T) => boolean): T;
}

export function usePageTurn(store: PageTurnStore = pageTurns): PageTurn {
  const { presentation, motion } = useFrightView();
  const covers = presentation === "full" && motion === "full";
  const turn = useCallback(
    <T,>(go: () => T, worthIt?: (result: T) => boolean): T => {
      const result = go();
      if (covers && (worthIt === undefined || worthIt(result))) store.start();
      return result;
    },
    [covers, store],
  );
  return { turn };
}

const importStage = () => import("./page-turn-stage");
const Stage = lazy(importStage);

/** Starts loading the stage, so the first turn does not wait for it. Safe to call more than once. */
export function preloadPageTurn(): void {
  void importStage().catch(() => undefined);
}

/** A stage that fails to load or draw leaves the page as it is: the cover is a decoration. */
class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

const PRELOAD_AFTER_MS = 3000;

/** The routes a turn leaves from: the room to the guests, the guests to payment, payment to the confirmation (R07.7.1). */
const TURN_ROUTE = /^\/(?:hotel|ledger|payment)\/[^/]+/;

export function isTurnRoute(pathname: string): boolean {
  return TURN_ROUTE.test(pathname);
}

export interface PageTurnLayerProps {
  store?: PageTurnStore;
  /** True on a route a turn can start from. The stage chunk is fetched in the idle only there (and only at full motion), never for a guest who stays on search or a 404. */
  preload?: boolean;
  /** Starts the fetch; a test seam over preloadPageTurn. */
  preloadStage?: () => void;
}

export function PageTurnLayer({ store = pageTurns, preload = true, preloadStage = preloadPageTurn }: PageTurnLayerProps) {
  const { presentation, motion } = useFrightView();
  const turn = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => store.mount(), [store]);
  // A turn cannot play at Lights On or reduced motion, so the stage is not downloaded for those guests.
  const preloads = preload && presentation === "full" && motion === "full";
  useEffect(() => {
    if (!preloads) return;
    const handle = setTimeout(preloadStage, PRELOAD_AFTER_MS);
    return () => clearTimeout(handle);
  }, [preloads, preloadStage]);
  // The cover is aria-hidden and inert, so a guest who presses Tab while it plays would have focus moving on a page
  // they cannot see (the wipe is above the header). Resuming keyboard navigation ends the decoration.
  const turnId = turn === null ? null : turn.id;
  useEffect(() => {
    if (turnId === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") store.end(turnId);
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [store, turnId]);
  if (turn === null) return null;
  return (
    <StageBoundary key={turn.id}>
      <Suspense fallback={null}>
        <Stage turn={turn} store={store} />
      </Suspense>
    </StageBoundary>
  );
}
