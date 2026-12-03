import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CITIES } from "../../../shared/destinations/cities";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_NIGHTS, MAX_ROOMS } from "../../../shared/search-request-rules";
import { decodeSearch, normalizeSearchState } from "../../lib/handoff/search-url";
import { doorCopy } from "./copy";
import { cardHref, cityLocation, destinationDraft, destinationHref, inAppPath, stayForCards } from "./destination-search";
import { addDays, setAge, setChildren, toState } from "./form-draft";
import type { FormDraft } from "./form-draft";

const LONDON = CITIES.find((c) => c.slug === "london")!;
const TODAY = "2026-12-03";

const withDates = (d: FormDraft, checkIn: string, checkOut: string): FormDraft => ({ ...d, range: [checkIn, checkOut] });

describe("destination search", () => {
  it("starts with the city fixed, one room of two adults and no dates", () => {
    const draft = destinationDraft(LONDON);
    expect(draft.location).toEqual({ id: LONDON.placeId, type: "place_id", name: "London" });
    expect(draft.rooms).toEqual([{ adults: 2, children: 0, ages: [] }]);
    expect(draft.range).toBeNull();
    const result = toState(draft, TODAY);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasons).toEqual([doorCopy.reasons.chooseDates]);
  });

  it("goes to /results with the city's place id once the dates are set", () => {
    const href = destinationHref(withDates(destinationDraft(LONDON), "2026-12-20", "2026-12-22"), TODAY);
    expect(href).not.toBeNull();
    const url = new URL(href!, "https://x.test");
    expect(url.pathname).toBe("/results");
    expect(url.searchParams.get("loc")).toBe(LONDON.placeId);
    expect(url.searchParams.get("lt")).toBe("place_id");
    expect(url.searchParams.get("ln")).toBe("London");
  });

  it("gives the sample hotel links no stay until the dates are valid, then the dates, then the rooms too", () => {
    const start = destinationDraft(LONDON);
    expect(stayForCards(start, TODAY)).toBeNull();
    expect(cardHref("54987", null)).toBe("/hotel/54987");
    expect(stayForCards(withDates(start, "2026-11-20", "2026-11-22"), TODAY)).toBeNull();

    const dated = withDates(start, "2026-12-20", "2026-12-22");
    expect(stayForCards(dated, TODAY)).toEqual({ checkIn: "2026-12-20", checkOut: "2026-12-22", rooms: [{ adults: 2, children: [] }] });
    // A child with no age yet: the dates still travel, the rooms do not.
    expect(stayForCards(setChildren(dated, 0, 1), TODAY)).toEqual({ checkIn: "2026-12-20", checkOut: "2026-12-22" });
    expect(cardHref("54987", stayForCards(dated, TODAY))).toBe("/hotel/54987?in=2026-12-20&out=2026-12-22&rooms=2");
  });

  it("takes only a plain left click on a link to a path on this site", () => {
    const link = document.createElement("a");
    const press = (href: string, extra: Partial<Parameters<typeof inAppPath>[0]> = {}) => {
      link.setAttribute("href", href);
      return inAppPath({ defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: link, ...extra });
    };
    expect(press("/hotel/54987")).toBe("/hotel/54987");
    expect(press("/hotels")).toBe("/hotels");
    expect(press("https://www.gov.uk/vat-rates")).toBeNull();
    expect(press("//evil.test/x")).toBeNull();
    expect(press("/hotels", { ctrlKey: true })).toBeNull();
    expect(press("/hotels", { button: 1 })).toBeNull();
    expect(press("/hotels", { defaultPrevented: true })).toBeNull();
  });
});

describe("properties", () => {
  // Feature: destination-pages-seo, Property 5: Form round trip
  // **Validates: Requirements 5.1, 5.2, 5.4**
  it("P5: the address Knock goes to decodes to the draft's own normalised search, at the city's place", () => {
    const today = fc
      .date({ min: new Date("2026-01-01T00:00:00Z"), max: new Date("2030-12-31T00:00:00Z"), noInvalidDate: true })
      .map((d) => d.toISOString().slice(0, 10));
    const room = fc.record({
      adults: fc.integer({ min: 1, max: MAX_ADULTS }),
      ages: fc.array(fc.integer({ min: 0, max: MAX_CHILD_AGE }), { maxLength: MAX_CHILDREN }),
    });
    fc.assert(
      fc.property(
        fc.constantFrom(...CITIES),
        today,
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 1, max: MAX_NIGHTS }),
        fc.array(room, { minLength: 1, maxLength: MAX_ROOMS }),
        (city, todayIso, startIn, nights, rooms) => {
          let draft = withDates(destinationDraft(city), addDays(todayIso, startIn), addDays(todayIso, startIn + nights));
          draft = { ...draft, rooms: rooms.map((r) => ({ adults: r.adults, children: 0, ages: [] })) };
          rooms.forEach((r, i) => {
            draft = setChildren(draft, i, r.ages.length);
            r.ages.forEach((age, c) => (draft = setAge(draft, i, c, age)));
          });

          const result = toState(draft, todayIso);
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          const href = destinationHref(draft, todayIso);
          expect(href).not.toBeNull();
          const url = new URL(href!, "https://x.test");
          expect(url.pathname).toBe("/results");
          const decoded = decodeSearch(url.searchParams, todayIso);
          expect(decoded.ok).toBe(true);
          if (!decoded.ok) return;
          expect(decoded.state).toEqual(normalizeSearchState(result.state));
          expect(decoded.state.location).toEqual(cityLocation(city));
        },
      ),
      { numRuns: 200 },
    );
  });
});
