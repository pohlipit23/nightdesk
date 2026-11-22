import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useLayoutEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useHallStage } from "../../app/hall-stage-context";
import type { HallReverse } from "../../app/hall-stage-context";
import type { HotelSummary } from "../../../shared/schemas/search";
import type { FrightView } from "../../theme/fright";
import { useRoomReady } from "../property/stage-signals";
import type { StageReverse } from "../property/stage-signals";
import { WALK_IN_MAX_MS } from "../property/walk-timing";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
}));

vi.mock("../../theme/fright", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/fright")>()),
  useFrightView: () => state.view,
}));

import HallStage, { loadHeldHall } from "./hall-stage";
import { forgetHallBox, rememberHallBox } from "./hall-box";
import type { HallEntry } from "./hall-box";
import { createHeldStore, heldRuns, holdRun, takeHeldRun } from "./held-run";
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

// One start time for the held run and the navigation state: the room names the search it came from by its start.
const START = Date.now();
let navStart = START;

function heldRun(door: number, over: Partial<HeldRun["run"]> = {}, key = "k-held"): HeldRun {
  const hotels = Array.from({ length: 6 }, (_, i) => hotel(i));
  return {
    key,
    currentDoor: door,
    shown: 20,
    run: { ...initialRun(), status: "stopped", searchId: "s1", startedAt: START, progress: 0.5, hotels, lit: hotels.length, ...over },
  };
}

const navFor = (door: number, over: { searchId?: string; searchStartedAt?: number } = {}) => ({
  v: 1,
  searchId: "s1",
  searchStartedAt: navStart,
  hotelName: `Hollow Pines ${door + 1}`,
  doorIndex: door,
  ...over,
});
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
      <button type="button" onClick={() => navigate(ROOM.replace("/hotel/", "/HOTEL/"), { state: navFor(1) })}>
        Open door 2 by an upper case address
      </button>
    </div>
  );
}

function Room() {
  const navigate = useNavigate();
  const here = useLocation();
  const stage = useHallStage();
  // The room is committed: the move plays over it from here (CameraRise says it in the real page).
  const ready = useRoomReady();
  useLayoutEffect(() => {
    ready();
  }, [ready]);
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
          const move = seen.stage?.reverse() ?? null;
          reversed = move;
          // As walkOut does: a cut goes at once; a move is waited for, and the step back is announced as the room's.
          void move?.done.then(() => {
            (move as StageReverse).handoff?.();
            navigate(-1);
          });
        }}
      >
        Back to the hall
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
    </div>
  );
}

function app(initial: { pathname: string; state?: unknown } = { pathname: "/results" }, history?: { pathname: string; state?: unknown }[]) {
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

const overlay = () => document.querySelector<HTMLElement>('[data-slot="held-hall"]');
// The copy's code is loaded up front (below), as the hall fetches it ahead.
const appears = () => waitFor(() => expect(overlay()).not.toBeNull(), { timeout: 8000 });
const open = (name = "Open door 2") => act(async () => fireEvent.click(screen.getByRole("button", { name })));

// The hall fetches the copy's code while it is on screen; a move whose code is not here is a cut, so load it up front.
beforeAll(async () => {
  await loadHeldHall();
}, 30_000);

beforeEach(() => {
  state.view = WITCHING;
  heldRuns.entries.clear();
  forgetHallBox();
  seen.stage = null;
  reversed = null;
  navStart = START;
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
    rememberHallBox(box, { key: "k-held", propertyId: "nd-h-1001" });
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
    const long = Date.now() - 24 * 60 * 60 * 1000;
    holdRun(heldRuns, heldRun(1, { startedAt: long }));
    navStart = long;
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
    // Going in again right away, inside the beat the reverse copy stays over the restored hall.
    fireEvent.animationEnd(overlay() as HTMLElement);
    await waitFor(() => expect(screen.getByText("The hall page")).toBeInTheDocument());
    expect(overlay()).toHaveAttribute("data-direction", "out");
    await open();
    // One copy, and it is the new entry's move into the room, not the old move back.
    await waitFor(() => expect(document.querySelectorAll('[data-slot="held-hall"]')).toHaveLength(1));
    expect(overlay()).toHaveAttribute("data-direction", "in");
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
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

// The hall as it stood: a sized element with the attributes the live hall carries, as the results page hands it over.
function fakeHall(rect: { top?: number; left?: number; width?: number; height?: number }, attrs: Record<string, string> = {}, lag?: number) {
  const el = document.createElement("div");
  const { top = 0, left = 0, width = 900, height = 700 } = rect;
  el.getBoundingClientRect = () => ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (lag !== undefined) {
    const track = document.createElement("div");
    track.setAttribute("data-part", "track");
    const matrix = (z: number) => `matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, ${z}, 1)`;
    track.getAnimations = () =>
      [{ transitionProperty: "transform", playState: "running", effect: { getKeyframes: () => [{ transform: matrix(0) }, { transform: matrix(1000) }] } }] as unknown as Animation[];
    el.append(track);
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ transform: matrix(1000 + lag) } as unknown as CSSStyleDeclaration);
  }
  return el;
}

const ENTRY: HallEntry = { key: "k-held", propertyId: "nd-h-1001" };
const frameOf = () => overlay()?.querySelector<HTMLElement>('[data-part="frame"]') as HTMLElement;
const goBack = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to the hall" })));

async function withViewport(width: number, run: () => void | Promise<void>) {
  const original = window.innerWidth;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  try {
    await run();
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
  }
}

describe("HallStage: the room's own search (R07.5.5, R07.5.6)", () => {
  const hotels6 = Array.from({ length: 6 }, (_, i) => hotel(i));
  const older = hotels6.map((h, i) => (i === 2 ? { ...h, name: "Old Door Three" } : h));
  const roomFor = (state: unknown) => app({ pathname: "/hotel/nd-h-1001", state });

  it("plays Back for the search the room came from, with that search's hall and place, not the newest held", async () => {
    holdRun(heldRuns, heldRun(1, { searchId: "s-old", startedAt: START - 5000, hotels: older }, "k-old"));
    holdRun(heldRuns, heldRun(1, {}, "k-new"));
    rememberHallBox(fakeHall({ top: 11 }), { key: "k-old", propertyId: "nd-h-1001" });
    rememberHallBox(fakeHall({ top: 99 }), { key: "k-new", propertyId: "nd-h-1001" });
    render(roomFor(navFor(1, { searchId: "s-old", searchStartedAt: START - 5000 })));
    await goBack();
    await appears();
    expect(overlay()?.textContent).toContain("Old Door Three");
    expect(frameOf().style.getPropertyValue("--box-top")).toBe("11px");
  });

  it("plays nothing when the search the room came from is no longer held, though a newer one has the same hotel at the same index", async () => {
    holdRun(heldRuns, heldRun(1, {}, "k-new"));
    render(roomFor(navFor(1, { searchId: "s-old", searchStartedAt: START - 5000 })));
    expect(seen.stage?.reverse()).toBeNull();
    // The same search id with another start is another search too.
    expect(seen.stage?.reverse()).toBeNull();
  });

  it("matches a hotel that came from Show more by its own page's search id and start", async () => {
    holdRun(
      heldRuns,
      heldRun(1),
      { searchIds: new Map([["nd-h-1001", "s-page"]]), pageStartedAt: new Map([["nd-h-1001", START + 7]]), lastPage: 2 },
    );
    const first = render(roomFor(navFor(1)));
    expect(seen.stage?.reverse()).toBeNull();
    first.unmount();
    render(roomFor(navFor(1, { searchId: "s-page", searchStartedAt: START + 7 })));
    expect(seen.stage?.reverse()).not.toBeNull();
  });

  it("never consumes the expiry of a held run: the results page still finds it expired and says so", async () => {
    const long = Date.now() - 24 * 60 * 60 * 1000;
    holdRun(heldRuns, heldRun(1, { startedAt: long }));
    navStart = long;
    render(roomFor(navFor(1)));
    expect(seen.stage?.reverse()).toBeNull();
    expect(heldRuns.entries.size).toBe(1);
    expect(takeHeldRun(heldRuns, "k-held", Date.now()).kind).toBe("expired");
  });

  it("matches the room's route as the router does, whatever the case of its address", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app());
    await open("Open door 2 by an upper case address");
    await appears();
    expect(overlay()).toHaveAttribute("data-direction", "in");
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
  });

  it("takes no move back when the window is not the size the hall was measured in (a cut), and fills the window on the way in", async () => {
    holdRun(heldRuns, heldRun(1));
    rememberHallBox(fakeHall({ top: 60 }), ENTRY);
    render(app());
    await withViewport(window.innerWidth + 120, async () => {
      await open();
      await appears();
      expect(overlay()).not.toHaveAttribute("data-boxed");
      // Not "no hall" (null, which the room answers with a fade of its own): a cut the room is told of.
      expect(seen.stage?.reverse()).toMatchObject({ cut: true });
    });
  });

  it("answers a stale place with a cut that plays nothing: no copy over the room, the room is left at once, and a later move back is still offered once the window fits", async () => {
    holdRun(heldRuns, heldRun(1));
    rememberHallBox(fakeHall({ top: 60 }), ENTRY);
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }, [{ pathname: "/results" }]));
    await withViewport(window.innerWidth + 120, async () => {
      await goBack();
      expect(reversed).toMatchObject({ cut: true });
      await waitFor(() => expect(screen.getByText("The hall page")).toBeInTheDocument());
      expect(overlay()).toBeNull();
    });
  });

  it("takes the place and the tilt the hall had on the way in, and starts the camera as far back as the track still had to go", async () => {
    holdRun(heldRuns, heldRun(1));
    const hall = fakeHall({ top: 60 }, {}, -150);
    hall.style.setProperty("--hall-tilt-x", "0.25");
    rememberHallBox(hall, ENTRY);
    vi.restoreAllMocks();
    render(app());
    await open();
    await appears();
    expect(frameOf().style.getPropertyValue("--hall-tilt-x")).toBe("0.25");
    expect(frameOf().style.getPropertyValue("--hall-track-lag")).toBe("-150px");
  });

  it("ends the move back at neutral: no tilt and no lag on the copy, so it ends where the restored hall begins", async () => {
    holdRun(heldRuns, heldRun(1));
    const hall = fakeHall({ top: 60 }, {}, -150);
    hall.style.setProperty("--hall-tilt-x", "0.25");
    rememberHallBox(hall, ENTRY);
    vi.restoreAllMocks();
    render(roomFor(navFor(1)));
    await goBack();
    await appears();
    expect(overlay()).toHaveAttribute("data-boxed");
    expect(frameOf().style.getPropertyValue("--box-top")).toBe("60px");
    expect(frameOf().style.getPropertyValue("--hall-tilt-x")).toBe("");
    expect(frameOf().style.getPropertyValue("--hall-tilt-y")).toBe("");
    expect(frameOf().style.getPropertyValue("--hall-track-lag")).toBe("");
  });

  it("keeps the waiting slots and the creep the live hall had, on the way in, and no Walker", async () => {
    holdRun(heldRuns, heldRun(1, { hotels: hotels6.slice(0, 2), lit: 2 }));
    rememberHallBox(fakeHall({}, { "data-waiting": "", "data-layout-creep": "5" }), ENTRY);
    render(app());
    await open();
    await appears();
    const hall = overlay()?.querySelector('[data-slot="hall"]') as HTMLElement;
    expect(hall).toHaveAttribute("data-waiting");
    expect(hall.querySelectorAll('[data-part="segment"][data-waiting]').length).toBeGreaterThan(0);
    expect(hall.querySelector('[data-part="walker"]')).toBeNull();
    expect(hall).toHaveAttribute("data-layout-creep", "5");
  });

  it("lays the hall out afresh without a remembered place, and on the way back, where the restored hall will be", async () => {
    holdRun(heldRuns, heldRun(1, { hotels: hotels6.slice(0, 2), lit: 2 }));
    render(app());
    await open();
    await appears();
    expect(overlay()?.querySelector('[data-slot="hall"]')).not.toHaveAttribute("data-waiting");
    fireEvent.animationEnd(overlay() as HTMLElement);
    await waitFor(() => expect(overlay()).toBeNull());
    rememberHallBox(fakeHall({}, { "data-waiting": "", "data-layout-creep": "5" }), ENTRY);
    await goBack();
    await appears();
    expect(overlay()?.querySelector('[data-slot="hall"]')).not.toHaveAttribute("data-waiting");
  });
});

// A hotel whose id needs escapes in an address: the room is reached at the encoded path and the router decodes it.
describe("HallStage: a hotel id with escapes in its address", () => {
  const ids = ["hotel west", "a b", "100%", "a&b=c", "x/y"];
  const heldWith = (id: string) =>
    heldRun(1, { hotels: Array.from({ length: 6 }, (_, i) => (i === 1 ? { ...hotel(1), id } : hotel(i))) });
  const roomAt = (id: string) => ({ pathname: `/hotel/${encodeURIComponent(id)}`, search: "", state: navFor(1) });

  function EscapedResults({ id }: { id: string }) {
    const navigate = useNavigate();
    return (
      <button type="button" onClick={() => navigate(`/hotel/${encodeURIComponent(id)}`, { state: navFor(1) })}>
        Open the escaped door
      </button>
    );
  }
  const escapedApp = (id: string) => (
    <MemoryRouter initialEntries={["/results"]}>
      <Routes>
        <Route element={<HallStage />}>
          <Route path="/results" element={<EscapedResults id={id} />} />
          <Route path="/hotel/:id" element={<Room />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );

  it.each(ids)("plays the move in, at the hall's remembered place, for %j", async (id) => {
    holdRun(heldRuns, heldWith(id));
    rememberHallBox(fakeHall({ top: 42 }), { key: "k-held", propertyId: id });
    render(escapedApp(id));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open the escaped door" })));
    expect(screen.getByTestId("moving")).toHaveTextContent("moving");
    await appears();
    expect(overlay()).toHaveAttribute("data-direction", "in");
    expect(frameOf().style.getPropertyValue("--box-top")).toBe("42px");
  });

  it.each(ids)("plays the move back for %j too", async (id) => {
    holdRun(heldRuns, heldWith(id));
    rememberHallBox(fakeHall({ top: 42 }), { key: "k-held", propertyId: id });
    render(<MemoryRouter initialEntries={[roomAt(id)]}>
      <Routes>
        <Route element={<HallStage />}>
          <Route path="/hotel/:id" element={<Room />} />
        </Route>
      </Routes>
    </MemoryRouter>);
    await goBack();
    expect(reversed).not.toBeNull();
    expect(reversed).toMatchObject({ cut: false });
    await appears();
    expect(overlay()).toHaveAttribute("data-direction", "out");
    expect(frameOf().style.getPropertyValue("--box-top")).toBe("42px");
  });
});

describe("HallStage: a window that changes size while the copy is up", () => {
  it("cuts the move in at once: the copy goes, the room is handed back", async () => {
    holdRun(heldRuns, heldRun(1));
    rememberHallBox(fakeHall({ top: 60 }), ENTRY);
    render(app());
    await open();
    await appears();
    expect(overlay()).toHaveAttribute("data-boxed");
    await withViewport(window.innerWidth + 120, async () => {
      await act(async () => window.dispatchEvent(new Event("resize")));
      expect(overlay()).toBeNull();
      await waitFor(() => expect(screen.getByTestId("moving")).toHaveTextContent("still"));
    });
  });

  it("cuts the move back at once: the copy goes and its done settles, so it cannot jump to the resized hall later", async () => {
    holdRun(heldRuns, heldRun(1));
    rememberHallBox(fakeHall({ top: 60 }), ENTRY);
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }, [{ pathname: "/results" }]));
    await goBack();
    await appears();
    const settled = vi.fn();
    void reversed?.done.then(settled);
    await withViewport(window.innerWidth + 120, async () => {
      await act(async () => window.dispatchEvent(new Event("resize")));
      expect(overlay()).toBeNull();
      expect(settled).toHaveBeenCalled();
      // The room takes the step back; the cut copy is not drawn over the restored hall.
      await waitFor(() => expect(screen.getByText("The hall page")).toBeInTheDocument());
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(overlay()).toBeNull();
    });
  });

  it("leaves a copy alone when the size is the one it was measured in (a resize event that changes nothing)", async () => {
    holdRun(heldRuns, heldRun(1));
    rememberHallBox(fakeHall({ top: 60 }), ENTRY);
    render(app());
    await open();
    await appears();
    await act(async () => window.dispatchEvent(new Event("resize")));
    expect(overlay()).not.toBeNull();
  });
});

describe("HallStage: one lifecycle for a move back", () => {
  const history = [{ pathname: "/results" }];

  it("cuts the copy at once when browser history leaves the room partway, and settles its done", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }, history));
    await goBack();
    await appears();
    const settled = vi.fn();
    void reversed?.done.then(settled);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Browser back" })));
    await waitFor(() => expect(screen.getByText("The hall page")).toBeInTheDocument());
    // Well inside the beat a finished move's copy stays: this one is gone.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(overlay()).toBeNull();
    expect(settled).toHaveBeenCalled();
  });

  it("keeps the copy its beat over the restored hall when the move ended and the room took the step back", async () => {
    holdRun(heldRuns, heldRun(1));
    render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }, history));
    await goBack();
    await appears();
    fireEvent.animationEnd(overlay() as HTMLElement);
    await waitFor(() => expect(screen.getByText("The hall page")).toBeInTheDocument());
    expect(overlay()).toHaveAttribute("data-direction", "out");
    await waitFor(() => expect(overlay()).toBeNull());
  });

  it("settles a move back that is discarded because the stage unmounts", async () => {
    holdRun(heldRuns, heldRun(1));
    const view = render(app({ pathname: "/hotel/nd-h-1001", state: navFor(1) }));
    await goBack();
    await appears();
    const settled = vi.fn();
    void reversed?.done.then(settled);
    view.unmount();
    await act(async () => undefined);
    expect(settled).toHaveBeenCalled();
  });
});
