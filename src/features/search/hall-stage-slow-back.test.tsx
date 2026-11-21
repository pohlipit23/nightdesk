// A move back whose copy is still being loaded when the room takes the step back at its cap: the copy is discarded
// with the move, so it can never mount over the restored hall when its code arrives a moment later.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { FrightView } from "../../theme/fright";
import { WALK_IN_MAX_MS } from "../property/walk-timing";

const chunk = vi.hoisted(() => {
  let release: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release: () => release() };
});

vi.mock("../../theme/fright", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/fright")>()),
  useFrightView: () => ({ presentation: "full", scenery: "changing", motion: "full" }) satisfies FrightView,
}));

// The copy's chunk, held back until the test lets it go.
vi.mock("./held-hall-preview", async () => {
  await chunk.ready;
  return { default: () => <div data-slot="held-hall" /> };
});

import { useHallStage } from "../../app/hall-stage-context";
import type { HallReverse } from "../../app/hall-stage-context";
import type { StageReverse } from "../property/stage-signals";
import HallStage from "./hall-stage";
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

let reversed: HallReverse | null = null;

function Results() {
  return <p>The hall page</p>;
}

function Room() {
  const navigate = useNavigate();
  const stage = useHallStage();
  return (
    <div>
      <p>The room page</p>
      <button type="button" onClick={() => (reversed = stage.reverse())}>
        Back to the hall
      </button>
      <button
        type="button"
        onClick={() => {
          (reversed as StageReverse).handoff?.();
          navigate(-1);
        }}
      >
        Take the step back
      </button>
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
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
  vi.useRealTimers();
  heldRuns.entries.clear();
});

describe("HallStage: a copy slow to load on the way back", () => {
  it("discards the still-suspended copy when the room takes the step back at its cap, so it never mounts over the hall", async () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: "/results" }, { pathname: "/hotel/nd-h-1001", state: nav }]} initialIndex={1}>
        <Routes>
          <Route element={<HallStage />}>
            <Route path="/results" element={<Results />} />
            <Route path="/hotel/:id" element={<Room />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to the hall" })));
    expect(reversed).toMatchObject({ cut: false });
    // The copy's code has not arrived; the room's cap comes and it takes the step back.
    await act(async () => vi.advanceTimersByTimeAsync(WALK_IN_MAX_MS));
    expect(document.querySelector('[data-slot="held-hall"]')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Take the step back" })));
    expect(screen.getByText("The hall page")).toBeInTheDocument();
    // The code arrives inside the beat a finished copy would have stayed: nothing mounts.
    await act(async () => {
      chunk.release();
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(document.querySelector('[data-slot="held-hall"]')).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(WALK_IN_MAX_MS * 3));
    expect(document.querySelector('[data-slot="held-hall"]')).toBeNull();
  });
});
