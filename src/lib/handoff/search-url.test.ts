import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "../../../shared/currency";
import { SORT_VALUES } from "../../../shared/schemas/search";
import {
  MAX_ADULTS,
  MAX_CHILD_AGE,
  MAX_CHILDREN,
  MAX_NIGHTS,
  MAX_ROOMS,
  parseIsoDate,
  validateSearchRequest,
} from "../../../shared/search-request-rules";
import {
  MAX_HOTEL_NAME_FILTER,
  MAX_LOCATION_NAME,
  MAX_PRICE_FILTER,
  SEARCH_PARAMS,
  decodeSearch,
  encodeSearch,
  encodeSearchParts,
  normalizeSearchState,
  searchKey,
} from "./search-url";
import type { SearchState } from "./search-url";

const TODAY = "2026-11-20";
const DAY_MS = 86_400_000;
const isoPlus = (iso: string, days: number) => new Date((parseIsoDate(iso) as number) + days * DAY_MS).toISOString().slice(0, 10);

const BASE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [] }],
};

const decode = (query: string, today = TODAY) => decodeSearch(new URLSearchParams(query), today);

// Generators built from the shared limits.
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
        name: nonBlank(MAX_LOCATION_NAME),
      }),
      offset: fc.integer({ min: 0, max: 365 }),
      nights: fc.integer({ min: 1, max: MAX_NIGHTS }),
      rooms: fc.array(roomArb, { minLength: 1, maxLength: MAX_ROOMS }),
      sort: fc.option(fc.constantFrom(...SORT_VALUES.filter((s) => s !== "recommended")), { nil: undefined }),
      stars: fc.option(fc.uniqueArray(fc.constantFrom(3, 4, 5), { minLength: 1 }), { nil: undefined }),
      priceMax: fc.option(fc.integer({ min: 1, max: MAX_PRICE_FILTER }), { nil: undefined }),
      name: fc.option(
        fc.string({ minLength: 1, maxLength: MAX_HOTEL_NAME_FILTER }).map((s) => s.trim()).filter((s) => s !== ""),
        { nil: undefined },
      ),
      currency: fc.option(fc.constantFrom(...SUPPORTED_CURRENCIES), { nil: undefined }),
    },
    { requiredKeys: ["location", "offset", "nights", "rooms"] },
  )
  .map((g) => {
    const checkIn = isoPlus(TODAY, g.offset);
    const state: SearchState = {
      location: g.location,
      checkIn,
      checkOut: isoPlus(checkIn, g.nights),
      rooms: g.rooms,
    };
    if (g.sort !== undefined) state.sort = g.sort;
    const filter: NonNullable<SearchState["filter"]> = {};
    if (g.stars !== undefined) filter.stars = g.stars;
    if (g.priceMax !== undefined) filter.priceMax = g.priceMax;
    if (g.name !== undefined) filter.name = g.name;
    if (Object.keys(filter).length > 0) state.filter = filter;
    if (g.currency !== undefined) state.currency = g.currency;
    return normalizeSearchState(state);
  });

const queryPiece = fc.oneof(
  fc.constantFrom(...SEARCH_PARAMS, "x", "", "loc", "rooms", "in"),
  fc.string({ maxLength: 8 }),
  fc.string({ unit: "grapheme", maxLength: 8 }),
);
const valuePiece = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.string({ unit: "grapheme", maxLength: 12 }),
  fc.constantFrom("", "2", "2_2:5,9", "0", "7", "2:", "1_1_1_1_1", TODAY, "2026-12-10", "2027-13-01", "3,5", "6", "USD", "usd"),
);
const queryArb = fc.oneof(
  fc.string({ maxLength: 80 }),
  fc.array(fc.tuple(queryPiece, valuePiece), { maxLength: 14 }).map((pairs) => {
    const p = new URLSearchParams();
    for (const [k, v] of pairs) p.append(k, v);
    return p.toString();
  }),
  stateArb.chain((s) =>
    fc.tuple(fc.constantFrom(...SEARCH_PARAMS), valuePiece, fc.boolean()).map(([k, v, dup]) => {
      const p = encodeSearch(s);
      if (dup) p.append(k, v);
      else p.set(k, v);
      return p.toString();
    }),
  ),
);

describe("encodeSearch", () => {
  it("writes the required parameters in canonical order and leaves optional ones out", () => {
    expect(encodeSearch(BASE).toString()).toBe(
      "loc=nd-place-brindle&lt=place_id&ln=Brindle+Bay&in=2026-12-10&out=2026-12-13&rooms=2",
    );
  });

  it("encodes rooms as 2_2:5,9", () => {
    const state = { ...BASE, rooms: [{ adults: 2, children: [] }, { adults: 2, children: [5, 9] }] };
    expect(encodeSearch(state).get("rooms")).toBe("2_2:5,9");
  });

  it("writes every optional parameter when set, in canonical order", () => {
    const state: SearchState = {
      ...BASE,
      sort: "price_asc",
      filter: { stars: [5, 3, 5], priceMax: 800, name: "  Pines " },
      currency: "EUR",
    };
    const params = encodeSearch(state);
    expect([...params.keys()]).toEqual(["loc", "lt", "ln", "in", "out", "rooms", "sort", "stars", "pmax", "name", "cur"]);
    expect(params.get("stars")).toBe("3,5");
    expect(params.get("name")).toBe("Pines");
    expect(params.get("pmax")).toBe("800");
  });

  it("omits sort for Recommended and drops empty filters", () => {
    const state = { ...BASE, sort: "recommended", filter: { stars: [], name: "   " } } as unknown as SearchState;
    expect(encodeSearch(state).toString()).toBe(encodeSearch(BASE).toString());
    expect(normalizeSearchState(state)).toEqual(BASE);
  });
});

describe("searchKey", () => {
  it("is stable across equal states and changes with a filter", () => {
    const a = { ...BASE, filter: { stars: [4, 3] } };
    const b = { ...BASE, filter: { stars: [3, 4, 4] } };
    expect(searchKey(a)).toBe(searchKey(b));
    expect(searchKey(a)).not.toBe(searchKey(BASE));
    expect(searchKey(BASE)).toBe(encodeSearch(normalizeSearchState(BASE)).toString());
  });
});

describe("encodeSearchParts", () => {
  it("writes only the parameters a partial state has", () => {
    const params = encodeSearchParts({ checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 1, children: [4] }], currency: "GBP" });
    expect(params.toString()).toBe("in=2026-12-10&out=2026-12-13&rooms=1%3A4&cur=GBP");
  });
});

describe("decodeSearch", () => {
  it("reads a full valid query", () => {
    const result = decode(encodeSearch({ ...BASE, sort: "rating_desc", filter: { priceMax: 500 }, currency: "USD" }).toString());
    expect(result).toEqual({ ok: true, state: { ...BASE, sort: "rating_desc", filter: { priceMax: 500 }, currency: "USD" } });
  });

  it("lists every missing required parameter", () => {
    expect(decode("")).toEqual({ ok: false, invalid: ["loc", "lt", "ln", "in", "out", "rooms"], partial: {} });
  });

  it("keeps the valid values and names the invalid ones", () => {
    const result = decode("loc=nd-place-brindle&lt=hotel_id&ln=Brindle+Bay&in=2026-11-19&out=2026-12-13&rooms=2_0&stars=2&pmax=0&cur=XXX&sort=price_asc");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.invalid).toEqual(["lt", "in", "rooms", "stars", "pmax", "cur"]);
    expect(result.partial).toEqual({ checkOut: "2026-12-13", sort: "price_asc" });
  });

  it("checks dates against the given local today", () => {
    expect(decode(encodeSearch(BASE).toString(), "2026-12-11").ok).toBe(false);
    const sameDay = decode(encodeSearch({ ...BASE, checkIn: TODAY, checkOut: isoPlus(TODAY, 1) }).toString());
    expect(sameDay.ok).toBe(true);
  });

  it("rejects a check-out not after check-in and a stay over 30 nights", () => {
    for (const out of [BASE.checkIn, isoPlus(BASE.checkIn, MAX_NIGHTS + 1), "2026-02-30", "tomorrow"]) {
      const result = decode(encodeSearch({ ...BASE, checkOut: out }).toString());
      expect(result).toMatchObject({ ok: false, invalid: ["out"], partial: { checkIn: BASE.checkIn } });
    }
    expect(decode(encodeSearch({ ...BASE, checkOut: isoPlus(BASE.checkIn, MAX_NIGHTS) }).toString()).ok).toBe(true);
  });

  it("rejects rooms outside the shared limits", () => {
    for (const rooms of ["0", "7", "2:", "2:18", "2:1,2,3,4,5", "1_1_1_1_1", "2__2", "a", "2:5;9", "-1"]) {
      const params = encodeSearch(BASE);
      params.set("rooms", rooms);
      expect(decodeSearch(params, TODAY), rooms).toMatchObject({ ok: false, invalid: ["rooms"] });
    }
  });

  it("treats a duplicated parameter as invalid", () => {
    const params = encodeSearch(BASE);
    params.append("loc", "other");
    expect(decodeSearch(params, TODAY)).toMatchObject({ ok: false, invalid: ["loc"] });
  });

  it("treats an empty optional parameter as not set and recommended as no sort", () => {
    const query = `${encodeSearch(BASE).toString()}&sort=recommended&stars=&pmax=&name=++&cur=`;
    expect(decode(query)).toEqual({ ok: true, state: BASE });
  });

  it("rejects names and prices over their limits", () => {
    const long = encodeSearch(BASE);
    long.set("name", "x".repeat(MAX_HOTEL_NAME_FILTER + 1));
    long.set("pmax", String(MAX_PRICE_FILTER + 1));
    long.set("ln", "y".repeat(MAX_LOCATION_NAME + 1));
    expect(decodeSearch(long, TODAY)).toMatchObject({ ok: false, invalid: ["ln", "pmax", "name"] });
  });

  it("round-trips the longest place name the places endpoint returns (200 characters)", () => {
    for (const name of ["y".repeat(MAX_LOCATION_NAME), "\u{1F3E8}".repeat(MAX_LOCATION_NAME)]) {
      const state = { ...BASE, location: { ...BASE.location, name } };
      expect(decode(encodeSearch(state).toString())).toEqual({ ok: true, state });
    }
    expect(MAX_LOCATION_NAME).toBe(200);
  });

  it("ignores unknown parameters", () => {
    expect(decode(`${encodeSearch(BASE).toString()}&utm=x&sid=abc`)).toEqual({ ok: true, state: BASE });
  });
});

describe("properties", () => {
  // Feature: front-desk-search, Property P04.1: URL state round-trips and decoding never throws
  it("P04.1 round-trips every valid normalized state through the URL", () => {
    fc.assert(
      fc.property(stateArb, (state) => {
        const query = encodeSearch(state).toString();
        expect(decodeSearch(new URLSearchParams(query), TODAY)).toEqual({ ok: true, state });
        const again = decodeSearch(new URLSearchParams(query), TODAY);
        if (again.ok) expect(searchKey(again.state)).toBe(searchKey(state));
      }),
      { numRuns: 300, examples: [[BASE]] },
    );
  });

  // Feature: front-desk-search, Property P04.1: URL state round-trips and decoding never throws
  it("P04.1 gives equal keys to states that normalize equally", () => {
    fc.assert(
      fc.property(stateArb, fc.boolean(), (state, recommended) => {
        const messy: SearchState = {
          ...state,
          ...(recommended && state.sort === undefined ? { sort: "recommended" as never } : {}),
          filter: state.filter
            ? {
                ...state.filter,
                ...(state.filter.stars ? { stars: [...state.filter.stars].reverse().concat(state.filter.stars) } : {}),
                ...(state.filter.name ? { name: `  ${state.filter.name} ` } : {}),
              }
            : { stars: [], name: " " },
        };
        expect(searchKey(messy)).toBe(searchKey(state));
        expect(normalizeSearchState(messy)).toEqual(state);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: front-desk-search, Property P04.1: URL state round-trips and decoding never throws
  it("P04.1 decodes any query string to a valid state or a non-empty invalid list with only valid values kept", () => {
    fc.assert(
      fc.property(queryArb, (query) => {
        let result: ReturnType<typeof decodeSearch> | undefined;
        expect(() => {
          result = decodeSearch(new URLSearchParams(query), TODAY);
        }).not.toThrow();
        if (!result) return;
        if (result.ok) {
          const { state } = result;
          expect(validateSearchRequest(state, TODAY)).toEqual({ ok: true });
          expect(state).toEqual(normalizeSearchState(state));
          expect(decodeSearch(encodeSearch(state), TODAY)).toEqual({ ok: true, state });
          return;
        }
        expect(result.invalid.length).toBeGreaterThan(0);
        // Every kept value is valid: written on its own and read again, it comes back unchanged and is not
        // named invalid.
        // (When only optional parameters were invalid, the kept values form a whole valid state.)
        const again = decodeSearch(encodeSearchParts(result.partial), TODAY);
        if (again.ok) {
          expect(again.state).toEqual(result.partial);
          return;
        }
        expect(again.partial).toEqual(result.partial);
        for (const param of again.invalid) {
          expect(encodeSearchParts(result.partial).has(param), param).toBe(false);
        }
      }),
      { numRuns: 500, examples: [[""], ["loc=a&loc=b"], ["rooms=2_2%3A5%2C9&in=2026-12-10&out=2026-12-11"]] },
    );
  });
});
