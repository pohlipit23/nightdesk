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

  it("shows the total in whole units, rounded from the exact total (amended 2026-11-22, whole-number prices)", () => {
    const { rerender } = render(<StaySummary view={sampleStayView({ total: { amount: 48649, currency: "USD" } })} now={() => SAMPLE_NOW} />);
    const amounts = () => [...document.querySelectorAll('[data-part="amount"]')].map((n) => n.textContent);
    expect(amounts()).toEqual(["USD\u00a0486", "USD\u00a0486"]);
    rerender(<StaySummary view={sampleStayView({ total: { amount: 48650, currency: "USD" } })} now={() => SAMPLE_NOW} />);
    expect(amounts()).toEqual(["USD\u00a0487", "USD\u00a0487"]);
    expect(document.body.textContent).not.toMatch(/USD.\d+\.\d/);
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

describe("differenceText whole (amended 2026-11-22, whole-number prices)", () => {
  const usd = (amount: number) => ({ amount, currency: "USD" });

  it("is the shown new total minus the shown old total, so the three figures agree", () => {
    // 412.40 -> 412 and 436.60 -> 437: the exact difference 24.20 would say 24, the shown figures say 25.
    expect(differenceText(usd(43660), usd(41240), true)).toBe("Up USD\u00a025");
    expect(differenceText(usd(41240), usd(43660), true)).toBe("Down USD\u00a025, a saving");
    expect(differenceText(usd(43660), usd(41240))).toBe("Up USD\u00a024.20");
  });

  it("says less than one unit when the totals round to the same figure", () => {
    expect(differenceText(usd(41260), usd(41240), true)).toBe("Up USD\u00a01");
    expect(differenceText(usd(41220), usd(41240), true)).toBe("Down less than USD\u00a01, a saving");
    expect(differenceText(usd(41230), usd(41210), true)).toBe("Up less than USD\u00a01");
    expect(differenceText(usd(41230), usd(41230), true)).toBe("No change");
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
