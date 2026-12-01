import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { freeWindowEnd, freeWindowStatus } from "../../../shared/cancellation-timeline";
import { formatMoney, WHOLE } from "../../../shared/money";
import { certainlyBefore, formatPartnerTime, partnerInstant, partnerInstantRange, UNZONED_LABEL } from "../../../shared/partner-time";
import type { Offer, OfferRoom } from "../../../shared/schemas/offer";
import { createClock } from "../../../shared/testing/helpers";
import { bedSummary, blockedReasonOf, boardOf, endedDeadlineOf, offerBoard, offerLabel, toOfferView } from "./offer-view";

const usd = (amount: number) => ({ amount, currency: "USD" });

function room(over: Partial<OfferRoom> = {}): OfferRoom {
  return {
    idx: 0,
    name: "Standard Double Room",
    boardBasis: "Room only",
    boardCode: "RO",
    beds: ["Double"],
    occupancy: 2,
    areaSqm: 22,
    amenities: [],
    images: [],
    propertyRoomId: "nd-room-101",
    ...over,
  };
}

function offer(over: Partial<Offer> = {}): Offer {
  return {
    id: "nd-offer-1",
    total: usd(48600),
    tax: usd(5832),
    refundable: true,
    freeCancellation: true,
    freeCancellationDeadline: "2026-12-08T18:00:00Z",
    cancellations: [
      { from: "2026-12-08T18:00:00Z", to: "2026-12-09T18:00:00Z", fee: usd(16200) },
      { from: "2026-11-20T00:00:00Z", to: "2026-12-08T18:00:00Z", fee: usd(0) },
    ],
    valueAdds: [],
    rooms: [room()],
    ...over,
  };
}

const BOARD_LABELS = { RO: "Room only", BB: "Bed and breakfast" };
// The fixture clock: 20 Nov 2026, 00:00 UTC.
const clock = createClock();
const NOW = clock.now();

describe("blockedReasonOf", () => {
  it("lets a refundable offer with an open free window and terms be taken", () => {
    expect(blockedReasonOf(offer(), NOW, false)).toBeNull();
  });

  it("blocks only an expired offer: non-refundable, termless and closed-window rates can be taken (owner, 2026-11-21)", () => {
    const noTerms = offer({ refundable: false, freeCancellationDeadline: null, cancellations: [] });
    expect(blockedReasonOf(noTerms, NOW, true)).toBe("expired");
    expect(blockedReasonOf(noTerms, NOW, false)).toBeNull();
    expect(blockedReasonOf(offer({ refundable: false }), NOW, false)).toBeNull();
    const noWindow = offer({
      freeCancellationDeadline: null,
      cancellations: [{ from: "2026-11-20T00:00:00Z", to: null, fee: usd(100) }],
    });
    expect(blockedReasonOf(noWindow, NOW, false)).toBeNull();
    expect(blockedReasonOf(offer(), Date.UTC(2026, 11, 8, 18), false)).toBeNull();
    expect(blockedReasonOf(offer({ freeCancellationDeadline: "by the end of the week" }), NOW, false)).toBeNull();
  });
  it("labels a deadline with no offset as ended only once every reading of it has passed, as the reason line does", () => {
    const unzoned = offer({ freeCancellationDeadline: "2026-12-08T18:00:00", cancellations: [] });
    expect(offerLabel(unzoned, "Room", Date.UTC(2026, 11, 8, 3), {})).toContain("free cancellation until 8 Dec 2026, 18:00");
    // At the earliest reading the key is already blocked, and neither the label nor the reason says "ended".
    const earliest = Date.UTC(2026, 11, 8, 4);
    expect(offerLabel(unzoned, "Room", earliest, {})).toContain("free cancellation deadline has no time zone, so it may have passed");
    expect(endedDeadlineOf(unzoned, earliest)).toBeNull();
    // From the latest reading on, both say it ended.
    const latest = Date.UTC(2026, 11, 9, 6);
    expect(offerLabel(unzoned, "Room", latest - 1, {})).toContain("free cancellation deadline has no time zone, so it may have passed");
    expect(offerLabel(unzoned, "Room", latest, {})).toContain("free cancellation ended 8 Dec 2026, 18:00");
    expect(endedDeadlineOf(unzoned, latest)).toBe(`8 Dec 2026, 18:00 ${UNZONED_LABEL}`);
  });

  it("does not promise a free window that a paid entry may start inside, though the rate can be taken", () => {
    const contradicted = offer({
      freeCancellationDeadline: "2026-12-10T00:00:00Z",
      cancellations: [{ from: "2026-12-08T00:00:00Z", to: null, fee: usd(100) }],
    });
    expect(blockedReasonOf(contradicted, NOW, false)).toBeNull();
    expect(offerLabel(contradicted, "Room", NOW, {})).toContain("cancellation terms disagree about when free cancellation ends");
  });
});
describe("boardOf, offerBoard and bedSummary", () => {
  it("takes the room's board text, else the label of its code, else nothing", () => {
    expect(boardOf(room(), BOARD_LABELS)).toBe("Room only");
    expect(boardOf(room({ boardBasis: null, boardCode: "BB" }), BOARD_LABELS)).toBe("Bed and breakfast");
    expect(boardOf(room({ boardBasis: " ", boardCode: "XX" }), BOARD_LABELS)).toBeNull();
    expect(boardOf(room({ boardBasis: null, boardCode: "constructor" }), BOARD_LABELS)).toBeNull();
  });

  it("joins distinct boards and every bed in idx order", () => {
    const rooms = [
      room({ idx: 1, name: "Attic Single", beds: ["Single"], boardBasis: "Room only" }),
      room({ idx: 0, name: "Garden Twin", beds: ["Single", "Single"], boardBasis: "Bed and breakfast" }),
    ];
    expect(offerBoard(offer({ rooms }), BOARD_LABELS)).toBe("Bed and breakfast and Room only");
    expect(offerBoard(offer({ rooms: [room(), room({ idx: 1 })] }), BOARD_LABELS)).toBe("Room only");
    expect(bedSummary(rooms)).toBe("Single and Single and Single");
    expect(bedSummary([room({ beds: [] })])).toBeNull();
  });
});

describe("offerLabel and toOfferView", () => {
  it("builds the full label of the fixture's first offer", () => {
    const view = toOfferView(offer(), NOW, false, BOARD_LABELS);
    expect(view.label).toBe(
      `Standard Double Room, Room only, Double, free cancellation until 8 Dec 2026, 18:00 UTC, ${formatMoney(usd(48600))} total`,
    );
    expect(view).toMatchObject({ selectable: true, blockedReason: null, board: "Room only", groupName: "Standard Double Room" });
  });

  it("names every room of a multi-room offer in idx order", () => {
    const rooms = [room({ idx: 1, name: "Attic Single", beds: [] }), room({ idx: 0, name: "Garden Twin", beds: [] })];
    const view = toOfferView(offer({ rooms }), NOW, false, BOARD_LABELS);
    expect(view.groupName).toBe("Garden Twin and Attic Single");
    expect(view.label.startsWith("Garden Twin and Attic Single, Room only, free cancellation until")).toBe(true);
  });

  it("uses the phrase for an ended window, no window, a non-refundable offer and an unreadable deadline", () => {
    const after = Date.UTC(2026, 11, 9);
    expect(offerLabel(offer(), "Room", after, {})).toContain("free cancellation ended 8 Dec 2026, 18:00 UTC");
    expect(offerLabel(offer({ freeCancellationDeadline: null, cancellations: [] }), "Room", NOW, {})).toContain(
      "no free cancellation",
    );
    expect(offerLabel(offer({ refundable: false }), "Room", NOW, {})).toContain("non-refundable");
    const unreadable = offerLabel(offer({ freeCancellationDeadline: "soon" }), "Room", NOW, {});
    expect(unreadable).toContain("free cancellation deadline could not be read");
    expect(unreadable).not.toContain("soon");
  });

  it("leaves out the parts the offer does not have", () => {
    const bare = offer({ rooms: [room({ boardBasis: null, boardCode: null, beds: [] })] });
    expect(offerLabel(bare, "Standard Double Room", NOW, {})).toBe(
      `Standard Double Room, free cancellation until 8 Dec 2026, 18:00 UTC, ${formatMoney(usd(48600))} total`,
    );
  });

  it("makes every key unselectable while the offers are expired", () => {
    expect(toOfferView(offer(), NOW, true, BOARD_LABELS)).toMatchObject({ selectable: false, blockedReason: "expired", endedDeadline: null });
  });

  it("keeps a rate whose free window ended selectable, with the ended window in its label", () => {
    const ended = toOfferView(offer(), Date.UTC(2026, 11, 9), false, BOARD_LABELS);
    expect(ended).toMatchObject({ selectable: true, blockedReason: null, termsNote: "deadline_passed", endedDeadline: "8 Dec 2026, 18:00 UTC" });
    expect(ended.label).toContain("free cancellation ended 8 Dec 2026, 18:00");
  });
});

describe("properties", () => {
  const pad = (n: number) => String(n).padStart(2, "0");
  // Timestamps within a few days of the clock, with and without an offset.
  const timestamp = fc
    .record({
      day: fc.integer({ min: 15, max: 25 }),
      hour: fc.integer({ min: 0, max: 23 }),
      zone: fc.constantFrom("Z", "+01:00", "-05:00", "+14:00", ""),
    })
    .map(({ day, hour, zone }) => `2026-11-${pad(day)}T${pad(hour)}:00:00${zone}`);
  const name = fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim() === s && s !== "");
  const arbRoom: fc.Arbitrary<OfferRoom> = fc.record({
    idx: fc.integer({ min: 0, max: 3 }),
    name,
    boardBasis: fc.option(fc.constantFrom("Room only", "Breakfast included"), { nil: null }),
    boardCode: fc.option(fc.constantFrom("RO", "BB", "HB"), { nil: null }),
    beds: fc.array(fc.constantFrom("Double", "Single", "King"), { maxLength: 2 }),
    occupancy: fc.option(fc.integer({ min: 1, max: 4 }), { nil: null }),
    areaSqm: fc.constant(null),
    amenities: fc.constant([]),
    images: fc.constant([]),
    propertyRoomId: fc.option(fc.constantFrom("r1", "r2"), { nil: null }),
  });
  const arbOffer: fc.Arbitrary<Offer> = fc.record({
    id: fc.uuid(),
    total: fc.integer({ min: 0, max: 10_000_000 }).map(usd),
    tax: fc.constant(null),
    refundable: fc.boolean(),
    freeCancellation: fc.boolean(),
    freeCancellationDeadline: fc.option(timestamp, { nil: null }),
    cancellations: fc.array(
      fc.record({
        from: timestamp,
        to: fc.option(timestamp, { nil: null }),
        fee: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 100_000 })).map(usd),
      }),
      { maxLength: 4 },
    ),
    valueAdds: fc.constant([]),
    rooms: fc.array(arbRoom, { minLength: 1, maxLength: 4 }),
  });
  const now = fc.integer({ min: Date.UTC(2026, 10, 14), max: Date.UTC(2026, 10, 26) });

  // Feature: property-and-key-rack, Property 3: Selectable exactly when not expired (owner, 2026-11-21: any
  // staging rate can be booked, so refundability and the free window no longer gate the key)
  it("P05.3: selectable exactly when not expired, whatever the cancellation terms", () => {
    fc.assert(
      fc.property(arbOffer, now, fc.boolean(), (o, nowMs, expired) => {
        clock.set(nowMs);
        const view = toOfferView(o, clock.now(), expired, BOARD_LABELS);
        expect(view.selectable).toBe(!expired);
        expect(view.blockedReason === null).toBe(view.selectable);
        if (expired) expect(view.blockedReason).toBe("expired");
      }),
      { numRuns: 300 },
    );
  });

  // Feature: property-and-key-rack, Property 6: The label carries the name, the total and the cancellation phrase
  it("P05.6: the label has the group name, the formatted total and a cancellation phrase", () => {
    fc.assert(
      fc.property(arbOffer, now, fc.boolean(), (o, nowMs, expired) => {
        const view = toOfferView(o, nowMs, expired, BOARD_LABELS);
        expect(view.groupName).not.toBe("");
        expect(view.label.startsWith(`${view.groupName}, `)).toBe(true);
        expect(view.label.endsWith(`, ${formatMoney(o.total, WHOLE)} total`)).toBe(true);
        expect(/free cancellation|non-refundable/.test(view.label)).toBe(true);
        expect(view.label.includes("non-refundable")).toBe(!o.refundable);
        // The label promises a free window exactly when a refundable rate's window is certainly open now.
        const end = freeWindowEnd(o);
        const open = o.refundable && freeWindowStatus(o, nowMs).kind === "open";
        if (open && end !== null) expect(view.label).toContain(`free cancellation until ${formatPartnerTime(end)}`);
        // A promised free window is one that is certainly open now: its end is after now at the earliest
        // reading and no paid entry certainly starts before it.
        if (view.label.includes("free cancellation until") && end !== null) {
          const endMs = partnerInstant(end);
          expect(endMs !== null && endMs > nowMs).toBe(true);
          expect(o.cancellations.every((c) => c.fee.amount === 0 || (partnerInstantRange(c.from) !== null && !certainlyBefore(c.from, end)))).toBe(true);
        }
        // The reason line names an ended deadline exactly when the label says the window ended.
        if (view.termsNote !== "deadline_passed") expect(view.endedDeadline).toBeNull();
        else if (view.endedDeadline === null) expect(view.label).not.toContain("free cancellation ended");
        else expect(view.label).toContain(`free cancellation ended ${view.endedDeadline}`);
      }),
      { numRuns: 300 },
    );
  });
});
