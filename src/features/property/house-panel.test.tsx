import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PropertyContent } from "../../../shared/schemas/property";
import { actionsCopy, houseCopy, notices } from "./copy";
import { HousePanel } from "./house-panel";

const content: PropertyContent = {
  id: "nd-h-1",
  name: "Alder Quay Hotel",
  stars: 4,
  type: "hotel",
  address: "12 Quay Lane",
  coordinates: null,
  checkIn: "15:00",
  checkOut: "11:00",
  descriptions: { rooms: "Quiet rooms.", overview: "A quiet hotel." },
  amenities: ["Free Wi-Fi", " ", "Lift"],
  fees: { mandatory: ["Cleaning fee 12.00 per stay"], optional: ["Parking 15.00 per night"] },
  onsitePayments: { currency: "USD", types: ["Credit card", "Cash"] },
  policies: ["Photo ID is required at check-in."],
  guestRating: null,
};

describe("HousePanel", () => {
  it("shows the descriptions, then amenities, policies and what is due at the hotel", () => {
    render(<HousePanel content={content} failed={false} onRetry={async () => undefined} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Overview",
      "Rooms",
      houseCopy.amenities,
      houseCopy.policies,
      houseCopy.dueAtHotel,
    ]);
    const lists = screen.getAllByRole("list");
    expect(within(lists[0]!).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Free Wi-Fi", "Lift"]);
    expect(within(lists[2]!).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Cleaning fee 12.00 per stay",
      "Optional: Parking 15.00 per night",
      "Payable at the hotel in USD by: Credit card, Cash",
    ]);
    expect(screen.queryByText(notices.contentFailed.plain)).toBeNull();
  });

  it("leaves out a list the content does not have", () => {
    render(
      <HousePanel
        content={{ ...content, amenities: [], policies: [], fees: { mandatory: [], optional: [] }, onsitePayments: { currency: null, types: [] } }}
        failed={false}
        onRetry={async () => undefined}
      />,
    );
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("heading", { name: houseCopy.dueAtHotel })).toBeNull();
  });

  it("says the details are unavailable and Try again repeats only the content request", async () => {
    vi.useRealTimers();
    const onRetry = vi.fn(async () => undefined);
    const { rerender } = render(<HousePanel content={null} failed={false} onRetry={onRetry} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    rerender(<HousePanel content={null} failed onRetry={onRetry} />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent(notices.contentFailed.plain);
    const button = screen.getByRole("button", { name: actionsCopy.tryAgain });
    expect(status.contains(button)).toBe(false);
    await userEvent.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("keeps Try again in place while the retry runs", async () => {
    vi.useRealTimers();
    let settle = () => {};
    const onRetry = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)));
    const { rerender } = render(<HousePanel content={null} failed onRetry={onRetry} />);
    const button = screen.getByRole("button", { name: actionsCopy.tryAgain });
    await userEvent.click(button);
    // The page reports the content as loading again: failed is false, content still null.
    rerender(<HousePanel content={null} failed={false} onRetry={onRetry} />);
    expect(screen.getByRole("button", { name: actionsCopy.tryAgain })).toBe(button);
    // The status clears while the retry runs, so a second failure is announced again.
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await act(async () => settle());
    expect(screen.queryByRole("button", { name: actionsCopy.tryAgain })).toBeNull();
  });

  it("renders amenity and policy text with markup as text", () => {
    render(<HousePanel content={{ ...content, amenities: ["<script>x</script>"], policies: ["<b>Quiet</b>"] }} failed={false} onRetry={async () => undefined} />);
    expect(screen.getByText("<script>x</script>")).toBeInTheDocument();
    expect(screen.getByText("<b>Quiet</b>")).toBeInTheDocument();
    expect(document.querySelector("[data-slot='house-panel'] b, [data-slot='house-panel'] script")).toBeNull();
  });
});
