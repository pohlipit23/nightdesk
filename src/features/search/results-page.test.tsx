import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary, SearchRequest, StreamFrame } from "../../../shared/schemas/search";
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import { createClock, createFakeTimers, flushMicrotasks } from "../../../shared/testing/helpers";
import { ApiClientError } from "../../lib/api/client";
import type { StreamCallbacks, StreamEnd } from "../../lib/api/search";
import { resultsHref } from "../../lib/handoff/hotel-nav-state";
import { searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import type { FrightView } from "../../theme/fright";
import { sessionAnnouncements } from "./copy";
import { rememberHallBox } from "./hall-box";
import { createHeldStore, holdRun } from "./held-run";
import { resetTapClock, TAP_GAP_MS, TAP_QUEUE_MAX } from "./arrival-taps";
import ResultsPage, { invalidParamsOf, WAITING_ZERO_MS } from "./results-page";
import { initialRun } from "./search-run";
import type { HallProps } from "./types";
import type { HotelSearchDeps } from "./use-hotel-search";

const play = vi.fn();
const setAmbient = vi.fn();

// The presentation flag as a small store, so a dial change re-renders the page as the real one does.
const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const dial = vi.hoisted(() => {
  let view: unknown = null;
  const listeners = new Set<() => void>();
  return {
    get: () => view,
    set(next: unknown) {
      view = next;
      for (const l of listeners) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
});
vi.mock("../../theme/fright", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../theme/fright")>();
  const { useSyncExternalStore } = await import("react");
  return { ...real, useFrightView: () => useSyncExternalStore(dial.subscribe, dial.get) as FrightView };
});
const setView = (view: FrightView) => act(() => dial.set(view));
// The sound state the page reads: audible (on, not Lights On) and ready, until a test turns it off.
const sound = vi.hoisted(() => ({ pressed: true, status: "ready" }));
vi.mock("../../sound/use-sound", () => ({ useSound: () => ({ play, setAmbient, pressed: sound.pressed, status: sound.status }) }));

// Where the hall stood is remembered for the camera walk-in; its own test reads the real thing.
vi.mock("./hall-box", () => ({ rememberHallBox: vi.fn() }));

// The hall (lane C) is tested on its own; here a stand-in records the HallProps the page passes.
const hallProps: { current?: HallProps } = {};
vi.mock("./hall", () => {
  const Hall = (props: HallProps) => {
    hallProps.current = props;
    return <div data-slot="hall-placeholder" aria-hidden="true" />;
  };
  return { Hall, default: Hall };
});

// Dates within the window that decodeSearch accepts against the real local today.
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
  stars: 4,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: null,
  nights: 3,
  total: { amount: 30000, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});
const ids = (n: number) => Array.from({ length: n }, (_, i) => hotel(`h${i + 1}`));

function setup(path = resultsHref(STATE), held = createHeldStore()) {
  const clock = createClock(Date.now());
  const timers = createFakeTimers(clock);
  const calls: { req: SearchRequest; cb: StreamCallbacks; signal: AbortSignal; resolve: (e: StreamEnd) => void; reject: (e: unknown) => void }[] = [];
  const streamSearch = vi.fn(
    (req: SearchRequest, cb: StreamCallbacks, signal: AbortSignal) =>
      new Promise<StreamEnd>((resolve, reject) => calls.push({ req, cb, signal, resolve, reject })),
  );
  const fetchSearchPage = vi.fn(() => new Promise<never>(() => undefined));
  const deps: Partial<HotelSearchDeps> = { now: clock.now, setTimer: timers.set, clearTimer: timers.clear, streamSearch, fetchSearchPage, held };
  function Door() {
    const location = useLocation();
    return <p data-testid="door">{JSON.stringify({ search: location.search, state: location.state })}</p>;
  }
  const router = createMemoryRouter(
    [
      { path: "/results", element: <ResultsPage deps={deps} /> },
      { path: "/", element: <Door /> },
      { path: "/hotel/:id", element: <h1>Hotel</h1> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  const emit = (frame: StreamFrame) => act(() => (calls.at(-1) as (typeof calls)[number]).cb.onFrame(frame));
  const region = () => screen.getByRole("status");
  return { router, calls, emit, region, streamSearch, fetchSearchPage, clock, timers, held };
}

beforeEach(() => {
  play.mockClear();
  sound.pressed = true;
  sound.status = "ready";
  // The pacer keeps the time of the last tap across pages, as the engine does: no test inherits another's.
  resetTapClock();
  setView(WITCHING);
});
afterEach(() => {
  vi.useRealTimers();
  return setView(WITCHING);
});

describe("ResultsPage", () => {
  it("has exactly one progressbar named Search progress, with round(progress * 100)", () => {
    const { emit } = setup();
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    emit({ type: "results", progress: 0.374, hotels: ids(2) });
    expect(screen.getByRole("progressbar", { name: "Search progress" })).toHaveAttribute("aria-valuenow", "37");
  });

  it("announces the start, how many hotels have answered, a door change and the completion; knocks once", async () => {
    vi.useFakeTimers();
    const { emit, region } = setup();
    expect(region()).toHaveTextContent("Searching for hotels");
    expect(hallProps.current?.statusLine).toBe("Checking the rooms. No hotels have answered.");
    emit({ type: "meta", searchId: "s-1" });
    emit({ type: "results", hotels: ids(2) });
    // The count of hotels that answered is said when it changes (R07.4.4), not the door's own line.
    expect(region()).toHaveTextContent("Checking the rooms. 2 hotels have answered.");
    expect(hallProps.current?.statusLine).toBe("Checking the rooms. 2 hotels have answered.");
    expect(hallProps.current?.current).toBe(0);
    act(() => hallProps.current?.onWalkTo(1));
    expect(region()).toHaveTextContent("Door 2 of 2. Hotel h2, from USD 300");
    emit({ type: "results", hotels: ids(3) });
    expect(region()).toHaveTextContent("Checking the rooms. 3 hotels have answered.");
    expect(hallProps.current?.current).toBe(1);
    // One soft tap for each arriving hotel, paced at the cue's 300 ms gap (R07.4.7): three hotels, three taps.
    act(() => vi.advanceTimersByTime(TAP_GAP_MS * 3));
    emit({ type: "done", totalCount: 3 });
    expect(region()).toHaveTextContent("3 hotels found");
    expect(hallProps.current?.statusLine.replace(/\s/g, " ")).toBe("Door 2 of 3. Hotel h2, from USD 300");
    // Then the knock of the complete search, once, separate from the taps.
    expect(play.mock.calls.map(([cue]) => cue)).toEqual(["door-tap", "door-tap", "door-tap", "door-knock"]);
  });

  describe("the waiting hall's zero count (R07.4.4)", () => {
    it("says that no hotel has answered once, after the start of the search has been heard", () => {
      vi.useFakeTimers();
      const { region } = setup();
      expect(region()).toHaveTextContent("Searching for hotels");
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS - 1));
      expect(region()).toHaveTextContent("Searching for hotels");
      act(() => vi.advanceTimersByTime(1));
      expect(region()).toHaveTextContent("Checking the rooms. No hotels have answered.");
      // Said once: nothing more is said while the count stays at zero.
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS * 4));
      expect(region()).toHaveTextContent("Checking the rooms. No hotels have answered.");
    });

    it("is said once per search: switching to the list and back while nothing has arrived does not say it again", async () => {
      vi.useFakeTimers();
      const { region } = setup();
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS));
      expect(region()).toHaveTextContent("Checking the rooms. No hotels have answered.");
      await setView(LIGHTS_ON);
      await setView(WITCHING);
      // A second announcement of the same text first empties the region for a moment; none comes.
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS));
      expect(region()).toHaveTextContent("Checking the rooms. No hotels have answered.");
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS * 3));
      expect(region()).toHaveTextContent("Checking the rooms. No hotels have answered.");
    });

    it("cancels an unsent zero count when the list is shown, and says it after the hall is back, once", async () => {
      vi.useFakeTimers();
      const { region } = setup();
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS - 1));
      await setView(LIGHTS_ON);
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS * 2));
      expect(region()).not.toHaveTextContent("No hotels have answered");
      await setView(WITCHING);
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS));
      expect(region()).toHaveTextContent("Checking the rooms. No hotels have answered.");
    });

    it("does not say it when a hotel answers first: that count is said instead", () => {
      vi.useFakeTimers();
      const { emit, region } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(1) });
      expect(region()).toHaveTextContent("Checking the rooms. 1 hotel has answered.");
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS * 2));
      expect(region()).toHaveTextContent("Checking the rooms. 1 hotel has answered.");
    });

    it("is not said at Lights On, where there is no hall", async () => {
      vi.useFakeTimers();
      await setView(LIGHTS_ON);
      const { region } = setup();
      act(() => vi.advanceTimersByTime(WAITING_ZERO_MS * 2));
      expect(region()).not.toHaveTextContent("No hotels have answered");
    });
  });

  describe("the tap of each arriving hotel (R07.4.7)", () => {
    it("taps every arrival, not the first six only, when they come one at a time with the gap between them", () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      for (let n = 1; n <= 9; n++) {
        emit({ type: "results", hotels: ids(n) });
        act(() => vi.advanceTimersByTime(TAP_GAP_MS));
      }
      expect(play.mock.calls.map(([cue]) => cue)).toEqual(Array(9).fill("door-tap"));
    });

    it("paces a frame that brings several hotels: one tap each, 300 ms apart, and not one for the frame", () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(3) });
      expect(play).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(TAP_GAP_MS - 1));
      expect(play).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(1));
      expect(play).toHaveBeenCalledTimes(2);
      act(() => vi.advanceTimersByTime(TAP_GAP_MS));
      expect(play).toHaveBeenCalledTimes(3);
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 5));
      expect(play).toHaveBeenCalledTimes(3);
    });

    it("never queues more than the cap for a burst, so forty hotels are not twelve seconds of knocking", () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(40) });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 60));
      expect(play).toHaveBeenCalledTimes(TAP_QUEUE_MAX);
    });

    it("taps the hotels that arrive with the end of the search, and still knocks once", () => {
      vi.useFakeTimers();
      const { calls } = setup();
      // The last hotels and the end in one update (polling can give both at once).
      act(() => {
        const { cb } = calls.at(-1) as (typeof calls)[number];
        cb.onFrame({ type: "meta", searchId: "s-1" });
        cb.onFrame({ type: "results", hotels: ids(3) });
        cb.onFrame({ type: "done", totalCount: 3 });
      });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 4));
      const cues = play.mock.calls.map(([cue]) => cue);
      expect(cues.filter((cue) => cue === "door-tap")).toHaveLength(3);
      expect(cues.filter((cue) => cue === "door-knock")).toHaveLength(1);
    });

    it("does not tap a restored run, or the hotels that Show more brings after the end", async () => {
      vi.useFakeTimers();
      const held = createHeldStore();
      holdRun(held, {
        key: searchKey(STATE),
        run: { ...initialRun(), status: "complete", startedAt: Date.now(), searchId: "s", hotels: ids(5), lit: 5, progress: 1, hasMore: true, totalCount: 40 },
        currentDoor: 0,
        shown: 20,
      });
      const { fetchSearchPage } = setup(resultsHref(STATE), held);
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 6));
      expect(play).not.toHaveBeenCalled();
      // Show more on the restored run: new hotels, no taps.
      fetchSearchPage.mockImplementationOnce(
        () =>
          Promise.resolve({
            searchId: "s-page",
            progress: 1,
            results: [hotel("p1"), hotel("p2")],
            totalCount: 40,
            page: 2,
            perPage: 20,
            hasMore: false,
            ignoredFilters: [],
          }) as Promise<never>,
      );
      await act(async () => {
        await hallProps.current?.onShowMore();
      });
      expect(hallProps.current?.hotels.map((h) => h.id)).toContain("p2");
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 6));
      expect(play).not.toHaveBeenCalled();
    });

    it("does not tap the hotels that Show more brings after a search that ran, either", async () => {
      vi.useFakeTimers();
      const { emit, fetchSearchPage } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(2) });
      emit({ type: "done", totalCount: 40 });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 4));
      play.mockClear();
      fetchSearchPage.mockImplementationOnce(
        () =>
          Promise.resolve({
            searchId: "s-page",
            progress: 1,
            results: [hotel("p1"), hotel("p2")],
            totalCount: 40,
            page: 2,
            perPage: 20,
            hasMore: false,
            ignoredFilters: [],
          }) as Promise<never>,
      );
      await act(async () => {
        await hallProps.current?.onShowMore();
      });
      expect(hallProps.current?.hotels.map((h) => h.id)).toContain("p2");
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 6));
      expect(play).not.toHaveBeenCalled();
    });

    it("taps an eight-hotel frame eight times, one per hotel, not six", () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(8) });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 20));
      expect(play).toHaveBeenCalledTimes(8);
    });

    it("drops the taps still waiting when the list replaces the hall, so the old burst is not heard when the hall is back", async () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(5) });
      expect(play).toHaveBeenCalledTimes(1);
      await setView(LIGHTS_ON);
      await setView(WITCHING);
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 10));
      expect(play).toHaveBeenCalledTimes(1);
    });

    it("keeps the gap of the last tap through that drop: an arrival right after it is delayed, not played inside the engine's gate", async () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(2) });
      expect(play).toHaveBeenCalledTimes(1);
      await setView(LIGHTS_ON);
      await setView(WITCHING);
      emit({ type: "results", hotels: ids(3) });
      expect(play).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(TAP_GAP_MS - 1));
      expect(play).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(1));
      expect(play).toHaveBeenCalledTimes(2);
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 5));
      expect(play).toHaveBeenCalledTimes(2);
    });

    it("queues nothing for the hotels that arrive while sound is off, so turning it on does not play them", async () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      sound.pressed = false;
      await setView({ ...WITCHING });
      emit({ type: "results", hotels: ids(4) });
      sound.pressed = true;
      await setView({ ...WITCHING });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 10));
      expect(play).not.toHaveBeenCalled();
      // The next arrival after that taps as usual.
      emit({ type: "results", hotels: ids(5) });
      expect(play).toHaveBeenCalledTimes(1);
    });

    it("drops the taps still waiting when sound is turned off, and does not play them when it is turned back on", async () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      emit({ type: "results", hotels: ids(5) });
      expect(play).toHaveBeenCalledTimes(1);
      sound.pressed = false;
      await setView({ ...WITCHING });
      sound.pressed = true;
      await setView({ ...WITCHING });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 10));
      expect(play).toHaveBeenCalledTimes(1);
    });

    it("queues nothing while the engine cannot play yet (before the first gesture) or at all", async () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      sound.status = "locked";
      await setView({ ...WITCHING });
      emit({ type: "results", hotels: ids(3) });
      sound.status = "ready";
      await setView({ ...WITCHING });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 10));
      expect(play).not.toHaveBeenCalled();
    });

    it("is silent while the plain list is shown", async () => {
      vi.useFakeTimers();
      const { emit } = setup();
      emit({ type: "meta", searchId: "s-1" });
      await setView(LIGHTS_ON);
      emit({ type: "results", hotels: ids(4) });
      act(() => vi.advanceTimersByTime(TAP_GAP_MS * 6));
      expect(play).not.toHaveBeenCalled();
    });
  });

  it("passes the run's progress to the hall, which paces the Walker with it", () => {
    const { emit } = setup();
    expect(hallProps.current?.progress).toBe(0);
    emit({ type: "results", progress: 0.4, hotels: ids(1) });
    expect(hallProps.current?.progress).toBeCloseTo(0.4);
  });

  it("announces a session error in the live region while the app shell's state shows the way out", async () => {
    const { calls, region } = setup();
    await act(async () => {
      calls.at(-1)?.reject(new ApiClientError({ code: "session_rejected", message: "m", correlationId: "c" }, 403));
      await flushMicrotasks();
    });
    expect(region()).toHaveTextContent(sessionAnnouncements.session_rejected);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("names the way back to Try again when the session error comes while the door is shown in place", async () => {
    const user = userEvent.setup();
    const { calls, region } = setup();
    await user.click(screen.getByRole("button", { name: "Change search and filters" }));
    await act(async () => {
      calls.at(-1)?.reject(new ApiClientError({ code: "session_rejected", message: "m", correlationId: "c" }, 403));
      await flushMicrotasks();
    });
    expect(region()).toHaveTextContent(sessionAnnouncements.session_rejected_door_open);
  });

  it("focuses the h1 once per search, not on arrival", () => {
    const { emit } = setup();
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveFocus();
    act(() => (document.activeElement as HTMLElement).blur());
    emit({ type: "results", hotels: ids(1) });
    expect(h1).not.toHaveFocus();
  });

  it("opens a hotel from the list with the nav state, and the hall input is frozen", async () => {
    const user = userEvent.setup();
    const { emit, router } = setup();
    emit({ type: "meta", searchId: "s-1" });
    emit({ type: "results", hotels: ids(3) });
    await user.click(screen.getAllByRole("option")[2] as HTMLElement);
    expect(router.state.location.pathname).toBe("/hotel/h3");
    expect(router.state.location.state).toMatchObject({ v: 1, searchId: "s-1", doorIndex: 2 });
  });

  it("remembers where the hall stood before a door opens, so the camera starts there (R07.5.3)", () => {
    const { emit, router } = setup();
    vi.mocked(rememberHallBox).mockClear();
    emit({ type: "meta", searchId: "s-1" });
    emit({ type: "results", hotels: ids(3) });
    // The hall's own Button and click, and the list, go through the one open function.
    act(() => hallProps.current?.onOpen(1));
    expect(rememberHallBox).toHaveBeenCalledTimes(1);
    // For the room it leads to: the held run's key and the opened hotel, so the stage plays that search's move only.
    expect(rememberHallBox).toHaveBeenCalledWith(null, { key: searchKey(STATE), propertyId: "h2" });
    expect(router.state.location.pathname).toBe("/hotel/h2");
  });

  it("remembers it for a press in the list too", async () => {
    const user = userEvent.setup();
    const { emit, router } = setup();
    vi.mocked(rememberHallBox).mockClear();
    emit({ type: "meta", searchId: "s-1" });
    emit({ type: "results", hotels: ids(3) });
    await user.click(screen.getAllByRole("option")[2] as HTMLElement);
    expect(rememberHallBox).toHaveBeenCalledTimes(1);
    expect(rememberHallBox).toHaveBeenCalledWith(null, { key: searchKey(STATE), propertyId: "h3" });
    expect(router.state.location.pathname).toBe("/hotel/h3");
  });

  it("restores a held run at its door with focus on its option and no request", async () => {
    const held = createHeldStore();
    holdRun(held, {
      key: searchKey(STATE),
      run: { ...initialRun(), status: "complete", startedAt: Date.now(), searchId: "s", hotels: ids(5), lit: 5, progress: 1 },
      currentDoor: 3,
      shown: 20,
    });
    const { streamSearch } = setup(resultsHref(STATE), held);
    await flushMicrotasks();
    expect(streamSearch).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option")[3]).toHaveFocus();
    expect(hallProps.current).toMatchObject({ current: 3, cut: true, lit: 5 });
    expect(play).not.toHaveBeenCalled();
  });

  it("an expired held run shows the notice and searches again, focusing the h1", () => {
    const held = createHeldStore();
    holdRun(held, {
      key: searchKey(STATE),
      run: { ...initialRun(), status: "complete", startedAt: Date.now() - SEARCH_LIFETIME_MS - 1000, hotels: ids(2) },
      currentDoor: 1,
      shown: 20,
    });
    const { streamSearch } = setup(resultsHref(STATE), held);
    expect(streamSearch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("The night has moved on")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("keeps the run, the current door and the highlight across a dial change, with no request", () => {
    const { emit, streamSearch } = setup();
    emit({ type: "results", hotels: ids(3) });
    act(() => hallProps.current?.onWalkTo(2));
    const before = screen.getAllByRole("option")[2];
    // With focus outside the list, the highlighted option holds the tab stop.
    expect(before).toHaveAttribute("tabindex", "0");
    setView(LIGHTS_ON);
    expect(document.querySelector('[data-slot="hall-placeholder"]')).toBeNull();
    expect(screen.getAllByRole("option")[2]).toHaveAttribute("tabindex", "0");
    setView(WITCHING);
    expect(hallProps.current?.current).toBe(2);
    expect(streamSearch).toHaveBeenCalledTimes(1);
  });

  it("Lights On renders no hall, a visible Progress bar and the visible list", () => {
    setView(LIGHTS_ON);
    const { emit } = setup();
    emit({ type: "results", hotels: ids(2) });
    expect(document.querySelector('[data-slot="hall-placeholder"]')).toBeNull();
    expect(screen.getByText("Search progress", { selector: '[data-slot="progress-label"]' })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="hotel-list"]')).not.toHaveClass("sr-only");
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveClass("sr-only");
  });

  it("redirects an invalid URL to / with the valid values and the invalid names", async () => {
    const { router } = setup("/results?loc=nd-place-brindle&lt=place_id&ln=Brindle+Bay&in=2001-01-01&out=x&rooms=2");
    await flushMicrotasks();
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.state).toEqual({ invalid: ["in", "out"] });
    expect(router.state.location.search).toBe("?loc=nd-place-brindle&lt=place_id&ln=Brindle+Bay&rooms=2");
  });

  it("redirects on invalid_request with the named field", async () => {
    const { calls, router } = setup();
    await act(async () => {
      calls[0]?.reject(new ApiClientError({ code: "invalid_request", message: "Invalid field: rooms.0.adults", correlationId: "c" }, 400));
      await flushMicrotasks();
    });
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.state).toEqual({ invalid: ["rooms"] });
  });

  it("stays with Knock again when invalid_request names no field", async () => {
    const { calls, router } = setup();
    await act(async () => {
      calls[0]?.reject(new ApiClientError({ code: "invalid_request", message: "The desk cannot read that request.", correlationId: "c" }, 400));
      await flushMicrotasks();
    });
    expect(router.state.location.pathname).toBe("/results");
    expect(screen.getByText("The desk cannot read that")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /search again/i })).toBeInTheDocument();
  });

  it("Clear filters searches afresh from page 1 even when that search is held", async () => {
    const user = userEvent.setup();
    const held = createHeldStore();
    holdRun(held, {
      key: searchKey(STATE),
      run: { ...initialRun(), status: "complete", startedAt: Date.now(), searchId: "s", hotels: ids(4), lit: 4, progress: 1 },
      currentDoor: 2,
      shown: 20,
    });
    const filtered: SearchState = { ...STATE, filter: { stars: [5] } };
    const { calls, emit, router } = setup(resultsHref(filtered), held);
    emit({ type: "done", totalCount: 0 });
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(router.state.location.search).toBe(`?${searchKey(STATE)}`);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.req.filter).toBeUndefined();
    expect(hallProps.current?.hotels).toHaveLength(0);
  });

  it("opens the door in place from the plate with one Knock, which returns focus to the plate with no search when nothing changed", async () => {
    const user = userEvent.setup();
    const { calls, router, streamSearch } = setup();
    await user.click(screen.getByRole("button", { name: "Change search and filters" }));
    expect(screen.getByRole("heading", { level: 2, name: /Night Desk/ })).toHaveFocus();
    expect(document.querySelector('[data-part="stage"]')).toHaveAttribute("inert");
    // One button in place, the same as the search door at `/` (owner ruling 2026-11-22).
    expect(screen.queryByRole("button", { name: /walk the hall|show results/i })).toBeNull();
    const before = router.state.location;
    await user.click(screen.getByRole("button", { name: "Knock, search hotels" }));
    expect(screen.queryByRole("button", { name: "Knock, search hotels" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change search and filters" })).toHaveFocus();
    expect(streamSearch).toHaveBeenCalledTimes(1);
    expect(calls[0]?.signal.aborted).toBe(false);
    expect(router.state.location.search).toBe(before.search);
  });

  it("Knock in place with a changed party runs the new search and settles on its outcome", async () => {
    const user = userEvent.setup();
    const { calls, emit, router } = setup();
    await user.click(screen.getByRole("button", { name: "Change search and filters" }));
    await user.click(screen.getByRole("button", { name: "Increase adults in room 1" }));
    await user.click(screen.getByRole("button", { name: "Knock, search hotels" }));
    expect(router.state.location.pathname).toBe("/results");
    expect(new URLSearchParams(router.state.location.search).get("rooms")).toBe("3");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.signal.aborted).toBe(true);
    emit({ type: "done", totalCount: 0 });
    expect(screen.getByText("Nobody answers")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });
});

describe("performance (Non-functional 3, task 5.3)", () => {
  it("appends 200 hotels one frame at a time within the per-frame budget", () => {
    const { emit } = setup();
    const times: number[] = [];
    for (let i = 1; i <= 200; i++) {
      const t0 = performance.now();
      emit({ type: "results", hotels: [hotel(`p${i}`)] });
      times.push(performance.now() - t0);
    }
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const sorted = [...times].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] as number;
    console.info(`[perf] 200 appends in jsdom: mean ${mean.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms`);
    expect(hallProps.current?.hotels).toHaveLength(20);
    expect(screen.getAllByRole("option")).toHaveLength(20);
    expect(mean).toBeLessThan(16);
  });
});

describe("invalidParamsOf", () => {
  it("maps the Worker's field path to search parameters", () => {
    expect(invalidParamsOf("Invalid field: checkIn")).toEqual(["in"]);
    expect(invalidParamsOf("Invalid field: rooms.1.children.0")).toEqual(["rooms"]);
    expect(invalidParamsOf("Invalid field: location.id")).toEqual(["loc"]);
    // Stars is the only filter a search carries, so every filter path names it (R04.8.2).
    expect(invalidParamsOf("Invalid field: filter.stars.0")).toEqual(["stars"]);
    expect(invalidParamsOf("Unknown field: filter.colour")).toEqual(["stars"]);
    expect(invalidParamsOf("The request is not valid.")).toEqual([]);
  });
});
