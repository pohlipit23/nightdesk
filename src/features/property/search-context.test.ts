import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "../../../shared/currency";
import { SORT_VALUES } from "../../../shared/schemas/search";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_NIGHTS, MAX_ROOMS, parseIsoDate } from "../../../shared/search-request-rules";
import { hotelHref } from "../../lib/handoff/hotel-nav-state";
import type { HotelNavState } from "../../lib/handoff/hotel-nav-state";
import { normalizeSearchState, SEARCH_PARAMS } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { contextHref, nightsOf, prefillOf, readSearchContext } from "./search-context";

const TODAY = "2026-11-20";
const DAY_MS = 86_400_000;
const isoPlus = (iso: string, days: number) => new Date((parseIsoDate(iso) as number) + days * DAY_MS).toISOString().slice(0, 10);

const STATE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [] }],
};
const NAV: HotelNavState = {
  v: 1,
  searchId: "eyJhbGciOi.J-_9x.abc==",
  searchStartedAt: Date.UTC(2026, 10, 20, 21),
  hotelName: "Alder Quay Hotel",
  doorIndex: 3,
};

const queryOf = (href: string) => new URLSearchParams(href.slice(href.indexOf("?") + 1));

describe("readSearchContext", () => {
  it("reads the search keys from the query and the searchId and start from the navigation state", () => {
    const ctx = readSearchContext(queryOf(hotelHref("nd-h-1001", STATE)), NAV, TODAY);
    expect(ctx).toEqual({ state: STATE, currency: "USD", searchId: NAV.searchId, startedAt: NAV.searchStartedAt });
  });

  it("keeps the decoded currency", () => {
    const ctx = readSearchContext(queryOf(hotelHref("nd-h-1001", { ...STATE, currency: "EUR" })), NAV, TODAY);
    expect(ctx?.currency).toBe("EUR");
  });

  it("is null without a valid navigation state, even when the query carries sid and st", () => {
    const params = queryOf(hotelHref("nd-h-1001", STATE));
    params.set("sid", "from-the-query");
    params.set("st", "1");
    expect(readSearchContext(params, null, TODAY)).toBeNull();
    expect(readSearchContext(params, { ...NAV, v: 2 }, TODAY)).toBeNull();
    expect(readSearchContext(params, { ...NAV, searchId: "" }, TODAY)).toBeNull();
  });

  it("ignores sid and st in the query when the navigation state is valid", () => {
    const params = queryOf(hotelHref("nd-h-1001", STATE));
    params.set("sid", "from-the-query");
    params.set("st", "1");
    expect(readSearchContext(params, NAV, TODAY)?.searchId).toBe(NAV.searchId);
  });

  it("is null when the query does not hold a whole search", () => {
    expect(readSearchContext(new URLSearchParams("in=2026-12-10&out=2026-12-13&rooms=2"), NAV, TODAY)).toBeNull();
  });

  it("never throws, even on a navigation state whose getters throw", () => {
    const hostile = {
      get v(): number {
        throw new Error("boom");
      },
    };
    expect(readSearchContext(queryOf(hotelHref("x", STATE)), hostile, TODAY)).toBeNull();
  });
});

describe("prefillOf, contextHref and nightsOf", () => {
  it("prefills from a whole search, or from the parts of an incomplete one", () => {
    expect(prefillOf(queryOf(hotelHref("x", STATE)), TODAY)).toEqual(STATE);
    const partial = { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [5] }], currency: "GBP" as const };
    expect(prefillOf(queryOf(hotelHref("x", partial)), TODAY)).toEqual(partial);
    expect(prefillOf(new URLSearchParams("loc=&in=yesterday"), TODAY)).toEqual({});
  });

  it("links to the hotel with the search keys and no searchId", () => {
    const href = contextHref("nd-h-1001", STATE);
    expect(href).toBe(hotelHref("nd-h-1001", STATE));
    expect(href).not.toContain("sid");
  });

  it("counts calendar nights", () => {
    expect(nightsOf(STATE)).toBe(3);
    expect(nightsOf({ checkIn: "2027-03-27", checkOut: "2027-03-29" })).toBe(2);
    expect(nightsOf({ checkIn: "2026-12-13", checkOut: "2026-12-10" })).toBe(0);
    expect(nightsOf({ checkIn: "soon", checkOut: "2026-12-10" })).toBe(0);
  });
});

describe("properties", () => {
  const roomArb = fc.record({
    adults: fc.integer({ min: 1, max: MAX_ADULTS }),
    children: fc.array(fc.integer({ min: 0, max: MAX_CHILD_AGE }), { maxLength: MAX_CHILDREN }),
  });
  const nonBlank = (max: number) => fc.string({ minLength: 1, maxLength: max }).filter((s) => s.trim() !== "");
  const stateArb: fc.Arbitrary<SearchState> = fc
    .record(
      {
        location: fc.record({
          id: nonBlank(40),
          type: fc.constantFrom("place_id", "city_code", "airport_code"),
          name: nonBlank(60),
        }),
        offset: fc.integer({ min: 0, max: 365 }),
        nights: fc.integer({ min: 1, max: MAX_NIGHTS }),
        rooms: fc.array(roomArb, { minLength: 1, maxLength: MAX_ROOMS }),
        sort: fc.option(fc.constantFrom(...SORT_VALUES.filter((s) => s !== "recommended")), { nil: undefined }),
        stars: fc.option(fc.uniqueArray(fc.constantFrom(3, 4, 5), { minLength: 1 }), { nil: undefined }),
        name: fc.option(
          fc
            .string({ minLength: 1, maxLength: 40 })
            .map((s) => s.trim())
            .filter((s) => s !== ""),
          { nil: undefined },
        ),
        currency: fc.option(fc.constantFrom(...SUPPORTED_CURRENCIES), { nil: undefined }),
      },
      { requiredKeys: ["location", "offset", "nights", "rooms"] },
    )
    .map((g) => {
      const checkIn = isoPlus(TODAY, g.offset);
      const state: SearchState = { location: g.location, checkIn, checkOut: isoPlus(checkIn, g.nights), rooms: g.rooms };
      if (g.sort !== undefined) state.sort = g.sort;
      const filter: NonNullable<SearchState["filter"]> = {};
      if (g.stars !== undefined) filter.stars = g.stars;
      if (g.name !== undefined) filter.name = g.name;
      if (Object.keys(filter).length > 0) state.filter = filter;
      if (g.currency !== undefined) state.currency = g.currency;
      return normalizeSearchState(state);
    });
  // Any opaque id the Worker may hand out: dots, base64url, padding, spaces, other scripts.
  const searchId = fc.oneof(
    fc.stringMatching(/^[A-Za-z0-9_.=-]{1,64}$/),
    fc.string({ minLength: 1, maxLength: 64 }),
    fc.string({ unit: "grapheme", minLength: 1, maxLength: 16 }),
  );
  const navArb: fc.Arbitrary<HotelNavState> = fc.record({
    v: fc.constant(1 as const),
    searchId,
    searchStartedAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
    hotelName: fc.string({ maxLength: 40 }),
    doorIndex: fc.nat({ max: 200 }),
  });
  const queryArb = fc.oneof(
    fc.string({ maxLength: 80 }),
    fc
      .array(fc.tuple(fc.constantFrom(...SEARCH_PARAMS, "sid", "st", "x", ""), fc.string({ maxLength: 16 })), { maxLength: 14 })
      .map((pairs) => {
        const p = new URLSearchParams();
        for (const [k, v] of pairs) p.append(k, v);
        return p.toString();
      }),
    stateArb.chain((s) =>
      fc.tuple(fc.string({ maxLength: 16 }), fc.string({ maxLength: 16 })).map(([sid, st]) => {
        const p = queryOf(hotelHref("nd-h-1001", s));
        p.set("sid", sid);
        p.set("st", st);
        return p.toString();
      }),
    ),
  );
  const anyNav = fc.oneof(
    navArb.map((n): unknown => n),
    fc.anything(),
    navArb.map((n): unknown => ({ ...n, searchId: 7 })),
    fc.constant<unknown>(undefined),
  );

  // Feature: property-and-key-rack, Property 15: Search context keeps the searchId byte for byte
  it("P05.15: the hotelHref query and the navigation state give back the same search and the searchId byte for byte", () => {
    fc.assert(
      fc.property(stateArb, navArb, fc.string({ minLength: 1, maxLength: 20 }), (state, nav, propertyId) => {
        const ctx = readSearchContext(queryOf(hotelHref(propertyId, state)), nav, TODAY);
        expect(ctx).not.toBeNull();
        expect(ctx?.state).toEqual(state);
        expect(ctx?.currency).toBe(state.currency ?? "USD");
        expect(ctx?.searchId).toBe(nav.searchId);
        expect(ctx?.searchId.length).toBe(nav.searchId.length);
        expect(ctx?.startedAt).toBe(nav.searchStartedAt);
        // The searchId never travels in the link the page writes.
        expect(contextHref(propertyId, state)).toBe(hotelHref(propertyId, state));
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 15: Search context keeps the searchId byte for byte
  it("P05.15: for any query and navigation state, read returns a context or null, never throws, never takes the searchId from the query", () => {
    fc.assert(
      fc.property(queryArb, anyNav, (query, nav) => {
        const params = new URLSearchParams(query);
        let ctx: ReturnType<typeof readSearchContext> = null;
        expect(() => {
          ctx = readSearchContext(params, nav, TODAY);
        }).not.toThrow();
        const valid = nav !== null && typeof nav === "object" && (nav as { v?: unknown }).v === 1;
        if (ctx === null) return;
        const found = ctx as NonNullable<ReturnType<typeof readSearchContext>>;
        expect(valid).toBe(true);
        expect(found.searchId).toBe((nav as HotelNavState).searchId);
        expect(typeof found.startedAt).toBe("number");
        expect(() => prefillOf(params, TODAY)).not.toThrow();
      }),
      { numRuns: 300 },
    );
  });
});
