import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import { createHeldStore, findHeldRun, holdRun, takeHeldRun } from "./held-run";
import { initialRun } from "./search-run";
import type { HeldRun, SearchRun } from "./types";

const hotel = (id: string): HotelSummary => ({
  id,
  name: id,
  stars: null,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: null,
  nights: 1,
  total: { amount: 100, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});

const T0 = Date.UTC(2026, 10, 20, 20);

function held(key: string, over: Partial<SearchRun> = {}, currentDoor = 0): HeldRun {
  return { key, currentDoor, shown: 20, run: { ...initialRun(), status: "complete", startedAt: T0, searchId: "s", ...over } };
}

describe("held runs", () => {
  it("returns none for an unknown key, fresh within the lifetime, and expired past it", () => {
    const store = createHeldStore();
    expect(takeHeldRun(store, "k", T0)).toEqual({ kind: "none" });
    holdRun(store, held("k"));
    expect(takeHeldRun(store, "k", T0 + SEARCH_LIFETIME_MS).kind).toBe("fresh");
    expect(takeHeldRun(store, "k", T0 + SEARCH_LIFETIME_MS + 1)).toEqual({ kind: "expired" });
    // An expired entry is removed when taken.
    expect(takeHeldRun(store, "k", T0)).toEqual({ kind: "none" });
  });

  it("keeps a fresh entry, so the hall can be found again", () => {
    const store = createHeldStore();
    holdRun(store, held("k"));
    expect(takeHeldRun(store, "k", T0).kind).toBe("fresh");
    expect(takeHeldRun(store, "k", T0).kind).toBe("fresh");
  });

  it("replaces a run under the same key and drops the oldest past the limit", () => {
    const store = createHeldStore(2);
    holdRun(store, held("a", {}, 1));
    holdRun(store, held("b"));
    holdRun(store, held("a", {}, 4));
    holdRun(store, held("c"));
    expect(takeHeldRun(store, "b", T0)).toEqual({ kind: "none" });
    expect(takeHeldRun(store, "a", T0)).toMatchObject({ kind: "fresh", held: { currentDoor: 4 } });
    expect(takeHeldRun(store, "c", T0).kind).toBe("fresh");
  });

  it("is not changed by later edits to the run it was given", () => {
    const store = createHeldStore();
    const h = held("k", { hotels: [hotel("a")] });
    holdRun(store, h);
    h.run.hotels.push(hotel("b"));
    const taken = takeHeldRun(store, "k", T0);
    expect(taken.kind === "fresh" && taken.held.run.hotels.map((x) => x.id)).toEqual(["a"]);
  });
});

describe("properties", () => {
  // Feature: front-desk-search, Property P04.12: Hold and restore is lossless
  it("P04.12: hold then take is lossless within the lifetime, expired past it, none for another key", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 5 }), { maxLength: 30 }),
        fc.string({ minLength: 1, maxLength: 12 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.boolean(),
        fc.nat({ max: 40 }),
        fc.integer({ min: -1000, max: SEARCH_LIFETIME_MS + 1000 }),
        fc.constantFrom<SearchRun["status"]>("complete", "stopped", "empty", "error", "timed_out"),
        (ids, searchId, progress, hasMore, door, age, status) => {
          const store = createHeldStore();
          const run: SearchRun = { ...initialRun(), status, searchId, startedAt: T0, progress, hasMore, hotels: ids.map(hotel), lit: ids.length };
          holdRun(store, { key: "k", run, currentDoor: door, shown: 40 });
          expect(takeHeldRun(store, "other", T0 + age)).toEqual({ kind: "none" });
          const taken = takeHeldRun(store, "k", T0 + age);
          if (age > SEARCH_LIFETIME_MS) {
            expect(taken).toEqual({ kind: "expired" });
            return;
          }
          expect(taken.kind).toBe("fresh");
          if (taken.kind !== "fresh") return;
          expect(taken.held.run.hotels.map((h) => h.id)).toEqual(ids);
          expect(taken.held.run.searchId).toBe(searchId);
          expect(taken.held.run.progress).toBe(progress);
          expect(taken.held.run.hasMore).toBe(hasMore);
          expect(taken.held.run.startedAt).toBe(T0);
          expect(taken.held.currentDoor).toBe(door);
          expect(taken.held.shown).toBe(40);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("takeHeldRun, the one call that consumes an expiry (the results page's activation)", () => {
  it("gives a copy, so drawing the held hall never changes the held run", () => {
    const store = createHeldStore();
    holdRun(store, held("a", { hotels: [hotel("x")] }));
    const taken = takeHeldRun(store, "a", T0);
    if (taken.kind !== "fresh") throw new Error("expected a fresh run");
    taken.held.run.hotels.push(hotel("y"));
    expect(takeHeldRun(store, "a", T0)).toMatchObject({ held: { run: { hotels: [{ id: "x" }] } } });
  });

  it("removes only the expired entry it was asked for, and reports it once", () => {
    const store = createHeldStore(3);
    holdRun(store, held("old", { startedAt: T0 - SEARCH_LIFETIME_MS - 1 }));
    holdRun(store, held("new"));
    expect(takeHeldRun(store, "old", T0)).toEqual({ kind: "expired" });
    expect(takeHeldRun(store, "old", T0)).toEqual({ kind: "none" });
    expect(takeHeldRun(store, "new", T0).kind).toBe("fresh");
  });

  it("treats a run with no start time as expired, and the newest key held again as the newest", () => {
    const store = createHeldStore(3);
    holdRun(store, held("a", { startedAt: null }));
    expect(takeHeldRun(store, "a", T0)).toEqual({ kind: "expired" });
    holdRun(store, held("a", {}, 1));
    holdRun(store, held("b", {}, 2));
    holdRun(store, held("a", {}, 5));
    expect([...store.entries.keys()]).toEqual(["b", "a"]);
    expect(takeHeldRun(store, "a", T0)).toMatchObject({ kind: "fresh", held: { currentDoor: 5 } });
  });
});
describe("the held run a room came from (findHeldRun, the Hall_Stage's lookup)", () => {
  const withHotels = (key: string, over: Partial<SearchRun> = {}, door = 1) =>
    held(key, { hotels: [hotel("h0"), hotel("h1"), hotel("h2")], ...over }, door);
  const match = { propertyId: "h1", hotelName: "h1", doorIndex: 1, searchId: "s", startedAt: T0 };

  it("finds the run of that hotel's own search, and none for another hotel, door, search id or start", () => {
    const store = createHeldStore();
    holdRun(store, withHotels("a"));
    expect(findHeldRun(store, T0, match)?.key).toBe("a");
    expect(findHeldRun(store, T0, { ...match, propertyId: "h2" })).toBeNull();
    expect(findHeldRun(store, T0, { ...match, hotelName: "x" })).toBeNull();
    expect(findHeldRun(store, T0, { ...match, doorIndex: 2 })).toBeNull();
    expect(findHeldRun(store, T0, { ...match, searchId: "other" })).toBeNull();
    expect(findHeldRun(store, T0, { ...match, startedAt: T0 + 1 })).toBeNull();
  });

  it("prefers the newest search that matches, and falls back to an older one the room came from", () => {
    const store = createHeldStore(3);
    holdRun(store, withHotels("old", { searchId: "s-old", startedAt: T0 - 1000 }));
    holdRun(store, withHotels("new", { searchId: "s-new", startedAt: T0 }));
    expect(findHeldRun(store, T0, { ...match, searchId: "s-old", startedAt: T0 - 1000 })?.key).toBe("old");
    expect(findHeldRun(store, T0, { ...match, searchId: "s-new", startedAt: T0 })?.key).toBe("new");
    // The same hotel at the same index in both: only the search the room names is the one.
    expect(findHeldRun(store, T0, { ...match, searchId: "s-gone", startedAt: T0 })).toBeNull();
  });

  it("uses the search id and start of the page a hotel came from (Show more), from the engine's extra", () => {
    const store = createHeldStore();
    holdRun(store, withHotels("a"), {
      searchIds: new Map([["h1", "s-page"]]),
      pageStartedAt: new Map([["h1", T0 + 500]]),
      lastPage: 2,
    });
    expect(findHeldRun(store, T0 + 500, match)).toBeNull();
    expect(findHeldRun(store, T0 + 500, { ...match, searchId: "s-page", startedAt: T0 + 500 })?.key).toBe("a");
  });

  it("never removes an entry, expired or not: only the results page's take reports an expiry", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 * SEARCH_LIFETIME_MS }), (age) => {
        const store = createHeldStore();
        holdRun(store, withHotels("a"));
        const found = findHeldRun(store, T0 + age, match);
        expect(store.entries.size).toBe(1);
        expect(found !== null).toBe(age <= SEARCH_LIFETIME_MS);
        // Whatever the stage asked, the activation of the results page still finds what it found before.
        expect(takeHeldRun(store, "a", T0 + age).kind).toBe(age <= SEARCH_LIFETIME_MS ? "fresh" : "expired");
      }),
      { numRuns: 100 },
    );
  });

  it("gives a copy, so drawing the frozen hall never changes the held run", () => {
    const store = createHeldStore();
    holdRun(store, withHotels("a"));
    findHeldRun(store, T0, match)?.run.hotels.push(hotel("y"));
    expect(takeHeldRun(store, "a", T0)).toMatchObject({ held: { run: { hotels: [{ id: "h0" }, { id: "h1" }, { id: "h2" }] } } });
  });
});