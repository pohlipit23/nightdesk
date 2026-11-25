import { useCallback, useEffect, useRef, useState } from "react";
import { isExpirableState, type StayView } from "../../../shared/schemas/stay";
import { classifyApiError, type ApiErrorKind } from "../../app/api-error-kind";
import { ApiClientError } from "../api/client";
import { getStay as defaultGetStay } from "../api/stays";
import { msUntil } from "./hold-clock";
import { isPolledState, routeForState, type StayRoute } from "./route-for-state";

export interface StayTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface UseStayDeps {
  /** Epoch ms. Injected so tests control the hold clock. */
  now?: () => number;
  getStay?: (id: string, signal?: AbortSignal) => Promise<StayView>;
  timers?: StayTimers;
}

export interface UseStayResult {
  status: StayRoute;
  view: StayView | null;
  error: ApiErrorKind | null;
  /** Re-reads the stay. Resolves when the new state is in place; never rejects. */
  refresh(): Promise<void>;
  /**
   * Takes the view a mutation returned (save, prebook, acknowledge). Callers run one mutation per stay at a time
   * (the page disables its forward actions while one is pending), so results arrive in the order they were made.
   */
  apply(view: StayView): void;
}

const browserTimers: StayTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

// The hold clock wakes at least this often, so a wall clock that jumps forward is noticed within a minute.
export const HOLD_CHECK_MS = 60_000;
// When the guest's clock says the hold has lapsed but the server still reports it open (its alarm has not run yet),
// the stay is read once more after this delay, then left on the lapse page.
export const RECONCILE_MS = 5_000;
// The stay API's own limit for retryAfter (R06.10.8), kept whole instead of the shorter shell-wide cap.
const MAX_STAY_RETRY_AFTER_SEC = 3600;

// While a stay is paying or being booked (R08.6.3) it is read again after each pause, one read at a time: every
// POLL_MS for the first POLL_SLOW_AFTER_MS, then every POLL_SLOW_MS for as long as the page is open. The Worker settles
// at 3 s for five minutes and then at 30 s, so reading faster would only repeat an answer. A read that failed waits the
// slow pause, so a rate limit is not pressed.
export const POLL_MS = 3_000;
export const POLL_SLOW_AFTER_MS = 120_000;
export const POLL_SLOW_MS = 15_000;

// One visit to one stay: the signal every read of it uses, and its single reconciling read (the pending handle and
// the deadlines already reconciled), so nothing carries over to the next visit.
interface Visit {
  id: string;
  visit: number;
  signal: AbortSignal;
  reconcile: unknown;
  reconciled: Set<string>;
}

function cancelReconcile(v: Visit, timers: StayTimers): void {
  if (v.reconcile !== null) timers.clear(v.reconcile);
  v.reconcile = null;
}

// `lapsed` is the hold clock's verdict on the guest's side; once true it wins over a failed re-read.
type Snapshot =
  | { id: string; kind: "ready"; view: StayView; lapsed: boolean }
  | { id: string; kind: "not_found" }
  | { id: string; kind: "error"; error: ApiErrorKind; view: StayView | null; lapsed: boolean };

function isLapsed(view: StayView, now: number): boolean {
  return isExpirableState(view.state) && msUntil(view.expiresAt, now) <= 0;
}

function isNotFound(err: unknown): boolean {
  return err instanceof ApiClientError && (err.status === 404 || err.body.code === "not_found");
}

function errorKind(err: unknown): ApiErrorKind {
  const kind = classifyApiError(err);
  if (kind.kind === "rate_limited" && err instanceof ApiClientError && typeof err.body.retryAfter === "number" && Number.isFinite(err.body.retryAfter)) {
    return { kind: "rate_limited", retryAfter: Math.min(MAX_STAY_RETRY_AFTER_SEC, Math.max(0, Math.ceil(err.body.retryAfter))) };
  }
  return kind;
}

/**
 * Loads one stay and keeps it in React state only (R06.4.8): nothing goes to storage or the URL. A timer to
 * `expiresAt` lapses the page on the guest's clock and re-reads the stay (R06.8.2); the server alarm stays the
 * authority. A 404 is `not_found`; any other failure is `error` with its kind for ApiErrorState, except after the
 * hold has lapsed, when the page stays on the lapse.
 */
export function useStay(stayId: string, deps: UseStayDeps = {}): UseStayResult {
  // Dependencies are fixed for the life of the component, so an inline object does not restart the load.
  const [d] = useState(() => ({
    now: deps.now ?? (() => Date.now()),
    getStay: deps.getStay ?? defaultGetStay,
    timers: deps.timers ?? browserTimers,
  }));
  const [snap, setSnap] = useState<Snapshot | null>(null);
  // A new stay id starts from loading: nothing from an earlier visit to any stay is shown while it loads.
  const [shownId, setShownId] = useState(stayId);
  // Each visit to a stay id gets its own number, so callbacks from an earlier visit to the same id are told apart.
  const [visit, setVisit] = useState(0);
  if (shownId !== stayId) {
    setShownId(stayId);
    setSnap(null);
    setVisit((v) => v + 1);
  }
  const seq = useRef(0);
  // One lifecycle per shown stay: its id and the signal every read of it uses. Cleanup aborts all of them, so no
  // callback from an earlier stay or an unmounted page can change state or start a read.
  const life = useRef<Visit | null>(null);

  // Whether the last finished read failed, so the next poll waits the slow pause.
  const lastReadFailed = useRef(false);

  const load = useCallback(
    (first: string, forVisit: number, quiet = false): Promise<void> => {
      // Named inner function so the one reconciling read can call it again.
      const run = (id: string): Promise<void> => {
        const current = life.current;
        if (current === null || current.id !== id || current.visit !== forVisit || current.signal.aborted) return Promise.resolve();
        const { signal } = current;
        // A newer read supersedes a reconciling read still waiting.
        cancelReconcile(current, d.timers);
        const n = ++seq.current;
        const stale = () => n !== seq.current || signal.aborted;
        // The executor runs getStay at once; a synchronous throw becomes a rejection like any other failure.
        return new Promise<StayView>((resolve) => resolve(d.getStay(id, signal))).then(
          (view) => {
            if (stale()) return;
            lastReadFailed.current = false;
            const lapsed = isLapsed(view, d.now());
            setSnap({ id, kind: "ready", view, lapsed });
            // The guest's clock says lapsed but the server still says open: ask once more for its verdict, once per
            // deadline, so an alarm that is a moment late is still reflected without a polling loop.
            // The deadline counts as reconciled only once that read has actually run.
            const key = view.expiresAt;
            if (lapsed && !current.reconciled.has(key) && current.reconcile === null) {
              current.reconcile = d.timers.set(() => {
                current.reconcile = null;
                current.reconciled.add(key);
                void run(id);
              }, RECONCILE_MS);
            }
          },
          (err: unknown) => {
            if (stale()) return;
            lastReadFailed.current = true;
            if (isNotFound(err)) {
              setSnap({ id, kind: "not_found" });
              return;
            }
            // A poll that fails keeps the page as it is: the next one asks again, so a lost read is not an error page.
            if (quiet) return;
            const error = errorKind(err);
            setSnap((prev) => {
              const kept = prev?.id === id && prev.kind !== "not_found" ? prev : null;
              const view = kept?.view ?? null;
              const lapsed = (kept?.lapsed ?? false) || (view !== null && isLapsed(view, d.now()));
              return { id, kind: "error", error, view, lapsed };
            });
          },
        );
      };
      return run(first);
    },
    [d],
  );

  useEffect(() => {
    const controller = new AbortController();
    const current: Visit = { id: stayId, visit, signal: controller.signal, reconcile: null, reconciled: new Set() };
    life.current = current;
    void load(stayId, visit);
    return () => {
      controller.abort();
      cancelReconcile(current, d.timers);
      if (life.current === current) life.current = null;
    };
  }, [stayId, visit, load, d]);

  const current = snap?.id === stayId ? snap : null;
  const shown = current && current.kind !== "not_found" ? current : null;
  const watchedExpiry = shown?.view && !shown.lapsed && isExpirableState(shown.view.state) ? shown.view.expiresAt : null;

  useEffect(() => {
    if (watchedExpiry === null) return;
    let handle: unknown;
    const arm = () => {
      // Wake at the deadline or within HOLD_CHECK_MS, whichever comes first, and re-read the guest's clock each time,
      // so a clock that moved either way is caught.
      const ms = Math.max(0, msUntil(watchedExpiry, d.now()));
      handle = d.timers.set(() => {
        if (msUntil(watchedExpiry, d.now()) > 0) {
          arm();
          return;
        }
        setSnap((prev) => (prev?.id === stayId && prev.kind !== "not_found" ? { ...prev, lapsed: true } : prev));
        void load(stayId, visit);
      }, Math.min(ms, HOLD_CHECK_MS));
    };
    arm();
    return () => d.timers.clear(handle);
  }, [watchedExpiry, stayId, visit, load, d]);

  // Keeps reading a stay that is paying or being booked until the desk answers (R08.6.3). The effect depends on the
  // state alone, so each new view of the same state does not restart the pause, and a final state ends the polling.
  const polledState = shown?.view && isPolledState(shown.view.state) ? shown.view.state : null;
  useEffect(() => {
    if (polledState === null) return;
    const startedAt = d.now();
    let handle: unknown;
    let live = true;
    const arm = () => {
      const slow = lastReadFailed.current || d.now() - startedAt >= POLL_SLOW_AFTER_MS;
      handle = d.timers.set(() => {
        void load(stayId, visit, true).then(() => {
          if (live) arm();
        });
      }, slow ? POLL_SLOW_MS : POLL_MS);
    };
    arm();
    return () => {
      live = false;
      d.timers.clear(handle);
    };
  }, [polledState, stayId, visit, load, d]);

  const refresh = useCallback(() => load(stayId, visit), [load, stayId, visit]);

  const apply = useCallback(
    (view: StayView) => {
      const current = life.current;
      if (view.stayId !== stayId || current?.id !== stayId || current.visit !== visit) return;
      cancelReconcile(current, d.timers);
      if (isLapsed(view, d.now())) {
        // The hold ran out while the mutation was on its way: show the lapse and ask the server for its verdict.
        setSnap({ id: stayId, kind: "ready", view, lapsed: true });
        void load(stayId, visit);
        return;
      }
      // A mutation result is newer than any read still in flight.
      seq.current += 1;
      setSnap({ id: stayId, kind: "ready", view, lapsed: false });
    },
    [d, load, stayId, visit],
  );

  let status: StayRoute = "loading";
  if (current?.kind === "not_found") status = "not_found";
  else if (current?.lapsed) status = "lapse";
  else if (current?.kind === "ready") status = routeForState(current.view.state);
  else if (current?.kind === "error") status = "error";

  return {
    status,
    view: shown?.view ?? null,
    error: current?.kind === "error" ? current.error : null,
    refresh,
    apply,
  };
}
