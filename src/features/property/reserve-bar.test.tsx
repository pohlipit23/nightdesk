import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PriceBreakdown } from "../../../shared/offer-terms";
import type { Offer } from "../../../shared/schemas/offer";
import ReserveBar, { takeKeyName } from "./reserve-bar";
import type { OfferView, ReserveBarProps } from "./types";

const usd = (amount: number) => ({ amount, currency: "USD" });

// Views are built by hand from the lane 0 types (tasks.md: lane B never builds them with lane A code).
const offer: Offer = {
  id: "offer-1",
  total: usd(41237),
  tax: usd(5237),
  refundable: true,
  freeCancellation: true,
  freeCancellationDeadline: "2026-12-08T18:00:00Z",
  cancellations: [],
  valueAdds: [],
  rooms: [],
};
const view: OfferView = {
  offer,
  selectable: true,
  blockedReason: null,
  termsNote: null,
  label: "Garden Twin, breakfast included, free cancellation until 8 Dec 2026, 18:00 UTC, USD\u00a0412.37 total",
  board: "Breakfast included",
  groupName: "Garden Twin",
  endedDeadline: null,
};
const breakdown: PriceBreakdown = {
  beforeTax: usd(36000),
  tax: usd(5237),
  total: usd(41237),
  perNightAverage: usd(13746),
  nights: 3,
  dueAtHotel: [],
  dueAtHotelEmpty: true,
  dueAtHotelUnavailable: false,
};

function bar(props: Partial<ReserveBarProps> = {}) {
  return render(
    <ReserveBar
      selected={null}
      breakdown={null}
      fromTotal={usd(21600)}
      groupName={null}
      nights={3}
      guests={2}
      disabled={false}
      onReserve={() => Promise.resolve()}
      {...props}
    />,
  );
}

const button = () => screen.getByRole("button", { name: takeKeyName });

describe("ReserveBar", () => {
  it("names the button with its visible words first, then the plain meaning", () => {
    expect(takeKeyName).toBe("Take this key, reserve this room");
    bar();
    expect(button()).toHaveTextContent(/^Take this key$/);
  });

  it("waits, focusable, until a key is chosen, saying why, and shows the lowest total", async () => {
    const onReserve = vi.fn(() => Promise.resolve());
    bar({ onReserve });
    expect(button()).toHaveAttribute("aria-disabled", "true");
    expect(button()).not.toHaveAttribute("disabled");
    expect(button()).toHaveAccessibleDescription("Choose a key first");
    expect(screen.getByText("Rooms from")).toBeInTheDocument();
    expect(document.querySelector('[data-part="total"]')?.textContent).toBe("USD\u00a0216");
    expect(screen.getByText("Choose a key to see its total")).toBeInTheDocument();
    button().focus();
    expect(document.activeElement).toBe(button());
    await userEvent.click(button());
    expect(onReserve).not.toHaveBeenCalled();
  });

  it("asks for no key when there is no bookable total, leaving the reason to the page", () => {
    bar({ fromTotal: null });
    expect(screen.queryByText("Rooms from")).not.toBeInTheDocument();
    expect(screen.queryByText("Choose a key first")).not.toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
  });

  it("with a key chosen shows its total typeset, the plain line and the average per night", () => {
    const { container } = bar({ selected: view, breakdown, groupName: "Garden Twin" });
    expect(container.querySelector('[data-part="total"]')?.textContent).toBe("USD\u00a0412.37");
    expect(container.querySelector('[data-part="plain"]')?.textContent).toBe(
      "Garden Twin, Breakfast included. Charged now for 3 nights, 2 guests. An average of USD\u00a0137.46 per night.",
    );
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByText("Choose a key first")).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="raked"]')).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("stays disabled while the page says so, even with a key", () => {
    bar({ selected: view, breakdown, disabled: true });
    expect(button()).toHaveAttribute("aria-disabled", "true");
    // Choosing another key would not help, so the button does not ask for one.
    expect(screen.queryByText("Choose a key first")).not.toBeInTheDocument();
  });

  it("treats a key that can no longer be taken as no key", () => {
    const { container } = bar({ selected: { ...view, selectable: false, blockedReason: "expired" }, breakdown });
    expect(container.querySelector('[data-part="total"]')?.textContent).toBe("USD\u00a0216");
    expect(screen.getByText("Choose a key to see its total")).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
  });

  it("works out the average per night itself when no breakdown is given", () => {
    const { container } = bar({ selected: view, breakdown: null });
    expect(container.querySelector('[data-part="plain"]')?.textContent).toContain("An average of USD\u00a0137.46 per night.");
  });

  it("returns the reserve Promise from the press, so the button is pending until it settles", async () => {
    let settle: () => void = () => {};
    const onReserve = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    bar({ selected: view, breakdown, onReserve });
    await userEvent.click(button());
    expect(onReserve).toHaveBeenCalledTimes(1);
    expect(button()).toHaveAttribute("data-pending");
    expect(button()).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button());
    expect(onReserve).toHaveBeenCalledTimes(1);
    await act(async () => settle());
    expect(button()).not.toHaveAttribute("data-pending");
  });
});
