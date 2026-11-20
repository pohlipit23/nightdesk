import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import { onDoorOpened } from "../../lib/handoff/door-signal";
import type { DoorOpened } from "../../lib/handoff/door-signal";
import { hotelHref, readHotelNavState, resultsHref } from "../../lib/handoff/hotel-nav-state";
import type { SearchState } from "../../lib/handoff/search-url";
import { initialRun } from "./search-run";
import type { HotelSearch, SearchRun } from "./types";
import { useOpenDoor } from "./use-open-door";
import type { OpenDoor } from "./use-open-door";

const STATE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [] }],
  currency: "EUR",
};

const hotel = (id: string): HotelSummary => ({
  id,
  name: `Hotel ${id}`,
  stars: null,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: null,
  nights: 3,
  total: { amount: 1, currency: "EUR" },
  tax: null,
  freeCancellationDeadline: null,
});
const HOTELS = [hotel("nd-h-1001"), hotel("a/b?c#d")];
const STARTED = Date.UTC(2026, 10, 20, 21);

let unsubscribe: (() => void) | undefined;
afterEach(() => unsubscribe?.());

function setup(run: Partial<SearchRun> = {}, state: SearchState = STATE) {
  const order: string[] = [];
  const search: Pick<HotelSearch, "run" | "hold"> = {
    run: { ...initialRun(), status: "searching", searchId: "nd-search-0003", startedAt: STARTED, hotels: HOTELS, ...run },
    hold: vi.fn(() => {
      order.push("hold");
    }),
  };
  const api: { current?: OpenDoor } = {};
  function Probe() {
    api.current = useOpenDoor({ state, search, hotels: HOTELS });
    return null;
  }
  const router = createMemoryRouter(
    [
      { path: "/results", element: <Probe /> },
      { path: "/hotel/:id", element: <p>hotel</p> },
    ],
    { initialEntries: [resultsHref(state)] },
  );
  render(<RouterProvider router={router} />);
  const signals: DoorOpened[] = [];
  unsubscribe = onDoorOpened((signal) => {
    order.push(`signal at ${router.state.location.pathname}`);
    signals.push(signal);
  });
  const open = (index: number) => {
    let returned: unknown = "not returned";
    act(() => {
      returned = (api.current as OpenDoor).open(index);
    });
    return returned;
  };
  return { router, search, order, signals, open };
}

describe("useOpenDoor", () => {
  it("holds, signals, then navigates to /hotel/:id with the nav state, awaiting nothing", () => {
    const { router, order, signals, open, search } = setup();
    expect(open(0)).toBeUndefined();
    expect(order).toEqual(["hold", "signal at /results"]);
    expect(search.hold).toHaveBeenCalledWith(0);
    expect(signals).toEqual([
      { propertyId: "nd-h-1001", searchId: "nd-search-0003", hotelName: "Hotel nd-h-1001", doorIndex: 0, currency: "EUR" },
    ]);
    const { pathname, search: query, state } = router.state.location;
    expect(`${pathname}${query}`).toBe(hotelHref("nd-h-1001", STATE));
    expect(readHotelNavState(state)).toEqual({
      v: 1,
      searchId: "nd-search-0003",
      searchStartedAt: STARTED,
      hotelName: "Hotel nd-h-1001",
      doorIndex: 0,
    });
  });

  it("ignores a second open", () => {
    const { open, signals, search } = setup();
    open(1);
    open(0);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.doorIndex).toBe(1);
    expect(search.hold).toHaveBeenCalledTimes(1);
  });

  it("encodes a property id so it cannot change the path", () => {
    const { open, router } = setup();
    open(1);
    expect(router.state.location.pathname).toBe("/hotel/a%2Fb%3Fc%23d");
  });

  it("signals the default currency when the search has none", () => {
    const noCurrency: SearchState = { ...STATE };
    delete noCurrency.currency;
    const { open, signals } = setup({}, noCurrency);
    open(0);
    expect(signals[0]?.currency).toBe("USD");
  });

  it("waits for the search id while the stream runs: a press before it opens nothing", () => {
    const { open, signals, router, search } = setup({ searchId: null });
    open(0);
    expect(signals).toHaveLength(0);
    expect(search.hold).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/results");
  });

  it("navigates without a signal or nav state when the search ended with no id", () => {
    const { open, signals, router } = setup({ searchId: null, status: "complete" });
    open(0);
    expect(signals).toHaveLength(0);
    expect(router.state.location.pathname).toBe("/hotel/nd-h-1001");
    expect(readHotelNavState(router.state.location.state)).toBeNull();
  });
});
