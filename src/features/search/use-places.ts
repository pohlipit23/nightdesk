// The debounced Destination lookup (R04.1.2, R04.1.6, R04.1.10). At most one places request is in flight
// (Non-functional 2): a newer text aborts the older request, and an aborted request's answer is dropped.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Place } from "../../../shared/schemas/place";
import { fetchPlaces as realFetchPlaces, MIN_PLACES_QUERY } from "../../lib/api/places";

export type PlacesStatus = "idle" | "loading" | "error";

export interface PlacesDeps {
  fetchPlaces: (q: string, signal: AbortSignal) => Promise<Place[]>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
}

/** The quiet period after the last keystroke before a lookup is sent. */
export const PLACES_QUIET_MS = 250;

const realDeps: PlacesDeps = {
  fetchPlaces: realFetchPlaces,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export interface PlacesLookup {
  /** The latest answer. While a newer text is loading, the previous rows stay (the list does not flicker). */
  places: Place[];
  /** `loading` from the first keystroke until the answer for the current text arrives. */
  status: PlacesStatus;
  /** True when `places` is the answer for the current text. */
  answered: boolean;
  /** Repeats the lookup at once with the current text ("Try again"). */
  retry: () => void;
}

/** True when `text` is long enough to look up. */
export const canLookUp = (text: string): boolean => Array.from(text.trim()).length >= MIN_PLACES_QUERY;

interface Answers {
  places: Place[];
  /** The text `places` answers. */
  answered: string | null;
  /** The text whose lookup failed last. */
  failed: string | null;
}

export function usePlaces(text: string, deps: PlacesDeps = realDeps): PlacesLookup {
  const [answers, setAnswers] = useState<Answers>({ places: [], answered: null, failed: null });
  const inflight = useRef<AbortController | null>(null);
  const timer = useRef<{ id: unknown } | null>(null);

  const cancel = useCallback(() => {
    if (timer.current) {
      deps.clearTimer(timer.current.id);
      timer.current = null;
    }
    inflight.current?.abort();
    inflight.current = null;
  }, [deps]);

  const run = useCallback(
    (q: string) => {
      cancel();
      const controller = new AbortController();
      inflight.current = controller;
      setAnswers((a) => (a.failed === null ? a : { ...a, failed: null }));
      deps.fetchPlaces(q, controller.signal).then(
        (places) => {
          if (controller.signal.aborted) return;
          inflight.current = null;
          setAnswers({ places, answered: q, failed: null });
        },
        () => {
          if (controller.signal.aborted) return;
          inflight.current = null;
          setAnswers((a) => ({ ...a, failed: q }));
        },
      );
    },
    [cancel, deps],
  );

  useEffect(() => {
    cancel();
    if (!canLookUp(text)) return;
    const handle = { id: undefined as unknown };
    timer.current = handle;
    handle.id = deps.setTimer(() => {
      if (timer.current === handle) timer.current = null;
      run(text);
    }, PLACES_QUIET_MS);
  }, [text, cancel, run, deps]);

  useEffect(() => cancel, [cancel]);

  const retry = useCallback(() => {
    if (canLookUp(text)) run(text);
  }, [run, text]);

  if (!canLookUp(text)) return { places: [], status: "idle", answered: false, retry };
  if (answers.failed === text) return { places: answers.places, status: "error", answered: false, retry };
  if (answers.answered === text) return { places: answers.places, status: "idle", answered: true, retry };
  return { places: answers.places, status: "loading", answered: false, retry };
}
