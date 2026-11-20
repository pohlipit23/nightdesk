import { describe, expect, it, vi } from "vitest";
import { PlacesQuerySchema } from "../../../shared/schemas/place";
import type { PlacesResponse } from "../../../shared/schemas/place";
import { SearchRequestShape } from "../../../shared/schemas/search";
import type { HotelSummary, SearchPage } from "../../../shared/schemas/search";
import { ApiClientError } from "../../lib/api/client";
import {
  POLL_INTERVAL_MS,
  PROPERTY_SEARCH_TIMEOUT_MS,
  SEARCH_STRATEGY,
  clip,
  runPropertySearch,
  sameName,
} from "./property-search";
import type { Wait } from "./property-search";
import type { Clock, PropertySearchInput, SearchPort } from "./types";

const hotel = (id: string): HotelSummary =>
  ({ id, name: `Hotel ${id}`, total: { amount: 1, currency: "USD" } }) as HotelSummary;

const page = (over: Partial<SearchPage>): SearchPage => ({
  searchId: "sid.1",
  progress: 1,
  results: [],
  totalCount: 0,
  page: 1,
  perPage: 20,
  hasMore: false,
  ignoredFilters: [],
  ...over,
});

const location = { id: "pl-9", type: "place_id" as const, name: "Brindle Bay" };

function input(over: Partial<PropertySearchInput> = {}): PropertySearchInput {
  return {
    propertyId: "nd-h-1001",
    hotelName: "Alder Quay Hotel",
    location,
    checkIn: "2026-12-08",
    checkOut: "2026-12-11",
    rooms: [{ adults: 2, children: [5] }],
    currency: "EUR",
    signal: new AbortController().signal,
    ...over,
  };
}

/** A clock that moves on by `step` ms each time it is read, and by the waited time on each wait. */
function steppingClock(start = 50_000, step = 0) {
  let t = start;
  const clock: Clock = {
    now: () => {
      const v = t;
      t += step;
      return v;
    },
  };
  const wait: Wait = vi.fn((ms: number, signal: AbortSignal) => {
    signal.throwIfAborted();
    t += ms;
    return Promise.resolve();
  });
  return { clock, wait };
}

function port(pages: SearchPage[], places: PlacesResponse = { places: [] }) {
  const queue = [...pages];
  return {
    search: vi.fn<SearchPort["search"]>(() => {
      const next = queue.shift();
      return next ? Promise.resolve(next) : Promise.reject(new Error("no more pages"));
    }),
    places: vi.fn<SearchPort["places"]>(() => Promise.resolve(places)),
  } satisfies SearchPort;
}

describe("runPropertySearch", () => {
  it("uses the destination strategy until OQ1 is decided", () => {
    expect(SEARCH_STRATEGY).toBe("destination");
  });

  it("re-runs the destination search with the hotel name as a filter", async () => {
    const p = port([page({ results: [hotel("nd-h-1001")] })]);
    const { clock, wait } = steppingClock();
    const result = await runPropertySearch(input(), p, clock, wait);
    expect(result).toEqual({ kind: "found", searchId: "sid.1", startedAt: 50_000, location });
    expect(p.search).toHaveBeenCalledTimes(1);
    expect(p.search.mock.calls[0]?.[0]).toStrictEqual({
      location: { id: "pl-9", type: "place_id" },
      checkIn: "2026-12-08",
      checkOut: "2026-12-11",
      rooms: [{ adults: 2, children: [5] }],
      currency: "EUR",
      filter: { name: "Alder Quay Hotel" },
    });
    expect(p.places).not.toHaveBeenCalled();
  });

  it("polls the same request while progress < 1 and stops at the first page with the property", async () => {
    const p = port([
      page({ searchId: "sid.a", progress: 0.2, results: [hotel("other")] }),
      page({ searchId: "sid.a", progress: 0.6, results: [hotel("other"), hotel("nd-h-1001")] }),
      page({ searchId: "sid.a", progress: 1, results: [hotel("nd-h-1001")] }),
    ]);
    const { clock, wait } = steppingClock();
    const result = await runPropertySearch(input(), p, clock, wait);
    expect(result).toMatchObject({ kind: "found", searchId: "sid.a", startedAt: 50_000 });
    expect(p.search).toHaveBeenCalledTimes(2);
    expect(p.search.mock.calls[1]?.[0]).toStrictEqual(p.search.mock.calls[0]?.[0]);
    expect(wait).toHaveBeenCalledWith(POLL_INTERVAL_MS, expect.any(AbortSignal));
  });

  it("walks later result pages once the search has completed", async () => {
    const p = port([
      page({ results: [hotel("a")], hasMore: true }),
      page({ page: 2, results: [hotel("nd-h-1001")], hasMore: false }),
    ]);
    const { clock, wait } = steppingClock();
    const result = await runPropertySearch(input(), p, clock, wait);
    expect(result.kind).toBe("found");
    expect(p.search.mock.calls[1]?.[0].page).toBe(2);
  });

  it("gives not_found when the search completes without the property", async () => {
    const p = port([page({ progress: 0.5, results: [hotel("a")] }), page({ results: [hotel("a"), hotel("b")] })]);
    const { clock, wait } = steppingClock();
    await expect(runPropertySearch(input(), p, clock, wait)).resolves.toEqual({ kind: "not_found" });
    expect(p.search).toHaveBeenCalledTimes(2);
  });

  it("gives up with not_found after 45 s", async () => {
    const pending = Array.from({ length: 200 }, () => page({ progress: 0.1 }));
    const p = port(pending);
    const { clock, wait } = steppingClock(0, 1_000);
    await expect(runPropertySearch(input(), p, clock, wait)).resolves.toEqual({ kind: "not_found" });
    expect(PROPERTY_SEARCH_TIMEOUT_MS).toBe(45_000);
    // Each round reads the clock and waits a second; far fewer than 200 pages are asked for.
    expect(p.search.mock.calls.length).toBeLessThan(45);
    expect(p.search.mock.calls.length).toBeGreaterThan(5);
  });

  it("looks the hotel up as a place when there is no location, accents and case ignored", async () => {
    const places: PlacesResponse = {
      places: [
        { id: "pl-city", name: "Alder", locationType: "city_code" },
        { id: "pl-hotel", name: "ALDER  QUAY HÔTEL", locationType: "place_id" },
      ],
    };
    const p = port([page({ results: [hotel("nd-h-1001")] })], places);
    const { clock, wait } = steppingClock();
    const result = await runPropertySearch(input({ location: null, hotelName: "Alder Quay Hotel" }), p, clock, wait);
    expect(p.places).toHaveBeenCalledWith("Alder Quay Hotel", expect.any(AbortSignal));
    expect(result).toEqual({
      kind: "found",
      searchId: "sid.1",
      startedAt: 50_000,
      location: { id: "pl-hotel", type: "place_id", name: "ALDER  QUAY HÔTEL" },
    });
    expect(p.search.mock.calls[0]?.[0].location).toEqual({ id: "pl-hotel", type: "place_id" });
  });

  it("gives unsearchable when no place matches the hotel name", async () => {
    const p = port([], { places: [{ id: "pl-city", name: "Alder Quay", locationType: "city_code" }] });
    const { clock, wait } = steppingClock();
    await expect(runPropertySearch(input({ location: null }), p, clock, wait)).resolves.toEqual({ kind: "unsearchable" });
    expect(p.search).not.toHaveBeenCalled();
  });

  it("gives unsearchable without a location and a name long enough to look up", async () => {
    const p = port([]);
    const { clock, wait } = steppingClock();
    await expect(runPropertySearch(input({ location: null, hotelName: " Ab " }), p, clock, wait)).resolves.toEqual({
      kind: "unsearchable",
    });
    expect(p.places).not.toHaveBeenCalled();
  });

  it("clips long names to the request limits", async () => {
    const long = "Grand ".repeat(30).trim();
    const p = port([page({ results: [hotel("nd-h-1001")] })], { places: [{ id: "x", name: long, locationType: "place_id" }] });
    const { clock, wait } = steppingClock();
    await runPropertySearch(input({ location: null, hotelName: long }), p, clock, wait);
    const q = p.places.mock.calls[0]?.[0] ?? "";
    expect(PlacesQuerySchema.safeParse({ q }).success).toBe(true);
    expect(SearchRequestShape.safeParse(p.search.mock.calls[0]?.[0]).success).toBe(true);
  });

  it("clips by UTF-16 units, as the schemas count, without splitting a surrogate pair", async () => {
    const long = "\u{1F3E8}".repeat(41); // 82 units
    const p = port([page({ results: [hotel("nd-h-1001")] })], { places: [{ id: "x", name: long, locationType: "place_id" }] });
    const { clock, wait } = steppingClock();
    await runPropertySearch(input({ location: null, hotelName: long }), p, clock, wait);
    const q = p.places.mock.calls[0]?.[0] ?? "";
    expect(q.length).toBe(80);
    expect(PlacesQuerySchema.safeParse({ q }).success).toBe(true);
    expect(SearchRequestShape.safeParse(p.search.mock.calls[0]?.[0]).success).toBe(true);
    expect(clip("a\u{1F3E8}", 2)).toBe("a");
  });

  it("paces every request after the first, result pages included, inside the search quota", async () => {
    expect(POLL_INTERVAL_MS).toBeGreaterThanOrEqual(2_000);
    const p = port([
      page({ progress: 0.5 }),
      page({ results: [hotel("a")], hasMore: true }),
      page({ page: 2, results: [hotel("nd-h-1001")] }),
    ]);
    const { clock, wait } = steppingClock();
    await runPropertySearch(input(), p, clock, wait);
    expect(p.search).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it("gives unsearchable for a blank hotel name instead of an unfiltered search", async () => {
    const p = port([page({ results: [hotel("nd-h-1001")] })]);
    const { clock, wait } = steppingClock();
    await expect(runPropertySearch(input({ hotelName: "  " }), p, clock, wait)).resolves.toEqual({ kind: "unsearchable" });
    expect(p.search).not.toHaveBeenCalled();
  });

  it("gives not_found when the places lookup answers after the deadline", async () => {
    let t = 0;
    const p: SearchPort = {
      search: vi.fn<SearchPort["search"]>(),
      places: () => {
        t = PROPERTY_SEARCH_TIMEOUT_MS + 1_000;
        return Promise.resolve({ places: [] });
      },
    };
    const { wait } = steppingClock();
    await expect(runPropertySearch(input({ location: null }), p, { now: () => t }, wait)).resolves.toEqual({ kind: "not_found" });
  });

  it("settles at 45 s even when a port call ignores its signal", async () => {
    vi.useFakeTimers();
    try {
      const p: SearchPort = { search: () => new Promise(() => {}), places: () => Promise.resolve({ places: [] }) };
      const pending = runPropertySearch(input(), p, { now: () => 0 });
      await vi.advanceTimersByTimeAsync(PROPERTY_SEARCH_TIMEOUT_MS);
      await expect(pending).resolves.toEqual({ kind: "not_found" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects at once on the caller's abort even when a port call ignores its signal", async () => {
    const controller = new AbortController();
    const p: SearchPort = { search: () => new Promise(() => {}), places: () => Promise.resolve({ places: [] }) };
    const pending = runPropertySearch(input({ signal: controller.signal }), p, { now: () => 0 });
    controller.abort(new DOMException("left", "AbortError"));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("ends a request still in flight at 45 s with not_found", async () => {
    vi.useFakeTimers();
    try {
      let seen: AbortSignal | undefined;
      const p: SearchPort = {
        search: (_req, signal) => {
          seen = signal;
          return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
        },
        places: () => Promise.resolve({ places: [] }),
      };
      const pending = runPropertySearch(input(), p, { now: () => 0 });
      await vi.advanceTimersByTimeAsync(PROPERTY_SEARCH_TIMEOUT_MS);
      await expect(pending).resolves.toEqual({ kind: "not_found" });
      expect(seen?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects with the abort reason when the signal aborts", async () => {
    const controller = new AbortController();
    const p = port([page({ progress: 0.2 }), page({ progress: 0.4 })]);
    const { clock } = steppingClock();
    const wait: Wait = (_ms, signal) => {
      controller.abort(new DOMException("left", "AbortError"));
      signal.throwIfAborted();
      return Promise.resolve();
    };
    await expect(runPropertySearch(input({ signal: controller.signal }), p, clock, wait)).rejects.toMatchObject({ name: "AbortError" });
    expect(p.search).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the signal has already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const p = port([page({ results: [hotel("nd-h-1001")] })]);
    const { clock, wait } = steppingClock();
    await expect(runPropertySearch(input({ signal: controller.signal }), p, clock, wait)).rejects.toBeDefined();
    expect(p.search).not.toHaveBeenCalled();
  });

  it("passes API errors on", async () => {
    const error = new ApiClientError({ code: "rate_limited", message: "slow", correlationId: "c", retryAfter: 5 }, 429);
    const p: SearchPort = { search: () => Promise.reject(error), places: () => Promise.resolve({ places: [] }) };
    const { clock, wait } = steppingClock();
    await expect(runPropertySearch(input(), p, clock, wait)).rejects.toBe(error);
  });

  it("sends the searchId the partner gave back exactly as received", async () => {
    const p = port([page({ searchId: "eyJ.a-_b~/=", results: [hotel("nd-h-1001")] })]);
    const { clock, wait } = steppingClock();
    await expect(runPropertySearch(input(), p, clock, wait)).resolves.toMatchObject({ searchId: "eyJ.a-_b~/=" });
  });
});

describe("sameName", () => {
  it("ignores case, accents and repeated spaces only", () => {
    expect(sameName("Hôtel  Alder", "hotel alder")).toBe(true);
    expect(sameName(" Café Crème ", "CAFE CREME")).toBe(true);
    expect(sameName("Alder", "Alder Quay")).toBe(false);
  });

  it("ignores Greek and Cyrillic accents too", () => {
    expect(sameName("Ξενοδοχείο", "Ξενοδοχειο")).toBe(true);
    expect(sameName("Гостиница Ёлка", "гостиница елка")).toBe(true);
  });

  it("keeps the marks of other scripts, which can be letters", () => {
    expect(sameName("ललित", "ललिता")).toBe(false);
    expect(sameName("ललित", "ललित")).toBe(true);
  });

  it("folds the final sigma", () => {
    expect(sameName("ΟΣ", "οσ")).toBe(true);
  });
});

describe("runPropertySearch: places with the same name", () => {
  it("tries each distinct matching place until one holds the property, at the request pace", async () => {
    const places: PlacesResponse = {
      places: [
        { id: "pl-a", name: "Alder Quay Hotel", locationType: "place_id" },
        { id: "pl-a", name: "Alder Quay Hotel", locationType: "place_id" },
        { id: "pl-b", name: "Alder Quay Hotel", locationType: "place_id" },
      ],
    };
    const p = port([page({ results: [hotel("other")] }), page({ searchId: "sid.b", results: [hotel("nd-h-1001")] })], places);
    const { clock, wait } = steppingClock();
    const result = await runPropertySearch(input({ location: null }), p, clock, wait);
    expect(result).toMatchObject({ kind: "found", searchId: "sid.b", location: { id: "pl-b" } });
    expect(p.search.mock.calls.map((c) => c[0].location.id)).toEqual(["pl-a", "pl-b"]);
    expect(wait).toHaveBeenCalledTimes(1);
  });

  it("sends no search after the caller aborts during a wait that ignores the signal", async () => {
    const controller = new AbortController();
    const p = port([page({ progress: 0.2 }), page({ results: [hotel("nd-h-1001")] })]);
    const { clock } = steppingClock();
    const wait: Wait = () => {
      controller.abort(new DOMException("left", "AbortError"));
      return Promise.resolve();
    };
    await expect(runPropertySearch(input({ signal: controller.signal }), p, clock, wait)).rejects.toMatchObject({ name: "AbortError" });
    expect(p.search).toHaveBeenCalledTimes(1);
  });
});
