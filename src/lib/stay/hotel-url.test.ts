import { describe, expect, it } from "vitest";
import { sampleStayView } from "../../../shared/testing/stay-view";
import { hotelHref } from "../handoff/hotel-nav-state";
import { decodeSearch } from "../handoff/search-url";
import { hotelUrl } from "./hotel-url";

describe("hotelUrl", () => {
  const view = sampleStayView({
    hotel: { id: "nd-h-1001", name: "The Lantern Rooms" },
    search: {
      checkIn: "2026-12-10",
      checkOut: "2026-12-12",
      nights: 2,
      rooms: [{ adults: 2, children: [7] }, { adults: 1, children: [] }],
      searchId: "nd-search-0001.secret-binding",
      currency: "EUR",
    },
  });

  it("is hotelHref with the dates, rooms and currency only", () => {
    const url = hotelUrl(view);
    expect(url).toBe(
      hotelHref("nd-h-1001", { checkIn: "2026-12-10", checkOut: "2026-12-12", rooms: [{ adults: 2, children: [7] }, { adults: 1, children: [] }], currency: "EUR" }),
    );
    expect(url.startsWith("/hotel/nd-h-1001?")).toBe(true);
  });

  it("never carries the searchId or a location", () => {
    const url = hotelUrl(view);
    expect(url).not.toContain("nd-search-0001");
    expect(url).not.toContain("secret-binding");
    const params = new URL(url, "https://example.test").searchParams;
    for (const key of ["loc", "lt", "ln"]) expect(params.has(key)).toBe(false);
  });

  it("decodes back to the same dates, rooms and currency on the hotel page", () => {
    const params = new URL(hotelUrl(view), "https://example.test").searchParams;
    const decoded = decodeSearch(params, "2026-11-20");
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) {
      expect(decoded.partial).toMatchObject({
        checkIn: "2026-12-10",
        checkOut: "2026-12-12",
        rooms: [{ adults: 2, children: [7] }, { adults: 1, children: [] }],
        currency: "EUR",
      });
    }
  });

  it("encodes a hotel id so it cannot add a path segment", () => {
    expect(hotelUrl({ ...view, hotel: { id: "a/b?c", name: null } }).startsWith("/hotel/a%2Fb%3Fc?")).toBe(true);
    expect(hotelUrl({ ...view, hotel: { id: "..", name: null } })).toBe("/");
  });
});
