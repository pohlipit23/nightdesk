// Integration (task 5.1): the results page drives the real hall (lane C) through HallProps.
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { HotelSummary, SearchRequest, StreamFrame } from "../../../shared/schemas/search";
import { createClock, createFakeTimers } from "../../../shared/testing/helpers";
import type { StreamCallbacks, StreamEnd } from "../../lib/api/search";
import { resultsHref } from "../../lib/handoff/hotel-nav-state";
import type { SearchState } from "../../lib/handoff/search-url";
import type { FrightView } from "../../theme/fright";
import { createHeldStore } from "./held-run";
import ResultsPage from "./results-page";

const sound = vi.hoisted(() => ({ play: () => undefined, setAmbient: () => undefined }));
vi.mock("../../sound/use-sound", () => ({ useSound: () => sound }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../theme/fright")>();
  const witching: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
  return { ...real, useFrightView: () => witching };
});

const iso = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const STATE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: iso(20),
  checkOut: iso(23),
  rooms: [{ adults: 2, children: [] }],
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
  total: { amount: 30000, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});

describe("ResultsPage with the hall", () => {
  it("walks on and opens the current door through the hall bar, in step with the list", async () => {
    const user = userEvent.setup();
    const clock = createClock(Date.now());
    const timers = createFakeTimers(clock);
    const calls: StreamCallbacks[] = [];
    const streamSearch = vi.fn((_req: SearchRequest, cb: StreamCallbacks) => {
      calls.push(cb);
      return new Promise<StreamEnd>(() => undefined);
    });
    const router = createMemoryRouter(
      [
        {
          path: "/results",
          element: (
            <ResultsPage
              deps={{ now: clock.now, setTimer: timers.set, clearTimer: timers.clear, streamSearch, fetchSearchPage: vi.fn(), held: createHeldStore() }}
            />
          ),
        },
        { path: "/hotel/:id", element: <h1>Hotel</h1> },
      ],
      { initialEntries: [resultsHref(STATE)] },
    );
    render(<RouterProvider router={router} />);
    const emit = (frame: StreamFrame) => act(() => calls.at(-1)?.onFrame(frame));
    emit({ type: "meta", searchId: "s-1" });
    emit({ type: "results", hotels: [hotel("h1"), hotel("h2"), hotel("h3")] });
    emit({ type: "done", totalCount: 3 });

    expect(document.querySelector('[data-slot="hall"]')).not.toBeNull();
    await user.click(screen.getByRole("button", { name: /next hotel/i }));
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(/Door 2 of 3/);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("tabindex", "0");
    await user.click(screen.getByRole("button", { name: /view this hotel/i }));
    expect(router.state.location.pathname).toBe("/hotel/h2");
    expect(router.state.location.state).toMatchObject({ v: 1, searchId: "s-1", doorIndex: 1 });
  });

  // (amended 2026-12-01, R04.11.4) No dead controls while the hotels answer, and no "No doors yet." after.
  function mount(state: SearchState) {
    const clock = createClock(Date.now());
    const timers = createFakeTimers(clock);
    const calls: StreamCallbacks[] = [];
    const streamSearch = vi.fn((_req: SearchRequest, cb: StreamCallbacks) => {
      calls.push(cb);
      return new Promise<StreamEnd>(() => undefined);
    });
    const router = createMemoryRouter(
      [
        {
          path: "/results",
          element: (
            <ResultsPage
              deps={{ now: clock.now, setTimer: timers.set, clearTimer: timers.clear, streamSearch, fetchSearchPage: vi.fn(), held: createHeldStore() }}
            />
          ),
        },
      ],
      { initialEntries: [resultsHref(state)] },
    );
    render(<RouterProvider router={router} />);
    return (frame: StreamFrame) => act(() => calls.at(-1)?.onFrame(frame));
  }
  const bar = () => ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"].map((name) => screen.getByRole("button", { name }));

  it("keeps the bar's Buttons in place while the hotels answer, says why, and enables them when the first door lands", () => {
    const emit = mount(STATE);
    emit({ type: "meta", searchId: "s-2" });
    const waiting = bar();
    for (const button of waiting) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAccessibleDescription("The hotels are still answering.");
    }
    // The reason is a description, never live text: the polite region keeps to R04.5.6.
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Searching for hotels");
    expect(screen.getByRole("status", { name: "" })).not.toHaveTextContent(/still answering/);
    emit({ type: "results", hotels: [hotel("h1"), hotel("h2")] });
    expect(bar()).toEqual(waiting);
    expect(waiting[1]).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText("The hotels are still answering.")).toBeNull();
    expect(screen.getByRole("status", { name: "" })).not.toHaveTextContent(/still answering/);
  });

  it("gives a finished search with no hotels the no-results line, with the filters when there were some", () => {
    const emit = mount({ ...STATE, filter: { stars: [5] } });
    emit({ type: "meta", searchId: "s-3" });
    emit({ type: "done", totalCount: 0 });
    expect(screen.getByRole("button", { name: "Open the door, view this hotel" })).toHaveAccessibleDescription("No hotels match these dates and filters.");
    expect(screen.queryByText("No doors yet.")).toBeNull();
    expect(screen.queryByText("The hotels are still answering.")).toBeNull();
  });
});
