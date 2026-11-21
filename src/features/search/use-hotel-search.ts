// The engine: one search in flight per page. Restore or start per search key, stream with the polling
// fallback (only on StreamUnavailableError), the 45 s limit, abort and ignore-after-abort, paging, hold.
// The engine is a plain store (createSearchEngine) read through useSyncExternalStore, so every effect is
// driven from one place and the clock, timers and API are injected in tests.
import { useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import type { ApiError } from "../../../shared/errors";
import type { SearchPage, StreamFrame } from "../../../shared/schemas/search";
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
/**
 * Polling fallback cadence, start to start (R04.6.2). 2 s, not the spec's first 1.5 s: at 1.5 s a 45 s poll
 * sends up to 7 requests in 10 s and trips the search rate limit (RL_SEARCH, 6 per 10 s); at 2 s it sends 5.
 */
export const POLL_INTERVAL_MS = 2_000;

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
  /** Counts each begin (a new key, a restore, a fresh search), so the page can tell activations apart. */
  activation: number;
  /** The one automatic retry when a rate-limit countdown reaches zero (R04.9.2). */
  autoRetry(): Promise<SearchOutcome>;
  /**
   * The search id to pass on for a hotel: the id of the "Show more hotels" page it came from, else the
   * run's own. Each page request is its own search, bound to the session (status.md).
   */
  searchIdOf(hotelId: string): string | null;
  /** When the search `searchIdOf` names began: the page request for a Show more hotel, else the run's start. */
  searchStartOf(hotelId: string): number | null;
}

export interface BeginOptions {
  /** Search afresh even when a held run exists: a sort or filter change, or Knock (R04.8.3). */
  restart?: boolean;
}

interface Snapshot {
  key: string;
  activation: number;
  run: SearchRun;
  shown: number;
  restored: HotelSearch["restored"];
  restoredDoor: number | null;
  moreError: boolean;
  /** The last page a "Show more hotels" request returned (0 for none). */
  lastPage: number;
  /** Search ids of hotels that arrived on a "Show more hotels" page with an id other than the run's. */
  pageSearchIds: ReadonlyMap<string, string>;
  /** Start of the Show more request behind each hotel in `pageSearchIds`, so its offers expire from their own search. */
  pageStartedAt: ReadonlyMap<string, number>;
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

/** A stream that ended without `done` and without progress 1 reads as the switchboard notice. */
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

const NO_IDS: ReadonlyMap<string, string> = new Map();
const NO_STARTS: ReadonlyMap<string, number> = new Map();

export type SearchEngine = ReturnType<typeof createSearchEngine>;

export function createSearchEngine(deps: HotelSearchDeps) {
  let snap: Snapshot = {
    key: "",
    activation: 0,
    run: initialRun(),
    shown: PAGE_SIZE,
    restored: "no",
    restoredDoor: null,
    moreError: false,
    lastPage: 0,
    pageSearchIds: NO_IDS,
    pageStartedAt: NO_STARTS,
  };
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

  /**
   * Applies a page and, in the same snapshot, records the search id of each hotel it adds: every page is
   * its own search request, bound to the session, so a hotel keeps the id of the page it came from.
   */
  const applyPage = (page: SearchPage, more: boolean, extra: Partial<Snapshot> = {}, requestedAt: number | null = null) => {
    const before = snap.run;
    const run = reduceRun(before, more ? { type: "page", page, more: true } : { type: "page", page });
    const known = new Set(before.hotels.map((h) => h.id));
    let ids: Map<string, string> | null = null;
    let starts: Map<string, number> | null = null;
    for (const hotel of page.results) {
      if (known.has(hotel.id) || snap.pageSearchIds.has(hotel.id)) continue;
      ids ??= new Map(snap.pageSearchIds);
      ids.set(hotel.id, page.searchId);
      if (requestedAt !== null) {
        starts ??= new Map(snap.pageStartedAt);
        starts.set(hotel.id, requestedAt);
      }
      known.add(hotel.id);
    }
    set({ run, ...(ids ? { pageSearchIds: ids } : {}), ...(starts ? { pageStartedAt: starts } : {}), ...extra });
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
    if (snap.run.status === "searching") return;
    f.live = false;
    clearTimers(f);
    f.controller.abort();
    if (flight === f) flight = null;
  }

  /** The search reached progress 1 but the stream gave no done frame: end it with what arrived. */
  function finishAtFullProgress(f: Flight): void {
    dispatch({ type: "done", totalCount: snap.run.hotels.length });
    settle(f);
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
      applyPage(page, false, { lastPage: Math.max(snap.lastPage, page.page) });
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
    set({
      run: reduceRun(snap.run, { type: "start", at: deps.now(), autoRetried }),
      shown: PAGE_SIZE,
      moreError: false,
      lastPage: 0,
      pageSearchIds: NO_IDS,
      pageStartedAt: NO_STARTS,
    });
    addTimer(
      f,
      () => {
        if (!f.live) return;
        // Progress 1 without a done frame is a finished search; anything less has timed out.
        if (snap.run.progress >= 1) {
          finishAtFullProgress(f);
          return;
        }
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
        if (!f.live || end !== "ended" || snap.run.status !== "searching") return;
        if (snap.run.progress >= 1) {
          finishAtFullProgress(f);
          return;
        }
        dispatch({ type: "error", error: STREAM_ENDED });
        settle(f);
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

    /**
     * On mount and on a new search key: restore a fresh held run, or search (R04.4.4, R04.12.4). With
     * `restart` the held run is not used: a sort or filter change starts from page 1 (R04.8.3).
     */
    begin(next: SearchState, options: BeginOptions = {}): void {
      const key = searchKey(next);
      if (key === snap.key && state !== null) {
        // The same search again (React StrictMode runs effects twice): resume a search the cleanup cut.
        if (snap.run.status === "searching" && flight === null) start(snap.run.autoRetried);
        return;
      }
      stopFlight();
      stopMore();
      state = next;
      const activation = snap.activation + 1;
      // A fresh search replaces what was held under this key, so a later Back cannot restore the old run.
      if (options.restart === true) deps.held.entries.delete(key);
      const taken = options.restart === true ? ({ kind: "none" } as const) : takeHeldRun(deps.held, key, deps.now());
      if (taken.kind === "fresh") {
        set({
          key,
          activation,
          run: reduceRun(initialRun(), { type: "restore", held: taken.held }),
          shown: taken.held.shown,
          restored: "fresh",
          restoredDoor: taken.held.currentDoor,
          moreError: false,
          lastPage: taken.extra.lastPage,
          pageSearchIds: taken.extra.searchIds,
          pageStartedAt: taken.extra.pageStartedAt ?? NO_STARTS,
        });
        // A Knock that lands on a held run settles with what is shown, with no request.
        const outcome = outcomeOf(snap.run);
        if (outcome) reportOutcome(key, outcome);
        return;
      }
      snap = { ...snap, key, activation, restored: taken.kind === "expired" ? "expired" : "no", restoredDoor: null };
      start(false);
    },

    /** Unmount or key change: abort the request, cancel the poll and the timers, ignore what follows. */
    end(): void {
      stopFlight();
      stopMore();
    },

    restart(): Promise<SearchOutcome> {
      // Knock again replaces the held run of this key, so a later remount cannot restore the old hall.
      deps.held.entries.delete(snap.key);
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

    /**
     * Reveals the next PAGE_SIZE hotels, then requests the next page when none are left to reveal. While
     * the search still runs only the local reveal happens, so a page request never races the polling.
     */
    async showMore(): Promise<void> {
      const { run, shown, lastPage } = snap;
      if (shown < run.hotels.length) {
        set({ shown: shown + PAGE_SIZE, moreError: false });
        return;
      }
      // Only a search that finished well pages on: no new hotels (or lamps) after an error, a timeout or
      // a stop (R04.5.6).
      if (!run.hasMore || (run.status !== "complete" && run.status !== "empty") || !state) return;
      stopMore();
      const ctrl = new AbortController();
      more = ctrl;
      set({ moreError: false });
      // Pages need not be full or disjoint, so after the first request the page number moves on from the
      // last page returned, not from the count of unique hotels.
      // The count seeds the first request after a stream; from then on the page cursor leads.
      const page = lastPage > 0 ? lastPage + 1 : Math.floor(run.hotels.length / PAGE_SIZE) + 1;
      const requestedAt = deps.now();
      try {
        const result = await deps.fetchSearchPage(toSearchRequest(state, page, PAGE_SIZE), ctrl.signal);
        if (more !== ctrl) return;
        more = null;
        const grown = reduceRun(snap.run, { type: "page", page: result, more: true }).hotels.length;
        applyPage(
          result,
          true,
          {
          shown: Math.max(shown, Math.ceil(grown / PAGE_SIZE) * PAGE_SIZE),
          moreError: false,
          // A page still filling (progress below 1) is asked for again next time.
          lastPage: result.progress >= 1 ? Math.max(page, result.page) : Math.max(lastPage, page - 1),
          },
          requestedAt,
        );
      } catch {
        if (more !== ctrl) return;
        more = null;
        set({ moreError: true });
      }
    },

    searchIdOf(hotelId: string): string | null {
      return snap.pageSearchIds.get(hotelId) ?? snap.run.searchId;
    },

    searchStartOf(hotelId: string): number | null {
      return snap.pageStartedAt.get(hotelId) ?? snap.run.startedAt;
    },
    /** Called by useOpenDoor: stops a running search (status stopped), then holds the run (R04.12.4). */
    hold(currentDoor: number): void {
      if (snap.run.status === "searching") dispatch({ type: "stop" });
      stopFlight();
      stopMore();
      holdRun(
        deps.held,
        { key: snap.key, run: snap.run, currentDoor, shown: snap.shown },
        { searchIds: snap.pageSearchIds, pageStartedAt: snap.pageStartedAt, lastPage: snap.lastPage },
      );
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
 * The engine hook for ResultsPage. `deps` is read once, when the page mounts. `restartFor(key)` is asked
 * when a new key begins: true searches afresh instead of restoring a held run. The returned functions
 * are stable for the life of the page.
 */
export function useHotelSearch(
  state: SearchState,
  deps: Partial<HotelSearchDeps> = {},
  restartFor: (key: string) => boolean = () => false,
): EngineSearch {
  const [engine] = useState(() => createSearchEngine({ ...defaultDeps(), ...deps }));
  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const key = searchKey(state);
  const begin = useEffectEvent(() => engine.begin(state, { restart: restartFor(key) }));
  useEffect(() => {
    begin();
    return () => engine.end();
  }, [key, engine]);
  return useMemo(
    () => ({
      key: snap.key,
      activation: snap.activation,
      run: snap.run,
      shown: snap.shown,
      restored: snap.restored,
      restoredDoor: snap.restoredDoor,
      moreError: snap.moreError,
      restart: engine.restart,
      autoRetry: engine.autoRetry,
      showMore: engine.showMore,
      hold: engine.hold,
      searchIdOf: engine.searchIdOf,
      searchStartOf: engine.searchStartOf,
    }),
    [snap, engine],
  );
}
