import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { formatMoney } from "../../../shared/money";
import { sampleStayView } from "../../../shared/testing/stay-view";
import { HOLD_TICK_MS, HoldBadge } from "./hold-badge";
import { differenceText, partyText, stayDates } from "./stay-copy";
import { StaySummary } from "./stay-summary";
import { SAMPLE_NOW, seriousViolations } from "./stay-test-utils";

describe("StaySummary", () => {
  it("is a landmark named 'Your stay' with the hotel, dates, room, guests, total and hold", async () => {
    render(<StaySummary view={sampleStayView()} now={() => SAMPLE_NOW} />);
    const aside = screen.getByRole("complementary", { name: "Your stay" });
    const details = within(aside).getByRole("region", { name: "Your stay Hotel, dates and total" });
    const rows = [...details.querySelectorAll("dl > div")].map((d) => d.textContent);
    expect(rows).toEqual(["HotelThe Lantern Rooms", "Dates10 Dec to 12 Dec, 2 nights", "RoomGarden Twin", "Guests2 adults, 1 room"]);
    expect(within(details).getByText(formatMoney({ amount: 48600, currency: "USD" }).replace(/\s/g, " "))).toBeInTheDocument();
    expect(within(details).getByText(/^Held until \d\d:\d\d$/)).toBeInTheDocument();
    expect(await seriousViolations()).toEqual([]);
  });

  it("never invents a hotel name the stay does not have", () => {
    render(<StaySummary view={sampleStayView({ hotel: { id: "nd-h-1", name: null } })} now={() => SAMPLE_NOW} />);
    expect(screen.getAllByText(/Name not available/).length).toBeGreaterThan(0);
  });

  it("opens the details from the narrow bar's disclosure", async () => {
    render(<StaySummary view={sampleStayView()} now={() => SAMPLE_NOW} />);
    const toggle = screen.getByRole("button", { name: "Stay details" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("complementary")).toHaveAttribute("data-open");
  });
});

describe("HoldBadge", () => {
  it("adds the minutes left under five minutes, and keeps up with the clock", () => {
    vi.useFakeTimers();
    try {
      let clock = Date.parse("2026-11-20T12:20:00.000Z");
      render(<HoldBadge expiresAt="2026-11-20T12:30:00.000Z" now={() => clock} />);
      expect(screen.getByText(/^Held until \d\d:\d\d$/)).toBeInTheDocument();
      clock = Date.parse("2026-11-20T12:26:30.000Z");
      act(() => vi.advanceTimersByTime(HOLD_TICK_MS));
      expect(screen.getByText(/^Held until \d\d:\d\d, 4 minutes left$/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("copy", () => {
  it("states dates and the party plainly", () => {
    expect(stayDates({ checkIn: "2026-12-12", checkOut: "2026-12-14", nights: 2 })).toBe("12 Dec to 14 Dec, 2 nights");
    expect(partyText([{ adults: 2, children: [7] }, { adults: 1, children: [] }])).toBe("3 adults, 1 child, 2 rooms");
  });
});

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 18: Price difference has the right direction and amount
  it("P06.18: the difference line says 'a saving' exactly when the new total is lower, with the absolute amount", () => {
    fc.assert(
      fc.property(fc.nat(10_000_000), fc.nat(10_000_000), fc.constantFrom("USD", "EUR", "JPY", "GBP"), (prev, next, currency) => {
        const text = differenceText({ amount: next, currency }, { amount: prev, currency });
        expect(text.endsWith(", a saving")).toBe(next < prev);
        if (next === prev) expect(text).toBe("No change");
        else expect(text).toContain(formatMoney({ amount: Math.abs(next - prev), currency }));
        expect(text.startsWith(next > prev ? "Up " : next < prev ? "Down " : "No")).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
