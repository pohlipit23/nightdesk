import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import { space } from "../../theme/tokens";
import { CUE_MIN_GAP_MS, createCueGate } from "../../sound/sound-state";
import { createPageTurnStore, isTurnRoute, PageTurnLayer, usePageTurn, PAGE_TURN_MS } from "./page-turn";
import type { PageTurnClock } from "./page-turn";
import PageTurnStage from "./page-turn-stage";
import {
  CUE_GAP_MS,
  cueDelay,
  FADE_AT_MS,
  MAX_PRINTS,
  nextChangeAfter,
  phaseAt,
  PRINT_AT_MS,
  SMEAR_AT_MS,
  stageOf,
  WIPE_START_SLACK_MS,
  wipeCanFinish,
} from "./page-turn-timing";
import { handprint } from "./handprint";
import { DRIP_POINTS, dripOrigins, PRINT_ASPECT, PRINT_VIEWBOX, printPlan } from "./print-plan";
import type { PrintPlan } from "./print-plan";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const state = { view: FULL };
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

const play = vi.fn();
vi.mock("../../sound/use-sound", () => ({ useSound: () => ({ play }) }));
// The stage chunk is replaced where the layer's own behaviour is under test; the last sources it was given are kept.
const canvas = vi.hoisted(() => ({ sources: [] as { x: number; y: number }[] }));
vi.mock("./blood-canvas", () => ({
  default: (props: { sources: { x: number; y: number }[] }) => {
    canvas.sources = props.sources;
    return <canvas data-testid="blood" aria-hidden="true" />;
  },
}));

/** The stage's manual clock, for a `play` fake that stamps each call with it. */
const clockNow = { read: () => 0 };

/** A manual clock, so the cap timer can be run without waiting. */
function manualClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; cb: () => void }>();
  const clock: PageTurnClock = {
    now: () => now,
    setTimeout: (cb, ms) => {
      const id = next++;
      timers.set(id, { at: now + ms, cb });
      return id;
    },
    clearTimeout: (h) => void timers.delete(h as number),
  };
  return {
    clock,
    pending: () => timers.size,
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(id);
          t.cb();
        }
      }
    },
  };
}

beforeEach(() => {
  state.view = FULL;
  play.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("the page turn's clock", () => {
  it("lands its prints (never more than four), then the smear, then the fade, inside about 1.4 s", () => {
    expect(MAX_PRINTS).toBeLessThanOrEqual(4);
    expect(PRINT_AT_MS).toHaveLength(MAX_PRINTS);
    expect(PRINT_AT_MS).toEqual([0, 300, 600]);
    expect(PAGE_TURN_MS).toBeLessThanOrEqual(1500);
    expect(phaseAt(0)).toEqual({ prints: 1, smear: false, fade: false, done: false });
    expect(phaseAt(SMEAR_AT_MS)).toMatchObject({ prints: MAX_PRINTS, smear: true, fade: false });
    expect(phaseAt(FADE_AT_MS)).toMatchObject({ fade: true, done: false });
    expect(phaseAt(PAGE_TURN_MS).done).toBe(true);
  });

  it("spaces the prints by at least the sound engine's cue gap, so every print can be voiced (R07.7.4)", () => {
    expect(CUE_GAP_MS).toBe(CUE_MIN_GAP_MS);
    for (let i = 1; i < PRINT_AT_MS.length; i++) {
      expect((PRINT_AT_MS[i] as number) - (PRINT_AT_MS[i - 1] as number)).toBeGreaterThanOrEqual(CUE_MIN_GAP_MS);
    }
    // Played through the real gate at the moment each print lands, none is dropped.
    const gate = createCueGate(CUE_MIN_GAP_MS);
    expect(PRINT_AT_MS.map((at) => gate.allow("hand-slap", at))).toEqual(PRINT_AT_MS.map(() => true));
  });

  it("spaces a cue from the last one that was played, not from when its print was due", () => {
    expect(cueDelay(null, 0)).toBe(0);
    expect(cueDelay(20, 300)).toBe(20);
    expect(cueDelay(20, 320)).toBe(0);
    expect(cueDelay(20, 5000)).toBe(0);
  });

  it("lets a wipe that starts on time, or within the slack, finish before the fade", () => {
    expect(wipeCanFinish(SMEAR_AT_MS)).toBe(true);
    expect(wipeCanFinish(SMEAR_AT_MS + WIPE_START_SLACK_MS)).toBe(true);
    expect(wipeCanFinish(SMEAR_AT_MS + WIPE_START_SLACK_MS + 1)).toBe(false);
    expect(wipeCanFinish(FADE_AT_MS)).toBe(false);
  });

  it("finds the next change, and none after the cap", () => {
    expect(nextChangeAfter(0)).toBe(300);
    expect(nextChangeAfter(PAGE_TURN_MS)).toBeNull();
  });

  it("names the stage, the fade winning over the smear", () => {
    expect(stageOf({ prints: 1, smear: false, fade: false, done: false })).toBe("cover");
    expect(stageOf({ prints: 3, smear: true, fade: false, done: false })).toBe("smear");
    expect(stageOf({ prints: 3, smear: true, fade: true, done: false })).toBe("fade");
    expect(stageOf(phaseAt(FADE_AT_MS))).toBe("fade");
  });

  it("plans the same prints for the same turn and different ones for the next", () => {
    expect(printPlan(3)).toEqual(printPlan(3));
    expect(printPlan(3)).not.toEqual(printPlan(4));
    expect(printPlan(1, 99)).toHaveLength(MAX_PRINTS);
  });

  // Feature: ui-redesign, Property: the drips start on the drawn palm, whatever the turn, the mirror and the screen
  it("puts the drip origins on the palm of a turned or mirrored hand and moves them with the screen", () => {
    const WIDTH = 64;
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100000 }),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 200, max: 3000 }),
        fc.integer({ min: 200, max: 3000 }),
        (turn, index, w, h) => {
          const print = printPlan(turn)[index % printPlan(turn).length] as PrintPlan;
          const origins = dripOrigins(print, { w, h }, WIDTH);
          expect(origins).toHaveLength(2);
          // The palm's foot is a fixed spot on the print, so its distance from the print's centre does not depend on the turn.
          const cx = (print.x / 100) * w;
          const cy = (print.y / 100) * h;
          const height = WIDTH * print.size * PRINT_ASPECT;
          const flat = dripOrigins({ ...print, rotate: 0, mirrored: false }, { w, h }, WIDTH);
          origins.forEach((o, k) => {
            const flatDistance = Math.hypot((flat[k] as { x: number }).x - cx, (flat[k] as { y: number }).y - cy);
            expect(Math.hypot(o.x - cx, o.y - cy)).toBeCloseTo(flatDistance, 6);
            // And it is always inside the print's box, so it never detaches from the drawn hand.
            expect(Math.hypot(o.x - cx, o.y - cy)).toBeLessThan(Math.hypot(WIDTH * print.size, height) / 2);
          });
          // A different screen moves the origins with the print.
          const bigger = dripOrigins(print, { w: w * 2, h: h * 2 }, WIDTH);
          expect((bigger[0] as { x: number }).x - 2 * cx).toBeCloseTo((origins[0] as { x: number }).x - cx, 6);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("turns the drip points about the print's centre, as the stylesheet does", () => {
    // Centre of a 1000 by 1000 screen at the drawing's own scale (a 70 px print of size 1): units are px.
    const upright = { x: 50, y: 50, rotate: 0, size: 1, mirrored: false };
    const first = DRIP_POINTS[0] as { u: number; v: number };
    const dx = first.u - 35;
    const dy = first.v - 95;
    const [a0] = dripOrigins(upright, { w: 1000, h: 1000 }, 70);
    expect(a0?.x).toBeCloseTo(500 + dx, 6);
    expect(a0?.y).toBeCloseTo(500 + dy, 6);
    // A quarter turn swings the offset: (dx, dy) becomes (-dy, dx).
    const [turned] = dripOrigins({ ...upright, rotate: 90 }, { w: 1000, h: 1000 }, 70);
    expect(turned?.x).toBeCloseTo(500 - dy, 6);
    expect(turned?.y).toBeCloseTo(500 + dx, 6);
    // Mirrored, the sideways offset flips.
    const [mirrored] = dripOrigins({ ...upright, mirrored: true }, { w: 1000, h: 1000 }, 70);
    expect(mirrored?.x).toBeCloseTo(500 - dx, 6);
    expect(mirrored?.y).toBeCloseTo(500 + dy, 6);
    // The offsets scale with the print: a print twice as wide moves each point twice as far from the centre.
    const [wide] = dripOrigins(upright, { w: 1000, h: 1000 }, 140);
    expect(wide?.x).toBeCloseTo(500 + 2 * dx, 6);
    expect(wide?.y).toBeCloseTo(500 + 2 * dy, 6);
  });

  // Feature: ui-redesign, Property: a drip starts on the drawn hand (the palm, where the smear leaves it), not beside it
  it("starts every drip inside the palm and on a dragged finger of the drawing, in the drawing's own units", () => {
    const { container } = render(handprint());
    const palm = container.querySelector('[data-part="print"] ellipse') as SVGEllipseElement;
    const [cx, cy, rx, ry] = ["cx", "cy", "rx", "ry"].map((name) => Number(palm.getAttribute(name)));
    const smear = [...container.querySelectorAll('[data-part="smear"] rect')].map((r) => ({
      x: Number(r.getAttribute("x")),
      y: Number(r.getAttribute("y")),
      w: Number(r.getAttribute("width")),
      h: Number(r.getAttribute("height")),
      r: Number(r.getAttribute("rx")),
    }));
    const inRoundedRect = (u: number, v: number, s: (typeof smear)[number]) => {
      if (u < s.x || u > s.x + s.w || v < s.y || v > s.y + s.h) return false;
      // The corners are quarter circles of radius `r`.
      const nearX = u < s.x + s.r ? s.x + s.r : u > s.x + s.w - s.r ? s.x + s.w - s.r : u;
      const nearY = v < s.y + s.r ? s.y + s.r : v > s.y + s.h - s.r ? s.y + s.h - s.r : v;
      return Math.hypot(u - nearX, v - nearY) <= s.r;
    };
    expect(DRIP_POINTS).toHaveLength(2);
    for (const { u, v } of DRIP_POINTS) {
      expect(((u - (cx as number)) / (rx as number)) ** 2 + ((v - (cy as number)) / (ry as number)) ** 2).toBeLessThan(1);
      expect(smear.some((s) => inRoundedRect(u, v, s))).toBe(true);
    }
    expect(PRINT_VIEWBOX).toEqual({ w: 70, h: 190 });
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 70 190");
  });

  // Feature: ui-redesign, Property: no turn shows more than four prints
  it("never has more than four prints at any time", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100000 }), fc.integer({ min: 0, max: 5000 }), (turn, at) => {
        expect(Math.min(phaseAt(at).prints, printPlan(turn).length)).toBeLessThanOrEqual(4);
        for (const p of printPlan(turn)) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(100);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("the page turn store and hook (R07.7.3, R07.7.5, R07.7.7)", () => {
  it("requests the navigation at once, before any cover, and returns what it returned", () => {
    const store = createPageTurnStore(manualClock().clock);
    const { result } = renderHook(() => usePageTurn(store));
    const order: string[] = [];
    store.subscribe(() => order.push("cover"));
    const out = result.current.turn(() => {
      order.push("navigate");
      return "went";
    });
    expect(out).toBe("went");
    expect(order[0]).toBe("navigate");
  });

  it("only navigates while no layer is mounted", () => {
    const store = createPageTurnStore(manualClock().clock);
    const { result } = renderHook(() => usePageTurn(store));
    const go = vi.fn();
    result.current.turn(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBeNull();
  });

  it("cuts at reduced motion: navigates, no cover", () => {
    state.view = REDUCED;
    const store = createPageTurnStore(manualClock().clock);
    store.mount();
    const { result } = renderHook(() => usePageTurn(store));
    const go = vi.fn();
    result.current.turn(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBeNull();
  });

  it("cuts at Lights On: navigates, no cover", () => {
    state.view = PLAIN;
    const store = createPageTurnStore(manualClock().clock);
    store.mount();
    const { result } = renderHook(() => usePageTurn(store));
    const go = vi.fn();
    result.current.turn(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBeNull();
  });

  it("covers at full motion, and the cap timer ends the turn whatever happens", () => {
    const time = manualClock();
    const store = createPageTurnStore(time.clock);
    store.mount();
    const { result } = renderHook(() => usePageTurn(store));
    result.current.turn(() => undefined);
    expect(store.getSnapshot()).toMatchObject({ id: 1, startedAt: 0 });
    time.advance(PAGE_TURN_MS - 1);
    expect(store.getSnapshot()).not.toBeNull();
    time.advance(1);
    expect(store.getSnapshot()).toBeNull();
    expect(time.pending()).toBe(0);
  });

  it("plays one turn at a time and still navigates on the second step", () => {
    const store = createPageTurnStore(manualClock().clock);
    store.mount();
    const { result } = renderHook(() => usePageTurn(store));
    const first = vi.fn();
    const second = vi.fn();
    result.current.turn(first);
    result.current.turn(second);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()?.id).toBe(1);
  });

  it("ends the turn when the last layer goes", () => {
    const store = createPageTurnStore(manualClock().clock);
    const off = store.mount();
    store.start();
    expect(store.getSnapshot()).not.toBeNull();
    off();
    expect(store.getSnapshot()).toBeNull();
  });
});

describe("PageTurnLayer", () => {
  it("renders nothing while no turn plays", () => {
    const { container } = render(<PageTurnLayer store={createPageTurnStore(manualClock().clock)} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows the cover, aria-hidden and inert with nothing to focus, and removes it at the cap", async () => {
    const time = manualClock();
    const store = createPageTurnStore(time.clock);
    render(
      <>
        <button type="button">Under the glass</button>
        <PageTurnLayer store={store} />
      </>,
    );
    act(() => void store.start());
    const layer = await screen.findByTestId("blood", undefined, { timeout: 3000 }).then((el) => el.closest('[data-slot="page-turn"]'));
    expect(layer).not.toBeNull();
    expect(layer).toHaveAttribute("aria-hidden", "true");
    expect(layer).toHaveAttribute("inert");
    expect(layer?.querySelector("button, a, input, select, textarea, [tabindex]")).toBeNull();
    // The page under it is still there to press.
    expect(screen.getByRole("button", { name: "Under the glass" })).toBeEnabled();
    act(() => time.advance(PAGE_TURN_MS));
    expect(document.querySelector('[data-slot="page-turn"]')).toBeNull();
  });
});

describe("PageTurnStage", () => {
  /** A stage on fake timers and a manual clock, with a way to move both together. */
  function stageOnClock(startAt = 0, view: FrightView = FULL) {
    vi.useFakeTimers();
    state.view = view;
    const time = manualClock();
    time.advance(startAt);
    clockNow.read = time.clock.now;
    const store = createPageTurnStore(time.clock);
    store.mount();
    store.start();
    const turn = store.getSnapshot() as { id: number; startedAt: number };
    const utils = render(<PageTurnStage turn={{ ...turn, startedAt: 0 }} store={store} />);
    const layer = () => utils.container.querySelector('[data-slot="page-turn"]') as HTMLElement | null;
    const hands = () => utils.container.querySelectorAll('[data-part="hand"]').length;
    const step = (ms: number) => {
      act(() => {
        time.advance(ms);
        vi.advanceTimersByTime(ms);
      });
    };
    return { ...utils, time, store, turn, layer, hands, step };
  }

  it("lands the prints one by one, with a hand-slap for each, then the smear and the fade", () => {
    const { layer, hands, step } = stageOnClock();
    expect(hands()).toBe(1);
    expect(layer()).toHaveAttribute("data-phase", "cover");
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith("hand-slap");
    step(CUE_GAP_MS);
    expect(hands()).toBe(2);
    step(CUE_GAP_MS);
    expect(hands()).toBe(MAX_PRINTS);
    expect(play).toHaveBeenCalledTimes(MAX_PRINTS);
    expect(layer()).toHaveAttribute("data-phase", "smear");
    step(FADE_AT_MS - SMEAR_AT_MS);
    expect(layer()).toHaveAttribute("data-phase", "fade");
    expect(hands()).toBe(MAX_PRINTS);
    expect(play).toHaveBeenCalledTimes(MAX_PRINTS);
  });

  it("is aria-hidden, inert and has no control, and its hands are decoration", () => {
    const { container } = render(<PageTurnStage turn={{ id: 1, startedAt: 0 }} store={createPageTurnStore(manualClock().clock)} />);
    const layer = container.querySelector('[data-slot="page-turn"]') as HTMLElement;
    expect(layer).toHaveAttribute("aria-hidden", "true");
    expect(layer).toHaveAttribute("inert");
    expect(layer.querySelector("button, a, input, [tabindex]")).toBeNull();
  });

  it("voices what it can when it arrives late, and draws only the prints that have landed", () => {
    const time = manualClock();
    time.advance(450);
    const store = createPageTurnStore(time.clock);
    const { container } = render(<PageTurnStage turn={{ id: 1, startedAt: 0 }} store={store} />);
    expect(container.querySelectorAll('[data-part="hand"]')).toHaveLength(2);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("is a cut if the guest switches to Lights On or reduced motion mid-turn", () => {
    state.view = REDUCED;
    const { container } = render(<PageTurnStage turn={{ id: 1, startedAt: 0 }} store={createPageTurnStore(manualClock().clock)} />);
    expect(container.firstChild).toBeNull();
  });

  it("is over, not paused, when a preference cuts it: the turn ends and does not come back on switching back before the cap", () => {
    const { store, layer, rerender, turn, step } = stageOnClock();
    expect(store.getSnapshot()).not.toBeNull();
    state.view = REDUCED;
    rerender(<PageTurnStage turn={{ ...turn, startedAt: 0 }} store={store} />);
    expect(layer()).toBeNull();
    expect(store.getSnapshot()).toBeNull();
    state.view = FULL;
    rerender(<PageTurnStage turn={{ ...turn, startedAt: 0 }} store={store} />);
    step(100);
    // The store has no turn, so a layer driven by it renders nothing; the stage itself must not resume a cover.
    expect(store.getSnapshot()).toBeNull();
  });

  it("does not bring a cut turn back through the layer when the preference changes back before the cap", async () => {
    state.view = FULL;
    const time = manualClock();
    const store = createPageTurnStore(time.clock);
    const { rerender } = render(<PageTurnLayer store={store} />);
    act(() => void store.start());
    await screen.findByTestId("blood", undefined, { timeout: 3000 });
    state.view = REDUCED;
    rerender(<PageTurnLayer store={store} />);
    expect(store.getSnapshot()).toBeNull();
    state.view = FULL;
    rerender(<PageTurnLayer store={store} />);
    act(() => time.advance(PAGE_TURN_MS / 2));
    expect(store.getSnapshot()).toBeNull();
    expect(document.querySelector('[data-slot="page-turn"]')).toBeNull();
  });
  it("makes no hand-slap after reduced motion cuts the turn, even while sound stays on", () => {
    const { rerender, turn, store, step } = stageOnClock();
    expect(play).toHaveBeenCalledTimes(1);
    state.view = REDUCED;
    rerender(<PageTurnStage turn={{ ...turn, startedAt: 0 }} store={store} />);
    step(PAGE_TURN_MS);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("makes no cue at Lights On or reduced motion from the start", () => {
    for (const view of [REDUCED, PLAIN]) {
      play.mockClear();
      state.view = view;
      render(<PageTurnStage turn={{ id: 1, startedAt: 0 }} store={createPageTurnStore(manualClock().clock)} />);
      expect(play).not.toHaveBeenCalled();
    }
  });

  it("catches up to a boundary the clock crossed between the render and its effect", () => {
    vi.useFakeTimers();
    const time = manualClock();
    const store = createPageTurnStore(time.clock);
    // The render reads 590 ms; by the time the effect looks at the clock it is 610 ms, past the 600 ms smear.
    const readings = [590, 610];
    const spy = vi.spyOn(store, "now").mockImplementation(() => readings.shift() ?? 610);
    const { container } = render(<PageTurnStage turn={{ id: 1, startedAt: 0 }} store={store} />);
    expect(container.querySelector('[data-slot="page-turn"]')).toHaveAttribute("data-phase", "cover");
    act(() => void vi.advanceTimersByTime(0));
    expect(container.querySelector('[data-slot="page-turn"]')).toHaveAttribute("data-phase", "smear");
    spy.mockRestore();
  });

  it("plays nothing when it first mounts after the smear began: the page has cut already", () => {
    const time = manualClock();
    time.advance(SMEAR_AT_MS + 40);
    const store = createPageTurnStore(time.clock);
    store.mount();
    store.start();
    const turn = store.getSnapshot() as { id: number };
    const { container } = render(<PageTurnStage turn={{ id: turn.id, startedAt: 0 }} store={store} />);
    expect(container.firstChild).toBeNull();
    expect(play).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBeNull();
  });

  it("dispatches the hand-slaps a cue gap apart in real time, so the real gate voices every one after a late first slap", () => {
    const gate = createCueGate(CUE_MIN_GAP_MS);
    const dispatched: number[] = [];
    const voiced: boolean[] = [];
    play.mockImplementation((cue: "hand-slap") => {
      dispatched.push(clockNow.read());
      voiced.push(gate.allow(cue, clockNow.read()));
    });
    try {
      // The first slap runs 20 ms late (a render, a busy thread): the second print is due at 300 ms, only 280 ms after it.
      const { step, hands } = stageOnClock(20);
      expect(dispatched).toEqual([20]);
      step(280);
      expect(hands()).toBe(2);
      expect(dispatched).toEqual([20]);
      step(20);
      expect(dispatched).toEqual([20, 320]);
      step(CUE_GAP_MS);
      expect(dispatched).toEqual([20, 320, 620]);
      step(PAGE_TURN_MS);
      expect(dispatched).toHaveLength(MAX_PRINTS);
      for (let i = 1; i < dispatched.length; i++) {
        expect((dispatched[i] as number) - (dispatched[i - 1] as number)).toBeGreaterThanOrEqual(CUE_MIN_GAP_MS);
      }
      expect(voiced).toEqual(dispatched.map(() => true));
    } finally {
      play.mockReset();
    }
  });

  it("stops a slap that is still waiting for its gap when the turn is cut", () => {
    const { rerender, turn, store, step } = stageOnClock(20);
    step(280);
    expect(play).toHaveBeenCalledTimes(1);
    state.view = REDUCED;
    rerender(<PageTurnStage turn={{ ...turn, startedAt: 0 }} store={store} />);
    step(PAGE_TURN_MS);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("cuts instead of starting the wipe and the fade together when the timer runs from the cover into the fade", () => {
    const { layer, hands, step, store } = stageOnClock();
    expect(layer()).toHaveAttribute("data-phase", "cover");
    step(FADE_AT_MS + 20);
    expect(layer()).toBeNull();
    expect(hands()).toBe(0);
    expect(store.getSnapshot()).toBeNull();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("cuts a smear that first shows too late to cross before the fade, and plays one that is only a little late", () => {
    const late = stageOnClock();
    late.step(SMEAR_AT_MS + WIPE_START_SLACK_MS + 10);
    expect(late.layer()).toBeNull();
    expect(late.store.getSnapshot()).toBeNull();
    late.unmount();

    const near = stageOnClock();
    near.step(SMEAR_AT_MS + WIPE_START_SLACK_MS - 10);
    expect(near.layer()).toHaveAttribute("data-phase", "smear");
    near.step(FADE_AT_MS);
    expect(near.layer()).toHaveAttribute("data-phase", "fade");
  });

  it("places the drips on the rendered palms and moves them when the screen is resized", () => {
    const { step } = stageOnClock();
    step(CUE_GAP_MS);
    const before = canvas.sources.map((s) => ({ x: s.x, y: s.y }));
    expect(before).toHaveLength(4);
    const size = { w: window.innerWidth, h: window.innerHeight };
    const turnPlan = printPlan(1);
    const print = turnPlan[0] as PrintPlan;
    const expected = dripOrigins(print, size, Number.parseFloat(space["--nd-space-8"]));
    expect(before[0]?.x).toBeCloseTo(expected[0]?.x as number, 6);
    expect(before[0]?.y).toBeCloseTo(expected[0]?.y as number, 6);
    const oldW = window.innerWidth;
    const oldH = window.innerHeight;
    try {
      window.innerWidth = oldW * 2;
      window.innerHeight = oldH * 2;
      act(() => void window.dispatchEvent(new Event("resize")));
      const after = canvas.sources;
      const moved = dripOrigins(print, { w: oldW * 2, h: oldH * 2 }, Number.parseFloat(space["--nd-space-8"]));
      expect(after[0]?.x).toBeCloseTo(moved[0]?.x as number, 6);
      expect(after[0]?.x).not.toBeCloseTo(before[0]?.x as number, 1);
    } finally {
      window.innerWidth = oldW;
      window.innerHeight = oldH;
    }
  });
});

describe("PageTurnLayer preload and keyboard (R07.7.6)", () => {
  const PRELOAD_MS = 3000;

  it("fetches the stage in the idle on a booking route at full motion", () => {
    vi.useFakeTimers();
    const preload = vi.fn();
    render(<PageTurnLayer store={createPageTurnStore(manualClock().clock)} preload preloadStage={preload} />);
    act(() => void vi.advanceTimersByTime(PRELOAD_MS));
    expect(preload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["off a booking route", FULL, false],
    ["at reduced motion", REDUCED, true],
    ["at Lights On", PLAIN, true],
  ])("does not fetch the stage %s", (_name, view, onRoute) => {
    vi.useFakeTimers();
    state.view = view;
    const preload = vi.fn();
    render(<PageTurnLayer store={createPageTurnStore(manualClock().clock)} preload={onRoute} preloadStage={preload} />);
    act(() => void vi.advanceTimersByTime(PRELOAD_MS * 3));
    expect(preload).not.toHaveBeenCalled();
  });

  it("starts the fetch when the guest reaches a booking route, and not before", () => {
    vi.useFakeTimers();
    const preload = vi.fn();
    const store = createPageTurnStore(manualClock().clock);
    const { rerender } = render(<PageTurnLayer store={store} preload={false} preloadStage={preload} />);
    act(() => void vi.advanceTimersByTime(PRELOAD_MS * 2));
    expect(preload).not.toHaveBeenCalled();
    rerender(<PageTurnLayer store={store} preload preloadStage={preload} />);
    act(() => void vi.advanceTimersByTime(PRELOAD_MS));
    expect(preload).toHaveBeenCalledTimes(1);
  });

  it("knows the three routes a turn leaves from", () => {
    expect(isTurnRoute("/hotel/h-1")).toBe(true);
    expect(isTurnRoute("/ledger/stay-1")).toBe(true);
    expect(isTurnRoute("/payment/stay-1")).toBe(true);
    for (const path of ["/", "/results", "/confirmation/stay-1", "/gallery", "/nowhere", "/hotel", "/hotel/"]) {
      expect(isTurnRoute(path)).toBe(false);
    }
  });

  it("matches the way the router does: case-insensitive, a trailing slash allowed, nothing after the parameter", () => {
    for (const path of ["/Hotel/h-1", "/HOTEL/h-1/", "/Ledger/stay-1", "/payment/stay-1/"]) expect(isTurnRoute(path)).toBe(true);
    for (const path of ["/payment/stay-1/unknown", "/hotel/h-1/extra", "/ledger/stay-1/x/y", "/hotels/h-1", "/hotel//"]) {
      expect(isTurnRoute(path)).toBe(false);
    }
  });

  it("ends the decorative turn when the guest presses Tab, and not for other keys", () => {
    const store = createPageTurnStore(manualClock().clock);
    render(<PageTurnLayer store={store} preload={false} />);
    act(() => void store.start());
    expect(store.getSnapshot()).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(store.getSnapshot()).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(store.getSnapshot()).toBeNull();
    expect(document.querySelector('[data-slot="page-turn"]')).toBeNull();
  });

  it("ends the turn on Shift+Tab as well", () => {
    const store = createPageTurnStore(manualClock().clock);
    render(<PageTurnLayer store={store} preload={false} />);
    act(() => void store.start());
    fireEvent.keyDown(document.body, { key: "Tab", shiftKey: true });
    expect(store.getSnapshot()).toBeNull();
  });
});