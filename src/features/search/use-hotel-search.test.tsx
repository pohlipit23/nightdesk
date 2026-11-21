import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { HotelSummary, SearchPage, SearchRequest, StreamFrame } from "../../../shared/schemas/search";
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import { createClock, createFakeTimers, flushMicrotasks } from "../../../shared/testing/helpers";
import { ApiClientError } from "../../lib/api/client";
import type { StreamCallbacks, StreamEnd } from "../../lib/api/search";
import { StreamUnavailableError } from "../../lib/api/search";
import { searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { createHeldStore, holdRun } from "./held-run";
import { expectOutcome } from "./search-outcome";
import { initialRun } from "./search-run";
import { createSearchEngine, POLL_INTERVAL_MS, SEARCH_TIMEOUT_MS, useHotelSearch } from "./use-hotel-search";
import type { HotelSearchDeps } from "./use-hotel-search";

const STATE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [] }],
};
const OTHER: SearchState = { ...STATE, sort: "price_asc" };

const hotel = (id: string): HotelSummary => ({
  id,
  name: `Hotel ${id}`,
  stars: 4,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: null,
  nights: 3,
  total: { amount: 30000, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});
const ids = (n: number, from = 1) => Array.from({ length: n }, (_, i) => hotel(`h${from + i}`));

const page = (over: Partial<SearchPage> = {}): SearchPage => ({
  searchId: "s-page",
  progress: 0.5,
  results: [],
  totalCount: 0,
  page: 1,
  perPage: 20,
  hasMore: false,
  ignoredFilters: [],
  ...over,
});

interface StreamCall {
  req: SearchRequest;
  cb: StreamCallbacks;
  signal: AbortSignal;
  resolve: (end: StreamEnd) => void;
  reject: (error: unknown) => void;
}

function fakeStream() {
  const calls: StreamCall[] = [];
  const impl = vi.fn(
    (req: SearchRequest, cb: StreamCallbacks, signal: AbortSignal) =>
      new Promise<StreamEnd>((resolve, reject) => calls.push({ req, cb, signal, resolve, reject })),
  );
  const last = () => calls.at(-1) as StreamCall;
  return {
    impl,
    calls,
    emit: (frame: StreamFrame) => last().cb.onFrame(frame),
    end: (end: StreamEnd) => last().resolve(end),
    fail: (error: unknown) => last().reject(error),
  };
}

function fakePages() {
  const calls: { req: SearchRequest; signal: AbortSignal; resolve: (p: SearchPage) => void; reject: (e: unknown) => void }[] = [];
  const impl = vi.fn(
    (req: SearchRequest, signal: AbortSignal) => new Promise<SearchPage>((resolve, reject) => calls.push({ req, signal, resolve, reject })),
  );
  return { impl, calls, last: () => calls.at(-1) as (typeof calls)[number] };
}

function setup(over: Partial<HotelSearchDeps> = {}) {
  const clock = createClock(Date.UTC(2026, 10, 20, 21));
  const timers = createFakeTimers(clock);
  const stream = fakeStream();
  const pages = fakePages();
  const held = createHeldStore();
  const deps: HotelSearchDeps = {
    now: clock.now,
    setTimer: timers.set,
    clearTimer: timers.clear,
    streamSearch: stream.impl,
    fetchSearchPage: pages.impl,
    held,
    ...over,
  };
  const engine = createSearchEngine(deps);
  return { clock, timers, stream, pages, held, deps, engine, run: () => engine.getSnapshot().run };
}

const rateLimited = (retryAfter?: number) =>
  new ApiClientError({ code: "rate_limited", message: "m", correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) }, 429);

describe("search engine", () => {
  it("streams: appends results, keeps the search id, completes on done and reports the first results", async () => {
    const t = setup();
    const outcome = expectOutcome(searchKey(STATE), { now: t.clock.now, setTimer: t.timers.set, clearTimer: t.timers.clear });
    t.engine.begin(STATE);
    expect(t.run()).toMatchObject({ status: "searching", startedAt: t.clock.now() });
    expect(t.stream.calls[0]?.req).not.toHaveProperty("page");
    t.stream.emit({ type: "meta", searchId: "nd-search-0003" });
    t.stream.emit({ type: "results", progress: 0.3, hotels: ids(2) });
    await expect(outcome).resolves.toEqual({ kind: "results" });
    t.stream.emit({ type: "done", totalCount: 2 });
    t.stream.end("done");
    await flushMicrotasks();
    expect(t.run()).toMatchObject({ status: "complete", searchId: "nd-search-0003", lit: 2, hasMore: false });
    expect(t.timers.pending()).toBe(0);
  });

  it("stays inside the search rate limit (6 per 10 s) with the failed stream request counted", () => {
    expect(POLL_INTERVAL_MS).toBe(2_000);
    // Polls start T apart, so a 10 s window holds at most ceil(10 000 / T) of them, plus the stream request.
    expect(Math.ceil(10_000 / POLL_INTERVAL_MS) + 1).toBeLessThanOrEqual(6);
  });

  it("falls back to polling only on StreamUnavailableError, 2000 ms start to start, until progress 1", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.fail(new StreamUnavailableError());
    await flushMicrotasks();
    expect(t.pages.calls).toHaveLength(1);
    expect(t.pages.calls[0]?.req).toMatchObject({ page: 1, perPage: 20 });
    t.timers.advance(400);
    t.pages.last().resolve(page({ results: ids(1), progress: 0.4 }));
    await flushMicrotasks();
    t.timers.advance(POLL_INTERVAL_MS - 401);
    await flushMicrotasks();
    expect(t.pages.calls).toHaveLength(1);
    t.timers.advance(1);
    await flushMicrotasks();
    expect(t.pages.calls).toHaveLength(2);
    t.pages.last().resolve(page({ results: ids(3), progress: 1, totalCount: 3 }));
    await flushMicrotasks();
    t.timers.advance(POLL_INTERVAL_MS * 3);
    await flushMicrotasks();
    expect(t.pages.calls).toHaveLength(2);
    expect(t.run()).toMatchObject({ status: "complete", searchId: "s-page" });
    expect(t.run().hotels.map((h) => h.id)).toEqual(["h1", "h2", "h3"]);
  });

  it("does not fall back on an ApiError response, and ends with that error", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.fail(rateLimited(8));
    await flushMicrotasks();
    expect(t.pages.calls).toHaveLength(0);
    expect(t.run()).toMatchObject({ status: "error", error: { code: "rate_limited", retryAfter: 8 } });
  });

  it("ends a failed poll with its error and keeps the hotels", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.fail(new StreamUnavailableError());
    await flushMicrotasks();
    t.pages.last().resolve(page({ results: ids(2) }));
    await flushMicrotasks();
    t.timers.advance(POLL_INTERVAL_MS);
    await flushMicrotasks();
    t.pages.last().reject(new ApiClientError({ code: "partner_timeout", message: "m", correlationId: "c" }, 504));
    await flushMicrotasks();
    expect(t.run()).toMatchObject({ status: "error", error: { code: "partner_timeout" }, lit: 2 });
  });

  it("times out at 45 s, keeps the hotels and aborts the request", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "results", hotels: ids(2) });
    t.timers.advance(SEARCH_TIMEOUT_MS - 1);
    expect(t.run().status).toBe("searching");
    t.timers.advance(1);
    expect(t.run()).toMatchObject({ status: "timed_out", lit: 2 });
    expect(t.stream.calls[0]?.signal.aborted).toBe(true);
    t.stream.emit({ type: "results", hotels: ids(1, 9) });
    expect(t.run().hotels).toHaveLength(2);
  });

  it("ends a stream that closes without done as the switchboard error", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "results", hotels: ids(1) });
    t.stream.end("ended");
    await flushMicrotasks();
    expect(t.run()).toMatchObject({ status: "error", error: { code: "partner_unavailable" }, lit: 1 });
  });

  it("ends with an error frame and does not poll", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "error", error: { code: "partner_contract", message: "m", correlationId: "c" } });
    await flushMicrotasks();
    expect(t.run()).toMatchObject({ status: "error", error: { code: "partner_contract" } });
    expect(t.stream.calls[0]?.signal.aborted).toBe(true);
    expect(t.pages.calls).toHaveLength(0);
  });

  it("aborts on end and on a key change and ignores what arrives after", async () => {
    const t = setup();
    t.engine.begin(STATE);
    const first = t.stream.calls[0] as StreamCall;
    t.engine.begin(OTHER);
    expect(first.signal.aborted).toBe(true);
    first.cb.onFrame({ type: "results", hotels: ids(5) });
    expect(t.run().hotels).toHaveLength(0);
    expect(t.stream.calls).toHaveLength(2);
    expect(t.stream.calls[1]?.req.sort).toBe("price_asc");
    t.engine.end();
    expect(t.stream.calls[1]?.signal.aborted).toBe(true);
    t.stream.emit({ type: "results", hotels: ids(1) });
    expect(t.run().hotels).toHaveLength(0);
    expect(t.timers.pending()).toBe(0);
  });

  it("marks only the automatic retry and starts a fresh run for it", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.fail(rateLimited(3));
    await flushMicrotasks();
    void t.engine.autoRetry();
    expect(t.run()).toMatchObject({ status: "searching", autoRetried: true });
    expect(t.stream.calls).toHaveLength(2);
    t.stream.fail(rateLimited(3));
    await flushMicrotasks();
    expect(t.run()).toMatchObject({ status: "error", autoRetried: true });
    const again = t.engine.restart();
    expect(t.run()).toMatchObject({ status: "searching", autoRetried: false });
    t.stream.emit({ type: "done", totalCount: 0 });
    await expect(again).resolves.toEqual({ kind: "empty" });
  });

  it("restart runs again even when nothing changed and discards the hotels", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "results", hotels: ids(3) });
    t.timers.advance(SEARCH_TIMEOUT_MS);
    const outcome = t.engine.restart();
    expect(t.run()).toMatchObject({ status: "searching", hotels: [], lit: 0 });
    t.stream.emit({ type: "results", hotels: ids(1) });
    await expect(outcome).resolves.toEqual({ kind: "results" });
  });

  it("showMore reveals locally first, then requests the next page; a failure keeps the hotels", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "results", hotels: ids(25) });
    t.stream.emit({ type: "done", totalCount: 60 });
    expect(t.engine.getSnapshot().shown).toBe(20);
    await t.engine.showMore();
    expect(t.engine.getSnapshot().shown).toBe(40);
    expect(t.pages.calls).toHaveLength(0);
    const failing = t.engine.showMore();
    expect(t.pages.last().req).toMatchObject({ page: 2, perPage: 20 });
    t.pages.last().reject(new ApiClientError({ code: "internal", message: "m", correlationId: "c" }, 500));
    await failing;
    expect(t.engine.getSnapshot()).toMatchObject({ moreError: true });
    expect(t.run().hotels).toHaveLength(25);
    const ok = t.engine.showMore();
    t.pages.last().resolve(page({ results: ids(20, 21), page: 2, hasMore: true, totalCount: 60 }));
    await ok;
    expect(t.run().hotels).toHaveLength(40);
    expect(t.run().status).toBe("complete");
    expect(t.engine.getSnapshot()).toMatchObject({ moreError: false, shown: 40 });
  });

  it("hold stops a running search and holds it; a fresh restore sends no request", () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "meta", searchId: "s-1" });
    t.stream.emit({ type: "results", hotels: ids(3) });
    t.engine.hold(2);
    expect(t.run().status).toBe("stopped");
    expect(t.stream.calls[0]?.signal.aborted).toBe(true);

    const back = createSearchEngine({ ...t.deps });
    back.begin(STATE);
    expect(t.stream.calls).toHaveLength(1);
    expect(back.getSnapshot()).toMatchObject({ restored: "fresh", restoredDoor: 2, shown: 20 });
    expect(back.getSnapshot().run).toMatchObject({ status: "stopped", searchId: "s-1", lit: 3 });
  });

  it("searches again after an expired held run and says so", () => {
    const t = setup();
    holdRun(t.held, {
      key: searchKey(STATE),
      run: { ...initialRun(), status: "complete", startedAt: t.clock.now() - SEARCH_LIFETIME_MS - 1 },
      currentDoor: 0,
      shown: 20,
    });
    t.engine.begin(STATE);
    expect(t.engine.getSnapshot()).toMatchObject({ restored: "expired", restoredDoor: null });
    expect(t.stream.calls).toHaveLength(1);
  });

  it("keeps counting stream frames after progress 1 and ends with done", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "results", progress: 1, hotels: ids(1) });
    t.stream.emit({ type: "results", hotels: ids(1, 2) });
    expect(t.run()).toMatchObject({ status: "searching", lit: 2 });
    t.stream.emit({ type: "done", totalCount: 2 });
    expect(t.run()).toMatchObject({ status: "complete", lit: 2 });
  });

  it("completes a stream at progress 1 that closes without done, or that stays open past 45 s", async () => {
    const closed = setup();
    closed.engine.begin(STATE);
    closed.stream.emit({ type: "results", progress: 1, hotels: ids(2) });
    closed.stream.end("ended");
    await flushMicrotasks();
    expect(closed.run()).toMatchObject({ status: "complete", lit: 2, totalCount: 2 });

    const open = setup();
    open.engine.begin(STATE);
    open.stream.emit({ type: "results", progress: 1, hotels: ids(3) });
    open.timers.advance(SEARCH_TIMEOUT_MS);
    expect(open.run()).toMatchObject({ status: "complete", lit: 3 });
    expect(open.stream.calls[0]?.signal.aborted).toBe(true);
  });

  it("only reveals locally while the search runs, never requesting a page during polling", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.fail(new StreamUnavailableError());
    await flushMicrotasks();
    t.pages.last().resolve(page({ results: ids(20), progress: 0.5, hasMore: true, totalCount: 60 }));
    await flushMicrotasks();
    await t.engine.showMore();
    expect(t.pages.calls).toHaveLength(1);
  });

  it("moves to the page after the last one returned, even when a page brings few new hotels", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "meta", searchId: "s-1" });
    t.stream.emit({ type: "results", hotels: ids(20) });
    t.stream.emit({ type: "done", totalCount: 60 });
    const first = t.engine.showMore();
    expect(t.pages.last().req.page).toBe(2);
    // Page 2 overlaps page 1 and adds only 10 new hotels, from its own search id.
    t.pages.last().resolve(page({ results: [...ids(10, 11), ...ids(10, 21)], page: 2, progress: 1, hasMore: true, totalCount: 60, searchId: "s-2" }));
    await first;
    expect(t.run().hotels).toHaveLength(30);
    const second = t.engine.showMore();
    expect(t.pages.last().req.page).toBe(3);
    t.pages.last().resolve(page({ results: ids(10, 31), page: 3, progress: 1, hasMore: false, totalCount: 60, searchId: "s-1" }));
    await second;
    expect(t.engine.searchIdOf("h25")).toBe("s-2");
    expect(t.engine.searchIdOf("h5")).toBe("s-1");
    expect(t.engine.searchIdOf("h35")).toBe("s-1");
  });

  it("dates a Show more hotel from its own page request, not the run's start", async () => {
    const t = setup();
    t.engine.begin(STATE);
    t.stream.emit({ type: "meta", searchId: "s-1" });
    t.stream.emit({ type: "results", hotels: ids(20) });
    t.stream.emit({ type: "done", totalCount: 60 });
    const runStart = t.engine.searchStartOf("h5");
    t.clock.advance(16 * 60_000);
    const pending = t.engine.showMore();
    t.pages.last().resolve(page({ results: ids(10, 21), page: 2, progress: 1, hasMore: true, totalCount: 60, searchId: "s-2" }));
    await pending;
    expect(t.engine.searchStartOf("h5")).toBe(runStart);
    expect(t.engine.searchStartOf("h25")).toBe(t.clock.now());
  });
  it("settles a waiting Knock from a restored held run, with no request", async () => {
    const t = setup();
    holdRun(t.held, {
      key: searchKey(STATE),
      run: { ...initialRun(), status: "complete", startedAt: t.clock.now(), hotels: ids(2), lit: 2 },
      currentDoor: 0,
      shown: 20,
    });
    const outcome = expectOutcome(searchKey(STATE), { now: t.clock.now, setTimer: t.timers.set, clearTimer: t.timers.clear });
    t.engine.begin(STATE);
    await expect(outcome).resolves.toEqual({ kind: "results" });
    expect(t.stream.calls).toHaveLength(0);
  });

  it("searches afresh instead of restoring when asked to restart (sort or filter change)", () => {
    const t = setup();
    holdRun(t.held, {
      key: searchKey(STATE),
      run: { ...initialRun(), status: "stopped", startedAt: t.clock.now(), hotels: ids(2), lit: 2 },
      currentDoor: 1,
      shown: 20,
    });
    t.engine.begin(STATE, { restart: true });
    expect(t.engine.getSnapshot()).toMatchObject({ restored: "no", restoredDoor: null });
    expect(t.run()).toMatchObject({ status: "searching", hotels: [] });
    expect(t.stream.calls).toHaveLength(1);
    expect(t.held.entries.has(searchKey(STATE))).toBe(false);
  });

  it("resumes a search when the same key begins again after a cleanup (StrictMode)", () => {
    const t = setup();
    t.engine.begin(STATE);
    t.engine.end();
    t.engine.begin(STATE);
    expect(t.stream.calls).toHaveLength(2);
    expect(t.stream.calls[0]?.signal.aborted).toBe(true);
    expect(t.stream.calls[1]?.signal.aborted).toBe(false);
  });
});

describe("useHotelSearch", () => {
  it("starts on mount, restarts on a key change and aborts on unmount", () => {
    const t = setup();
    const { result, rerender, unmount } = renderHook(({ state }) => useHotelSearch(state, t.deps), { initialProps: { state: STATE } });
    expect(result.current.run.status).toBe("searching");
    expect(result.current.key).toBe(searchKey(STATE));
    act(() => t.stream.emit({ type: "results", hotels: ids(2) }));
    expect(result.current.run.lit).toBe(2);
    rerender({ state: OTHER });
    expect(result.current.key).toBe(searchKey(OTHER));
    expect(result.current.run.hotels).toHaveLength(0);
    const signal = t.stream.calls.at(-1)?.signal as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("restores a held run with zero requests", () => {
    const t = setup();
    holdRun(t.held, {
      key: searchKey(STATE),
      run: { ...initialRun(), status: "complete", startedAt: t.clock.now(), hotels: ids(4), lit: 4, searchId: "s" },
      currentDoor: 3,
      shown: 20,
    });
    const { result } = renderHook(() => useHotelSearch(STATE, t.deps));
    expect(result.current).toMatchObject({ restored: "fresh", restoredDoor: 3 });
    expect(t.stream.impl).not.toHaveBeenCalled();
    expect(t.pages.impl).not.toHaveBeenCalled();
  });
});
