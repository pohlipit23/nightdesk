// A copy whose code is still coming when the room is ready (a door opened before the hall's fetch ahead finished, or
// a slow network) is not waited for: the move is a cut, so the room is never left dark and inert behind an empty
// fallback, and a copy that arrives later never starts on its own clock over the live room.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { FrightView } from "../../theme/fright";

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
  it("cuts to the room at once, in the commit the room is ready, and never draws the copy when its code arrives", async () => {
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
    // The door is opened before the hall's fetch ahead has run (or finished): the copy's code is not here.
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open door 2" }));
    });
    // A cut, in the same act as the click: no wait for the copy, no dark gap.
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
    expect(document.querySelector('[data-slot="held-hall"]')).toBeNull();
    // The chunk arrives later: the move is over, so the copy never mounts over the live room.
    await act(async () => {
      chunk.release();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(document.querySelector('[data-slot="held-hall"]')).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });
});