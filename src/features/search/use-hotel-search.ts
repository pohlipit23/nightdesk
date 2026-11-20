// The engine: one search in flight per page. Restore or start per search key, stream with the polling
// fallback (only on StreamUnavailableError), the 45 s limit, abort and ignore-after-abort, paging, hold.
// The engine is a plain store (createSearchEngine) read through useSyncExternalStore, so every effect is
// driven from one place and the clock, timers and API are injected in tests.
import { useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import type { ApiError } from "../../../shared/errors";
import type { StreamFrame } from "../../../shared/schemas/search";
import { ApiClientError } from "../../lib/api/client";
import { fetchSearchPage, streamSearch, StreamUnavailableError } from "../../lib/api/search";
import { searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { heldRuns, holdRun, takeHeldRun } from "./held-run";
import type { HeldStore } from "./held-run";
import { expectOutcome, reportOutcome } from "./search-outcome";
import { PAGE_SIZE, toSearchRequest } from "./search-request";
import { initialRun, reduceRun } from "./search-run";
import type { RunEvent } from "./search-run";
import type { HotelSearch, SearchOutcome, SearchRun } from "./types";

/** A search with no `done` and no progress of 1 by then ends as timed out (R04.6.3). */
export const SEARCH_TIMEOUT_MS = 45_000;
/** Polling fallback cadence, start to start (R04.6.2). */
export const POLL_INTERVAL_MS = 1_500;

export interface HotelSearchDeps {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
  streamSearch: typeof streamSearch;
  fetchSearchPage: typeof fetchSearchPage;
  held: HeldStore;
}

/** What the engine adds to the shared HotelSearch contract for ResultsPage. */
export interface EngineSearch extends HotelSearch {
  /** The search key the snapshot belongs to. */
  key: string;
  /** The one automatic retry when a rate-limit countdown reaches zero (R04.9.2). */
  autoRetry(): Promise<SearchOutcome>;
}

interface Snapshot {
  key: string;
  run: SearchRun;
  shown: number;
  restored: HotelSearch["restored"];
  restoredDoor: number | null;
  moreError: boolean;
}

interface Flight {
  key: string;
  controller: AbortController;
  timers: Set<unknown>;
  live: boolean;
  reported: boolean;
}

const SESSION_ERRORS: ReadonlySet<string> = new Set(["turnstile_failed", "turnstile_expired", "turnstile_blocked", "turnstile_missing"]);

/** The ApiError a failure is shown as. Session problems keep their own state (the app shell's). */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiClientError) return error.body;
  if (error instanceof Error && SESSION_ERRORS.has(error.message)) {
    return { code: "session_rejected", message: error.message, correlationId: "client" };
  }
  return { code: "partner_unavailable", message: "The booking system is not reachable.", correlationId: "client" };
}

/** A stream that ended without `done` reads as the switchboard notice (Error Handling table). */
const STREAM_ENDED: ApiError = { code: "partner_unavailable", message: "The search stream ended early.", correlationId: "client" };

function frameEvent(frame: StreamFrame): RunEvent {
  switch (frame.type) {
    case "meta":
      return { type: "meta", searchId: frame.searchId };
    case "results":
      return frame.progress === undefined
        ? { type: "results", hotels: frame.hotels }
        : { type: "results", hotels: frame.hotels, progress: frame.progress };
    case "done":
      return { type: "done", totalCount: frame.totalCount };
    case "error":
      return { type: "error", error: frame.error };
  }
}

function outcomeOf(run: SearchRun): SearchOutcome | null {
  if (run.status === "error") return { kind: "error" };
  if (run.status === "timed_out") return { kind: "timeout" };
  if (run.hotels.length > 0) return { kind: "results" };
  if (run.status === "empty") return { kind: "empty" };
  return null;
}

export type SearchEngine = ReturnType<typeof createSearchEngine>;

export function createSearchEngine(deps: HotelSearchDeps) {
  let snap: Snapshot = { key: "", run: initialRun(), shown: PAGE_SIZE, restored: "no", restoredDoor: null, moreError: false };
  const listeners = new Set<() => void>();
  let state: SearchState | null = null;
  let flight: Flight | null = null;
  let more: AbortController | null = null;
  const clock = { now: deps.now, setTimer: deps.setTimer, clearTimer: deps.clearTimer };

  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  const set = (patch: Partial<Snapshot>) => {
    snap = { ...snap, ...patch };
    emit();
  };
  const dispatch = (event: RunEvent) => {
    const run = reduceRun(snap.run, event);
    if (run !== snap.run) set({ run });
  };

  function addTimer(f: Flight, fn: () => void, ms: number): void {
    const id: unknown = deps.setTimer(() => {
      f.timers.delete(id);
      fn();
    }, ms);
    f.timers.add(id);
  }

  function clearTimers(f: Flight): void {
    for (const id of f.timers) deps.clearTimer(id);
    f.timers.clear();
  }

  function stopFlight(): void {
    if (!flight) return;
    flight.live = false;
    clearTimers(flight);
    flight.controller.abort();
    flight = null;
  }

  function stopMore(): void {
    more?.abort();
    more = null;
  }

  /** After each event of a flight: report the first outcome, and wind down once the run has ended. */
  function settle(f: Flight): void {
    if (!f.reported) {
      const outcome = outcomeOf(snap.run);
      if (outcome) {
        f.reported = true;
        reportOutcome(f.key, outcome);
      }
    }
    const status = snap.run.status;
    if (status === "searching") return;
    clearTimers(f);
    // A complete stream may still bring its done frame (the total); anything else stops here.
    if (status !== "complete" && status !== "empty") {
      f.live = false;
      f.controller.abort();
      if (flight === f) flight = null;
    }
  }

  async function poll(f: Flight, st: SearchState): Promise<void> {
    while (f.live) {
      const startedAt = deps.now();
      let page;
      try {
        page = await deps.fetchSearchPage(toSearchRequest(st, 1, PAGE_SIZE), f.controller.signal);
      } catch (error) {
        if (!f.live) return;
        dispatch({ type: "error", error: toApiError(error) });
        settle(f);
        return;
      }
      if (!f.live) return;
      dispatch({ type: "page", page });
      settle(f);
      if (!f.live || snap.run.status !== "searching") return;
      const wait = Math.max(0, POLL_INTERVAL_MS - (deps.now() - startedAt));
      await new Promise<void>((resolve) => addTimer(f, resolve, wait));
    }
  }

  function start(autoRetried: boolean): void {
    stopFlight();
    stopMore();
    if (!state) return;
    const st = state;
    const f: Flight = { key: snap.key, controller: new AbortController(), timers: new Set(), live: true, reported: false };
    flight = f;
    set({ run: reduceRun(snap.run, { type: "start", at: deps.now(), autoRetried }), shown: PAGE_SIZE, moreError: false });
    addTimer(
      f,
      () => {
        if (!f.live) return;
        dispatch({ type: "timeout" });
        settle(f);
      },
      SEARCH_TIMEOUT_MS,
    );
    let frames = 0;
    deps
      .streamSearch(
        toSearchRequest(st),
        {
          onFrame: (frame) => {
            if (!f.live) return;
            frames += 1;
            dispatch(frameEvent(frame));
            settle(f);
          },
        },
        f.controller.signal,
      )
      .then((end) => {
        if (!f.live) return;
        if (end === "ended" && snap.run.status === "searching") {
          dispatch({ type: "error", error: STREAM_ENDED });
          settle(f);
        }
      })
      .catch((error: unknown) => {
        if (!f.live) return;
        if (error instanceof StreamUnavailableError && frames === 0) {
          void poll(f, st);
          return;
        }
        dispatch({ type: "error", error: toApiError(error) });
        settle(f);
      });
  }

  return {
    getSnapshot: (): Snapshot => snap,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** On mount and on a new search key: restore a fresh held run, or search (R04.4.4, R04.12.4). */
    begin(next: SearchState): void {
      const key = searchKey(next);
      if (key === snap.key && state !== null) {
        // The same search again (React StrictMode runs effects twice): resume a search the cleanup cut.
        if (snap.run.status === "searching" && flight === null) start(snap.run.autoRetried);
        return;
      }
      stopFlight();
      stopMore();
      state = next;
      const taken = takeHeldRun(deps.held, key, deps.now());
      if (taken.kind === "fresh") {
        set({
          key,
          run: reduceRun(initialRun(), { type: "restore", held: taken.held }),
          shown: taken.held.shown,
          restored: "fresh",
          restoredDoor: taken.held.currentDoor,
          moreError: false,
        });
        return;
      }
      snap = { ...snap, key, restored: taken.kind === "expired" ? "expired" : "no", restoredDoor: null };
      start(false);
    },

    /** Unmount or key change: abort the request, cancel the poll and the timers, ignore what follows. */
    end(): void {
      stopFlight();
      stopMore();
    },

    restart(): Promise<SearchOutcome> {
      const outcome = expectOutcome(snap.key, clock);
      snap = { ...snap, restored: "no", restoredDoor: null };
      start(false);
      return outcome;
    },

    autoRetry(): Promise<SearchOutcome> {
      const outcome = expectOutcome(snap.key, clock);
      snap = { ...snap, restored: "no", restoredDoor: null };
      start(true);
      return outcome;
    },

    /** Reveals the next PAGE_SIZE hotels, requesting the next page when none are left to reveal. */
    async showMore(): Promise<void> {
      const { run, shown } = snap;
      if (shown < run.hotels.length) {
        set({ shown: shown + PAGE_SIZE, moreError: false });
        return;
      }
      if (!run.hasMore || !state) return;
      stopMore();
      const ctrl = new AbortController();
      more = ctrl;
      const page = Math.floor(run.hotels.length / PAGE_SIZE) + 1;
      try {
        const result = await deps.fetchSearchPage(toSearchRequest(state, page, PAGE_SIZE), ctrl.signal);
        if (more !== ctrl) return;
        more = null;
        dispatch({ type: "page", page: result, more: true });
        set({ shown: Math.max(shown, Math.ceil(snap.run.hotels.length / PAGE_SIZE) * PAGE_SIZE), moreError: false });
      } catch {
        if (more !== ctrl) return;
        more = null;
        set({ moreError: true });
      }
    },

    /** Called by useOpenDoor: stops a running search (status stopped), then holds the run (R04.12.4). */
    hold(currentDoor: number): void {
      if (snap.run.status === "searching") dispatch({ type: "stop" });
      stopFlight();
      stopMore();
      holdRun(deps.held, { key: snap.key, run: snap.run, currentDoor, shown: snap.shown });
    },
  };
}

function defaultDeps(): HotelSearchDeps {
  return {
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    streamSearch,
    fetchSearchPage,
    held: heldRuns,
  };
}

/**
 * The engine hook for ResultsPage. `deps` is read once, when the page mounts. The returned functions are
 * stable for the life of the page.
 */
export function useHotelSearch(state: SearchState, deps: Partial<HotelSearchDeps> = {}): EngineSearch {
  const [engine] = useState(() => createSearchEngine({ ...defaultDeps(), ...deps }));
  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const key = searchKey(state);
  const begin = useEffectEvent(() => engine.begin(state));
  useEffect(() => {
    begin();
    return () => engine.end();
  }, [key, engine]);
  return useMemo(
    () => ({
      key: snap.key,
      run: snap.run,
      shown: snap.shown,
      restored: snap.restored,
      restoredDoor: snap.restoredDoor,
      moreError: snap.moreError,
      restart: engine.restart,
      autoRetry: engine.autoRetry,
      showMore: engine.showMore,
      hold: engine.hold,
    }),
    [snap, engine],
  );
}
