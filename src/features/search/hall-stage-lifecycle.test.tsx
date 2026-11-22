// The Hall_Stage's move lifecycle, with the copy stubbed so each test decides when it has finished: the room's
// ready signal starts the move (not the stage's own commit), and a move back is kept over the restored hall only
// when it ran to its end and the room handed the step back off (`handoff`).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { lazy, Suspense, useEffect, useLayoutEffect } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { FrightView } from "../../theme/fright";
import { useHallStage } from "../../app/hall-stage-context";
import { useRoomReady } from "../property/stage-signals";
import type { StageReverse } from "../property/stage-signals";
import { WALK_IN_MAX_MS } from "../property/walk-timing";

vi.mock("../../theme/fright", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/fright")>()),
  useFrightView: () => ({ presentation: "full", scenery: "changing", motion: "full" }) satisfies FrightView,
}));

// The copy: it draws a marker, and hands its `onDone` and direction to the test.
const preview = vi.hoisted(() => ({ onDone: () => undefined as void, direction: "", mounted: 0 }));
vi.mock("./held-hall-preview", async () => {
  const { useEffect: effect } = await import("react");
  return {
    default: (props: { direction: string; onDone: () => void }) => {
      preview.onDone = props.onDone as () => void;
      preview.direction = props.direction;
      effect(() => {
        preview.mounted += 1;
        return () => {
          preview.mounted -= 1;
        };
      }, []);
      return <div data-slot="held-hall" data-direction={props.direction} />;
    },
  };
});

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

/** How long the copy stays over the restored hall (hall-stage.tsx). */
const HALL_PAINT_MS = 100;
const overlay = () => document.querySelector<HTMLElement>('[data-slot="held-hall"]');

/** What the room under test does, set per test. */
const room: {
  ready: "layout" | "never";
  stage: ReturnType<typeof useHallStage> | null;
  signal: () => void;
  reverse: StageReverse | null;
} = { ready: "layout", stage: null, signal: () => undefined, reverse: null };

function Results() {
  const navigate = useNavigate();
  return (
    <div>
      <p>The hall page</p>
      <button type="button" onClick={() => navigate("/hotel/nd-h-1001", { state: nav })}>
        Open door 2
      </button>
    </div>
  );
}

function Room() {
  const navigate = useNavigate();
  const stage = useHallStage();
  const ready = useRoomReady();
  useLayoutEffect(() => {
    room.signal = ready;
    if (room.ready === "layout") ready();
  }, [ready]);
  useEffect(() => {
    room.stage = stage;
  });
  return (
    <div>
      <p>The room page</p>
      <p data-testid="moving">{stage.moving ? "moving" : "still"}</p>
      <button type="button" onClick={() => (room.reverse = (stage.reverse() as StageReverse | null) ?? null)}>
        Back to the hall
      </button>
      <button type="button" onClick={() => room.reverse?.handoff?.()}>
        Hand off
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        Step back
      </button>
    </div>
  );
}

function app(initial: { pathname: string; state?: unknown }, history?: { pathname: string }[]) {
  return (
    <MemoryRouter initialEntries={history ? [...history, initial] : [initial]} initialIndex={history ? history.length : 0}>
      <Routes>
        <Route element={<HallStage />}>
          <Route path="/results" element={<Results />} />
          <Route path="/hotel/:id" element={<Room />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

const click = (name: string) => act(async () => fireEvent.click(screen.getByRole("button", { name })));
const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

// The hall fetches the copy's code ahead; a move whose code is not here is a cut.
beforeAll(async () => {
  await loadHeldHall();
});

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
  room.ready = "layout";
  room.stage = null;
  room.signal = () => undefined;
  room.reverse = null;
  preview.mounted = 0;
});

afterEach(() => {
  vi.useRealTimers();
  heldRuns.entries.clear();
});

describe("HallStage: the move in starts when the room is ready", () => {
  it("draws no copy and starts no deadline until the room says it is ready, and ends the move a cap after that", async () => {
    room.ready = "never";
    render(app({ pathname: "/results" }));
    await click("Open door 2");
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    // Well past the cap with the room not ready: nothing is drawn, and the move has not ended.
    await advance(WALK_IN_MAX_MS * 2);
    expect(overlay()).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    await act(async () => room.signal());
    expect(overlay()).toHaveAttribute("data-direction", "in");
    await advance(WALK_IN_MAX_MS - 1);
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    await advance(1);
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
    expect(overlay()).toBeNull();
  });

  it("on a cold load, with the room's code still coming (a loading screen), does not finish the move or mark the entry walked", async () => {
    let load: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      load = resolve;
    });
    const ColdRoom = lazy(async () => {
      await gate;
      return { default: Room };
    });
    render(
      <MemoryRouter initialEntries={["/results"]}>
        <Routes>
          <Route element={<HallStage />}>
            <Route path="/results" element={<Results />} />
            <Route
              path="/hotel/:id"
              element={
                <Suspense fallback={null}>
                  <ColdRoom />
                </Suspense>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await click("Open door 2");
    // The room's code has not arrived: the stage's own commit has long passed the cap, and nothing has been drawn.
    await advance(WALK_IN_MAX_MS * 3);
    expect(overlay()).toBeNull();
    // The code arrives: the room commits and says it is ready, and only now does the move play, in full.
    await act(async () => {
      load();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    expect(overlay()).toHaveAttribute("data-direction", "in");
    await advance(WALK_IN_MAX_MS - 1);
    expect(overlay()).not.toBeNull();
    await advance(1);
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
    expect(overlay()).toBeNull();
  });
});

describe("HallStage: a move back is kept over the restored hall only when it ran to its end and the room handed off", () => {
  const history = [{ pathname: "/results" }];
  const startBack = async () => {
    render(app({ pathname: "/hotel/nd-h-1001", state: nav }, history));
    await click("Back to the hall");
    expect(overlay()).toHaveAttribute("data-direction", "out");
  };

  it("keeps the copy for the paint beat, then drops it, when the move ended and the room handed the step back off", async () => {
    await startBack();
    await act(async () => preview.onDone());
    await click("Hand off");
    await click("Step back");
    expect(screen.getByText("The hall page")).toBeInTheDocument();
    expect(overlay()).not.toBeNull();
    await advance(HALL_PAINT_MS - 1);
    expect(overlay()).not.toBeNull();
    await advance(1);
    expect(overlay()).toBeNull();
  });

  it("drops the copy at once, in the very render that shows the hall, when the room never handed off (browser history), even after the move ended", async () => {
    await startBack();
    await act(async () => preview.onDone());
    await click("Step back");
    expect(screen.getByText("The hall page")).toBeInTheDocument();
    // No timer has run: the copy is not in the restored route's first render at all.
    expect(overlay()).toBeNull();
  });

  it("drops the copy at once when the room took the step back at its cap while the copy was still running", async () => {
    await startBack();
    // The move has not ended: the cap came, the room handed off and navigated.
    await click("Hand off");
    await click("Step back");
    expect(screen.getByText("The hall page")).toBeInTheDocument();
    expect(overlay()).toBeNull();
    expect(preview.mounted).toBe(0);
  });

  it("settles done for a copy dropped this way, so the room is never left waiting", async () => {
    await startBack();
    const settled = vi.fn();
    void room.reverse?.done.then(settled);
    await click("Step back");
    await advance(1);
    expect(settled).toHaveBeenCalled();
  });
});
