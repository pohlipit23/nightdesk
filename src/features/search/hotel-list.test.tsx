import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import { createListboxController } from "../../components/listbox";
import { HotelList, MAX_SKELETONS } from "./hotel-list";
import { optionLabel } from "./hotel-text";
import type { HotelListProps } from "./types";

const NOW = Date.UTC(2026, 10, 20, 21);

const hotel = (id: string, over: Partial<HotelSummary> = {}): HotelSummary => ({
  id,
  name: `Hotel ${id}`,
  stars: 4,
  address: null,
  coordinates: null,
  thumbnail: { sm: `https://img.example.test/${id}-sm.jpg`, md: `https://img.example.test/${id}-md.jpg` },
  guestRating: { overall: 8.6, count: 412 },
  nights: 3,
  total: { amount: 41200, currency: "USD" },
  tax: null,
  freeCancellationDeadline: "2026-12-08T18:00:00Z",
  ...over,
});

const HOTELS = [hotel("a"), hotel("b"), hotel("c", { thumbnail: null, guestRating: null, stars: null })];

function setup(over: Partial<HotelListProps> = {}) {
  const onActivate = vi.fn();
  const onHighlight = vi.fn();
  const props: HotelListProps = {
    hotels: HOTELS,
    presentation: "visible",
    controller: createListboxController(),
    arriving: false,
    canShowMore: false,
    onShowMore: async () => undefined,
    moreError: false,
    onHighlight,
    onActivate,
    ...over,
  };
  const view = render(<HotelList {...props} at={NOW} />);
  return { ...view, onActivate, onHighlight, props };
}

describe("HotelList", () => {
  it("is a listbox named Hotels with one option per hotel, labelled by optionLabel", () => {
    setup();
    const list = screen.getByRole("listbox", { name: "Hotels" });
    expect(list).toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(3);
    HOTELS.forEach((h, i) => expect(options[i]).toHaveAccessibleName(optionLabel(h, NOW)));
  });

  it("moves with the arrow keys without opening, and never wraps", async () => {
    const user = userEvent.setup();
    const { onActivate, onHighlight } = setup();
    await user.tab();
    expect(screen.getAllByRole("option")[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(screen.getAllByRole("option")[2]).toHaveFocus();
    expect(onHighlight).toHaveBeenLastCalledWith(2);
    await user.keyboard("{ArrowUp}");
    expect(onHighlight).toHaveBeenLastCalledWith(1);
    expect(onActivate).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option").some((o) => o.getAttribute("aria-selected") === "true")).toBe(false);
  });

  it("opens with Enter, Space and a press", async () => {
    const user = userEvent.setup();
    const { onActivate } = setup();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onActivate).toHaveBeenLastCalledWith(0);
    await user.keyboard("{ArrowDown}[Space]");
    expect(onActivate).toHaveBeenLastCalledWith(1);
    await user.click(screen.getAllByRole("option")[2] as HTMLElement);
    expect(onActivate).toHaveBeenLastCalledWith(2);
    expect(onActivate).toHaveBeenCalledTimes(3);
  });

  it("shows lazy thumbnails, falls back from md to sm to a placeholder, and the row still opens", async () => {
    const user = userEvent.setup();
    const { onActivate, container } = setup();
    const img = screen.getByAltText("Hotel a") as HTMLImageElement;
    expect(img).toHaveAttribute("loading", "lazy");
    expect(img.src).toContain("a-md.jpg");
    fireEvent.error(img);
    const sm = screen.getByAltText("Hotel a") as HTMLImageElement;
    expect(sm.src).toContain("a-sm.jpg");
    fireEvent.error(sm);
    expect(screen.queryByAltText("Hotel a")).toBeNull();
    const first = screen.getAllByRole("option")[0] as HTMLElement;
    expect(first.querySelector('[data-part="thumb"][data-empty]')).toHaveAttribute("aria-hidden", "true");
    expect(first).toHaveTextContent("Hotel a");
    await user.click(first);
    expect(onActivate).toHaveBeenCalledWith(0);
    // A hotel without a thumbnail shows the placeholder from the start.
    expect(container.querySelectorAll('[data-part="thumb"][data-empty]')).toHaveLength(2);
  });

  it("reaches the placeholder after one failure when md and sm are the same address", () => {
    const same = "https://img.example.test/same.jpg";
    setup({ hotels: [hotel("s", { thumbnail: { md: same, sm: same } })] });
    fireEvent.error(screen.getByAltText("Hotel s"));
    expect(screen.queryByAltText("Hotel s")).toBeNull();
  });

  it("shows only the parts a hotel has", () => {
    setup();
    const third = screen.getAllByRole("option")[2] as HTMLElement;
    expect(third.querySelector('[data-part="stars"]')).toBeNull();
    expect(third.querySelector('[data-part="rating"]')).toBeNull();
    expect(third).toHaveTextContent("USD 412 total for 3 nights");
    expect(third).toHaveTextContent(/Free cancellation until \d{1,2} Dec/);
  });

  it("shows at most four aria-hidden skeletons while arriving, none when complete", () => {
    const { container, rerender, props } = setup({ hotels: [], arriving: true });
    const skeletons = container.querySelector('[data-part="skeletons"]');
    expect(skeletons).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll('[data-part="skeleton"]')).toHaveLength(MAX_SKELETONS);
    rerender(<HotelList {...props} hotels={HOTELS} arriving={false} at={NOW} />);
    expect(container.querySelector('[data-part="skeletons"]')).toBeNull();
  });

  it("offers Show more hotels, returning its Promise, and the failure line keeps it available", async () => {
    const user = userEvent.setup();
    const onShowMore = vi.fn(async () => undefined);
    setup({ canShowMore: true, moreError: true, onShowMore });
    await user.click(screen.getByRole("button", { name: "Show more hotels" }));
    expect(onShowMore).toHaveBeenCalledTimes(1);
    expect(screen.getByText("More hotels could not be loaded.")).toBeInTheDocument();
  });

  it("assistive: visually hidden, text only (no image request), no skeletons, still operable", async () => {
    const user = userEvent.setup();
    const { container, onActivate } = setup({ presentation: "assistive", arriving: true, canShowMore: true });
    expect(container.querySelector('[data-slot="hotel-list"]')).toHaveClass("sr-only");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector('[data-part="skeletons"]')).toBeNull();
    expect(screen.getByRole("listbox", { name: "Hotels" })).toBeInTheDocument();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onActivate).toHaveBeenCalledWith(0);
  });
});
