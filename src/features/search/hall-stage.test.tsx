import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useHallStage } from "../../app/hall-stage-context";
import type { HallReverse } from "../../app/hall-stage-context";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { FrightView } from "../../theme/fright";
import { WALK_IN_MAX_MS } from "../property/walk-timing";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
}));

vi.mock("../../theme/fright", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/fright")>()),
  useFrightView: () => state.view,
}));

import HallStage from "./hall-stage";
import { forgetHallBox, rememberHallBox } from "./hall-box";
import { createHeldStore, heldRuns, holdRun } from "./held-run";
import { initialRun } from "./search-run";
import type { HeldRun } from "./types";

const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };

const hotel = (i: number): HotelSummary => ({
  id: `nd-h-${1000 + i}`,
  name: `Hollow Pines ${i + 1}`,
  stars: 4,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: { overall: 8.6, count: 412 },
  nights: 3,
  total: { amount: 41200 + i * 100, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});

function heldRun(door: number, over: Partial<HeldRun["run"]> = {}): HeldRun {
  const hotels = Array.from({ length: 6 }, (_, i) => hotel(i));
  return {
    key: "k-held",
    currentDoor: door,
    shown: 20,
    run: { ...initialRun(), status: "stopped", searchId: "s1", startedAt: Date.now(), progress: 0.5, hotels, lit: hotels.length, ...over },
  };
}

const navFor = (door: number) => ({ v: 1, searchId: "s1", searchStartedAt: Date.now(), hotelName: `Hollow Pines ${door + 1}`, doorIndex: door });
const ROOM = "/hotel/nd-h-1001?loc=nd-place-brindle&lt=place_id&ln=Brindle+Bay&in=2026-12-11&out=2026-12-14&rooms=2";

const seen: { stage: ReturnType<typeof useHallStage> | null } = { stage: null };
let reversed: HallReverse | null = null;

function Results() {
  const navigate = useNavigate();
  return (
    <div>
      <p>The hall page</p>
      <button type="button" onClick={() => navigate(ROOM, { state: navFor(1) })}>
        Open door 2
      </button>
      <button type="button" onClick={() => navigate(ROOM, { state: navFor(4) })}>
        Open a door that was not held
      </button>
    </div>
  );
}

function Room() {
  const navigate = useNavigate();
  const here = useLocation();
  const stage = useHallStage();
  useEffect(() => {
    seen.stage = stage;
  });
  return (
    <div>
      <p>The room page</p>
      <p data-testid="moving">{stage.moving ? "moving" : "still"}</p>
      <p data-testid="pathname">{here.pathname}</p>
      <button
        type="button"
        onClick={() => {
          reversed = seen.stage?.reverse() ?? null;
          void reversed?.done.then(() => navigate(-1));
        }}
      >
        Back to the hall
      </button>
    </div>
  );
}

function app(initial: { pathname: string; state?: unknown } = { pathname: "/results" }) {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route element={<HallStage />}>
          <Route path="/results" element={<Results />} />
          <Route path="/hotel/:id" element={<Room />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

const overlay = () => document.querySelector<HTMLElement>('[data-slot="held-hall"]');
// The copy is lazy: the first test pays for loading the hall's code.
const appears = () => waitFor(() => expect(overlay()).not.toBeNull(), { timeout: 8000 });
const open = (name = "Open door 2") => act(async () => fireEvent.click(screen.getByRole("button", { name })));

// The frozen hall is a lazy chunk; load it once up front so no test waits on it.
beforeAll(async () => {
  await import("./held-hall-preview");
}, 30_000);

beforeEach(() => {
  state.view = WITCHING;
  heldRuns.entries.clear();
  forgetHallBox();
  seen.stage = null;
  reversed = null;
});

afterEach(() => {
  vi.useRealTimers();
  heldRuns.entries.clear();
});

describe("HallStage: the move into a room", () => {
  it("renders the room at once and keeps a frozen, inert, aria-hidden hall over it for the move", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    // The room is in the page from the first frame, and says the move is playing.
    expect(screen.getByText("The room page")).toBeInTheDocument();
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    await appears();
    const copy = overlay() as HTMLElement;
    expect(copy).toHaveAttribute("aria-hidden", "true");
    expect(copy).toHaveAttribute("inert");
    expect(copy).toHaveAttribute("data-direction", "in");
    // A hall for the held run, at the door that was opened, playing the move (the camera context says which way).
    const hall = copy.querySelector('[data-slot="hall"]') as HTMLElement;
    expect(hall).toHaveAttribute("data-opened");
    expect(hall).toHaveAttribute("data-camera", "in");
    expect(hall.querySelector("[data-opening]")).toHaveAttribute("data-door-index", "1");
    expect(hall.querySelectorAll('[data-part="leaf"]').length).toBeGreaterThan(1);
    expect(hall.style.getPropertyValue("--hall-yaw")).toBe("90deg");
    // It is the held run's own hotels, not a live search: the opened door's sign names its hotel.
    expect(hall.querySelector('[data-door-index="1"]')).not.toBeNull();
    expect(copy.textContent).toContain("Hollow Pines 2");
  });

  it("takes the hall's remembered place and tilt, and fills the window when there is none", async () => {
    const box = document.createElement("div");
    box.style.setProperty("--hall-tilt-x", "0.25");
    box.getBoundingClientRect = () => ({ top: 60, left: 8, width: 900, height: 700, right: 908, bottom: 760, x: 8, y: 60, toJSON: () => ({}) });
    rememberHallBox(box);
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    await appears();
    const frame = overlay()?.querySelector<HTMLElement>('[data-part="frame"]') as HTMLElement;
    expect(overlay()).toHaveAttribute("data-boxed");
    expect(frame.style.getPropertyValue("--box-top")).toBe("60px");
    expect(frame.style.getPropertyValue("--box-width")).toBe("900px");
    expect(frame.style.getPropertyValue("--hall-tilt-x")).toBe("0.25");
  });

  it("ends when its last animation does, and the room is handed back", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    await appears();
    // The hall's own parts end their animations too; only the copy's own end is the move's end.
    fireEvent.animationEnd(overlay()?.querySelector('[data-part="eye"]') as HTMLElement);
    expect(overlay()).not.toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    fireEvent.animationEnd(overlay() as HTMLElement);
    await waitFor(() => expect(overlay()).toBeNull());
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });

  it("ends at the 1.6 s cap whatever happens: still there before it, gone within a beat after it", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app());
    const opened = performance.now();
    await open();
    await appears();
    expect(performance.now() - opened).toBeLessThan(WALK_IN_MAX_MS);
    expect(overlay()).not.toBeNull();
    // No animation ever ends in jsdom, so only the cap can end the move.
    await waitFor(() => expect(overlay()).toBeNull(), { timeout: WALK_IN_MAX_MS + 1500 });
    expect(performance.now() - opened).toBeGreaterThanOrEqual(WALK_IN_MAX_MS - 50);
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });

  it("is a cut under reduced motion: no frozen hall, and the room does not wait", async () => {
    state.view = REDUCED;
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    expect(screen.getByText("The room page")).toBeInTheDocument();
    expect(overlay()).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });

  it("is a cut when motion is turned down in the middle of the move", async () => {
    holdRun(heldRuns, heldRun(1));
    const { rerender } = render(app());
    await open();
    await appears();
    state.view = REDUCED;
    rerender(app());
    await waitFor(() => expect(overlay()).toBeNull());
  });

  it("draws nothing for a room reached with no held hall (a shared link, a reload): the room shows at once", async () => {
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    expect(screen.getByText("The room page")).toBeInTheDocument();
    expect(overlay()).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });

  it("draws nothing on browser history (POP), even with a held hall and a navigation state", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    expect(overlay()).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });

  it("falls back, with no frozen hall, when no run is held for the door that was opened", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open("Open a door that was not held");
    expect(screen.getByText("The room page")).toBeInTheDocument();
    expect(overlay()).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });

  it("falls back when the held run has expired", async () => {
    holdRun(heldRuns, heldRun(1, { startedAt: Date.now() - 24 * 60 * 60 * 1000 }));
    render(app());
    await open();
    expect(overlay()).toBeNull();
    expect(screen.getByTestId("moving")).toHaveTextContent("still");
  });
});

describe("HallStage: the move back to the hall", () => {
  it("plays the move in reverse over the room, and the step back waits for it", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    await appears();
    fireEvent.animationEnd(overlay() as HTMLElement);
    await waitFor(() => expect(overlay()).toBeNull());

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to the hall" })));
    expect(reversed).not.toBeNull();
    await appears();
    expect(overlay()).toHaveAttribute("data-direction", "out");
    expect(overlay()?.querySelector('[data-slot="hall"]')).toHaveAttribute("data-camera", "out");
    // Still on the room until the reverse move has ended.
    expect(screen.getByText("The room page")).toBeInTheDocument();
    fireEvent.animationEnd(overlay() as HTMLElement);
    // The step back is taken; the hall's own page is drawn, and then the frozen copy goes.
    await waitFor(() => expect(screen.getByText("The hall page")).toBeInTheDocument());
    await waitFor(() => expect(overlay()).toBeNull());
  });

  it("hands over to a new move when the guest goes in again before the reverse copy has gone", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    await appears();
    fireEvent.animationEnd(overlay() as HTMLElement);
    await waitFor(() => expect(overlay()).toBeNull());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to the hall" })));
    await appears();
    // The frames that would remove the reverse copy never come, as when the machine is busy.
    const frames = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    fireEvent.animationEnd(overlay() as HTMLElement);
    await waitFor(() => expect(screen.getByText("The hall page")).toBeInTheDocument());
    expect(overlay()).toHaveAttribute("data-direction", "out");
    await open();
    // One copy, and it is the new entry's move into the room, not the old move back.
    await waitFor(() => expect(document.querySelectorAll('[data-slot="held-hall"]')).toHaveLength(1));
    expect(overlay()).toHaveAttribute("data-direction", "in");
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    frames.mockRestore();
  });

  it("can be called off: the copy goes at once and the room stays", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to the hall" })));
    await appears();
    await act(async () => reversed?.cancel());
    await waitFor(() => expect(overlay()).toBeNull());
    expect(screen.getByText("The room page")).toBeInTheDocument();
  });

  it("is not offered with no held hall, and not at reduced motion", async () => {
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    expect(seen.stage?.reverse()).toBeNull();
    holdRun(heldRuns, heldRun(1));
    state.view = REDUCED;
    const second = render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    expect(seen.stage?.reverse()).toBeNull();
    second.unmount();
  });

  it("is not offered for a held run that is not this room's door", async () => {
    holdRun(heldRuns, heldRun(3));
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    expect(seen.stage?.reverse()).toBeNull();
  });

  it("starts one reverse move at a time", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    let first: HallReverse | null = null;
    let second: HallReverse | null = null;
    await act(async () => {
      first = seen.stage?.reverse() ?? null;
      second = seen.stage?.reverse() ?? null;
    });
    expect(first).not.toBeNull();
    expect(second).toBeNull();
  });
});

describe("HallStage: no side effects of its own (R07.5.9)", () => {
  it("holds no focus and issues no request while the frozen hall plays", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    await appears();
    const copy = overlay() as HTMLElement;
    expect(copy.contains(document.activeElement)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("does not touch another store: the held run it draws stays held", async () => {
    const mine = createHeldStore();
    expect(mine.entries.size).toBe(0);
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open();
    await appears();
    expect(heldRuns.entries.size).toBe(1);
  });
});
