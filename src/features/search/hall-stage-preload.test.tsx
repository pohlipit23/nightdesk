// The code of the way in is fetched while the hall is on screen, and a copy whose code is here is drawn in the very
// commit the room says it is ready. Fetched only on demand, the copy waited on its chunk and then on React's Suspense
// reveal throttle (about 300 ms), so the hall went and the screen stayed dark before the move (owner report,
// 2026-11-22: "the animation of walking into the room is missing").
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { FrightView } from "../../theme/fright";

const view = vi.hoisted(() => ({ motion: "full" as "full" | "reduced", imported: 0 }));

vi.mock("../../theme/fright", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/fright")>()),
  useFrightView: () => ({ presentation: "full", scenery: "changing", motion: view.motion }) satisfies FrightView,
}));

vi.mock("./held-hall-preview", () => {
  view.imported += 1;
  return { default: () => <div data-slot="held-hall" /> };
});

import { LOOK_STORAGE_KEY } from "../property/look";
import { useRoomReady } from "../property/stage-signals";
import HallStage, { PRELOAD_AFTER_MS } from "./hall-stage";
import { heldRuns, holdRun } from "./held-run";
import { initialRun } from "./search-run";

const START = Date.now();
const hotel = (i: number): HotelSummary => ({
  id: `nd-h-${1000 + i}`,
  name: `Hollow Pines ${i + 1}`,
  stars: 4,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: null,
  nights: 3,
  total: { amount: 41200, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});
const nav = { v: 1, searchId: "s1", searchStartedAt: START, hotelName: "Hollow Pines 2", doorIndex: 1 };

function Results() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/hotel/nd-h-1001", { state: nav })}>
      Open door 2
    </button>
  );
}

/** The room tells the stage it is ready in its layout effect, as CameraRise does. */
function Room() {
  const ready = useRoomReady();
  useLayoutEffect(() => {
    ready();
  }, [ready]);
  return <h1>The room</h1>;
}

function renderStage(preloadRoom: () => Promise<unknown>) {
  return render(
    <MemoryRouter initialEntries={["/results"]}>
      <Routes>
        <Route element={<HallStage preloadRoom={preloadRoom} />}>
          <Route path="/results" element={<Results />} />
          <Route path="/hotel/:id" element={<Room />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  heldRuns.entries.clear();
  const hotels = Array.from({ length: 6 }, (_, i) => hotel(i));
  holdRun(heldRuns, {
    key: "k-held",
    currentDoor: 1,
    shown: 20,
    run: { ...initialRun(), status: "stopped", searchId: "s1", startedAt: START, progress: 0.5, hotels, lit: 6 },
  });
});

afterEach(() => {
  heldRuns.entries.clear();
  vi.useRealTimers();
  view.motion = "full";
});

describe("HallStage: the way in is ready before a door is opened", () => {
  it("does not fetch the copy at reduced motion, where there is no move, but still fetches the room", async () => {
    view.motion = "reduced";
    vi.useFakeTimers();
    const preloadRoom = vi.fn(() => Promise.resolve());
    renderStage(preloadRoom);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRELOAD_AFTER_MS * 2);
    });
    expect(preloadRoom).toHaveBeenCalledTimes(1);
    // The cases run in order, so nothing has imported the copy yet.
    expect(view.imported).toBe(0);
  });

  it("fetches nothing ahead on a room's own page (a direct load)", async () => {
    vi.useFakeTimers();
    const preloadRoom = vi.fn(() => Promise.resolve());
    render(
      <MemoryRouter initialEntries={["/hotel/nd-h-1001"]}>
        <Routes>
          <Route element={<HallStage preloadRoom={preloadRoom} />}>
            <Route path="/hotel/:id" element={<Room />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRELOAD_AFTER_MS * 2);
    });
    expect(preloadRoom).not.toHaveBeenCalled();
    expect(view.imported).toBe(0);
  });

  it("fetches the room's code and the copy's while the hall is on screen, after the hall's first paint", async () => {
    vi.useFakeTimers();
    const preloadRoom = vi.fn(() => Promise.resolve());
    renderStage(preloadRoom);
    expect(preloadRoom).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRELOAD_AFTER_MS);
    });
    expect(preloadRoom).toHaveBeenCalledTimes(1);
    expect(view.imported).toBe(1);
  });

  it("draws the copy in the same commit as the room's ready signal, with no dark gap between the hall and the move", async () => {
    vi.useFakeTimers();
    renderStage(() => Promise.resolve());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRELOAD_AFTER_MS + 10);
    });
    vi.useRealTimers();
    // A synchronous click: the route change, the room's ready signal and the copy all land in this one act.
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open door 2" }));
    });
    expect(screen.getByRole("heading", { name: "The room" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="held-hall"]')).not.toBeNull();
  });
  it("waits for the results to commit before counting down, so a cold hall's first paint has nothing to compete with", async () => {
    vi.useFakeTimers();
    let release: () => void = () => undefined;
    const coming = new Promise<void>((resolve) => {
      release = resolve;
    });
    let arrived = false;
    void coming.then(() => {
      arrived = true;
    });
    /** The results page whose code is still coming: it suspends until the test lets it go. */
    function ColdResults() {
      if (!arrived) throw coming;
      return <p>The hall page</p>;
    }
    const preloadRoom = vi.fn(() => Promise.resolve());
    render(
      <MemoryRouter initialEntries={["/results"]}>
        <Routes>
          <Route element={<HallStage preloadRoom={preloadRoom} />}>
            <Route path="/results" element={<ColdResults />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRELOAD_AFTER_MS * 3);
    });
    expect(preloadRoom).not.toHaveBeenCalled();
    await act(async () => {
      release();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("The hall page")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PRELOAD_AFTER_MS - 50);
    });
    expect(preloadRoom).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(preloadRoom).toHaveBeenCalledTimes(1);
  });

  it("keeps a look asked for in the hall's address for the session, so a pasted hall link reaches the door in that look", () => {
    window.sessionStorage.removeItem(LOOK_STORAGE_KEY);
    render(
      <MemoryRouter initialEntries={["/results?look=c"]}>
        <Routes>
          <Route element={<HallStage />}>
            <Route path="/results" element={<Results />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(window.sessionStorage.getItem(LOOK_STORAGE_KEY)).toBe("register");
    window.sessionStorage.removeItem(LOOK_STORAGE_KEY);
  });
});