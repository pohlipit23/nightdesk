import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hotelHref, readHotelNavState, resultsHref } from "./hotel-nav-state";
import type { HotelNavState } from "./hotel-nav-state";
import { decodeSearch, encodeSearch } from "./search-url";
import type { SearchState } from "./search-url";

const TODAY = "2026-11-20";
const STATE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [] }, { adults: 1, children: [7] }],
  sort: "price_asc",
  filter: { stars: [4, 5] },
  currency: "EUR",
};
const NAV: HotelNavState = { v: 1, searchId: "srch_01", searchStartedAt: 1_790_000_000_000, hotelName: "Hollow Pines Inn", doorIndex: 2 };
const without = (value: HotelNavState, key: keyof HotelNavState): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...value };
  delete copy[key];
  return copy;
};

describe("readHotelNavState", () => {
  it("accepts a valid state and returns only its own keys", () => {
    expect(readHotelNavState(NAV)).toEqual(NAV);
    expect(readHotelNavState({ ...NAV, extra: "x" })).toEqual(NAV);
    expect(readHotelNavState({ ...NAV, doorIndex: 0, hotelName: "" })).toEqual({ ...NAV, doorIndex: 0, hotelName: "" });
  });

  it("rejects every malformed shape", () => {
    const bad: unknown[] = [
      null,
      undefined,
      "state",
      7,
      [NAV],
      {},
      { ...NAV, v: 2 },
      { ...NAV, v: "1" },
      { ...NAV, searchId: "" },
      { ...NAV, searchId: 5 },
      { ...NAV, searchStartedAt: Number.NaN },
      { ...NAV, searchStartedAt: Number.POSITIVE_INFINITY },
      { ...NAV, searchStartedAt: -1 },
      { ...NAV, searchStartedAt: "1790000000000" },
      { ...NAV, hotelName: null },
      { ...NAV, doorIndex: -1 },
      { ...NAV, doorIndex: 1.5 },
      { ...NAV, doorIndex: "2" },
      without(NAV, "searchId"),
      without(NAV, "doorIndex"),
    ];
    for (const value of bad) expect(readHotelNavState(value), JSON.stringify(value)).toBeNull();
  });

  it("returns null instead of throwing for a throwing getter or a revoked proxy", () => {
    const throwing = Object.defineProperty({ ...NAV }, "searchId", {
      get() {
        throw new Error("no");
      },
    });
    expect(readHotelNavState(throwing)).toBeNull();
    const { proxy, revoke } = Proxy.revocable({ ...NAV }, {});
    revoke();
    expect(readHotelNavState(proxy)).toBeNull();
  });

  it("never throws and returns null or a well-formed state for any value", () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.record({ v: fc.anything(), searchId: fc.anything(), searchStartedAt: fc.anything(), hotelName: fc.anything(), doorIndex: fc.anything() })), (value) => {
        const read = readHotelNavState(value);
        if (read === null) return;
        expect(read.v).toBe(1);
        expect(read.searchId.length).toBeGreaterThan(0);
        expect(Number.isInteger(read.doorIndex) && read.doorIndex >= 0).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});

describe("hotelHref", () => {
  it("carries exactly the /results query", () => {
    expect(hotelHref("nd-h-1003", STATE)).toBe(`/hotel/nd-h-1003?${encodeSearch(STATE).toString()}`);
    expect(resultsHref(STATE)).toBe(`/results?${encodeSearch(STATE).toString()}`);
  });

  it("cannot change the path for ids containing /, ?, # or %", () => {
    for (const id of ["a/b", "../admin", "a?x=1", "a#top", "100%", "a b", "ü/?#"]) {
      const href = hotelHref(id, STATE);
      const url = new URL(href, "https://nightdesk.test");
      expect(url.pathname.split("/").length, id).toBe(3);
      expect(url.pathname.startsWith("/hotel/"), id).toBe(true);
      expect(decodeURIComponent(url.pathname.slice("/hotel/".length)), id).toBe(id);
      expect(url.hash, id).toBe("");
      expect(url.search, id).toBe(`?${encodeSearch(STATE).toString()}`);
    }
  });

  it("never throws for an id with a lone surrogate", () => {
    const href = hotelHref("a\uD800b", STATE);
    expect(href.startsWith("/hotel/a%EF%BF%BDb?")).toBe(true);
  });

  it("writes only the parameters of a partial state, which decode back as a partial with the same values", () => {
    const partial: Partial<SearchState> = { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [5, 9] }], currency: "GBP" };
    const href = hotelHref("nd-h-1003", partial);
    expect(href).toBe("/hotel/nd-h-1003?in=2026-12-10&out=2026-12-13&rooms=2%3A5%2C9&cur=GBP");
    const decoded = decodeSearch(new URL(href, "https://nightdesk.test").searchParams, TODAY);
    expect(decoded).toEqual({ ok: false, invalid: ["loc", "lt", "ln"], partial });
  });

  it("writes no query for an empty partial state", () => {
    expect(hotelHref("nd-h-1003", {})).toBe("/hotel/nd-h-1003");
  });

  it("never puts a search id or start time in the URL", () => {
    const href = hotelHref("nd-h-1003", { ...STATE, ...NAV } as unknown as SearchState);
    expect(href).not.toContain("srch_01");
    expect(href).not.toContain(String(NAV.searchStartedAt));
  });
});
