import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatMoney, WHOLE } from "../../../shared/money";
import type { Offer, OfferRoom } from "../../../shared/schemas/offer";
import { tabsCopy } from "./copy";
import { toOfferView } from "./offer-view";
import {
  groupKeyOf,
  groupOffers,
  initialTab,
  KEY_BUDGET,
  plateLabel,
  RAKED_PER_GROUP,
  revealBatches,
} from "./room-groups";
import type { OfferView, RoomGroup } from "./types";

const usd = (amount: number) => ({ amount, currency: "USD" });
const NOW = Date.UTC(2026, 10, 20);
const OPEN = "2026-12-08T18:00:00Z";

function room(over: Partial<OfferRoom> = {}): OfferRoom {
  return {
    idx: 0,
    name: "Standard Double Room",
    boardBasis: "Room only",
    boardCode: "RO",
    beds: ["Double"],
    occupancy: 2,
    areaSqm: null,
    amenities: [],
    images: [],
    propertyRoomId: "nd-room-101",
    ...over,
  };
}

function offer(id: string, total: number, over: Partial<Offer> = {}): Offer {
  return {
    id,
    total: usd(total),
    tax: null,
    refundable: true,
    freeCancellation: true,
    freeCancellationDeadline: OPEN,
    cancellations: [],
    valueAdds: [],
    rooms: [room()],
    ...over,
  };
}

const view = (o: Offer): OfferView => toOfferView(o, NOW, false, {});
/** Only an expired offer is blocked now (any staging rate can be booked), so a blocked key is an expired one. */
const expiredView = (o: Offer): OfferView => toOfferView(o, NOW, true, {});

describe("groupKeyOf", () => {
  it("joins the room ids in idx order", () => {
    const o = offer("a", 1, { rooms: [room({ idx: 1, propertyRoomId: "r2" }), room({ idx: 0, propertyRoomId: "r1" })] });
    expect(groupKeyOf(o)).toBe("g:r:r1+r:r2");
  });

  it("falls back to name and beds for a room with no id", () => {
    const a = offer("a", 1, { rooms: [room({ propertyRoomId: null, name: "Garden Twin", beds: ["Single", "Single"] })] });
    const b = offer("b", 1, { rooms: [room({ propertyRoomId: null, name: "Garden Twin", beds: ["Single"] })] });
    expect(groupKeyOf(a)).not.toBe(groupKeyOf(b));
    expect(groupKeyOf(a)).toBe(groupKeyOf(offer("c", 2, { rooms: a.rooms })));
  });

  it("never equals the House_Tab value and never merges different id tuples", () => {
    const one = offer("a", 1, { rooms: [room({ propertyRoomId: "x+y" })] });
    const two = offer("b", 1, { rooms: [room({ idx: 0, propertyRoomId: "x" }), room({ idx: 1, propertyRoomId: "y" })] });
    expect(groupKeyOf(one)).not.toBe(groupKeyOf(two));
    expect(groupKeyOf(offer("h", 1, { rooms: [room({ propertyRoomId: "house" })] }))).not.toBe(tabsCopy.houseValue);
    expect(groupKeyOf(offer("e", 1, { rooms: [] }))).not.toBe(tabsCopy.houseValue);
    const named = offer("n", 1, { rooms: [room({ propertyRoomId: null, name: "r:x", beds: [] })] });
    expect(groupKeyOf(named)).not.toBe(groupKeyOf(offer("i", 1, { rooms: [room({ propertyRoomId: "x" })] })));
  });

  it("treats a blank room id as missing", () => {
    const blankA = offer("a", 1, { rooms: [room({ propertyRoomId: " ", name: "Garden Twin" })] });
    const blankB = offer("b", 1, { rooms: [room({ propertyRoomId: "", name: "Attic Single" })] });
    expect(groupKeyOf(blankA)).not.toBe(groupKeyOf(blankB));
    expect(groupKeyOf(blankA)).toBe(groupKeyOf(offer("c", 1, { rooms: [room({ propertyRoomId: null, name: "Garden Twin" })] })));
  });
});

describe("groupOffers occupancy", () => {
  it("leaves the occupancy unknown when a room's count is not a whole number of at least one", () => {
    for (const occupancy of [1.5, 0, -2]) {
      const [g] = groupOffers([view(offer("o", 100, { rooms: [room({ occupancy })] }))]);
      expect(g?.occupancy, String(occupancy)).toBeNull();
    }
  });

  it("names every key of a plate after the plate, keeping its own terms and total", () => {
    const a = view(offer("a", 100, { rooms: [room({ name: "Garden Twin" })] }));
    const b = view(offer("b", 200, { rooms: [room({ name: "Twin Room" })] }));
    const [g] = groupOffers([a, b]);
    expect(g?.name).toBe("Garden Twin");
    const second = g?.offers[1] as OfferView;
    expect(second.groupName).toBe("Garden Twin");
    expect(second.label).toBe(b.label.replace(/^Twin Room, /, "Garden Twin, "));
    expect(g?.offers[0]).toBe(a);
  });

  it("gives an offer id that arrives twice one key, its first arrival", () => {
    const first = view(offer("dup", 100, { rooms: [room({ propertyRoomId: "a" })] }));
    const again = view(offer("dup", 50, { rooms: [room({ propertyRoomId: "b" })] }));
    const groups = groupOffers([first, again]);
    expect(groups.flatMap((g) => g.offers)).toEqual([first]);
  });
});

describe("groupOffers", () => {
  it("groups the fixture's offers by room and orders them by total", () => {
    // fixtures/partner/rooms.refundable.json: nd-offer-1 and nd-offer-3 share nd-room-101; nd-offer-3 is
    // non-refundable and cheaper, and bookable like any other rate.
    const views = [
      view(offer("nd-offer-1", 48600, { rooms: [room({ images: ["https://img.example.test/r/101-lg.jpg"] })] })),
      view(offer("nd-offer-2", 55200, { rooms: [room({ name: "Superior Double Room", propertyRoomId: "nd-room-102" })] })),
      view(offer("nd-offer-3", 42900, { refundable: false })),
    ];
    const groups = groupOffers(views);
    expect(groups.map((g) => g.name)).toEqual(["Standard Double Room", "Superior Double Room"]);
    expect(groups[0]?.offers.map((v) => v.offer.id)).toEqual(["nd-offer-3", "nd-offer-1"]);
    expect(groups[0]?.fromTotal).toEqual(usd(42900));
    expect(groups[0]?.occupancy).toBe(2);
    expect(groups[0]?.images).toEqual(["https://img.example.test/r/101-lg.jpg"]);
  });

  it("sums occupancy only when every room has one, and joins images without duplicates", () => {
    const rooms = [
      room({ idx: 0, propertyRoomId: "a", occupancy: 2, images: ["1", "2"] }),
      room({ idx: 1, propertyRoomId: "b", occupancy: 1, images: ["2", "3"] }),
    ];
    const [g] = groupOffers([view(offer("o", 100, { rooms }))]);
    expect(g?.occupancy).toBe(3);
    expect(g?.images).toEqual(["1", "2", "3"]);
    const [h] = groupOffers([view(offer("p", 100, { rooms: [rooms[0] as OfferRoom, { ...(rooms[1] as OfferRoom), occupancy: null }] }))]);
    expect(h?.occupancy).toBeNull();
  });

  it("puts groups with no Selectable key last, by their lowest total", () => {
    const blocked = (id: string, total: number, roomId: string) =>
      expiredView(offer(id, total, { rooms: [room({ propertyRoomId: roomId })] }));
    const open = (id: string, total: number, roomId: string) => view(offer(id, total, { rooms: [room({ propertyRoomId: roomId })] }));
    const groups = groupOffers([blocked("x", 50, "c"), open("y", 900, "a"), blocked("z", 10, "d"), open("w", 300, "b")]);
    expect(groups.map((g) => g.rooms[0]?.propertyRoomId)).toEqual(["b", "a", "d", "c"]);
  });
});

describe("initialTab and revealBatches", () => {
  it("opens on the first group with a Selectable key, else the house", () => {
    const groups = groupOffers([
      expiredView(offer("a", 100, { rooms: [room({ propertyRoomId: "a" })] })),
      view(offer("b", 200, { rooms: [room({ propertyRoomId: "b" })] })),
    ]);
    expect(initialTab(groups)).toBe(groups[0]?.key);
    expect(groups[0]?.rooms[0]?.propertyRoomId).toBe("b");
    expect(initialTab(groupOffers([expiredView(offer("c", 1))]))).toBe("house");
    expect(initialTab([])).toBe("house");
  });

  it("splits plates into runs of at most 30 drawn keys", () => {
    const many = Array.from({ length: 8 }, (_, g) =>
      Array.from({ length: 6 }, (_, k) => view(offer(`${g}-${k}`, 100 + g, { rooms: [room({ propertyRoomId: `r${g}` })] }))),
    ).flat();
    const batches = revealBatches(groupOffers(many));
    expect(batches.map((b) => b.length)).toEqual([6, 2]);
    expect(revealBatches([])).toEqual([]);
  });
});

describe("plateLabel", () => {
  it("names the room, its occupancy and the lowest bookable total", () => {
    const [g] = groupOffers([view(offer("a", 41237))]);
    expect(plateLabel(g as RoomGroup)).toBe(`Standard Double Room, sleeps 2, from ${formatMoney(usd(41237), WHOLE)}`);
    const [h] = groupOffers([expiredView(offer("b", 100, { rooms: [room({ occupancy: null })] }))]);
    expect(plateLabel(h as RoomGroup)).toBe("Standard Double Room, no bookable rate");
  });
});

describe("properties", () => {
  const arbRoom = (idx: number): fc.Arbitrary<OfferRoom> =>
    fc.record({
      idx: fc.constant(idx),
      name: fc.constantFrom("Garden Twin", "Attic Single", "Tower Suite"),
      boardBasis: fc.constant(null),
      boardCode: fc.constant(null),
      beds: fc.array(fc.constantFrom("Single", "Double"), { maxLength: 2 }),
      occupancy: fc.option(fc.integer({ min: 1, max: 4 }), { nil: null }),
      areaSqm: fc.constant(null),
      amenities: fc.constant([]),
      images: fc.array(fc.constantFrom("i1", "i2", "i3"), { maxLength: 2 }),
      // Shared and null ids, including one with a separator in it.
      propertyRoomId: fc.option(fc.constantFrom("r1", "r2", "r3", "r1+r2"), { nil: null }),
    });
  const arbRooms = fc
    .integer({ min: 1, max: 4 })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => arbRoom(i))))
    // Arrive in any order; idx says the order.
    .chain((rooms) => fc.shuffledSubarray(rooms, { minLength: rooms.length, maxLength: rooms.length }));
  const arbOffers = fc
    .array(
      fc.record({
        total: fc.integer({ min: 0, max: 20 }).map((n) => n * 1000),
        refundable: fc.boolean(),
        deadline: fc.constantFrom(OPEN, "2026-11-01T00:00:00Z", null),
        rooms: arbRooms,
      }),
      { maxLength: 60 },
    )
    .map((list) =>
      list.map((o, i) =>
        offer(`o${i}`, o.total, { refundable: o.refundable, freeCancellationDeadline: o.deadline, rooms: o.rooms }),
      ),
    );

  const tupleOf = (o: Offer) =>
    JSON.stringify([...o.rooms].sort((a, b) => a.idx - b.idx).map((r) => r.propertyRoomId ?? ["n", r.name, r.beds]));

  // Feature: property-and-key-rack, Property 4: Every offer in exactly one group, ascending inside
  it("P05.4: every offer is in exactly one group, and each group is ascending by total, ties in arrival order", () => {
    fc.assert(
      fc.property(arbOffers, (offers) => {
        const groups = groupOffers(offers.map(view));
        const ids = groups.flatMap((g) => g.offers.map((v) => v.offer.id));
        expect([...ids].sort()).toEqual(offers.map((o) => o.id).sort());
        expect(new Set(ids).size).toBe(ids.length);
        for (const g of groups) {
          for (let i = 1; i < g.offers.length; i++) {
            const prev = g.offers[i - 1] as OfferView;
            const cur = g.offers[i] as OfferView;
            expect(cur.offer.total.amount).toBeGreaterThanOrEqual(prev.offer.total.amount);
            if (cur.offer.total.amount === prev.offer.total.amount) {
              expect(Number(cur.offer.id.slice(1))).toBeGreaterThan(Number(prev.offer.id.slice(1)));
            }
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 7: Same rooms in the same order means the same group; groups ordered by fromTotal
  it("P05.7: same rooms in the same order means the same group, and groups are ordered by fromTotal", () => {
    fc.assert(
      fc.property(arbOffers, (offers) => {
        const groups = groupOffers(offers.map(view));
        const groupOf = new Map<string, string>();
        for (const g of groups) for (const v of g.offers) groupOf.set(v.offer.id, g.key);
        for (const a of offers) {
          for (const b of offers) {
            expect(groupOf.get(a.id) === groupOf.get(b.id)).toBe(tupleOf(a) === tupleOf(b));
          }
        }
        const ranks = groups.map((g) => g.fromTotal?.amount ?? Number.POSITIVE_INFINITY);
        for (let i = 1; i < ranks.length; i++) expect(ranks[i]).toBeGreaterThanOrEqual(ranks[i - 1] as number);
        for (const g of groups) {
          const selectable = g.offers.filter((v) => v.selectable).map((v) => v.offer.total.amount);
          expect(g.fromTotal?.amount ?? null).toBe(selectable.length === 0 ? null : Math.min(...selectable));
          expect(g.key).not.toBe(tabsCopy.houseValue);
        }
      }),
      { numRuns: 200 },
    );
  });

  type Press = { kind: "rooms" } | { kind: "rates"; group: number };
  const arbPresses: fc.Arbitrary<Press[]> = fc.array(
    fc.oneof(
      fc.constant<Press>({ kind: "rooms" }),
      fc.integer({ min: 0, max: 59 }).map((group): Press => ({ kind: "rates", group })),
    ),
    { maxLength: 20 },
  );

  // The page's reveal rule over the pure output: the first run of plates, one more per "Show more rooms",
  // the first RAKED_PER_GROUP keys of a plate drawn, its other keys only after "Show more rates".
  function rendered(batches: RoomGroup[][], revealed: number, expanded: ReadonlySet<string>) {
    const visible = batches.slice(0, revealed).flat();
    return visible.map((g) => ({
      group: g,
      keys: (expanded.has(g.key) ? g.offers : g.offers.slice(0, RAKED_PER_GROUP)).map((v) => v.offer.id),
      drawn: g.offers.slice(0, RAKED_PER_GROUP).length,
    }));
  }

  // Feature: property-and-key-rack, Property 9: One key per offer, at most 5 drawn per group, at most 30 before any press, all reachable
  it("P05.9 (model): one key per offer, at most 5 drawn per group, at most 30 drawn at first, all reachable", () => {
    fc.assert(
      fc.property(arbOffers, arbPresses, (offers, presses) => {
        const groups = groupOffers(offers.map(view));
        const batches = revealBatches(groups);
        // The runs are the groups in order, each non-empty.
        expect(batches.flat().map((g) => g.key)).toEqual(groups.map((g) => g.key));
        for (const b of batches) expect(b.length).toBeGreaterThan(0);
        const offerIds = new Set(offers.map((o) => o.id));

        let revealed = Math.min(1, batches.length);
        const expanded = new Set<string>();
        const before = rendered(batches, revealed, expanded);
        const firstDrawn = before.reduce((n, p) => n + p.drawn, 0);
        const firstAlone = Math.min(RAKED_PER_GROUP, groups[0]?.offers.length ?? 0);
        expect(firstDrawn <= KEY_BUDGET || before.length === 1).toBe(true);
        expect(firstDrawn).toBeLessThanOrEqual(Math.max(KEY_BUDGET, firstAlone));

        const check = () => {
          const plates = rendered(batches, revealed, expanded);
          const keys = plates.flatMap((p) => p.keys);
          expect(new Set(keys).size).toBe(keys.length);
          for (const k of keys) expect(offerIds.has(k)).toBe(true);
          for (const p of plates) expect(p.drawn).toBeLessThanOrEqual(RAKED_PER_GROUP);
        };
        check();
        for (const press of presses) {
          if (press.kind === "rooms") revealed = Math.min(revealed + 1, batches.length);
          else {
            const visible = batches.slice(0, revealed).flat();
            const g = visible[press.group % Math.max(1, visible.length)];
            if (g !== undefined) expanded.add(g.key);
          }
          check();
        }
        // Enough presses reach every offer.
        revealed = batches.length;
        for (const g of groups) expanded.add(g.key);
        const all = rendered(batches, revealed, expanded).flatMap((p) => p.keys);
        expect([...all].sort()).toEqual([...offerIds].sort());
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 10: Initial tab and empty initial selection
  it("P05.10: the first tab is the first plate with a Selectable key, else the house, and nothing is selected", () => {
    fc.assert(
      fc.property(arbOffers, (offers) => {
        const views = offers.map(view);
        const groups = groupOffers(views);
        const tab = initialTab(groups);
        const firstBookable = groups.find((g) => g.offers.some((v) => v.selectable));
        expect(tab).toBe(firstBookable?.key ?? tabsCopy.houseValue);
        // The derived keys and plates carry no selection: choosing a key is the guest's alone.
        for (const v of views) expect(Object.keys(v).sort()).toEqual(["blockedReason", "board", "endedDeadline", "groupName", "label", "offer", "selectable", "termsNote"]);
        for (const g of groups) {
          expect(Object.keys(g).sort()).toEqual(["fromTotal", "images", "key", "name", "occupancy", "offers", "rooms"]);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 17: Plate label shows "from" exactly when fromTotal exists
  it('P05.17: the plate label says "from" and the formatted fromTotal exactly when it exists, else "no bookable rate"', () => {
    fc.assert(
      fc.property(arbOffers, (offers) => {
        for (const g of groupOffers(offers.map(view))) {
          const label = plateLabel(g);
          if (g.fromTotal === null) {
            expect(label).toContain("no bookable rate");
            expect(label).not.toMatch(/\bfrom\b/);
          } else {
            expect(label).toContain(`from ${formatMoney(g.fromTotal, WHOLE)}`);
            expect(label).not.toContain("no bookable rate");
          }
          expect(label.startsWith(g.name)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });
});
