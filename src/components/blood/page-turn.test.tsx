import { act, render, renderHook, screen } from "@testing-library/react";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import { createPageTurnStore, PageTurnLayer, usePageTurn, PAGE_TURN_MS } from "./page-turn";
import type { PageTurnClock } from "./page-turn";
import PageTurnStage from "./page-turn-stage";
import { FADE_AT_MS, MAX_PRINTS, nextChangeAfter, phaseAt, PRINT_AT_MS, SMEAR_AT_MS } from "./page-turn-timing";
import { printPlan } from "./print-plan";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const state = { view: FULL };
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

const play = vi.fn();
vi.mock("../../sound/use-sound", () => ({ useSound: () => ({ play }) }));
// The stage chunk is replaced where the layer's own behaviour is under test.
vi.mock("./blood-canvas", () => ({ default: () => <canvas data-testid="blood" aria-hidden="true" /> }));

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
  it("lands up to four prints, then the smear, then the fade, inside about 1.4 s", () => {
    expect(MAX_PRINTS).toBe(4);
    expect(PRINT_AT_MS).toHaveLength(4);
    expect(PAGE_TURN_MS).toBeLessThanOrEqual(1500);
    expect(phaseAt(0)).toEqual({ prints: 1, smear: false, fade: false, done: false });
    expect(phaseAt(SMEAR_AT_MS)).toMatchObject({ prints: 4, smear: true, fade: false });
    expect(phaseAt(FADE_AT_MS)).toMatchObject({ fade: true, done: false });
    expect(phaseAt(PAGE_TURN_MS).done).toBe(true);
  });

  it("finds the next change, and none after the cap", () => {
    expect(nextChangeAfter(0)).toBe(200);
    expect(nextChangeAfter(PAGE_TURN_MS)).toBeNull();
  });

  it("plans the same prints for the same turn and different ones for the next", () => {
    expect(printPlan(3)).toEqual(printPlan(3));
    expect(printPlan(3)).not.toEqual(printPlan(4));
    expect(printPlan(1, 99)).toHaveLength(4);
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
  it("lands the prints one by one, up to four, with a hand-slap for each, then the smear and the fade", () => {
    vi.useFakeTimers();
    const time = manualClock();
    const store = createPageTurnStore(time.clock);
    const turn = { id: 2, startedAt: 0 };
    const sync = () => vi.advanceTimersByTime(0);
    const { container } = render(<PageTurnStage turn={turn} store={store} />);
    const layer = () => container.querySelector('[data-slot="page-turn"]') as HTMLElement;
    const hands = () => container.querySelectorAll('[data-part="hand"]').length;
    const step = (ms: number) => {
      act(() => {
        time.advance(ms);
        vi.advanceTimersByTime(ms);
        sync();
      });
    };
    expect(hands()).toBe(1);
    expect(layer()).toHaveAttribute("data-phase", "cover");
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith("hand-slap");
    step(200);
    expect(hands()).toBe(2);
    step(200);
    step(200);
    expect(hands()).toBe(4);
    expect(play).toHaveBeenCalledTimes(4);
    step(SMEAR_AT_MS - 600);
    expect(layer()).toHaveAttribute("data-phase", "smear");
    step(FADE_AT_MS - SMEAR_AT_MS);
    expect(layer()).toHaveAttribute("data-phase", "fade");
    expect(hands()).toBe(4);
    expect(play).toHaveBeenCalledTimes(4);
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
    expect(container.querySelectorAll('[data-part="hand"]')).toHaveLength(3);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("is a cut if the guest switches to Lights On or reduced motion mid-turn", () => {
    state.view = REDUCED;
    const { container } = render(<PageTurnStage turn={{ id: 1, startedAt: 0 }} store={createPageTurnStore(manualClock().clock)} />);
    expect(container.firstChild).toBeNull();
  });
});
