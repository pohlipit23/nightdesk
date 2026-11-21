// The Hall_Stage's deadline (R07.5.4) belongs to the stage, not to the copy's lazy code: a copy that is slow to
// load must never appear over a room that is already live.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect } from "react";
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
import { useRoomReady } from "../property/stage-signals";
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
  // The room has committed: the stage's deadline and its copy start from here, not from its own commit.
  const ready = useRoomReady();
  useLayoutEffect(() => {
    ready();
  }, [ready]);
  return <p data-testid="moving">{stage.moving ? "moving" : "still"}</p>;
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

afterEach(() => heldRuns.entries.clear());

describe("HallStage: a copy slow to load", () => {
  it("ends the move at the stage's own deadline and never draws the copy over the live room", async () => {
    render(
      <MemoryRouter initialEntries={["/results"]}>
        <Routes>
          <Route element={<HallStage />}>
            <Route path="/results" element={<Results />} />
            <Route path="/hotel/:id" element={<Room />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open door 2" })));
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    // The chunk has not arrived: no copy yet, and the room is still held inert by the move.
    expect(document.querySelector('[data-slot="held-hall"]')).toBeNull();
    // The deadline counts from the room's ready signal, with or without the copy.
    await waitFor(() => expect(screen.getByTestId("moving")).toHaveTextContent("still"), { timeout: WALK_IN_MAX_MS + 1000 });
    // The chunk arrives after the deadline: the move is over, so the copy is discarded and never mounts.
    await act(async () => {
      chunk.release();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(document.querySelector('[data-slot="held-hall"]')).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });
});
