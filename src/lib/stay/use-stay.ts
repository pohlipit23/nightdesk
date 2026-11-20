import { useCallback, useEffect, useRef, useState } from "react";
import { isExpirableState, type StayView } from "../../../shared/schemas/stay";
import { classifyApiError, type ApiErrorKind } from "../../app/api-error-kind";
import { ApiClientError } from "../api/client";
import { getStay as defaultGetStay } from "../api/stays";
import { msUntil } from "./hold-clock";
import { routeForState, type StayRoute } from "./route-for-state";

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
  /** Takes the view a mutation returned (save, prebook, acknowledge). */
  apply(view: StayView): void;
}

const browserTimers: StayTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

// setTimeout cannot wait longer than this. A hold never lasts that long (at most 24 hours).
const MAX_TIMER_MS = 2_147_483_647;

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
  const seq = useRef(0);
  // The stay the hook shows now. Callbacks made for an earlier id compare against it, so a late answer for stay A
  // can never disturb stay B.
  const active = useRef(stayId);
  useEffect(() => {
    active.current = stayId;
  }, [stayId]);

  // State changes only in promise callbacks, never synchronously, so the load can start from an effect.
  const load = useCallback(
    (id: string, signal?: AbortSignal): Promise<void> => {
      const n = ++seq.current;
      const stale = () => n !== seq.current || signal?.aborted === true || active.current !== id;
      // The executor runs getStay at once; a synchronous throw becomes a rejection like any other failure.
      return new Promise<StayView>((resolve) => resolve(d.getStay(id, signal))).then(
        (view) => {
          if (!stale()) setSnap({ id, kind: "ready", view, lapsed: isLapsed(view, d.now()) });
        },
        (err: unknown) => {
          if (stale()) return;
          if (isNotFound(err)) {
            setSnap({ id, kind: "not_found" });
            return;
          }
          const error = classifyApiError(err);
          setSnap((prev) => {
            const kept = prev?.id === id && prev.kind !== "not_found" ? prev : null;
            const view = kept?.view ?? null;
            const lapsed = (kept?.lapsed ?? false) || (view !== null && isLapsed(view, d.now()));
            return { id, kind: "error", error, view, lapsed };
          });
        },
      );
    },
    [d],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(stayId, controller.signal);
    return () => controller.abort();
  }, [stayId, load]);

  const current = snap?.id === stayId ? snap : null;
  const shown = current && current.kind !== "not_found" ? current : null;
  const watchedExpiry = shown?.view && !shown.lapsed && isExpirableState(shown.view.state) ? shown.view.expiresAt : null;

  useEffect(() => {
    if (watchedExpiry === null) return;
    let handle: unknown;
    const arm = () => {
      const ms = Math.max(0, msUntil(watchedExpiry, d.now()));
      if (ms > MAX_TIMER_MS) return;
      handle = d.timers.set(() => {
        // A timer can fire early if the system clock moved back; wait out the rest on the guest's clock.
        if (msUntil(watchedExpiry, d.now()) > 0) {
          arm();
          return;
        }
        setSnap((prev) => (prev?.id === stayId && prev.kind !== "not_found" ? { ...prev, lapsed: true } : prev));
        void load(stayId);
      }, ms);
    };
    arm();
    return () => d.timers.clear(handle);
  }, [watchedExpiry, stayId, load, d]);

  const refresh = useCallback(() => load(stayId), [load, stayId]);

  const apply = useCallback(
    (view: StayView) => {
      if (view.stayId !== stayId || active.current !== stayId) return;
      if (isLapsed(view, d.now())) {
        // The hold ran out while the mutation was on its way: show the lapse and ask the server for its verdict.
        setSnap({ id: stayId, kind: "ready", view, lapsed: true });
        void load(stayId);
        return;
      }
      // A mutation result is newer than any read still in flight.
      seq.current += 1;
      setSnap({ id: stayId, kind: "ready", view, lapsed: false });
    },
    [d, load, stayId],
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
