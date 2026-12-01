// The debounced Destination lookup (R04.1.2, R04.1.6, R04.1.10). At most one places request is in flight
// (Non-functional 2): a newer text aborts the older request, and an aborted request's answer is dropped.
// A request that waits long says so (R04.1.12) and is given up at a ceiling (R04.1.13).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Place } from "../../../shared/schemas/place";
import { fetchPlaces as realFetchPlaces, MIN_PLACES_QUERY, placesQuery } from "../../lib/api/places";

export type PlacesStatus = "idle" | "loading" | "error";

export interface PlacesDeps {
  fetchPlaces: (q: string, signal: AbortSignal) => Promise<Place[]>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
}

/** The quiet period after the last keystroke before a lookup is sent. */
export const PLACES_QUIET_MS = 250;
/** After this long without an answer the status says the directory is slow (R04.1.12). */
export const PLACES_SLOW_MS = 2_000;
/**
 * After this long the request is given up and Try again is offered (R04.1.13). Measured 2026-12-01: an answer
 * takes under 1 s, but a browser's first lookup waits for the Turnstile token (4 s typical, 22 s once, never
 * once). A retry joins the same session request, so giving up loses no work.
 */
export const PLACES_CEILING_MS = 12_000;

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
  /** True while the current request has waited PLACES_SLOW_MS without an answer. Only with `loading`. */
  slow: boolean;
  /** True when `places` is the answer for the current text, so its rows may be chosen. */
  answered: boolean;
  /** Repeats the lookup at once with the current text ("Try again"). */
  retry: () => void;
}

/** True when `text`, as it will be sent (trimmed and capped), is long enough to look up. */
export const canLookUp = (text: string): boolean => Array.from(placesQuery(text).trim()).length >= MIN_PLACES_QUERY;

interface Answers {
  places: Place[];
  /** The lookup generation `places` answers. */
  answered: number;
  /** The lookup generation whose request failed last. */
  failed: number;
  /** The lookup generation whose request is past the slow mark. */
  slow: number;
}

export function usePlaces(text: string, deps: PlacesDeps = realDeps): PlacesLookup {
  // Each change of text is a new lookup generation, so an answer for an earlier visit of the same text
  // never counts as the answer for this one. Adjusted during render, as React advises for derived state.
  const [current, setCurrent] = useState({ text, generation: 0 });
  let generation = current.generation;
  if (current.text !== text) {
    generation = current.generation + 1;
    setCurrent({ text, generation });
  }
  const [answers, setAnswers] = useState<Answers>({ places: [], answered: -1, failed: -1, slow: -1 });
  const inflight = useRef<AbortController | null>(null);
  const timer = useRef<{ id: unknown } | null>(null);
  // The slow mark and the ceiling of the request in flight.
  const waits = useRef<unknown[]>([]);
  const clearWaits = useCallback(() => {
    for (const id of waits.current) deps.clearTimer(id);
    waits.current = [];
  }, [deps]);

  const cancel = useCallback(() => {
    if (timer.current) {
      deps.clearTimer(timer.current.id);
      timer.current = null;
    }
    clearWaits();
    inflight.current?.abort();
    inflight.current = null;
  }, [deps, clearWaits]);

  const run = useCallback(
    (q: string, gen: number) => {
      cancel();
      const controller = new AbortController();
      inflight.current = controller;
      // A repeated lookup is not answered until its own answer arrives.
      setAnswers((a) =>
        a.failed === gen || a.answered === gen || a.slow === gen ? { ...a, failed: -1, answered: -1, slow: -1 } : a,
      );
      // Each wait checks that its request is still the one in flight: an injected scheduler may call a cleared timer.
      waits.current = [
        deps.setTimer(() => {
          if (inflight.current !== controller) return;
          setAnswers((a) => ({ ...a, slow: gen }));
        }, PLACES_SLOW_MS),
        deps.setTimer(() => {
          if (inflight.current !== controller) return;
          inflight.current = null;
          clearWaits();
          controller.abort();
          setAnswers((a) => ({ ...a, failed: gen, slow: -1 }));
        }, PLACES_CEILING_MS),
      ];
      // Started inside a promise, so a lookup that throws at once still ends in the error state.
      Promise.resolve()
        .then(() => deps.fetchPlaces(q, controller.signal))
        .then(
          (places) => {
            if (controller.signal.aborted) return;
            inflight.current = null;
            clearWaits();
            setAnswers({ places, answered: gen, failed: -1, slow: -1 });
          },
          () => {
            if (controller.signal.aborted) return;
            inflight.current = null;
            clearWaits();
            setAnswers((a) => ({ ...a, failed: gen, slow: -1 }));
          },
        );
    },
    [cancel, clearWaits, deps],
  );

  useEffect(() => {
    cancel();
    if (!canLookUp(text)) return;
    const handle = { id: undefined as unknown };
    timer.current = handle;
    handle.id = deps.setTimer(() => {
      // A superseded timer (an injected scheduler may still call it) must not start an old lookup.
      if (timer.current !== handle) return;
      timer.current = null;
      run(text, generation);
    }, PLACES_QUIET_MS);
  }, [text, generation, cancel, run, deps]);

  useEffect(() => cancel, [cancel]);

  const retry = useCallback(() => {
    if (canLookUp(text)) run(text, generation);
  }, [run, text, generation]);
  if (!canLookUp(text)) return { places: [], status: "idle", slow: false, answered: false, retry };
  if (answers.failed === generation) return { places: answers.places, status: "error", slow: false, answered: false, retry };
  if (answers.answered === generation) return { places: answers.places, status: "idle", slow: false, answered: true, retry };
  return { places: answers.places, status: "loading", slow: answers.slow === generation, answered: false, retry };
}
