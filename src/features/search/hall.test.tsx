import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HotelSummary } from "../../../shared/schemas/search";
import { CELL_H, MAX_TALLY_MARKS, tallyBox } from "../../components/raked-strokes";
import type { FrightView } from "../../theme/fright";
import { mark } from "../../theme/tokens";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
}));

vi.mock("../../theme/fright", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/fright")>()),
  useFrightView: () => state.view,
}));

import { doorSideOf } from "../../lib/handoff/door-signal";
import { waitingStatus } from "./copy";
import Hall from "./hall";
import HallControls from "./hall-controls";
import type { SearchStatus } from "./types";
import { HallCameraContext, HallFrozenLayoutContext } from "./hall-camera";
import type { FrozenLayout } from "./hall-camera";
import { walkerStop, WAITING_DOORS } from "./waiting-doors";
import {
  CAMERA_YAW_DEG,
  CLAW_DOOR_1,
  CLAW_DOOR_6,
  DOORS_AHEAD,
  DOORS_BEHIND,
  EYE_MAX,
  EYE_MIN,
  CREEP_HEAD_START,
  CREEP_STEP,
  FIGURE_NEAREST,
  KNOB_SIZE,
  KNOB_X_LEFT,
  KNOB_X_RIGHT,
  KNOB_Y,
  PLATE_H,
  PLATE_W,
  PLATE_X,
  PLATE_Y,
} from "./hall-geometry";
import type { Placement } from "./hall-geometry";
import { statusLine } from "./hotel-text";
import { figureDepth, hallLayout, sceneryFor, witchingHeadStart } from "./scenery-plan";
import type { HallProps } from "./types";

const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
// What the page shows at Lights On: the hall is not shown there, and if it were, it draws no scenery extras.
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };

afterEach(() => {
  state.view = WITCHING;
  vi.useRealTimers();
});

// The doors the Witching Hour hall draws for a hall of `count` doors with the guest at `current`, from the
// real layout rules (head start included), so a test of the plain geometry does not hard-code their numbers.
function drawnWindow(count: number, current: number) {
  const creep = witchingHeadStart({ doorCount: count, current });
  const { ahead } = hallLayout({ doorCount: count, current, creep });
  const first = Math.max(0, current - DOORS_BEHIND);
  const last = Math.min(count - 1, current + ahead);
  return { first, last, ahead, indices: Array.from({ length: last - first + 1 }, (_, k) => first + k) };
}
const drawnDoors = (root: HTMLElement) =>
  [...root.querySelectorAll('[data-kind="door"]')].map((s) => Number((s as HTMLElement).style.getPropertyValue("--i")));
const figureDepthOf = (root: HTMLElement) =>
  Number((root.querySelector('[data-part="figure"]') as HTMLElement).style.getPropertyValue("--figure"));

const hotel = (i: number, rated = true): HotelSummary => ({
  id: `nd-h-${1000 + i}`,
  name: `Hollow Pines ${i + 1}`,
  stars: 4,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: rated ? { overall: 8.6, count: 412 } : null,
  nights: 3,
  total: { amount: 41200 + i * 100, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});
const hotels = (n: number) => Array.from({ length: n }, (_, i) => hotel(i, i !== 2));

function renderHall(overrides: Partial<HallProps> = {}) {
  const list = overrides.hotels ?? hotels(7);
  const current = overrides.current === undefined ? (list.length ? 0 : null) : overrides.current;
  const props: HallProps = {
    hotels: list,
    lit: list.length,
    current,
    status: "complete",
    statusLine: current === null ? "Searching for hotels" : statusLine(current, list.length, list[current] as HotelSummary),
    listFocused: false,
    opened: null,
    cut: false,
    progress: 0,
    searchKey: "k1",
    nights: 3,
    canShowMore: false,
    onShowMore: vi.fn(() => Promise.resolve()),
    onWalkTo: vi.fn(),
    onOpen: vi.fn(),
    ...overrides,
  };
  const utils = render(<Hall {...props} />);
  const root = utils.container.querySelector('[data-slot="hall"]') as HTMLElement;
  const view = root.querySelector('[data-part="view"]') as HTMLElement;
  const rerender = (next: Partial<HallProps>) => {
    Object.assign(props, next);
    utils.rerender(<Hall {...props} />);
  };
  return { ...utils, props, root, view, rerender };
}

const leaf = (root: HTMLElement, index: number) => root.querySelector(`[data-door-index="${index}"]`) as HTMLElement;
const segmentOf = (el: Element) => el.closest('[data-part="segment"]') as HTMLElement;
const segmentIndex = (el: Element) => Number(segmentOf(el).style.getPropertyValue("--i"));

describe("Hall", () => {
  it("draws six shut waiting doors, and no sign, plate or lit lamp, before the first hotel", () => {
    const { root } = renderHall({ hotels: [], current: null, lit: 0, status: "searching" });
    expect(root.querySelectorAll('[data-part="leaf"]')).toHaveLength(6);
    expect(root.querySelectorAll('[data-part="segment"][data-waiting]')).toHaveLength(6);
    expect(root.querySelectorAll('[data-part="sign"]')).toHaveLength(0);
    expect(root.querySelectorAll('[data-part="plate"]')).toHaveLength(0);
    expect(root.querySelectorAll('[data-part="lamp"][data-lit]')).toHaveLength(0);
    expect(screen.getByText("Searching for hotels")).toBeInTheDocument();
  });

  it("draws no door, sign or lamp before the first hotel once the search is over with none", () => {
    const { root } = renderHall({ hotels: [], current: null, lit: 0, status: "empty", statusLine: "0 hotels found" });
    expect(root.querySelectorAll('[data-part="leaf"]')).toHaveLength(0);
    expect(root.querySelectorAll('[data-part="sign"]')).toHaveLength(0);
    expect(root.querySelectorAll('[data-part="lamp"]')).toHaveLength(0);
    expect(root.querySelector('[data-part="walker"]')).toBeNull();
  });

  it("lights exactly `lit` lamps, one per door, with the mouth sconce present and not a lamp", () => {
    const { root } = renderHall({ hotels: hotels(12), lit: 3 });
    const drawn = drawnWindow(12, 0).indices;
    expect(root.querySelectorAll('[data-part="lamp"]')).toHaveLength(drawn.length);
    expect(root.querySelectorAll('[data-part="lamp"][data-lit]')).toHaveLength(drawn.filter((i) => i < 3).length);
    expect(drawn.filter((i) => i < 3)).toHaveLength(3);
    const sconce = root.querySelector('[data-part="sconce"]') as HTMLElement;
    expect(sconce).not.toBeNull();
    expect(sconce.closest('[data-part="lamp"]')).toBeNull();
    expect(segmentOf(sconce).dataset.kind).toBe("mouth");
    for (const lamp of root.querySelectorAll('[data-part="lamp"]')) expect(lamp.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows one blade sign per door with the name, the total and the rating when present", () => {
    const { root } = renderHall();
    const signs = [...root.querySelectorAll('[data-part="sign"]')].map((s) =>
      [...s.children].map((line) => (line.textContent ?? "").replace(/\s+/g, " ")),
    );
    expect(signs[0]).toEqual(["Hollow Pines 1", "from USD 412", "rated 8.6"]);
    expect(signs[2]).toEqual(["Hollow Pines 3", "from USD 414"]);
    expect(root.querySelector('[data-door-index="0"] [data-part="plate"]')?.textContent).toBe("1");
  });

  it("never says left, sold out or unavailable", () => {
    const { root } = renderHall({ hotels: hotels(9), current: 8 });
    expect(root.textContent).not.toMatch(/\b(left|sold out|unavailable)\b/i);
  });

  it("renders the three Buttons with their names, and reasons for the disabled ones", () => {
    const { rerender } = renderHall({ current: 0 });
    const back = screen.getByRole("button", { name: "Step back, previous hotel" });
    const open = screen.getByRole("button", { name: "Open the door, view this hotel" });
    const next = screen.getByRole("button", { name: "Walk on, next hotel" });
    expect(back).toHaveTextContent("Step back");
    expect(open).toHaveTextContent("Open the door");
    expect(next).toHaveTextContent("Walk on");
    expect(back).toHaveAttribute("aria-disabled", "true");
    expect(back).toHaveAccessibleDescription("This is the first door.");
    expect(screen.getByText("This is the first door.")).toBeVisible();
    expect(next).not.toHaveAttribute("aria-disabled", "true");

    rerender({ current: 6, statusLine: "Door 7 of 7." });
    expect(screen.getByRole("button", { name: "Walk on, next hotel" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Walk on, next hotel" })).toHaveAccessibleDescription("This is the last door.");
    expect(screen.getByRole("button", { name: "Step back, previous hotel" })).not.toHaveAttribute("aria-disabled", "true");

    // (amended 2026-12-01, R04.11.4) With no door the reason follows the search: still answering while it runs,
    // the no-results line once it is over with none. "No doors yet." is gone.
    rerender({ hotels: [], lit: 0, current: null, status: "searching", statusLine: waitingStatus(0) });
    for (const name of ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAccessibleDescription("The hotels are still answering.");
    }
    expect(screen.getByText("The hotels are still answering.")).toBeVisible();
    rerender({ status: "complete", statusLine: "No hotels found" });
    for (const name of ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"]) {
      expect(screen.getByRole("button", { name })).toHaveAccessibleDescription("No hotels found for these dates.");
    }
    expect(screen.queryByText("No doors yet.")).toBeNull();
  });

  it("names the reason for an empty hall by where the search stands (R04.11.4, amended 2026-12-01)", () => {
    const open = () => screen.getByRole("button", { name: "Open the door, view this hotel" });
    const { rerender } = renderHall({ hotels: [], lit: 0, current: null, status: "empty", statusLine: "No hotels found" });
    expect(open()).toHaveAccessibleDescription("No hotels found for these dates.");
    rerender({ filtered: true });
    expect(open()).toHaveAccessibleDescription("No hotels match these dates and filters.");
    for (const status of ["stopped", "timed_out", "error"] as const) {
      rerender({ status, filtered: false });
      expect(open()).toHaveAccessibleDescription("The search ended before any hotel answered.");
    }
  });

  it("keeps the same three Buttons, and focus on them, when the first door lands", () => {
    const { rerender } = renderHall({ hotels: [], lit: 0, current: null, status: "searching", statusLine: waitingStatus(0) });
    const before = ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"].map((name) => screen.getByRole("button", { name }));
    const open = before[1] as HTMLElement;
    act(() => open.focus());
    rerender({ hotels: hotels(1), lit: 1, current: 0, statusLine: waitingStatus(1) });
    const after = ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"].map((name) => screen.getByRole("button", { name }));
    expect(after).toEqual(before);
    expect(document.activeElement).toBe(open);
    expect(open).not.toHaveAttribute("aria-disabled", "true");
    expect(open).not.toHaveAccessibleDescription();
  });

  it("walks and opens through the Buttons", () => {
    const { props } = renderHall({ current: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Walk on, next hotel" }));
    expect(props.onWalkTo).toHaveBeenLastCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: "Step back, previous hotel" }));
    expect(props.onWalkTo).toHaveBeenLastCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: "Open the door, view this hotel" }));
    expect(props.onOpen).toHaveBeenCalledWith(2);
  });

  it("offers Show more hotels at the last shown door, and Walk on brings more doors in", async () => {
    const { props, rerender } = renderHall({ current: 3, canShowMore: true });
    expect(screen.queryByRole("button", { name: "Show more hotels" })).toBeNull();
    rerender({ current: 6 });
    fireEvent.click(screen.getByRole("button", { name: "Show more hotels" }));
    expect(props.onShowMore).toHaveBeenCalledTimes(1);
    await act(async () => {});
    const next = screen.getByRole("button", { name: "Walk on, next hotel" });
    expect(next).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(next);
    expect(props.onShowMore).toHaveBeenCalledTimes(2);
    expect(props.onWalkTo).not.toHaveBeenCalled();
  });

  it("walks on at Arrow Up and steps back at Arrow Down from the view or the bar", () => {
    const { props, view, rerender } = renderHall({ current: 3 });
    fireEvent.keyDown(view, { key: "ArrowUp" });
    expect(props.onWalkTo).toHaveBeenLastCalledWith(4);
    fireEvent.keyDown(screen.getByRole("button", { name: "Walk on, next hotel" }), { key: "ArrowDown" });
    expect(props.onWalkTo).toHaveBeenLastCalledWith(2);

    rerender({ current: 0 });
    (props.onWalkTo as ReturnType<typeof vi.fn>).mockClear();
    const down = fireEvent.keyDown(view, { key: "ArrowDown" });
    expect(down).toBe(true);
    expect(props.onWalkTo).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(view, { key: "ArrowUp" })).toBe(false);
  });

  it("routes clicks: the current door opens, another door walks there, elsewhere walks on", () => {
    const { props, root, view } = renderHall({ hotels: hotels(12), current: 1 });
    const other = drawnWindow(12, 1).last;
    expect(other).toBeGreaterThan(2);
    fireEvent.click(leaf(root, 1).querySelector('[data-part="knob"]') as HTMLElement);
    expect(props.onOpen).toHaveBeenCalledWith(1);
    fireEvent.click(leaf(root, other));
    expect(props.onWalkTo).toHaveBeenLastCalledWith(other);
    fireEvent.click(view.querySelector('[data-part="floor"]') as HTMLElement);
    expect(props.onWalkTo).toHaveBeenLastCalledWith(2);
  });

  it("walks on at a vertical swipe up and steps back at a swipe down on the view, respecting frozen, threshold and waiting doors", () => {
    const swipe = (target: Element, start: [number, number], end: [number, number]) => {
      fireEvent.touchStart(target, { touches: [{ identifier: 1, clientX: start[0], clientY: start[1] }] });
      fireEvent.touchEnd(target, { changedTouches: [{ identifier: 1, clientX: end[0], clientY: end[1] }] });
    };

    const { props, root, view, rerender } = renderHall({ current: 2, canShowMore: true });
    // Swipe up walks forward.
    swipe(view, [160, 300], [165, 240]);
    expect(props.onWalkTo).toHaveBeenLastCalledWith(3);
    // Swipe down steps back.
    swipe(view, [160, 200], [156, 265]);
    expect(props.onWalkTo).toHaveBeenLastCalledWith(1);

    // Small vertical movement or primarily horizontal drag does not walk; normal door click still works.
    vi.mocked(props.onWalkTo).mockClear();
    swipe(view, [160, 300], [160, 270]);
    swipe(view, [100, 300], [180, 250]);
    expect(props.onWalkTo).not.toHaveBeenCalled();
    // Wait out click guard is not triggered because neither gesture swiped; tap + click still opens current door.
    const { props: tapProps, root: tapRoot, unmount: unmountTap } = renderHall({ current: 1 });
    swipe(leaf(tapRoot, 1), [120, 200], [122, 195]);
    fireEvent.click(leaf(tapRoot, 1));
    expect(tapProps.onOpen).toHaveBeenCalledWith(1);
    unmountTap();

    // At the last door with more available, swipe up brings more doors in.
    rerender({ current: 6, canShowMore: true });
    swipe(view, [160, 300], [160, 220]);
    expect(props.onShowMore).toHaveBeenCalledTimes(1);

    // Once a door is opened (frozen), swipes are ignored.
    vi.mocked(props.onWalkTo).mockClear();
    vi.mocked(props.onShowMore).mockClear();
    rerender({ current: 2, opened: 2 });
    swipe(view, [160, 300], [160, 220]);
    swipe(view, [160, 200], [160, 280]);
    expect(props.onWalkTo).not.toHaveBeenCalled();
    expect(props.onShowMore).not.toHaveBeenCalled();

    // Waiting door leaf does not trigger swipe navigation.
    const waiting = renderHall({ hotels: hotels(2), lit: 2, current: 0, status: "searching" });
    const waitingLeaf = waiting.root.querySelector('[data-part="segment"][data-waiting] [data-part="leaf"]') as HTMLElement;
    swipe(waitingLeaf, [160, 300], [160, 220]);
    expect(waiting.props.onWalkTo).not.toHaveBeenCalled();
    expect(waiting.props.onOpen).not.toHaveBeenCalled();
    waiting.unmount();
    expect(root).toBeInTheDocument();
  });

  it("ignores every input once a door is opened, and marks the opened leaf", () => {
    const { props, root, view } = renderHall({ current: 1, opened: 1 });
    expect(leaf(root, 1)).toHaveAttribute("data-opening");
    fireEvent.click(leaf(root, 1));
    fireEvent.click(leaf(root, 3));
    fireEvent.click(view);
    fireEvent.keyDown(view, { key: "ArrowUp" });
    for (const name of ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(props.onWalkTo).not.toHaveBeenCalled();
  });

  it("keeps the scene aria-hidden with no focusable descendant but itself", () => {
    const { view } = renderHall();
    expect(view).toHaveAttribute("aria-hidden", "true");
    expect(view.tabIndex).toBe(-1);
    const focusable = view.querySelectorAll("a[href], button, input, select, textarea, [tabindex], [contenteditable]");
    expect(focusable).toHaveLength(0);
  });

  it("has a narrow tap target out of the tab order that opens the current door", () => {
    const { props, root } = renderHall({ current: 1 });
    const tap = root.querySelector('[data-part="tap"]') as HTMLElement;
    expect(tap).toHaveAttribute("aria-hidden", "true");
    expect(tap.tabIndex).toBe(-1);
    expect(tap).toHaveTextContent("Open door 2");
    expect(tap).toHaveAttribute("data-side", "right");
    fireEvent.click(tap);
    expect(props.onOpen).toHaveBeenCalledWith(1);
  });

  it("draws at most DOORS_BEHIND + 1 + DOORS_AHEAD door segments", () => {
    const { root } = renderHall({ hotels: hotels(30), current: 12 });
    const drawn = drawnDoors(root);
    expect(drawn.length).toBeLessThanOrEqual(DOORS_BEHIND + 1 + DOORS_AHEAD);
    // One door behind the current one, then as many ahead as the figure's head start leaves room for.
    expect(drawn).toEqual(drawnWindow(30, 12).indices);
    expect(drawn[0]).toBe(11);
    expect(drawn).toContain(12);
    expect(Math.max(...drawn)).toBeLessThanOrEqual(12 + DOORS_AHEAD);
  });

  it("marks the current door and the list focus ring, and cuts on restore", () => {
    const { root, rerender } = renderHall({ current: 2, listFocused: true, cut: true });
    expect(root).toHaveAttribute("data-list-focus");
    expect(root).toHaveAttribute("data-cut");
    expect(segmentIndex(root.querySelector("[data-current]") as Element)).toBe(2);
    rerender({ listFocused: false, cut: false });
    expect(root).not.toHaveAttribute("data-list-focus");
    expect(root).not.toHaveAttribute("data-cut");
  });

  it("runs no animations under reduced motion", () => {
    state.view = REDUCED;
    const { root } = renderHall();
    expect(root.getAnimations({ subtree: true })).toEqual([]);
  });

  it("puts claw marks only on the leaves of doors 1 and 6, apart from the plate, knob and sign", () => {
    // The head start keeps door 6 out of sight from the first door, so the guest sees it from door 5 on.
    const clawed = new Set<number>();
    for (const current of [0, 4]) {
      const { root, unmount } = renderHall({ hotels: hotels(8), current });
      const claws = [...root.querySelectorAll('[data-slot="claw-marks"]')];
      const doors = claws.map((c) => Number((c.closest("[data-door-index]") as HTMLElement).dataset.doorIndex));
      expect(doors).toEqual(drawnWindow(8, current).indices.filter((i) => i === 0 || i === 5));
      for (const door of doors) clawed.add(door);
      for (const claw of claws) {
        expect(claw.getAttribute("aria-hidden")).toBe("true");
        expect(claw.closest('[data-part="plate"], [data-part="knob"], [data-part="sign"]')).toBeNull();
      }
      unmount();
    }
    expect([...clawed].sort((a, b) => a - b)).toEqual([0, 5]);

    // In leaf pixels, the claw's box (with its rotation's reach) clears the plate and the knob.
    const height = Number.parseFloat(mark["--nd-mark-4"]);
    const box = tallyBox(4);
    const width = (box.width * height) / CELL_H;
    const tall = (box.height * height) / CELL_H;
    const reach = (p: Placement) => {
      const a = (Math.abs(p.rotateDeg) * Math.PI) / 180;
      const w = width * Math.cos(a) + tall * Math.sin(a);
      return { x1: p.x - tall * Math.sin(a), x2: p.x + w, y1: p.y - width * Math.sin(a), y2: p.y + tall * Math.cos(a) + width * Math.sin(a) };
    };
    const overlaps = (a: { x1: number; x2: number; y1: number; y2: number }, b: typeof a) =>
      a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
    const plate = { x1: PLATE_X, x2: PLATE_X + PLATE_W, y1: PLATE_Y, y2: PLATE_Y + PLATE_H };
    const knob = (x: number) => ({ x1: x, x2: x + KNOB_SIZE, y1: KNOB_Y, y2: KNOB_Y + KNOB_SIZE });
    // Door 1 is on the left (knob at the left edge), door 6 on the right.
    expect(overlaps(reach(CLAW_DOOR_1), plate)).toBe(false);
    expect(overlaps(reach(CLAW_DOOR_1), knob(KNOB_X_LEFT))).toBe(false);
    expect(overlaps(reach(CLAW_DOOR_6), plate)).toBe(false);
    expect(overlaps(reach(CLAW_DOOR_6), knob(KNOB_X_RIGHT))).toBe(false);
  });

  it("has no claw marks on door 6 when there are fewer than six doors", () => {
    const { root } = renderHall({ hotels: hotels(5) });
    expect(root.querySelectorAll('[data-slot="claw-marks"]')).toHaveLength(1);
  });

  it("tallies the nights of the stay on the walls, and none above MAX_TALLY_MARKS", () => {
    // The tallies hang opposite doors 1 and 5; the head start shows door 5 from door 4 on, not from door 1.
    const talliesAt = (current: number) => {
      const { root, unmount } = renderHall({ hotels: hotels(7), current, nights: 3 });
      const tallies = [...root.querySelectorAll('[data-part="tally"]')];
      expect(tallies.map(segmentIndex)).toEqual(drawnWindow(7, current).indices.filter((i) => sceneryFor(i, 7, 3).wall === "tally"));
      for (const tally of tallies) {
        expect(tally.querySelector('[data-slot="raked-value"]')?.textContent).toBe("3");
        expect(tally.closest('[data-part="wall"]')).not.toHaveAttribute("data-hole");
      }
      const at = tallies.map(segmentIndex);
      unmount();
      return at;
    };
    expect(talliesAt(0)).toEqual([0]);
    expect(talliesAt(3)).toEqual([4]);
    const { root, rerender } = renderHall({ hotels: hotels(7), current: 0, nights: 3 });
    rerender({ nights: MAX_TALLY_MARKS + 1 });
    expect(root.querySelectorAll('[data-part="tally"]')).toHaveLength(0);
    expect(root.textContent).not.toContain(String(MAX_TALLY_MARKS + 1));
  });

  it("keeps wall pieces off the door's own wall", () => {
    const { root } = renderHall({ hotels: hotels(7) });
    for (const piece of root.querySelectorAll('[data-part="hand"], [data-part="tear"], [data-part="tally"]')) {
      expect(piece.closest('[data-part="wall"]')).not.toHaveAttribute("data-hole");
      expect(piece.closest('[data-part="leaf"]')).toBeNull();
    }
  });

  it("sets the slump by door 6, or in the first tail segment with fewer doors", () => {
    const many = renderHall({ hotels: hotels(8), current: 0 });
    expect(segmentIndex(many.root.querySelector('[data-part="slump"]') as Element)).toBe(5);
    many.unmount();
    const few = renderHall({ hotels: hotels(3), current: 0 });
    const slump = few.root.querySelector('[data-part="slump"]') as Element;
    expect(segmentIndex(slump)).toBe(3);
    expect(segmentOf(slump).dataset.kind).toBe("tail");
  });

  it("shows the figure with its two eyes, lit within the range, and the Lights On view draws no figure", () => {
    const witching = renderHall();
    expect(witching.root.querySelector('[data-part="figure"]')).not.toBeNull();
    expect(witching.root.querySelector('[data-scenery="changing"]')).not.toBeNull();
    expect(witching.root.querySelectorAll('[data-part="figure-eyes"] circle')).toHaveLength(2);
    const eyes = Number((witching.root.querySelector('[data-part="figure"]') as HTMLElement).style.getPropertyValue("--figure-eyes"));
    expect(eyes).toBeGreaterThanOrEqual(EYE_MIN);
    expect(eyes).toBeLessThanOrEqual(EYE_MAX);
    expect(witching.root.querySelectorAll('[data-part="figure-glint"] circle')).toHaveLength(2);
    witching.unmount();

    state.view = LIGHTS_ON;
    const plain = renderHall();
    expect(plain.root.querySelector('[data-part="figure"]')).toBeNull();
    expect(plain.root.querySelector('[data-part="figure-eyes"]')).toBeNull();
  });

  // Amended 2026-11-21 (owner UAT): the figure stands nearer from the first door, as the hall always starts at Witching Hour.
  it("brings the figure nearer from the first door, with the fog and the drawn doors stopping short of it", () => {
    const depth = (root: HTMLElement, part: string, prop: string) =>
      Number((root.querySelector(`[data-part="${part}"]`) as HTMLElement).style.getPropertyValue(prop));
    const drawn = drawnDoors;
    // The plain hall (no head start): nine doors, the figure and the fog at the far end.
    const plainLayout = hallLayout({ doorCount: 12, current: 0, creep: 0 });
    expect(plainLayout.ahead).toBe(DOORS_AHEAD);
    const plainFigure = figureDepth({ doorCount: 12, current: 0, creep: 0 });

    const witching = renderHall({ hotels: hotels(12) });
    const headStart = witchingHeadStart({ doorCount: 12, current: 0 });
    expect(headStart).toBeGreaterThan(0);
    const layout = hallLayout({ doorCount: 12, current: 0, creep: headStart });
    const figure = depth(witching.root, "figure", "--figure");
    expect(figure).toBeCloseTo(layout.figure, 9);
    expect(figure).toBeLessThan(plainFigure);
    expect(depth(witching.root, "fog", "--fog")).toBeCloseTo(layout.fog, 9);
    expect(depth(witching.root, "fog", "--fog")).toBeLessThan(plainLayout.fog);
    expect(depth(witching.root, "fog", "--fog")).toBeGreaterThan(figure);
    const doors = drawn(witching.root);
    expect(doors).toEqual(drawnWindow(12, 0).indices);
    expect(doors.length).toBeLessThan(DOORS_AHEAD + 1);
    expect(Math.max(...doors) + 1).toBeLessThan(figure);
    const lamp = witching.root.querySelector('[data-part="dying-lamp"]') as HTMLElement;
    expect(lamp).not.toBeNull();
    expect(lamp.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(lamp.closest('[data-part="segment"]')).toBeNull();
    expect(Number(lamp.style.getPropertyValue("--lamp-at"))).toBeGreaterThan(Math.max(...doors) + 1);
    expect(Number(lamp.style.getPropertyValue("--lamp-at"))).toBeLessThan(figure);
    expect(lamp).not.toHaveAttribute("data-still");
    // The corridor runs on, dark and doorless, through the segments of the doors it hides; the fog hides the rest.
    const gaps = [...witching.root.querySelectorAll('[data-kind="gap"]')].map((s) => Number((s as HTMLElement).style.getPropertyValue("--i")));
    expect(gaps[0]).toBe(Math.max(...doors) + 1);
    expect(gaps).toEqual(Array.from({ length: DOORS_AHEAD - Math.max(...doors) }, (_, k) => Math.max(...doors) + 1 + k));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(DOORS_AHEAD);
    for (const gap of witching.root.querySelectorAll('[data-kind="gap"]')) {
      expect(gap.querySelector('[data-part="lamp"], [data-door-index]')).toBeNull();
    }
    witching.unmount();

    // The Lights On view draws the plain hall: all nine doors, no dying lamp, no doorless stretch.
    state.view = LIGHTS_ON;
    const plain = renderHall({ hotels: hotels(12) });
    expect(drawn(plain.root)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(plain.root.querySelector('[data-part="dying-lamp"]')).toBeNull();
    expect(plain.root.querySelector('[data-kind="gap"]')).toBeNull();
  });

  it("keeps the dying lamp lit and still under reduced motion", () => {
    state.view = { ...WITCHING, motion: "reduced" };
    const { root } = renderHall({ hotels: hotels(12) });
    expect(root.querySelector('[data-part="dying-lamp"]')).toHaveAttribute("data-still");
  });

  it("draws the plain hall, with no head start and no figure, when the view goes to Lights On after a creep", () => {
    vi.useFakeTimers();
    const { root, rerender } = renderHall({ hotels: hotels(12) });
    const start = figureDepthOf(root);
    act(() => vi.advanceTimersByTime(5500));
    expect(figureDepthOf(root)).toBeLessThan(start);
    state.view = LIGHTS_ON;
    rerender({});
    expect(root.querySelector('[data-part="figure"]')).toBeNull();
    expect(root.querySelector('[data-part="dying-lamp"]')).toBeNull();
    expect(drawnDoors(root)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(root.querySelector('[data-kind="gap"]')).toBeNull();
  });

  it("cuts when the view moves between Lights On and Witching Hour, so the figure and the fog move together", () => {
    vi.useFakeTimers();
    const { root, rerender } = renderHall({ hotels: hotels(12) });
    expect(root).not.toHaveAttribute("data-cut");
    state.view = LIGHTS_ON;
    rerender({});
    expect(root).toHaveAttribute("data-cut");
    act(() => vi.advanceTimersByTime(1000));
    expect(root).not.toHaveAttribute("data-cut");
    state.view = WITCHING;
    rerender({});
    expect(root).toHaveAttribute("data-cut");
  });

  it("starts the figure at the head start, never nearer than FIGURE_NEAREST, also in a short hall", () => {
    for (const [count, current] of [[12, 0], [30, 12], [5, 0], [3, 2], [1, 0]] as const) {
      const { root, unmount } = renderHall({ hotels: hotels(count), current });
      const figure = figureDepthOf(root);
      const headStart = witchingHeadStart({ doorCount: count, current });
      expect(figure).toBeCloseTo(figureDepth({ doorCount: count, current, creep: headStart }), 9);
      // The head start never carries it past FIGURE_NEAREST ahead of the guest; a hall too short for that keeps it where it stood.
      const plain = figureDepth({ doorCount: count, current, creep: 0 });
      expect(figure).toBeGreaterThanOrEqual(Math.min(plain, current + FIGURE_NEAREST) - 1e-9);
      expect(headStart).toBeLessThanOrEqual(CREEP_HEAD_START);
      // And there is still room for at least one creep step from where it starts, unless it cannot come nearer.
      if (headStart > 0) expect(figure - CREEP_STEP).toBeGreaterThanOrEqual(current + FIGURE_NEAREST - 1e-9);
      unmount();
    }
  });

  it("lets the figure creep nearer at Witching Hour while the guest is idle, under a dip", () => {
    vi.useFakeTimers();
    state.view = WITCHING;
    // Amended 2026-11-21: twelve doors at the first door, where the creep used to be held back.
    const { root, rerender } = renderHall({ hotels: hotels(12) });
    const figure = () => Number((root.querySelector('[data-part="figure"]') as HTMLElement).style.getPropertyValue("--figure"));
    const dip = () => root.querySelector('[data-part="dip"]') as HTMLElement;
    const start = figure();
    act(() => vi.advanceTimersByTime(4499));
    expect(dip()).not.toHaveAttribute("data-dip");
    act(() => vi.advanceTimersByTime(1));
    expect(dip()).toHaveAttribute("data-dip");
    act(() => vi.advanceTimersByTime(1000));
    expect(figure()).toBeLessThan(start);
    act(() => vi.advanceTimersByTime(1000));
    expect(dip()).not.toHaveAttribute("data-dip");

    rerender({ searchKey: "k2" });
    expect(figure()).toBe(start);
  });

  it("does not creep at Lights On, while searching or under reduced motion", () => {
    vi.useFakeTimers();
    for (const [view, status] of [
      [LIGHTS_ON, "complete"],
      [WITCHING, "searching"],
      [{ ...WITCHING, motion: "reduced" }, "complete"],
    ] as const) {
      state.view = view;
      const { root, unmount } = renderHall({ hotels: hotels(12), status });
      act(() => vi.advanceTimersByTime(30000));
      expect(root.querySelector('[data-part="dip"]')).not.toHaveAttribute("data-dip");
      unmount();
    }
  });

  it("fades the slump at Witching Hour once the guest walked past door 6 and steps back", () => {
    state.view = WITCHING;
    const { root, rerender } = renderHall({ hotels: hotels(8), current: 4 });
    const scenery = () => root.querySelector('[data-part="scenery"]') as HTMLElement;
    rerender({ current: 6 });
    expect(scenery()).not.toHaveAttribute("data-slump-gone");
    rerender({ current: 5 });
    expect(scenery()).toHaveAttribute("data-slump-gone");
    rerender({ searchKey: "k2", current: 0 });
    expect(scenery()).not.toHaveAttribute("data-slump-gone");
  });

  it("starts one page request at a time from Show more hotels and Walk on, and none after a door opens", () => {
    let finish = () => {};
    const onShowMore = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { rerender } = renderHall({ current: 6, canShowMore: true, onShowMore });
    fireEvent.click(screen.getByRole("button", { name: "Show more hotels" }));
    fireEvent.click(screen.getByRole("button", { name: "Walk on, next hotel" }));
    expect(onShowMore).toHaveBeenCalledTimes(1);
    act(() => finish());
    rerender({ opened: 6 });
    fireEvent.click(screen.getByRole("button", { name: "Show more hotels" }));
    expect(onShowMore).toHaveBeenCalledTimes(1);
  });

  it("passes focus to Walk on when new doors remove a focused Show more hotels", () => {
    const { rerender } = renderHall({ current: 6, canShowMore: true });
    act(() => screen.getByRole("button", { name: "Show more hotels" }).focus());
    rerender({ hotels: hotels(9), lit: 9 });
    expect(screen.queryByRole("button", { name: "Show more hotels" })).toBeNull();
    expect(screen.getByRole("button", { name: "Walk on, next hotel" })).toHaveFocus();
  });

  it("keeps Arrow keys on Show more hotels from walking", () => {
    const { props } = renderHall({ current: 6, canShowMore: true });
    fireEvent.keyDown(screen.getByRole("button", { name: "Show more hotels" }), { key: "ArrowDown" });
    expect(props.onWalkTo).not.toHaveBeenCalled();
  });

  it("cuts a jump of more than one door, and a step taken during a walk, then walks again", () => {
    vi.useFakeTimers();
    const { root, rerender } = renderHall({ hotels: hotels(12), current: 1 });
    rerender({ current: 6 });
    expect(root).toHaveAttribute("data-cut");
    act(() => vi.advanceTimersByTime(1000));
    expect(root).not.toHaveAttribute("data-cut");
    rerender({ current: 7 });
    expect(root).not.toHaveAttribute("data-cut");
    rerender({ current: 8 });
    expect(root).toHaveAttribute("data-cut");
    act(() => vi.advanceTimersByTime(1000));
    expect(root).not.toHaveAttribute("data-cut");
  });

  it("brings more doors in at Arrow Up on the last door, as Walk on does", () => {
    const { props, view } = renderHall({ current: 6, canShowMore: true });
    // The current door does not move, so the key keeps its default action.
    expect(fireEvent.keyDown(view, { key: "ArrowUp" })).toBe(true);
    expect(props.onShowMore).toHaveBeenCalledTimes(1);
  });

  it("asks again for a new search while an earlier search's page is still loading", () => {
    const onShowMore = vi.fn(() => new Promise<void>(() => {}));
    const { rerender } = renderHall({ current: 6, canShowMore: true, onShowMore });
    fireEvent.click(screen.getByRole("button", { name: "Show more hotels" }));
    rerender({ searchKey: "k2" });
    fireEvent.click(screen.getByRole("button", { name: "Walk on, next hotel" }));
    expect(onShowMore).toHaveBeenCalledTimes(2);
    rerender({ searchKey: "k1" });
    fireEvent.click(screen.getByRole("button", { name: "Show more hotels" }));
    expect(onShowMore).toHaveBeenCalledTimes(3);
  });

  it("keeps focus where the guest left it when Show more hotels goes away", () => {
    const { rerender } = renderHall({ current: 6, canShowMore: true });
    const view = document.querySelector('[data-part="view"]') as HTMLElement;
    act(() => screen.getByRole("button", { name: "Show more hotels" }).focus());
    act(() => view.focus());
    rerender({ hotels: hotels(9), lit: 9 });
    expect(view).toHaveFocus();
  });

  it("fits a long stay's tally on the wall", () => {
    const { root } = renderHall({ nights: MAX_TALLY_MARKS });
    const drawn = [...root.querySelectorAll('[data-part="tally"] [data-slot="raked"]')];
    expect(drawn.length).toBeGreaterThan(0);
    for (const tally of drawn) {
      expect(Number.parseFloat((tally as HTMLElement).style.height)).toBeLessThan(Number.parseFloat(mark["--nd-mark-3"]));
    }
  });

  it("starts each search key from zero creep, also a key seen before, and steps only while in view", () => {
    vi.useFakeTimers();
    state.view = WITCHING;
    const { root, rerender } = renderHall({ hotels: hotels(12) });
    const figure = () => Number((root.querySelector('[data-part="figure"]') as HTMLElement).style.getPropertyValue("--figure"));
    const start = figure();
    act(() => vi.advanceTimersByTime(5500));
    expect(figure()).toBeLessThan(start);
    rerender({ searchKey: "k2" });
    rerender({ searchKey: "k1" });
    expect(figure()).toBe(start);

    act(() => vi.advanceTimersByTime(4500));
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => vi.advanceTimersByTime(2000));
    hidden.mockRestore();
    expect(figure()).toBe(start);
  });

  it("lets the last creep step finish under the dip before the light returns", () => {
    vi.useFakeTimers();
    state.view = WITCHING;
    const { root } = renderHall({ hotels: hotels(12) });
    const dip = () => root.querySelector('[data-part="dip"]') as HTMLElement;
    const figure = () => Number((root.querySelector('[data-part="figure"]') as HTMLElement).style.getPropertyValue("--figure"));
    // From the Witching Hour start, as many steps as it takes bring the figure to FIGURE_NEAREST ahead of the
    // first door (at least one, so the creep shows at the first door).
    const steps = Math.ceil((figure() - FIGURE_NEAREST) / CREEP_STEP - 1e-9);
    expect(steps).toBeGreaterThanOrEqual(1);
    for (let step = 0; step < steps; step++) {
      // The interval keeps its beat: a dip every 4.5 s, lasting two walk durations.
      act(() => vi.advanceTimersByTime(step === 0 ? 4500 : 2500));
      expect(dip()).toHaveAttribute("data-dip");
      act(() => vi.advanceTimersByTime(1000));
      expect(dip()).toHaveAttribute("data-dip");
      expect(root).toHaveAttribute("data-creeping");
      act(() => vi.advanceTimersByTime(1000));
      expect(dip()).not.toHaveAttribute("data-dip");
    }
    const nearest = figure();
    expect(nearest).toBeCloseTo(FIGURE_NEAREST, 9);
    act(() => vi.advanceTimersByTime(30000));
    expect(dip()).not.toHaveAttribute("data-dip");
    expect(figure()).toBe(nearest);
  });

  it("starts no dip when the figure cannot come any nearer", () => {
    vi.useFakeTimers();
    state.view = WITCHING;
    // The last door of a short hall: the end of the hall is already nearer than FIGURE_NEAREST ahead.
    const { root } = renderHall({ hotels: hotels(3), current: 2 });
    act(() => vi.advanceTimersByTime(30000));
    expect(root.querySelector('[data-part="dip"]')).not.toHaveAttribute("data-dip");
  });

  it("keeps the status line in plain type inside the bar, outside the hidden scene", () => {
    const { root } = renderHall({ current: 1 });
    const bar = root.querySelector('[data-part="bar"]') as HTMLElement;
    expect(within(bar).getByText(/^Door 2 of 7\. Hollow Pines 2, from USD 413, rated 8\.6$/)).toBeInTheDocument();
    expect(bar.closest('[aria-hidden="true"]')).toBeNull();
  });
});

// The waiting hall (R07.4): six shut doors with light under them while the search runs.
describe("Hall, waiting for the first hotels", () => {
  const segments = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-part="segment"][data-kind="door"]')];
  const indexOf = (el: HTMLElement) => Number(el.style.getPropertyValue("--i"));
  const strips = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-part="strip"]')];
  const warm = (root: HTMLElement) => strips(root).filter((s) => s.hasAttribute("data-warm")).length;
  const searching = (n: number, extra: Partial<HallProps> = {}): Partial<HallProps> => ({
    hotels: hotels(n),
    lit: n,
    current: n === 0 ? null : 0,
    status: "searching",
    statusLine: waitingStatus(n),
    ...extra,
  });

  it("shows six doors at once, three on each side, in the hall's own segments, each with a cold strip", () => {
    const { root } = renderHall(searching(0));
    const doors = segments(root);
    expect(doors.map(indexOf)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(doors.map((d) => d.querySelector<HTMLElement>('[data-part="leaf"]')?.dataset.side)).toEqual([
      "left",
      "right",
      "left",
      "right",
      "left",
      "right",
    ]);
    expect(strips(root)).toHaveLength(WAITING_DOORS);
    expect(warm(root)).toBe(0);
    expect(root).toHaveAttribute("data-waiting");
    // The eye stands in the mouth, and the figure keeps to its far place: all six doors are drawn.
    expect((root.querySelector('[data-part="track"]') as HTMLElement).style.getPropertyValue("--current")).toBe("-1");
    expect(root.querySelectorAll('[data-kind="gap"]')).toHaveLength(0);
  });

  it("keeps the waiting doors scenery: aria-hidden, nothing focusable, never over the controls", () => {
    const { root, view } = renderHall(searching(0));
    expect(view).toHaveAttribute("aria-hidden", "true");
    expect(view.querySelectorAll("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])")).toHaveLength(0);
    const status = within(root.querySelector('[data-part="bar"]') as HTMLElement).getByText("Checking the rooms. No hotels have answered.");
    expect(status.closest('[aria-hidden="true"]')).toBeNull();
    // The three walking Buttons keep their disabled state until a hotel exists (R07.4.9).
    for (const part of ["walk-on", "step-back", "open"]) {
      expect(root.querySelector(`[data-part="${part}"]`)).toHaveAttribute("aria-disabled", "true");
    }
  });

  it("warms one strip per hotel up to six, and a strip never goes cold within a run", () => {
    const { root, rerender } = renderHall(searching(0));
    let previous = 0;
    for (const n of [0, 1, 3, 3, 4, 6, 9]) {
      rerender(searching(n));
      const now = warm(root);
      expect(now).toBe(Math.min(n, WAITING_DOORS));
      expect(now).toBeGreaterThanOrEqual(previous);
      previous = now;
    }
    // After the run's end the doors drawn among the first six keep their warm strips.
    rerender(searching(9, { status: "complete" }));
    expect(strips(root).length).toBeGreaterThan(0);
    expect(warm(root)).toBe(strips(root).length);
  });

  it("hands each waiting door to its hotel in place: the same element gains the sign, the plate and the lamp", () => {
    const { root, rerender } = renderHall(searching(0));
    const before = segments(root);
    expect(before[0]?.hasAttribute("data-waiting")).toBe(true);
    const leaf0 = before[0]?.querySelector('[data-part="leaf"]');
    const lamp0 = before[0]?.querySelector('[data-part="lamp"]');
    rerender(searching(1));
    const after = segments(root);
    expect(after).toHaveLength(WAITING_DOORS);
    // Nothing remounts: every segment, the first door's leaf and its lamp are the very same nodes.
    expect(after.every((segment, i) => segment === before[i])).toBe(true);
    expect(after[0]?.querySelector('[data-part="leaf"]')).toBe(leaf0);
    expect(after[0]?.querySelector('[data-part="lamp"]')).toBe(lamp0);
    expect(after[0]?.hasAttribute("data-waiting")).toBe(false);
    expect(after[1]?.hasAttribute("data-waiting")).toBe(true);
    expect(after[0]?.querySelector('[data-part="sign"]')?.textContent).toContain("Hollow Pines 1");
    expect(after[0]?.querySelector('[data-part="plate"]')?.textContent).toBe("1");
    expect(after[0]?.querySelector('[data-part="lamp"]')).toHaveAttribute("data-lit");
    expect(after[1]?.querySelector('[data-part="sign"]')).toBeNull();
    expect(after[0]?.querySelector('[data-part="leaf"]')).toHaveAttribute("data-door-index", "0");
    expect(after[1]?.querySelector('[data-part="leaf"]')).not.toHaveAttribute("data-door-index");
    // The eye now stands at the first door, with the doors' places unchanged.
    expect((root.querySelector('[data-part="track"]') as HTMLElement).style.getPropertyValue("--current")).toBe("0");
  });

  it("drops the waiting doors once six hotels have answered, and after the run for the doors with no hotel", () => {
    const { root, rerender } = renderHall(searching(5));
    expect(segments(root)).toHaveLength(6);
    expect(root.querySelectorAll('[data-part="segment"][data-waiting]')).toHaveLength(1);
    rerender(searching(6));
    expect(root.querySelectorAll('[data-part="segment"][data-waiting]')).toHaveLength(0);
    expect(root.querySelector('[data-part="walker"]')).toBeNull();
    expect(root).not.toHaveAttribute("data-waiting");
    rerender(searching(3, { status: "complete" }));
    expect(root.querySelectorAll('[data-part="segment"][data-waiting]')).toHaveLength(0);
    expect(segments(root)).toHaveLength(3);
  });

  it("paces the Walker with the run's progress, one door to a step, and loops at the ambient pace without any", () => {
    const { root, rerender } = renderHall(searching(0));
    const walker = () => root.querySelector<HTMLElement>('[data-part="walker"]');
    expect(walker()).not.toBeNull();
    expect(walker()).not.toHaveAttribute("data-paced");
    expect(walker()?.querySelectorAll('[data-part="foot"]')).toHaveLength(2);
    expect(walker()).toHaveAttribute("aria-hidden", "true");
    for (const [progress, door] of [
      [0.05, 0],
      [0.2, 1],
      [0.5, 3],
      [0.84, 5],
      [1, 5],
    ] as const) {
      rerender(searching(0, { progress }));
      expect(walker()).toHaveAttribute("data-paced");
      expect(walker()?.style.getPropertyValue("--walker-at")).toBe(String(door));
      expect(walkerStop(progress)).toBe(door);
    }
  });

  it("shows the strips with no Walker under reduced motion", () => {
    state.view = REDUCED;
    const { root } = renderHall(searching(2));
    expect(root.querySelector('[data-part="walker"]')).toBeNull();
    expect(strips(root)).toHaveLength(WAITING_DOORS);
    expect(warm(root)).toBe(2);
    expect(root.getAnimations({ subtree: true })).toEqual([]);
  });

  it("keeps the creep and the figure's head start off until the run is complete (R07.4.6)", () => {
    vi.useFakeTimers();
    const { root, rerender } = renderHall(searching(4));
    const figure = () => Number((root.querySelector('[data-part="figure"]') as HTMLElement).style.getPropertyValue("--figure"));
    const far = figureDepth({ doorCount: WAITING_DOORS, current: 0, creep: 0 });
    expect(figure()).toBe(far);
    act(() => vi.advanceTimersByTime(40000));
    expect(figure()).toBe(far);
    expect(root.querySelector('[data-part="dip"]')).not.toHaveAttribute("data-dip");
    rerender(searching(4, { status: "complete" }));
    expect(figure()).toBeLessThan(far);
  });

  it("answers a click on a waiting door with nothing", () => {
    const { root, props } = renderHall(searching(0));
    fireEvent.click(root.querySelector('[data-part="segment"][data-waiting] [data-part="leaf"]') as HTMLElement);
    expect(props.onWalkTo).not.toHaveBeenCalled();
    expect(props.onOpen).not.toHaveBeenCalled();
  });

  it("answers a press on a waiting door's leaf, and on what is on it, with nothing even when real doors stand beside it", () => {
    // Two real hotels, the first selected: a waiting leaf must not look like a press on the background (step on).
    const { root, view, props } = renderHall(searching(2));
    const waitingSegment = root.querySelector('[data-part="segment"][data-waiting]') as HTMLElement;
    const waitingLeaf = waitingSegment.querySelector('[data-part="leaf"]') as HTMLElement;
    expect(waitingLeaf).not.toHaveAttribute("data-door-index");
    fireEvent.click(waitingLeaf);
    fireEvent.click(waitingLeaf.querySelector('[data-part="knob"]') as HTMLElement);
    expect(props.onWalkTo).not.toHaveBeenCalled();
    expect(props.onOpen).not.toHaveBeenCalled();
    // A press on the hall itself still walks on, and a real door's leaf still walks to or opens it.
    fireEvent.click(view);
    expect(props.onWalkTo).toHaveBeenCalledTimes(1);
    expect(props.onWalkTo).toHaveBeenCalledWith(1);
    fireEvent.click(leaf(root, 0));
    expect(props.onOpen).toHaveBeenCalledWith(0);
  });

  it("still walks on for a press on the floor, ceiling or walls of a waiting segment: that is corridor background (R04.11.5)", () => {
    const { root, props } = renderHall(searching(2));
    const waitingSegment = root.querySelector('[data-part="segment"][data-waiting]') as HTMLElement;
    const waitingLeaf = waitingSegment.querySelector('[data-part="leaf"]') as HTMLElement;
    // The leaf and its neighbour are told apart: the floor beside the leaf is not inside it.
    const floor = waitingSegment.querySelector('[data-part="floor"]') as HTMLElement;
    expect(waitingLeaf.contains(floor)).toBe(false);
    fireEvent.click(waitingLeaf);
    expect(props.onWalkTo).not.toHaveBeenCalled();
    for (const part of ["floor", "ceiling"]) {
      vi.mocked(props.onWalkTo).mockClear();
      fireEvent.click(waitingSegment.querySelector(`[data-part="${part}"]`) as HTMLElement);
      expect(props.onWalkTo).toHaveBeenCalledTimes(1);
      expect(props.onWalkTo).toHaveBeenCalledWith(1);
    }
    for (const wall of waitingSegment.querySelectorAll('[data-part="wall"]')) {
      vi.mocked(props.onWalkTo).mockClear();
      fireEvent.click(wall);
      expect(props.onWalkTo).toHaveBeenCalledTimes(1);
      expect(props.onWalkTo).toHaveBeenCalledWith(1);
    }
    expect(props.onOpen).not.toHaveBeenCalled();
  });
});

// The camera walk-in (R07.5): the frozen copy of the hall plays the move, the live hall only freezes.
describe("Hall, the camera move", () => {
  const withCamera = (direction: "in" | "out" | null, extra: Partial<HallProps> = {}) => {
    const props: HallProps = {
      hotels: hotels(7),
      lit: 7,
      current: 1,
      status: "stopped",
      statusLine: "Door 2 of 7",
      listFocused: false,
      opened: 1,
      cut: true,
      progress: 1,
      searchKey: "k1",
      nights: 3,
      canShowMore: false,
      onShowMore: vi.fn(() => Promise.resolve()),
      onWalkTo: vi.fn(),
      onOpen: vi.fn(),
      ...extra,
    };
    const utils = render(
      <HallCameraContext.Provider value={direction}>
        <Hall {...props} />
      </HallCameraContext.Provider>,
    );
    return { ...utils, root: utils.container.querySelector('[data-slot="hall"]') as HTMLElement };
  };

  it("turns towards the door's side: left negative, right positive, from doorSideOf", () => {
    for (const opened of [0, 1, 2, 3]) {
      const { root, unmount } = withCamera("in", { opened, current: opened });
      const yaw = Number.parseFloat(root.style.getPropertyValue("--hall-yaw"));
      expect(Math.sign(yaw)).toBe(doorSideOf(opened) === "left" ? -1 : 1);
      expect(Math.abs(yaw)).toBe(CAMERA_YAW_DEG);
      expect(root.style.getPropertyValue("--hall-push")).toBe("1");
      unmount();
    }
  });

  it("marks only the opened leaf as opening, adds the lamplight fill and names the direction", () => {
    const { root } = withCamera("in", { opened: 2, current: 2 });
    expect(root).toHaveAttribute("data-opened");
    expect(root).toHaveAttribute("data-camera", "in");
    expect([...root.querySelectorAll("[data-opening]")].map((el) => (el as HTMLElement).dataset.doorIndex)).toEqual(["2"]);
    expect(root.querySelector('[data-part="fill"]')).toHaveAttribute("aria-hidden", "true");
  });

  it("plays in reverse for Back, and the live hall (no provider) only freezes with no camera", () => {
    const out = withCamera("out");
    expect(out.root).toHaveAttribute("data-camera", "out");
    out.unmount();
    const live = withCamera(null);
    expect(live.root).toHaveAttribute("data-opened");
    expect(live.root).not.toHaveAttribute("data-camera");
  });

  describe("the corridor the live hall had (FrozenLayout), on the way in", () => {
    const frozen = (layout: FrozenLayout | null, extra: Partial<HallProps> = {}) => {
      const props: HallProps = {
        hotels: hotels(2),
        lit: 2,
        current: 1,
        status: "stopped",
        statusLine: "Door 2 of 2",
        listFocused: false,
        opened: 1,
        cut: true,
        progress: 0.5,
        searchKey: "k1",
        nights: 3,
        canShowMore: false,
        onShowMore: vi.fn(() => Promise.resolve()),
        onWalkTo: vi.fn(),
        onOpen: vi.fn(),
        ...extra,
      };
      const utils = render(
        <HallCameraContext.Provider value="in">
          <HallFrozenLayoutContext.Provider value={layout}>
            <Hall {...props} />
          </HallFrozenLayoutContext.Provider>
        </HallCameraContext.Provider>,
      );
      return { ...utils, root: utils.container.querySelector('[data-slot="hall"]') as HTMLElement };
    };

    it("keeps every waiting slot of a hall that was still searching, though the copy's search is stopped, and plays no Walker", () => {
      const { root } = frozen({ waiting: true, creep: 0 });
      expect(root).toHaveAttribute("data-waiting");
      expect(root.querySelectorAll('[data-part="segment"][data-waiting]').length).toBeGreaterThan(0);
      expect(root.querySelector('[data-part="walker"]')).toBeNull();
      // Without the captured layout the stopped search has no waiting slots.
      const fresh = frozen(null);
      expect(fresh.root).not.toHaveAttribute("data-waiting");
      expect(fresh.root.querySelectorAll('[data-part="segment"][data-waiting]')).toHaveLength(0);
    });

    it("lays the figure and the fog out with the creep the live hall had, not a fresh head start", () => {
      const doorCount = 7;
      const live = hallLayout({ doorCount, current: 1, creep: 2 });
      const fresh = hallLayout({ doorCount, current: 1, creep: witchingHeadStart({ doorCount, current: 1 }) });
      expect(live.figure).not.toBe(fresh.figure);
      const { root } = frozen({ waiting: false, creep: 2 }, { hotels: hotels(doorCount), lit: doorCount, status: "complete" });
      expect(figureDepthOf(root)).toBe(live.figure);
      expect(root).toHaveAttribute("data-layout-creep", "2");
      const first = Math.max(0, 1 - DOORS_BEHIND);
      const last = Math.min(doorCount - 1, 1 + live.ahead);
      expect(drawnDoors(root)).toEqual(Array.from({ length: last - first + 1 }, (_, k) => first + k));
    });

    it("keeps a captured creep of zero: the live head start is not laid over a hall that had none", () => {
      const doorCount = 7;
      const props = { hotels: hotels(doorCount), lit: doorCount, status: "complete" } as const;
      const live = frozen(null, props);
      // Without a captured layout the stopped hall takes the head start.
      expect(Number(live.root.getAttribute("data-layout-creep"))).toBeGreaterThan(0);
      live.unmount();
      const { root } = frozen({ waiting: false, creep: 0 }, props);
      expect(root).toHaveAttribute("data-layout-creep", "0");
      expect(figureDepthOf(root)).toBe(hallLayout({ doorCount, current: 1, creep: 0 }).figure);
    });
  });

  it("tells the layout it used: the waiting slots and the creep count, for the box the open remembers", () => {
    const waiting = renderHall({ hotels: hotels(2), lit: 2, current: 0, status: "searching", statusLine: waitingStatus(2) });
    expect(waiting.root).toHaveAttribute("data-waiting");
    expect(waiting.root).toHaveAttribute("data-layout-creep", "0");
    waiting.unmount();
    const done = renderHall({ hotels: hotels(7), status: "complete", current: 1 });
    const head = witchingHeadStart({ doorCount: 7, current: 1 });
    expect(done.root).toHaveAttribute("data-layout-creep", String(head));
  });

  it("sets no camera property while no door is open", () => {
    const { root } = renderHall();
    expect(root.style.getPropertyValue("--hall-yaw")).toBe("");
    expect(root.querySelector('[data-part="fill"]')).toBeNull();
    expect(root).not.toHaveAttribute("data-camera");
  });
});

describe("Hall tilt target", () => {
  afterEach(() => vi.unstubAllGlobals());
  const move = () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
    const utils = renderHall();
    const eye = utils.root.querySelector('[data-part="eye"]') as HTMLElement;
    rect.mockClear();
    fireEvent.pointerMove(utils.root, { clientX: 700, clientY: 150, pointerType: "mouse" });
    return { ...utils, eye, rect };
  };

  it("writes the tilt on the eye and never on the hall root, without measuring the box in the pointer handler", () => {
    state.view = WITCHING;
    const { root, eye, rect } = move();
    expect(eye.style.getPropertyValue("--hall-tilt-x")).not.toBe("");
    expect(eye.style.getPropertyValue("--hall-tilt-y")).not.toBe("");
    expect(root.style.getPropertyValue("--hall-tilt-x")).toBe("");
    expect(root.style.getPropertyValue("--hall-tilt-y")).toBe("");
    expect(rect).not.toHaveBeenCalled();
    rect.mockRestore();
  });

  it("writes no tilt at Lights On", () => {
    state.view = LIGHTS_ON;
    const { root, eye, rect } = move();
    expect(eye.style.getPropertyValue("--hall-tilt-x")).toBe("");
    expect(root.style.getPropertyValue("--hall-tilt-x")).toBe("");
    rect.mockRestore();
  });
});
describe("properties", () => {
  // Feature: front-desk-search, Property P04.20: An enabled Open the door exists if and only if a real door is current
  it("P04.20: the rendered bar has an enabled Open the door exactly when a real door is current, and its three Buttons always", () => {
    const statuses: SearchStatus[] = ["idle", "searching", "complete", "empty", "timed_out", "stopped", "error"];
    fc.assert(
      fc.property(
        fc.constantFrom(...statuses),
        fc.integer({ min: 0, max: 12 }),
        fc.option(fc.integer({ min: -1, max: 13 }), { nil: null }),
        fc.boolean(),
        (status, doorCount, current, canShowMore) => {
          cleanup();
          render(
            <HallControls
              statusLine="Checking the rooms."
              doorCount={doorCount}
              status={status}
              current={current}
              canShowMore={canShowMore}
              onStepBack={() => {}}
              onWalkOn={() => {}}
              onOpen={() => {}}
              onShowMore={() => Promise.resolve()}
              plainLines
            />,
          );
          const real = current !== null && current >= 0 && current < doorCount;
          const names = ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"];
          const buttons = names.map((name) => screen.getByRole("button", { name }));
          const open = buttons[1] as HTMLElement;
          expect(open.getAttribute("aria-disabled") !== "true").toBe(real);
          for (const button of buttons) {
            const disabled = button.getAttribute("aria-disabled") === "true";
            const ids = (button.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
            expect(ids.length).toBe(disabled ? 1 : 0);
            for (const id of ids) expect(document.getElementById(id)?.textContent ?? "").not.toBe("");
          }
          const running = status === "idle" || status === "searching";
          expect(open.getAttribute("aria-describedby") !== null && document.getElementById(open.getAttribute("aria-describedby") ?? "")?.textContent === "The hotels are still answering.").toBe(!real && running);
          expect(screen.queryByText("No doors yet.")).toBeNull();
        },
      ),
      { numRuns: 100 },
    );
    cleanup();
  });
});
