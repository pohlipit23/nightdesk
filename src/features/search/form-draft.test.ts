import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_ROOMS, validateSearchRequest } from "../../../shared/search-request-rules";
import { encodeSearch, normalizeSearchState } from "../../lib/handoff/search-url";
import { doorCopy, enterAgeReason, nightsText, stayDatesError } from "./copy";
import {
  addDays,
  clearFilters,
  draftFrom,
  guestCount,
  hasFilters,
  lastCheckInText,
  nightsBetween,
  partySummary,
  setAdults,
  setAge,
  setChildren,
  setRoomCount,
  toState,
  withSortAndFilters,
} from "./form-draft";
import type { FormDraft, RoomDraft } from "./form-draft";

const TODAY = "2026-11-21";
const BRINDLE = { id: "nd-place-brindle", type: "place_id" as const, name: "Brindle Bay" };

function ready(overrides: Partial<FormDraft> = {}): FormDraft {
  return { ...draftFrom({ location: BRINDLE }), range: ["2026-12-14", "2026-12-16"], ...overrides };
}

describe("draftFrom", () => {
  it("starts with one room of two adults and nothing chosen", () => {
    const d = draftFrom({});
    expect(d).toMatchObject({ text: "", location: null, range: null, rangeInvalid: false, sort: "recommended", stars: [] });
    expect(d.rooms).toEqual([{ adults: 2, children: 0, ages: [] }]);
    // The price ceiling and the hotel name filter are gone from the door (R04.8.2).
    expect(Object.keys(d)).not.toContain("priceMax");
    expect(Object.keys(d)).not.toContain("name");
  });

  it("prefills every value of a partial search", () => {
    const d = draftFrom({
      location: BRINDLE,
      checkIn: "2026-12-14",
      checkOut: "2026-12-16",
      rooms: [{ adults: 1, children: [5, 9] }],
      sort: "price_asc",
      filter: { stars: [4, 5] },
      currency: "EUR",
    });
    expect(d).toMatchObject({ text: "Brindle Bay", location: BRINDLE, range: ["2026-12-14", "2026-12-16"], sort: "price_asc", stars: [4, 5], currency: "EUR" });
    expect(d.rooms).toEqual([{ adults: 1, children: 2, ages: [5, 9] }]);
  });

  it("leaves the dates empty when only one is given", () => {
    expect(draftFrom({ checkIn: "2026-12-14" }).range).toBeNull();
  });
});

describe("room edits", () => {
  it("adds rooms with the defaults and removes the highest rooms", () => {
    let d = setAdults(draftFrom({}), 0, 3);
    d = setRoomCount(d, 3);
    expect(d.rooms).toEqual([
      { adults: 3, children: 0, ages: [] },
      { adults: 2, children: 0, ages: [] },
      { adults: 2, children: 0, ages: [] },
    ]);
    expect(setRoomCount(d, 1).rooms).toEqual([{ adults: 3, children: 0, ages: [] }]);
  });

  it("adds empty ages and keeps the remaining ages when children are lowered", () => {
    let d = setChildren(draftFrom({}), 0, 3);
    expect(d.rooms[0]?.ages).toEqual([null, null, null]);
    d = setAge(setAge(d, 0, 0, 4), 0, 1, 11);
    expect(setChildren(d, 0, 2).rooms[0]).toEqual({ adults: 2, children: 2, ages: [4, 11] });
  });

  it("ignores values out of range", () => {
    const d = draftFrom({});
    expect(setRoomCount(d, 0)).toBe(d);
    expect(setRoomCount(d, MAX_ROOMS + 1)).toBe(d);
    expect(setAdults(d, 0, 0)).toBe(d);
    expect(setAdults(d, 0, 2.5)).toBe(d);
    expect(setChildren(d, 0, MAX_CHILDREN + 1)).toBe(d);
    expect(setAge(setChildren(d, 0, 1), 0, 0, MAX_CHILD_AGE + 1).rooms[0]?.ages).toEqual([null]);
    expect(setAdults(d, 5, 3)).toBe(d);
  });

  it("summarises the party with singular nouns for one", () => {
    expect(partySummary(draftFrom({}).rooms)).toBe("2 adults, 1 room");
    const rooms: RoomDraft[] = [
      { adults: 1, children: 1, ages: [3] },
      { adults: 2, children: 0, ages: [] },
    ];
    expect(partySummary(rooms)).toBe("3 adults, 1 child, 2 rooms");
    expect(guestCount(rooms)).toBe(4);
  });
});

describe("toState", () => {
  it("lists every reason in field order while nothing is chosen", () => {
    const result = toState(draftFrom({}), TODAY);
    expect(result).toEqual({ ok: false, reasons: [doorCopy.reasons.chooseDestination, doorCopy.reasons.chooseDates], datesInvalid: false });
  });

  it("names the stay rule when the picker holds a date it refuses", () => {
    const result = toState(ready({ range: null, rangeInvalid: true }), TODAY);
    expect(result).toEqual({ ok: false, reasons: [stayDatesError(lastCheckInText(TODAY))], datesInvalid: true });
    expect(lastCheckInText(TODAY)).toBe("20 Nov 2027");
  });

  it("asks for each missing child age", () => {
    const d = setChildren(setRoomCount(ready(), 2), 1, 2);
    const result = toState(setAge(d, 1, 0, 7), TODAY);
    expect(result).toEqual({ ok: false, reasons: [enterAgeReason(2, 2)], datesInvalid: false });
  });

  it("builds a normalized state with only the filters that are set", () => {
    const d = setAge(setChildren(ready({ sort: "stars_desc", stars: [5, 4] }), 0, 1), 0, 0, 9);
    const result = toState(d, TODAY);
    expect(result).toEqual({
      ok: true,
      state: {
        location: BRINDLE,
        checkIn: "2026-12-14",
        checkOut: "2026-12-16",
        rooms: [{ adults: 2, children: [9] }],
        sort: "stars_desc",
        filter: { stars: [4, 5] },
      },
    });
  });

  it("builds a state with no filter when no Stars value is checked", () => {
    const result = toState(ready(), TODAY);
    expect(result.ok && result.state.filter).toBe(undefined);
  });

  it("blocks while the picker holds refused text, even with an earlier range still held", () => {
    expect(toState(ready({ rangeInvalid: true }), TODAY)).toMatchObject({ ok: false, datesInvalid: true });
  });

  it("keeps check-out within the picker's year: day 365 is allowed, day 366 is not", () => {
    expect(toState(ready({ range: [addDays(TODAY, 363), addDays(TODAY, 365)] }), TODAY).ok).toBe(true);
    expect(toState(ready({ range: [addDays(TODAY, 364), addDays(TODAY, 366)] }), TODAY)).toMatchObject({ ok: false, datesInvalid: true });
  });

  it("refuses a room whose ages do not match its children", () => {
    const d = ready();
    const broken = { ...d, rooms: [{ adults: 2, children: 1, ages: [] }] };
    expect(toState(broken, TODAY).ok).toBe(false);
  });

  it("refuses a past check-in and a stay over 30 nights", () => {
    expect(toState(ready({ range: ["2026-11-20", "2026-11-22"] }), TODAY).ok).toBe(false);
    expect(toState(ready({ range: ["2026-12-01", "2027-01-01"] }), TODAY).ok).toBe(false);
    expect(toState(ready({ range: ["2026-12-01", "2026-12-31"] }), TODAY).ok).toBe(true);
  });
});

describe("sort and filters in place", () => {
  const base = normalizeSearchState({ location: BRINDLE, checkIn: "2026-12-14", checkOut: "2026-12-16", rooms: [{ adults: 2, children: [] }] });

  it("applies the draft's sort and filters to the current search, not its unsent edits", () => {
    const d = ready({ range: ["2027-01-01", "2027-01-05"], sort: "price_desc", stars: [5] });
    expect(withSortAndFilters(base, d)).toEqual({ ...base, sort: "price_desc", filter: { stars: [5] } });
  });

  it("drops the filter and the sort when cleared", () => {
    const filtered = { ...base, sort: "price_asc" as const, filter: { stars: [4] } };
    expect(withSortAndFilters(filtered, clearFilters(ready({ sort: "recommended", stars: [4] })))).toEqual(base);
  });

  it("knows when a filter is set", () => {
    expect(hasFilters(ready())).toBe(false);
    expect(hasFilters(ready({ stars: [3] }))).toBe(true);
    expect(clearFilters(ready({ stars: [3, 4], sort: "price_asc" }))).toMatchObject({ stars: [], sort: "price_asc" });
  });
});

// Generators.
const isoDate = fc
  .date({ min: new Date("2020-01-01T00:00:00Z"), max: new Date("2032-12-31T00:00:00Z"), noInvalidDate: true })
  .map((d) => d.toISOString().slice(0, 10));
const age = fc.option(fc.integer({ min: 0, max: MAX_CHILD_AGE }), { nil: null });

type Edit =
  | { kind: "rooms"; n: number }
  | { kind: "adults"; room: number; n: number }
  | { kind: "children"; room: number; n: number }
  | { kind: "age"; room: number; child: number; age: number | null };

const edit: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({ kind: fc.constant("rooms" as const), n: fc.integer({ min: -1, max: MAX_ROOMS + 2 }) }),
  fc.record({ kind: fc.constant("adults" as const), room: fc.nat(5), n: fc.integer({ min: -1, max: MAX_ADULTS + 2 }) }),
  fc.record({ kind: fc.constant("children" as const), room: fc.nat(5), n: fc.integer({ min: -1, max: MAX_CHILDREN + 2 }) }),
  fc.record({ kind: fc.constant("age" as const), room: fc.nat(5), child: fc.nat(5), age: fc.option(fc.integer({ min: -2, max: 20 }), { nil: null }) }),
);

function apply(d: FormDraft, e: Edit): FormDraft {
  switch (e.kind) {
    case "rooms":
      return setRoomCount(d, e.n);
    case "adults":
      return setAdults(d, e.room, e.n);
    case "children":
      return setChildren(d, e.room, e.n);
    case "age":
      return setAge(d, e.room, e.child, e.age);
  }
}

function withinLimits(room: RoomDraft): boolean {
  const whole = (n: number | null, min: number, max: number) => n !== null && Number.isInteger(n) && n >= min && n <= max;
  return (
    whole(room.adults, 1, MAX_ADULTS) &&
    whole(room.children, 0, MAX_CHILDREN) &&
    room.ages.length === room.children &&
    room.ages.every((a) => a === null || whole(a, 0, MAX_CHILD_AGE))
  );
}

describe("properties", () => {
  // Feature: front-desk-search, Property P04.5: Room edits keep the limits and the remaining rooms
  it("P04.5: room edits keep the limits and the remaining rooms", () => {
    fc.assert(
      fc.property(fc.array(edit, { maxLength: 40 }), (edits) => {
        let d = draftFrom({});
        for (const e of edits) {
          const before = d;
          d = apply(d, e);
          expect(d.rooms.length).toBeGreaterThanOrEqual(1);
          expect(d.rooms.length).toBeLessThanOrEqual(MAX_ROOMS);
          expect(d.rooms.every(withinLimits)).toBe(true);
          if (e.kind === "rooms" && e.n < before.rooms.length) {
            // Lowering the room count keeps every remaining room as it was.
            expect(d.rooms).toEqual(before.rooms.slice(0, d.rooms.length));
          }
          if (e.kind === "children" && d !== before) {
            const was = before.rooms[e.room] as RoomDraft;
            const now = d.rooms[e.room] as RoomDraft;
            const kept = Math.min(was.ages.length, now.ages.length);
            expect(now.ages.slice(0, kept)).toEqual(was.ages.slice(0, kept));
            expect(d.rooms.filter((_, i) => i !== e.room)).toEqual(before.rooms.filter((_, i) => i !== e.room));
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: front-desk-search, Property P04.16: Nights are calendar days
  it("P04.16: nights are calendar days in any time zone of the clock", () => {
    fc.assert(
      fc.property(
        isoDate,
        fc.integer({ min: -400, max: 400 }),
        fc.integer({ min: -14 * 60, max: 14 * 60 }),
        (checkIn, days, offsetMinutes) => {
          const checkOut = addDays(checkIn, days);
          // The dates come from a clock in any time zone: the local calendar date is what the guest picked,
          // so shifting the instant by the zone offset must not change the count.
          const shift = (iso: string) => new Date(Date.parse(`${iso}T12:00:00Z`) + offsetMinutes * 60_000).toISOString().slice(0, 10);
          expect(nightsBetween(checkIn, checkOut)).toBe(days);
          expect(nightsBetween(shift(checkIn), shift(checkOut))).toBe(days);
          if (days >= 1) expect(nightsText(days)).toBe(days === 1 ? "1 night" : `${days} nights`);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: front-desk-search, Property P04.17: Knock is enabled exactly for valid searches
  it("P04.17: toState is ok exactly for valid searches", () => {
    const room = fc.record({
      adults: fc.integer({ min: 1, max: MAX_ADULTS }),
      ages: fc.array(age, { maxLength: MAX_CHILDREN }),
    });
    const draft = fc.record({
      chosen: fc.boolean(),
      range: fc.option(fc.tuple(isoDate, isoDate), { nil: null }),
      rangeInvalid: fc.boolean(),
      rooms: fc.array(room, { minLength: 1, maxLength: MAX_ROOMS }),
      today: isoDate,
    });
    fc.assert(
      fc.property(draft, ({ chosen, range, rangeInvalid, rooms, today }) => {
        const d: FormDraft = {
          ...draftFrom({}),
          location: chosen ? BRINDLE : null,
          text: chosen ? BRINDLE.name : "",
          range,
          rangeInvalid,
          rooms: rooms.map((r) => ({ adults: r.adults, children: r.ages.length, ages: r.ages })),
        };
        const agesOk = rooms.every((r) => r.ages.every((a) => a !== null));
        const reference =
          chosen &&
          range !== null &&
          !rangeInvalid &&
          range[1] <= addDays(today, 365) &&
          agesOk &&
          validateSearchRequest(
            { checkIn: range[0], checkOut: range[1], rooms: rooms.map((r) => ({ adults: r.adults, children: r.ages as number[] })) },
            today,
          ).ok;
        const result = toState(d, today);
        expect(result.ok).toBe(reference);
        if (result.ok) {
          expect(result.state.checkOut > result.state.checkIn).toBe(true);
          expect(encodeSearch(result.state).get("rooms")).not.toBeNull();
        } else {
          expect(result.reasons.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 300 },
    );
  });
});
