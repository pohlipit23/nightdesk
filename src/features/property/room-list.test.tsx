import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Offer } from "../../../shared/schemas/offer";
import { toOfferView } from "./offer-view";
import { groupOffers } from "./room-groups";
import { RATES_ON_OVERVIEW, RoomList } from "./room-list";

const NOW = Date.UTC(2026, 10, 1);

function offer(id: string, amount: number, room = { id: "r1", name: "Garden Twin" }, patch: Partial<Offer> = {}): Offer {
  return {
    id,
    total: { amount, currency: "USD" },
    tax: { amount: 0, currency: "USD" },
    refundable: true,
    freeCancellation: true,
    freeCancellationDeadline: "2026-12-08T18:00:00Z",
    cancellations: [],
    valueAdds: [],
    rooms: [{ idx: 0, name: room.name, boardBasis: "Room only", boardCode: null, beds: [], occupancy: 2, areaSqm: null, amenities: [], images: [], propertyRoomId: room.id }],
    ...patch,
  };
}

function groups(offers: Offer[], expired = false) {
  return groupOffers(offers.map((o) => toOfferView(o, NOW, expired, {})));
}

const ATTIC = { id: "r2", name: "Attic Single" };

function list(gs = groups([offer("a", 41237), offer("b", 45000), offer("c", 52000, ATTIC)]), handlers = { onOpenRoom: vi.fn(), onTakeRate: vi.fn() }) {
  render(<RoomList groups={gs} lowest={gs[0]?.fromTotal ?? null} {...handlers} />);
  return handlers;
}

describe("RoomList", () => {
  it("is a named region with the costume heading, its plain meaning and the lowest total in whole units", () => {
    list();
    const region = screen.getByRole("region", { name: "Rooms and rates" });
    expect(within(region).getByRole("heading", { level: 2, name: /Behind this door/ })).toBeInTheDocument();
    expect(within(region).getByText("Rooms from USD 412")).toBeInTheDocument();
  });

  it("lists every room with its occupancy, how many rates it holds and its lowest total", () => {
    list();
    const rooms = screen.getAllByRole("listitem").filter((li) => li.getAttribute("data-part") === "room");
    expect(rooms.map((r) => within(r).getByRole("heading", { level: 3 }).textContent)).toEqual(["Garden Twin", "Attic Single"]);
    expect(within(rooms[0]!).getByText("sleeps 2")).toBeInTheDocument();
    expect(within(rooms[0]!).getByText("2 rates")).toBeInTheDocument();
    expect(within(rooms[0]!).getByText("from USD 412")).toBeInTheDocument();
    expect(within(rooms[1]!).getByText("1 rate")).toBeInTheDocument();
  });

  it(`lists at most ${RATES_ON_OVERVIEW} rates of a room, cheapest first, and says how many more its plate holds`, () => {
    const many = Array.from({ length: RATES_ON_OVERVIEW + 2 }, (_, i) => offer(`o${i}`, 50000 - i * 1000));
    list(groups(many));
    const buttons = screen.getAllByRole("button", { name: /total/ });
    expect(buttons).toHaveLength(RATES_ON_OVERVIEW);
    expect(buttons[0]).toHaveTextContent(/^USD\s460\stotal/);
    expect(screen.getByText("and 2 more rates in the room")).toBeInTheDocument();
  });

  it("opens a room's plate, or takes one of its rates, by the guest's press only", async () => {
    const user = userEvent.setup();
    const handlers = list();
    expect(handlers.onOpenRoom).not.toHaveBeenCalled();
    expect(handlers.onTakeRate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open this room, Attic Single" }));
    expect(handlers.onOpenRoom).toHaveBeenCalledWith(groups([offer("c", 52000, ATTIC)])[0]!.key);
    await user.click(screen.getByRole("button", { name: /^USD\s450\stotal/ }));
    expect(handlers.onTakeRate).toHaveBeenCalledWith(expect.any(String), "b");
  });

  it("strikes a rate that cannot be taken, with its reason, and offers no button for it", () => {
    list(groups([offer("x", 30000)], true));
    expect(screen.queryByRole("button", { name: /total/ })).toBeNull();
    const struck = document.querySelector('[data-part="rate"][data-struck="true"]');
    expect(struck).not.toBeNull();
    expect(struck).toHaveTextContent("USD 300");
    expect(screen.getByText("no bookable rate")).toBeInTheDocument();
  });

  it("keeps the visible words at the start of the room button's name (WCAG 2.5.3)", () => {
    list();
    for (const button of screen.getAllByRole("button", { name: /^Open this room/ })) {
      expect(button.getAttribute("aria-label")?.startsWith(button.textContent ?? "")).toBe(true);
    }
  });

  it("says a rate is non-refundable even when it came with no cancellation terms", () => {
    list(groups([offer("n", 30000, undefined, { refundable: false, freeCancellation: false, freeCancellationDeadline: null, cancellations: [] })]));
    const rate = screen.getByRole("button", { name: /^USD\s300\stotal/ });
    expect(rate).toHaveAccessibleName(/No cancellation terms were provided/);
    expect(rate).toHaveAccessibleName(/Non-refundable/);
  });

  it("names a non-refundable rate once when that is its fob", () => {
    list(groups([offer("n", 30000, undefined, { refundable: false, cancellations: [{ from: "2026-11-20T00:00:00Z", to: null, fee: { amount: 30000, currency: "USD" } }] })]));
    const rate = screen.getByRole("button", { name: /^USD\s300\stotal/ });
    expect(rate.textContent?.match(/Non-refundable/g)).toHaveLength(1);
  });

  it("keeps list semantics on the rooms and the rates, which are styled without markers (WebKit)", () => {
    list();
    const lists = document.querySelectorAll('[data-slot="room-list"] :is(ol, ul)');
    expect(lists.length).toBeGreaterThan(0);
    for (const l of lists) expect(l).toHaveAttribute("role", "list");
  });

  it("draws the rates' tally only for a count it can draw, out of the accessibility tree", () => {
    list();
    const tallies = document.querySelectorAll('[data-part="tally"]');
    expect(tallies).toHaveLength(2);
    for (const tally of tallies) expect(tally).toHaveAttribute("aria-hidden", "true");
  });
});
