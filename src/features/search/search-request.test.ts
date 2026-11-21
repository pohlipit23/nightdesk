import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "../../../shared/currency";
import { createSearchRequestSchema, SORT_VALUES } from "../../../shared/schemas/search";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_NIGHTS, MAX_ROOMS, parseIsoDate } from "../../../shared/search-request-rules";
import { normalizeSearchState } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { PAGE_SIZE, toSearchRequest } from "./search-request";

const TODAY = "2026-11-20";
const DAY_MS = 86_400_000;
const isoPlus = (iso: string, days: number) => new Date((parseIsoDate(iso) as number) + days * DAY_MS).toISOString().slice(0, 10);

const BASE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [5, 9] }],
};

describe("toSearchRequest", () => {
  it("maps the state with no filter, sort, currency or page when none is set", () => {
    expect(toSearchRequest(BASE)).toEqual({
      location: { id: "nd-place-brindle", type: "place_id" },
      checkIn: "2026-12-10",
      checkOut: "2026-12-13",
      rooms: [{ adults: 2, children: [5, 9] }],
    });
  });

  it("adds page, perPage, sort, currency and the filter when set", () => {
    const state: SearchState = { ...BASE, sort: "price_asc", currency: "EUR", filter: { stars: [4, 5] } };
    expect(toSearchRequest(state, 2, PAGE_SIZE)).toEqual({
      location: { id: "nd-place-brindle", type: "place_id" },
      checkIn: "2026-12-10",
      checkOut: "2026-12-13",
      rooms: [{ adults: 2, children: [5, 9] }],
      page: 2,
      perPage: 20,
      currency: "EUR",
      sort: "price_asc",
      filter: { stars: [4, 5] },
    });
  });

  it("never sends a price ceiling or a name filter from the door (R04.8.5)", () => {
    const req = toSearchRequest({ ...BASE, filter: { stars: [3] } });
    expect(req.filter).toEqual({ stars: [3] });
    expect(req.filter).not.toHaveProperty("priceMax");
    expect(req.filter).not.toHaveProperty("name");
  });
});

const filterArb = fc.record({ stars: fc.uniqueArray(fc.constantFrom(3, 4, 5), { minLength: 1 }) }, { requiredKeys: [] });

const stateArb: fc.Arbitrary<SearchState> = fc
  .record({
    offset: fc.integer({ min: 0, max: 365 }),
    nights: fc.integer({ min: 1, max: MAX_NIGHTS }),
    rooms: fc.array(
      fc.record({
        adults: fc.integer({ min: 1, max: MAX_ADULTS }),
        children: fc.array(fc.integer({ min: 0, max: MAX_CHILD_AGE }), { maxLength: MAX_CHILDREN }),
      }),
      { minLength: 1, maxLength: MAX_ROOMS },
    ),
    sort: fc.option(fc.constantFrom(...SORT_VALUES.filter((s) => s !== "recommended")), { nil: undefined }),
    filter: fc.option(filterArb, { nil: undefined }),
    currency: fc.option(fc.constantFrom(...SUPPORTED_CURRENCIES), { nil: undefined }),
  })
  .map((g) => {
    const checkIn = isoPlus(TODAY, g.offset);
    const state: SearchState = { ...BASE, checkIn, checkOut: isoPlus(checkIn, g.nights), rooms: g.rooms };
    if (g.sort !== undefined) state.sort = g.sort;
    if (g.filter !== undefined && Object.keys(g.filter).length > 0) state.filter = g.filter;
    if (g.currency !== undefined) state.currency = g.currency;
    return normalizeSearchState(state);
  });

describe("properties", () => {
  // Feature: front-desk-search, Property P04.10: The request carries exactly the state's filters
  it("P04.10: the request carries exactly the state's filters, and the Worker accepts it", () => {
    const schema = createSearchRequestSchema(() => TODAY);
    fc.assert(
      fc.property(stateArb, fc.option(fc.integer({ min: 1, max: 50 }), { nil: undefined }), (state, page) => {
        const req = page === undefined ? toSearchRequest(state) : toSearchRequest(state, page, PAGE_SIZE);
        if (state.filter === undefined) expect("filter" in req).toBe(false);
        else expect(req.filter).toEqual(state.filter);
        expect(req.sort).toBe(state.sort);
        expect(req.currency).toBe(state.currency);
        expect(schema.safeParse(req).success).toBe(true);
        expect(req.checkOut > req.checkIn).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
