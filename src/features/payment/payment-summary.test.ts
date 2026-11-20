import { describe, expect, it } from "vitest";
import { sampleOffer, sampleStayView } from "../../../shared/testing/stay-view";
import { contactEmail, leadGuestName, longDate, stayBreakdown, stayLines } from "./payment-summary";

const usd = (amount: number) => ({ amount, currency: "USD" });

describe("longDate", () => {
  it("writes a calendar date in full, read in UTC", () => {
    expect(longDate("2026-12-10")).toBe("10 Dec 2026");
    expect(longDate("2027-01-01")).toBe("1 Jan 2027");
  });

  it("gives back what it cannot read", () => {
    expect(longDate("not-a-date")).toBe("not-a-date");
  });
});

describe("stayLines", () => {
  it("gives the hotel, dates with the night count, the party and each room with its board (R06.8.1)", () => {
    expect(stayLines(sampleStayView())).toEqual({
      hotel: "The Lantern Rooms",
      dates: "10 Dec 2026 to 12 Dec 2026, 2 nights",
      party: "1 room, 2 adults",
      rooms: [{ label: "Room 1", value: "Garden Twin, Room only" }],
    });
  });

  it("counts every room and child, and numbers rooms in offer order as the ledger does, whatever their idx", () => {
    const room = sampleOffer().rooms[0]!;
    const view = sampleStayView({
      search: { ...sampleStayView().search, rooms: [{ adults: 2, children: [7] }, { adults: 1, children: [] }] },
      offer: sampleOffer({
        rooms: [
          { ...room, idx: 1, name: "Attic Single", boardBasis: null },
          { ...room, idx: 0, name: "Garden Twin", boardBasis: "Breakfast included" },
        ],
      }),
    });
    const lines = stayLines(view);
    expect(lines.party).toBe("2 rooms, 3 adults, 1 child");
    expect(lines.rooms).toEqual([
      { label: "Room 1", value: "Attic Single" },
      { label: "Room 2", value: "Garden Twin, Breakfast included" },
    ]);
  });

  it("says one night in the singular and names an unnamed room plainly", () => {
    const room = sampleOffer().rooms[0]!;
    const view = sampleStayView({
      search: { ...sampleStayView().search, checkOut: "2026-12-11", nights: 1 },
      offer: sampleOffer({ rooms: [{ ...room, name: "  ", boardBasis: " " }] }),
    });
    expect(stayLines(view).dates).toBe("10 Dec 2026 to 11 Dec 2026, 1 night");
    expect(stayLines(view).rooms).toEqual([{ label: "Room 1", value: "Room" }]);
  });

  it("has no hotel name when the content could not be read (R06.10.6)", () => {
    expect(stayLines(sampleStayView({ hotel: { id: "nd-h-1001", name: null } })).hotel).toBeNull();
  });
});

describe("stayBreakdown", () => {
  it("splits the stay total with the offer's tax and lists what is due at the hotel", () => {
    const b = stayBreakdown(sampleStayView({ dueAtHotel: ["City tax, USD 4 per guest per night"] }));
    expect(b.total).toEqual(usd(48600));
    expect(b.tax).toEqual(usd(5832));
    expect(b.beforeTax).toEqual(usd(42768));
    expect(b.perNightAverage).toEqual(usd(24300));
    expect(b.dueAtHotel).toEqual(["City tax, USD 4 per guest per night"]);
    expect(b.dueAtHotelEmpty).toBe(false);
    expect(b.dueAtHotelUnavailable).toBe(false);
  });

  it("says none reported only when the lines were read and are empty", () => {
    const b = stayBreakdown(sampleStayView({ dueAtHotel: [] }));
    expect(b.dueAtHotelEmpty).toBe(true);
    expect(b.dueAtHotelUnavailable).toBe(false);
  });

  it("marks the lines unavailable, never empty, when they could not be loaded", () => {
    const b = stayBreakdown(sampleStayView({ dueAtHotel: null }));
    expect(b.dueAtHotel).toEqual([]);
    expect(b.dueAtHotelUnavailable).toBe(true);
    expect(b.dueAtHotelEmpty).toBe(false);
  });

  it("charges the accepted total after a price change and invents no tax line for it", () => {
    const b = stayBreakdown(sampleStayView({ total: usd(51000), acknowledgedTotal: usd(51000) }));
    expect(b.total).toEqual(usd(51000));
    expect(b.tax).toBeNull();
    expect(b.beforeTax).toBeNull();
    expect(b.perNightAverage).toEqual(usd(25500));
  });
});

describe("guests", () => {
  const travelers = [
    { room: 0, type: "adult" as const, values: { first_name: " Ada ", last_name: "Thornfield" } },
    { room: 0, type: "adult" as const, values: { first_name: "Edmund", last_name: "Thornfield" } },
  ];

  it("names the first adult as the lead guest", () => {
    expect(leadGuestName(sampleStayView({ travelers }))).toBe("Ada Thornfield");
  });

  it("reads the given and family name keys too, and skips a child listed first", () => {
    const view = sampleStayView({
      travelers: [
        { room: 0, type: "child", age: 7, values: { given_name: "Pip" } },
        { room: 0, type: "adult", values: { given_name: "Ada", family_name: "Thornfield" } },
      ],
    });
    expect(leadGuestName(view)).toBe("Ada Thornfield");
  });

  it("takes the lead guest from Room 1 even when Room 2 was saved first", () => {
    const room = sampleOffer().rooms[0]!;
    const view = sampleStayView({
      offer: sampleOffer({ rooms: [{ ...room, idx: 5 }, { ...room, idx: 2 }] }),
      travelers: [
        { room: 2, type: "adult", values: { first_name: "Bram", last_name: "Quill" } },
        { room: 5, type: "adult", values: { first_name: "Ada", last_name: "Thornfield" } },
      ],
    });
    expect(leadGuestName(view)).toBe("Ada Thornfield");
  });

  it("has no lead guest without travelers or names", () => {
    expect(leadGuestName(sampleStayView({ travelers: null }))).toBeNull();
    expect(leadGuestName(sampleStayView({ travelers: [{ room: 0, type: "adult", values: { title: "dr" } }] }))).toBeNull();
  });

  it("reads the contact email, under any key that says email", () => {
    expect(contactEmail(sampleStayView({ contact: { values: { email: "ada@example.com" } } }))).toBe("ada@example.com");
    expect(contactEmail(sampleStayView({ contact: { values: { phone: "+44 20 7946 0000", email_address: "ada@example.com" } } }))).toBe(
      "ada@example.com",
    );
    expect(contactEmail(sampleStayView({ contact: null }))).toBeNull();
    expect(contactEmail(sampleStayView({ contact: { values: { phone: "+44 20 7946 0000" } } }))).toBeNull();
    expect(contactEmail(sampleStayView({ contact: { values: { email_opt_in: "yes", booking_email: "ada@example.com" } } }))).toBe("ada@example.com");
  });
});
