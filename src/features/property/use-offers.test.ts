import { act, renderHook } from "@testing-library/react";
import { StrictMode, createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Offer, RoomsResponse } from "../../../shared/schemas/offer";
import { ApiClientError } from "../../lib/api/client";
// The dial as the page sees it, through useFrightView only (the level API belongs to the dial).
const dial = vi.hoisted(() => {
  const views = { plain: { presentation: "plain", scenery: "none", motion: "reduced" }, full: { presentation: "full", scenery: "changing", motion: "full" } } as const;
  let view: (typeof views)[keyof typeof views] = views.full;
  const listeners = new Set<() => void>();
  return {
    views,
    get: () => view,
    set(next: keyof typeof views) {
      view = views[next];
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
});

vi.mock("../../theme/fright", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useFrightView: () => useSyncExternalStore(dial.subscribe, dial.get, dial.get) };
});

import { useFrightView } from "../../theme/fright";
import { dropAllPreloaded, preloadProperty } from "./preload";
import type { DeriveOffers, PropertyApi, PropertySearchResult, RunPropertySearch, SearchContext, SearchPort } from "./types";
import { useOffers } from "./use-offers";
import type { OffersDeps } from "./use-offers";

const LIFETIME = 15 * 60 * 1000;
const T0 = 1_700_000_000_000;

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const offer = (id: string, refundable = true): Offer =>
  ({ id, refundable, total: { amount: 100, currency: "EUR" }, rooms: [], cancellations: [] }) as unknown as Offer;
const roomsOf = (...offers: Offer[]): RoomsResponse => ({ offers, boardLabels: { BB: "Bed and breakfast" } });

const derive: DeriveOffers = (rooms, _now, expired) => ({
  views: rooms.offers.map((o) => ({
    offer: o,
    selectable: !expired,
    blockedReason: expired ? "expired" : null,
    termsNote: o.refundable ? null : "non_refundable",
    label: o.id,
    board: null,
    groupName: "Garden Twin",
    endedDeadline: null,
  })),
  groups: [],
});

const context = (over: Partial<SearchContext> = {}): SearchContext => ({
  state: {
    location: { id: "pl-9", type: "place_id", name: "Brindle Bay" },
    checkIn: "2026-12-08",
    checkOut: "2026-12-11",
    rooms: [{ adults: 2, children: [] }],
    currency: "EUR",
  },
  currency: "EUR",
  searchId: "sid.a-_~",
  startedAt: T0,
  ...over,
});

let now = T0;
const clock = { now: () => now };

function setup(overrides: Partial<OffersDeps> = {}) {
  const rooms: Deferred<RoomsResponse>[] = [];
  const api = {
    getProperty: vi.fn(() => Promise.reject(new Error("not used"))),
    getPropertyImages: vi.fn(() => Promise.reject(new Error("not used"))),
    getRooms: vi.fn<PropertyApi["getRooms"]>(() => {
      const d = deferred<RoomsResponse>();
      rooms.push(d);
      return d.promise;
    }),
  } satisfies PropertyApi;
  const search: SearchPort = { search: vi.fn(), places: vi.fn() };
  const runSearch = vi.fn<RunPropertySearch>();
  const onContext = vi.fn<(ctx: SearchContext) => void>();
  const deps: OffersDeps = {
    derive: vi.fn(derive),
    isExpired: (n, start, saw410) => saw410 || n - start > LIFETIME,
    msUntilExpiry: (n, start) => Math.max(0, start + LIFETIME - n),
    loadStartOf: (n, start) => Math.min(start, n),
    api,
    clock,
    search,
    runSearch,
    onContext,
    ...overrides,
  };
  return { api, rooms, deps, runSearch, onContext, search };
}

const apiError = (code: "search_expired" | "rate_limited" | "partner_unavailable" | "offer_unavailable", retryAfter?: number) =>
  new ApiClientError({ code, message: code, correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) }, 500);

beforeEach(() => {
  now = T0;
  vi.useFakeTimers();
});

afterEach(() => {
  dropAllPreloaded();
  act(() => dial.set("full"));
  vi.useRealTimers();
});

describe("useOffers: loading", () => {
  it("is no_context without a search context and sends nothing", () => {
    const { api, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", null, deps));
    expect(result.current.status).toBe("no_context");
    expect(result.current.liveText).toBe("");
    expect(api.getRooms).not.toHaveBeenCalled();
  });

  it("sends exactly one rooms request per load, with the searchId as received", async () => {
    const { api, rooms, deps } = setup();
    const ctx = context();
    const { result, rerender } = renderHook(() => useOffers("p1", ctx, deps));
    expect(result.current.status).toBe("loading");
    expect(result.current.liveText).toBe("Checking the rooms");
    rerender();
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"), offer("b"))));
    rerender();
    expect(api.getRooms).toHaveBeenCalledTimes(1);
    expect(api.getRooms).toHaveBeenCalledWith("sid.a-_~", "p1", "EUR", expect.any(AbortSignal));
    expect(result.current.status).toBe("ready");
    expect(result.current.liveText).toBe("");
    expect(result.current.views.map((v) => v.offer.id)).toEqual(["a", "b"]);
    expect(result.current.boardLabels).toEqual({ BB: "Bed and breakfast" });
    expect(result.current.context).toBe(ctx);
  });

  it("sends one request under StrictMode", () => {
    const { api, deps } = setup();
    const ctx = context();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children);
    renderHook(() => useOffers("p1", ctx, deps), { wrapper });
    expect(api.getRooms).toHaveBeenCalledTimes(1);
  });

  it("claims the preloaded rooms of the same search instead of fetching", async () => {
    const pre = setup();
    preloadProperty({ propertyId: "p1", searchId: "sid.a-_~", currency: "EUR" }, pre.api, clock);
    const { api, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    expect(api.getRooms).not.toHaveBeenCalled();
    expect(pre.api.getRooms).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("loading");
    await act(async () => pre.rooms[0]?.resolve(roomsOf(offer("a"))));
    expect(result.current.status).toBe("ready");
  });

  it("is empty when the rooms response has no offers", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf()));
    expect(result.current.status).toBe("empty");
    expect(result.current.views).toEqual([]);
  });

  it("is failed on a partner error, and limited with the error on rate_limited", async () => {
    const a = setup();
    const failed = renderHook(() => useOffers("p1", context(), a.deps));
    await act(async () => a.rooms[0]?.reject(apiError("partner_unavailable")));
    expect(failed.result.current.status).toBe("failed");
    expect(failed.result.current.error?.code).toBe("partner_unavailable");

    const b = setup();
    const limited = renderHook(() => useOffers("p1", context(), b.deps));
    await act(async () => b.rooms[0]?.reject(apiError("rate_limited", 9)));
    expect(limited.result.current.status).toBe("limited");
    expect(limited.result.current.error).toMatchObject({ code: "rate_limited", retryAfter: 9 });
  });

  it("is expired on 410 search_expired", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.reject(apiError("search_expired")));
    expect(result.current.status).toBe("expired");
    expect(result.current.views).toEqual([]);
  });

  it("is expired without a request when the lifetime has already passed", async () => {
    const { api, deps } = setup();
    now = T0 + LIFETIME + 1;
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => {});
    expect(api.getRooms).not.toHaveBeenCalled();
    expect(result.current.status).toBe("expired");
  });

  it("sends no request on a dial change (R05.10.2)", async () => {
    const { api, rooms, deps } = setup();
    const ctx = context();
    let renders = 0;
    const { result } = renderHook(() => {
      // Read the dial the way the page does, so a turn re-renders the hook.
      useFrightView();
      renders += 1;
      return useOffers("p1", ctx, deps);
    });
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    const before = renders;
    const views = result.current.views;
    act(() => dial.set("plain"));
    act(() => dial.set("full"));
    expect(renders).toBeGreaterThan(before);
    expect(api.getRooms).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("ready");
    expect(result.current.views).toBe(views);
  });
});

describe("useOffers: expiry", () => {
  it("expires at the lifetime by one timer, without a request, and strikes every key", async () => {
    const { api, rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    now = T0 + 60_000;
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"), offer("b"))));
    expect(result.current.views.every((v) => v.selectable)).toBe(true);
    expect(vi.getTimerCount()).toBe(1);

    now = T0 + LIFETIME - 1;
    act(() => vi.advanceTimersByTime(LIFETIME - 1));
    expect(result.current.status).toBe("ready");

    now = T0 + LIFETIME + 1;
    act(() => vi.advanceTimersByTime(2));
    expect(result.current.status).toBe("expired");
    expect(result.current.views.some((v) => v.selectable)).toBe(false);
    expect(result.current.views.every((v) => v.blockedReason === "expired")).toBe(true);
    expect(api.getRooms).toHaveBeenCalledTimes(1);
  });

  it("expires a load that settles after the lifetime", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    now = T0 + LIFETIME + 5;
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    expect(result.current.status).toBe("expired");
  });

  it("expireNow marks the offers expired, as on a 410 from reserve", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    act(() => result.current.expireNow());
    expect(result.current.status).toBe("expired");
    expect(result.current.views[0]?.selectable).toBe(false);
  });

  it("clears the timer on unmount", async () => {
    const { rooms, deps } = setup();
    const { unmount } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    unmount();
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("useOffers: reload", () => {
  it("sends one more request per reload and resolves when it has settled", async () => {
    const { api, rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"), offer("b"))));
    let done = false;
    let reloading!: Promise<void>;
    act(() => {
      reloading = result.current.reload().then(() => {
        done = true;
      });
    });
    expect(result.current.status).toBe("loading");
    expect(api.getRooms).toHaveBeenCalledTimes(2);
    expect(done).toBe(false);
    await act(async () => {
      rooms[1]?.resolve(roomsOf(offer("b")));
      await reloading;
    });
    expect(done).toBe(true);
    expect(result.current.views.map((v) => v.offer.id)).toEqual(["b"]);
    expect(api.getRooms).toHaveBeenCalledTimes(2);
  });

  it("does not claim a preload on a reload", async () => {
    const { api, rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.reject(apiError("partner_unavailable")));
    preloadProperty({ propertyId: "p1", searchId: "sid.a-_~", currency: "EUR" }, setup().api, clock);
    act(() => void result.current.reload());
    expect(api.getRooms).toHaveBeenCalledTimes(2);
  });
});

describe("useOffers: search again", () => {
  function found(searchId: string): PropertySearchResult {
    return { kind: "found", searchId, startedAt: T0 + 20 * 60_000, location: { id: "pl-9", type: "place_id", name: "Brindle Bay" } };
  }

  it("runs the property search for the same dates, party and currency, then loads its offers", async () => {
    const { api, rooms, deps, runSearch, onContext, search } = setup();
    const search1 = deferred<PropertySearchResult>();
    runSearch.mockReturnValueOnce(search1.promise);
    const ctx = context();
    const { result, rerender } = renderHook(({ c }) => useOffers("p1", c, deps), { initialProps: { c: ctx } });
    await act(async () => rooms[0]?.reject(apiError("search_expired")));
    expect(result.current.status).toBe("expired");

    let done = false;
    let searching!: Promise<void>;
    act(() => {
      searching = result.current.searchAgain({ hotelName: "Alder Quay Hotel" }).then(() => {
        done = true;
      });
    });
    expect(result.current.status).toBe("searching");
    expect(result.current.liveText).toBe("Checking the rooms");
    expect(runSearch).toHaveBeenCalledTimes(1);
    const [input, port, usedClock] = runSearch.mock.calls[0] ?? [];
    expect(input).toMatchObject({
      propertyId: "p1",
      hotelName: "Alder Quay Hotel",
      location: { id: "pl-9", type: "place_id", name: "Brindle Bay" },
      checkIn: "2026-12-08",
      checkOut: "2026-12-11",
      rooms: [{ adults: 2, children: [] }],
      currency: "EUR",
    });
    expect(port).toBe(search);
    expect(usedClock).toBe(clock);
    // The search ran on the injected clock and started at its now.
    now = T0 + 20 * 60_000;

    await act(async () => search1.resolve(found("sid.new")));
    expect(onContext).toHaveBeenCalledTimes(1);
    const next = onContext.mock.calls[0]?.[0];
    expect(next).toMatchObject({ searchId: "sid.new", startedAt: T0 + 20 * 60_000, currency: "EUR" });
    expect(api.getRooms).toHaveBeenCalledTimes(2);
    expect(api.getRooms).toHaveBeenLastCalledWith("sid.new", "p1", "EUR", expect.any(AbortSignal));
    expect(result.current.status).toBe("loading");
    expect(result.current.context).toEqual(next);

    // The page passes the new context back: same load, no second request.
    rerender({ c: next as SearchContext });
    expect(api.getRooms).toHaveBeenCalledTimes(2);
    now = T0 + 21 * 60_000;
    await act(async () => {
      rooms[1]?.resolve(roomsOf(offer("z")));
      await searching;
    });
    expect(done).toBe(true);
    expect(result.current.status).toBe("ready");
    expect(result.current.views.map((v) => v.offer.id)).toEqual(["z"]);
  });

  it("searches with the Check rates values when there is no context", async () => {
    const { api, rooms, deps, runSearch, onContext } = setup();
    runSearch.mockResolvedValueOnce(found("sid.form"));
    const { result } = renderHook(() => useOffers("p1", null, deps));
    let searching!: Promise<void>;
    act(() => {
      searching = result.current.searchAgain({
        hotelName: "Alder Quay Hotel",
        state: { checkIn: "2027-01-02", checkOut: "2027-01-04", rooms: [{ adults: 1, children: [3] }], currency: "GBP" },
      });
    });
    expect(runSearch.mock.calls[0]?.[0]).toMatchObject({
      location: null,
      checkIn: "2027-01-02",
      checkOut: "2027-01-04",
      rooms: [{ adults: 1, children: [3] }],
      currency: "GBP",
    });
    await act(async () => {});
    expect(onContext.mock.calls[0]?.[0]).toMatchObject({
      searchId: "sid.form",
      currency: "GBP",
      state: { location: { id: "pl-9" }, checkIn: "2027-01-02", checkOut: "2027-01-04" },
    });
    expect(api.getRooms).toHaveBeenCalledWith("sid.form", "p1", "GBP", expect.any(AbortSignal));
    await act(async () => {
      rooms[0]?.resolve(roomsOf(offer("a")));
      await searching;
    });
    expect(result.current.status).toBe("ready");
  });

  it("uses the default currency when neither the form nor a context has one", async () => {
    const { deps, runSearch } = setup();
    runSearch.mockResolvedValueOnce({ kind: "not_found" });
    const { result } = renderHook(() => useOffers("p1", null, deps));
    await act(async () => {
      await result.current.searchAgain({
        hotelName: "Alder",
        state: { checkIn: "2027-01-02", checkOut: "2027-01-04", rooms: [{ adults: 1, children: [] }] },
      });
    });
    expect(runSearch.mock.calls[0]?.[0].currency).toBe("USD");
  });

  it("is empty when the search completes without the property", async () => {
    const { api, deps, runSearch, onContext } = setup();
    runSearch.mockResolvedValueOnce({ kind: "not_found" });
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => {
      await result.current.searchAgain({ hotelName: "Alder" });
    });
    expect(result.current.status).toBe("empty");
    expect(result.current.liveText).toBe("");
    expect(onContext).not.toHaveBeenCalled();
    expect(api.getRooms).toHaveBeenCalledTimes(1);
  });

  it("is unsearchable when no strategy can search the property", async () => {
    const { deps, runSearch } = setup();
    runSearch.mockResolvedValueOnce({ kind: "unsearchable" });
    const { result } = renderHook(() => useOffers("p1", null, deps));
    await act(async () => {
      await result.current.searchAgain({ hotelName: "Alder", state: { checkIn: "2027-01-02", checkOut: "2027-01-04", rooms: [{ adults: 1, children: [] }] } });
    });
    expect(result.current.status).toBe("unsearchable");
  });

  it("is limited when the search is rate limited, and reload repeats the search", async () => {
    const { deps, runSearch } = setup();
    runSearch.mockRejectedValueOnce(apiError("rate_limited", 4)).mockResolvedValueOnce({ kind: "not_found" });
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => {
      await result.current.searchAgain({ hotelName: "Alder" });
    });
    expect(result.current.status).toBe("limited");
    expect(result.current.error).toMatchObject({ code: "rate_limited", retryAfter: 4 });
    await act(async () => {
      await result.current.reload();
    });
    expect(runSearch).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe("empty");
  });

  it("is failed on another search error", async () => {
    const { deps, runSearch } = setup();
    runSearch.mockRejectedValueOnce(apiError("partner_unavailable"));
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => {
      await result.current.searchAgain({ hotelName: "Alder" });
    });
    expect(result.current.status).toBe("failed");
  });

  it("aborts a running search on unmount and ignores its answer", async () => {
    const { deps, runSearch, onContext } = setup();
    const pending = deferred<PropertySearchResult>();
    runSearch.mockReturnValueOnce(pending.promise);
    const { result, unmount } = renderHook(() => useOffers("p1", context(), deps));
    let searching!: Promise<void>;
    act(() => {
      searching = result.current.searchAgain({ hotelName: "Alder" });
    });
    const signal = runSearch.mock.calls[0]?.[0].signal;
    unmount();
    expect(signal?.aborted).toBe(true);
    pending.resolve(found("late"));
    await searching;
    expect(onContext).not.toHaveBeenCalled();
  });

  it("abandons a running search when the property changes", async () => {
    const { deps, runSearch, onContext } = setup();
    const pending = deferred<PropertySearchResult>();
    runSearch.mockReturnValueOnce(pending.promise);
    const { result, rerender } = renderHook(({ id }) => useOffers(id, context(), deps), { initialProps: { id: "p1" } });
    let searching!: Promise<void>;
    act(() => {
      searching = result.current.searchAgain({ hotelName: "Alder" });
    });
    const signal = runSearch.mock.calls[0]?.[0].signal;
    rerender({ id: "p2" });
    expect(signal?.aborted).toBe(true);
    expect(result.current.status).toBe("loading");
    await act(async () => {
      pending.resolve(found("late"));
      await searching;
    });
    expect(onContext).not.toHaveBeenCalled();
  });

  it("lets a later context from the page win once it has taken the found one", async () => {
    const { api, rooms, deps, runSearch, onContext } = setup();
    runSearch.mockResolvedValueOnce(found("sid.new"));
    const original = context();
    const { result, rerender } = renderHook(({ c }) => useOffers("p1", c, deps), { initialProps: { c: original } });
    await act(async () => rooms[0]?.reject(apiError("search_expired")));
    await act(async () => {
      void result.current.searchAgain({ hotelName: "Alder" });
    });
    const next = onContext.mock.calls[0]?.[0] as SearchContext;
    rerender({ c: next });
    await act(async () => rooms[1]?.resolve(roomsOf(offer("z"))));
    expect(result.current.context).toBe(next);
    // A history step gives the original context back: it is followed.
    await act(async () => rerender({ c: original }));
    expect(result.current.context).toBe(original);
    expect(api.getRooms).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe("expired");
  });

  it("forgets a search outcome when the page leaves its scope and comes back", async () => {
    const { api, rooms, deps, runSearch } = setup();
    runSearch.mockResolvedValueOnce({ kind: "not_found" });
    const { result, rerender } = renderHook(({ id }) => useOffers(id, context(), deps), { initialProps: { id: "p1" } });
    await act(async () => {
      await result.current.searchAgain({ hotelName: "Alder" });
    });
    expect(result.current.status).toBe("empty");
    rerender({ id: "p2" });
    rerender({ id: "p1" });
    expect(result.current.status).toBe("loading");
    const last = rooms.length - 1;
    await act(async () => rooms[last]?.resolve(roomsOf(offer("a"))));
    expect(result.current.status).toBe("ready");
    expect(api.getRooms).toHaveBeenLastCalledWith("sid.a-_~", "p1", "EUR", expect.any(AbortSignal));
  });
});

describe("useOffers: a context that is gone", () => {
  it("does not make offers selectable again by a reload after a 410 from reserve", async () => {
    const { api, rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    act(() => result.current.expireNow());
    let reloading!: Promise<void>;
    act(() => {
      reloading = result.current.reload();
    });
    await act(async () => {
      await reloading;
    });
    expect(api.getRooms).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("expired");
  });

  it("does not make offers selectable again by a reload after a 410 from rooms", async () => {
    const { api, rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.reject(apiError("search_expired")));
    let reloading!: Promise<void>;
    act(() => {
      reloading = result.current.reload();
    });
    await act(async () => {
      await reloading;
    });
    expect(api.getRooms).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("expired");
  });

  it("keeps the lifetime timer's verdict for a load that settles after it", async () => {
    // A start time in the future (clock skew) counts as now for the timer.
    const msUntilExpiry = (n: number, start: number) => Math.max(0, Math.min(start, n) + LIFETIME - n);
    const { rooms, deps } = setup({ msUntilExpiry });
    const { result } = renderHook(() => useOffers("p1", context({ startedAt: T0 + 60_000 }), deps));
    now = T0 + LIFETIME + 1;
    act(() => vi.advanceTimersByTime(LIFETIME + 1));
    expect(result.current.status).toBe("expired");
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    expect(result.current.status).toBe("expired");
    expect(result.current.views[0]?.selectable).toBe(false);
  });

  it("asks the clock again when the timer fires, and waits on when it was set back", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    now = T0 + LIFETIME - 60_000; // the system clock moved back a minute
    act(() => vi.advanceTimersByTime(LIFETIME));
    expect(result.current.status).toBe("ready");
    now = T0 + LIFETIME + 1;
    act(() => vi.advanceTimersByTime(60_001));
    expect(result.current.status).toBe("expired");
  });

  it("turns a failed load into Expired at the lifetime, so Search again replaces Try again", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.reject(apiError("rate_limited", 5)));
    expect(result.current.status).toBe("limited");
    now = T0 + LIFETIME + 1;
    act(() => vi.advanceTimersByTime(LIFETIME + 1));
    expect(result.current.status).toBe("expired");
    expect(result.current.error).toBeNull();
  });

  it("loads afresh when the context goes away and comes back", async () => {
    const { api, rooms, deps } = setup();
    const ctx = context();
    const { result, rerender } = renderHook(({ c }) => useOffers("p1", c, deps), { initialProps: { c: ctx as SearchContext | null } });
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    rerender({ c: null });
    expect(result.current.status).toBe("no_context");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    rerender({ c: ctx });
    expect(result.current.status).toBe("loading");
    expect(api.getRooms).toHaveBeenCalledTimes(2);
    await act(async () => rooms[1]?.resolve(roomsOf(offer("b"))));
    expect(result.current.views.map((v) => v.offer.id)).toEqual(["b"]);
  });

  it("is expired at the lifetime while rooms are still loading, and a late 429 does not undo it", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    let reloading!: Promise<void>;
    act(() => {
      reloading = result.current.reload();
    });
    now = T0 + LIFETIME + 1;
    act(() => vi.advanceTimersByTime(LIFETIME + 1));
    expect(result.current.status).toBe("expired");
    await act(async () => {
      await reloading;
    });
    await act(async () => rooms[1]?.reject(apiError("rate_limited", 9)));
    expect(result.current.status).toBe("expired");
  });

  it("does not move the expiry of a future-dated search on a reload", async () => {
    const msUntilExpiry = (n: number, start: number) => Math.max(0, Math.min(start, n) + LIFETIME - n);
    const { rooms, deps } = setup({ msUntilExpiry });
    const { result } = renderHook(() => useOffers("p1", context({ startedAt: T0 + 10 * 60_000 }), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    now = T0 + 5 * 60_000;
    act(() => vi.advanceTimersByTime(5 * 60_000));
    act(() => void result.current.reload());
    await act(async () => rooms[1]?.resolve(roomsOf(offer("a"))));
    expect(result.current.status).toBe("ready");
    now = T0 + LIFETIME + 1;
    act(() => vi.advanceTimersByTime(LIFETIME - 5 * 60_000 + 1));
    expect(result.current.status).toBe("expired");
  });

  it("applies a 410 from reserve to the load of the same search that is current by then", async () => {
    const { rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    const expireFromReserve = result.current.expireNow;
    act(() => void result.current.reload());
    await act(async () => rooms[1]?.resolve(roomsOf(offer("a"))));
    expect(result.current.status).toBe("ready");
    act(() => expireFromReserve());
    expect(result.current.status).toBe("expired");
  });

  it("settles a reload kept from an earlier render", async () => {
    const { api, rooms, deps } = setup();
    const { result } = renderHook(() => useOffers("p1", context(), deps));
    await act(async () => rooms[0]?.resolve(roomsOf(offer("a"))));
    const kept = result.current.reload;
    let first!: Promise<void>;
    act(() => {
      first = kept();
    });
    await act(async () => {
      rooms[1]?.resolve(roomsOf(offer("a")));
      await first;
    });
    let second!: Promise<void>;
    act(() => {
      second = kept();
    });
    expect(api.getRooms).toHaveBeenCalledTimes(3);
    await act(async () => {
      rooms[2]?.resolve(roomsOf(offer("a")));
      await second;
    });
    expect(result.current.status).toBe("ready");
  });

  it("drops a search found in memory when the page moves to another property and back", async () => {
    const { rooms, deps, runSearch } = setup();
    runSearch.mockResolvedValueOnce({ kind: "found", searchId: "sid.mem", startedAt: T0, location: { id: "pl-9", type: "place_id", name: "Brindle Bay" } });
    const original = context();
    const { result, rerender } = renderHook(({ id }) => useOffers(id, original, deps), { initialProps: { id: "p1" } });
    await act(async () => rooms[0]?.reject(apiError("search_expired")));
    await act(async () => {
      void result.current.searchAgain({ hotelName: "Alder" });
    });
    // The page keeps the found search in memory only and does not pass it back.
    expect(result.current.context?.searchId).toBe("sid.mem");
    rerender({ id: "p2" });
    rerender({ id: "p1" });
    expect(result.current.context).toBe(original);
  });
});
