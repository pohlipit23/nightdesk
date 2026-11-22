// A copy whose code fails to load is a cut; it must not reach the shell's error boundary and replace a room that
// loaded fine, and the next move tries the code again (nothing keeps the failure, as a rejected lazy would).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Component, useLayoutEffect } from "react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { FrightView } from "../../theme/fright";
import { WALK_IN_MAX_MS } from "../property/walk-timing";

vi.mock("../../theme/fright", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/fright")>()),
  useFrightView: () => ({ presentation: "full", scenery: "changing", motion: "full" }) satisfies FrightView,
}));

// The copy's chunk cannot be fetched.
const fetches = vi.hoisted(() => ({ count: 0 }));
vi.mock("./held-hall-preview", () => {
  fetches.count += 1;
  throw new Error("Failed to fetch dynamically imported module");
});

import { useHallStage } from "../../app/hall-stage-context";
import { useRoomReady } from "../property/stage-signals";
import HallStage, { loadHeldHall } from "./hall-stage";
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

/** Stands in for the shell's error boundary: if the failure reaches it, the room is replaced. */
class Shell extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p>Something went wrong</p> : this.props.children;
  }
}

function Results() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/hotel/nd-h-1001", { state: nav })}>
      Open door 2
    </button>
  );
}

function Room() {
  const stage = useHallStage();
  const ready = useRoomReady();
  useLayoutEffect(() => {
    ready();
  }, [ready]);
  return (
    <div>
      <h1>The room</h1>
      <p data-testid="moving">{stage.moving ? "moving" : "still"}</p>
    </div>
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
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  heldRuns.entries.clear();
  vi.restoreAllMocks();
});

describe("HallStage: a copy that fails to load", () => {
  it("ends the move at once and leaves the room and its heading in place", async () => {
    const opened = performance.now();
    render(
      <Shell>
        <MemoryRouter initialEntries={["/results"]}>
          <Routes>
            <Route element={<HallStage />}>
              <Route path="/results" element={<Results />} />
              <Route path="/hotel/:id" element={<Room />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Shell>,
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open door 2" })));
    await waitFor(() => expect(screen.getByTestId("moving")).toHaveTextContent("still"));
    // Ended by the failure, not by the cap.
    expect(performance.now() - opened).toBeLessThan(WALK_IN_MAX_MS);
    expect(screen.queryByText("Something went wrong")).toBeNull();
    expect(screen.getByRole("heading", { name: "The room" })).toBeInTheDocument();
  });

  it("tries the copy's code again on the next move, before the hall's fetch ahead runs, and still cuts cleanly", async () => {
    render(
      <Shell>
        <MemoryRouter initialEntries={["/results"]}>
          <Routes>
            <Route element={<HallStage />}>
              <Route path="/results" element={<Results />} />
              <Route path="/hotel/:id" element={<Room />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Shell>,
    );
    await expect(loadHeldHall()).rejects.toThrow();
    const before = fetches.count;
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open door 2" })));
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
    // The move asked for the code afresh rather than replaying the earlier failure.
    await waitFor(() => expect(fetches.count).toBeGreaterThan(before));
    expect(screen.queryByText("Something went wrong")).toBeNull();
    expect(screen.getByRole("heading", { name: "The room" })).toBeInTheDocument();
  });
});
