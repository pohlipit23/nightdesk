import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Place } from "../../../shared/schemas/place";
import { PLACES_QUIET_MS, usePlaces } from "./use-places";
import type { PlacesDeps } from "./use-places";

const BRINDLE: Place = { id: "nd-place-brindle", name: "Brindle Bay", locationType: "place_id" };
const SALTMERE: Place = { id: "nd-place-saltmere", name: "Saltmere", locationType: "place_id" };

/** Manual timers and a places API whose answers the test releases one by one. */
function harness() {
  const timers = new Map<number, () => void>();
  let next = 1;
  const calls: { q: string; signal: AbortSignal; resolve: (p: Place[]) => void; reject: (e: unknown) => void }[] = [];
  const deps: PlacesDeps = {
    fetchPlaces: vi.fn(
      (q: string, signal: AbortSignal) =>
        new Promise<Place[]>((resolve, reject) => {
          calls.push({ q, signal, resolve, reject });
        }),
    ),
    setTimer: vi.fn((fn: () => void, ms: number) => {
      expect(ms).toBe(PLACES_QUIET_MS);
      const id = next++;
      timers.set(id, fn);
      return id;
    }),
    clearTimer: vi.fn((id: unknown) => {
      timers.delete(id as number);
    }),
  };
  // Async: the lookup starts inside a promise, so the request is made a microtask after its timer fires.
  const flush = () =>
    act(async () => {
      const pending = [...timers.values()];
      timers.clear();
      for (const fn of pending) fn();
    });
  return { deps, calls, timers, flush };
}

describe("usePlaces", () => {
  it("sends no request and stays idle under 3 characters", async () => {
    const h = harness();
    const { result } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Br" } });
    expect(h.timers.size).toBe(0);
    expect(result.current).toMatchObject({ places: [], status: "idle", answered: false });
    expect(h.deps.fetchPlaces).not.toHaveBeenCalled();
  });

  it("sends one request after the quiet period, with the latest text only", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    expect(result.current.status).toBe("loading");
    rerender({ text: "Brin" });
    expect(h.timers.size).toBe(1);
    await h.flush();
    expect(h.calls.map((c) => c.q)).toEqual(["Brin"]);
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current).toMatchObject({ places: [BRINDLE], status: "idle", answered: true });
  });

  it("aborts the earlier request and drops its late answer", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    rerender({ text: "Salt" });
    expect(h.calls[0]?.signal.aborted).toBe(true);
    await h.flush();
    await act(async () => h.calls[1]?.resolve([SALTMERE]));
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current.places).toEqual([SALTMERE]);
  });

  it("does not count an answer for an earlier visit of the same text as current", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    await act(async () => h.calls[0]?.resolve([BRINDLE]));
    expect(result.current.answered).toBe(true);
    rerender({ text: "Sal" });
    rerender({ text: "Bri" });
    expect(result.current).toMatchObject({ status: "loading", answered: false });
    await h.flush();
    await act(async () => h.calls[1]?.resolve([SALTMERE]));
    expect(result.current).toMatchObject({ places: [SALTMERE], status: "idle", answered: true });
  });

  it("aborts an unfinished request when the text falls under 3 characters", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    rerender({ text: "Br" });
    expect(h.calls[0]?.signal.aborted).toBe(true);
    expect(result.current).toMatchObject({ places: [], status: "idle" });
  });

  it("reports a failed lookup and repeats it with the current text on retry", async () => {
    const h = harness();
    const { result } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Brindle" } });
    await h.flush();
    await act(async () => h.calls[0]?.reject(new Error("offline")));
    expect(result.current.status).toBe("error");
    await act(async () => result.current.retry());
    expect(h.calls.map((c) => c.q)).toEqual(["Brindle", "Brindle"]);
    expect(result.current.status).toBe("loading");
    await act(async () => h.calls[1]?.resolve([BRINDLE]));
    expect(result.current).toMatchObject({ places: [BRINDLE], status: "idle" });
  });

  it("does not report an aborted request as a failure", async () => {
    const h = harness();
    const { result, rerender } = renderHook(({ text }) => usePlaces(text, h.deps), { initialProps: { text: "Bri" } });
    await h.flush();
    rerender({ text: "Brin" });
    await act(async () => h.calls[0]?.reject(new DOMException("aborted", "AbortError")));
    expect(result.current.status).toBe("loading");
  });

  it("aborts on unmount", async () => {
    const h = harness();
    const { unmount } = renderHook(() => usePlaces("Bri", h.deps));
    await h.flush();
    unmount();
    expect(h.calls[0]?.signal.aborted).toBe(true);
  });
});
