import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_ADULTS, MAX_CHILDREN, MAX_ROOMS } from "../../../../shared/search-request-rules";
import { candleCount, candlesFor } from "./candle";

const roomArb = fc.record({ adults: fc.integer({ min: 1, max: MAX_ADULTS }), children: fc.integer({ min: 0, max: MAX_CHILDREN }) });
const roomsArb = fc.array(roomArb, { minLength: 1, maxLength: MAX_ROOMS });

describe("properties", () => {
  // Feature: ui-redesign, Property 4: Candle count equals the guests entered
  it("P07.4 lights one candle per guest, one candelabrum per room, tall per adult and tapered per child", () => {
    fc.assert(
      fc.property(roomsArb, (rooms) => {
        const lit = candlesFor(rooms);
        expect(lit).toHaveLength(rooms.length);
        lit.forEach((candelabrum, i) => {
          const room = rooms[i]!;
          expect(candelabrum.room).toBe(i + 1);
          expect(candelabrum.candles.filter((c) => c.kind === "adult")).toHaveLength(room.adults);
          expect(candelabrum.candles.filter((c) => c.kind === "child")).toHaveLength(room.children);
          expect(candelabrum.candles).toHaveLength(room.adults + room.children);
        });
        expect(candleCount(rooms)).toBe(rooms.reduce((sum, r) => sum + r.adults + r.children, 0));
      }),
      { numRuns: 200 },
    );
  });

  // Feature: ui-redesign, Property 4: Candle count equals the guests entered
  it("P07.4 never lights more than the form allows, whatever it is handed", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ adults: fc.integer({ min: -3, max: 50 }), children: fc.integer({ min: -3, max: 50 }) }), { maxLength: 9 }), (rooms) => {
        const lit = candlesFor(rooms);
        expect(lit.length).toBeLessThanOrEqual(MAX_ROOMS);
        for (const candelabrum of lit) {
          expect(candelabrum.candles.filter((c) => c.kind === "adult").length).toBeGreaterThanOrEqual(1);
          expect(candelabrum.candles.filter((c) => c.kind === "adult").length).toBeLessThanOrEqual(MAX_ADULTS);
          expect(candelabrum.candles.filter((c) => c.kind === "child").length).toBeLessThanOrEqual(MAX_CHILDREN);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("candlesFor", () => {
  it("puts the adults before the children", () => {
    const [room] = candlesFor([{ adults: 2, children: 1 }]);
    expect(room!.candles.map((c) => c.kind)).toEqual(["adult", "adult", "child"]);
  });

  it("is empty for no rooms", () => {
    expect(candlesFor([])).toEqual([]);
  });
});
