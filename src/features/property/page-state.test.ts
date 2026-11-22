import { act, render } from "@testing-library/react";
import fc from "fast-check";
import { createElement, useReducer } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

// The dial as the page sees it: only through useFrightView. The level API stays with the dial itself
// (src/theme/fright-boundary.test.ts), so the test drives the view the hook returns.
const dial = vi.hoisted(() => {
  let view: { presentation: "plain" | "full"; scenery: "none" | "changing"; motion: "reduced" | "full" } = {
    presentation: "full",
    scenery: "changing",
    motion: "full",
  };
  const listeners = new Set<() => void>();
  return {
    get: () => view,
    set(next: typeof view) {
      view = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
});

vi.mock("../../theme/fright", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useFrightView: () => useSyncExternalStore(dial.subscribe, dial.get, dial.get) };
});

import { useFrightView } from "../../theme/fright";
import { initialPageState, pageReducer, photoPageOf } from "./page-state";
import type { PageEvent, PageState } from "./page-state";

const ids = (...values: string[]): ReadonlySet<string> => new Set(values);
const run = (events: readonly PageEvent[], from: PageState = initialPageState()): PageState => events.reduce(pageReducer, from);

describe("pageReducer", () => {
  it("starts on the house tab with nothing selected, the closet shut and one batch revealed", () => {
    const s = initialPageState();
    expect(s).toMatchObject({ tab: "house", selectedOfferId: null, closetOpen: false, revealedBatches: 1, notice: null });
    expect(s.tabChosenByGuest).toBe(false);
    expect([...s.expandedGroups]).toEqual([]);
    expect([...s.selectableIds]).toEqual([]);
  });

  it("keeps the viewer under the house mosaic shut until it is opened, and the same state for a repeat (amended 2026-11-22)", () => {
    const s = initialPageState();
    expect(s.housePhotosOpen).toBe(false);
    expect(pageReducer(s, { type: "house_photos", open: false })).toBe(s);
    const open = pageReducer(s, { type: "house_photos", open: true });
    expect(open.housePhotosOpen).toBe(true);
    expect(pageReducer(open, { type: "house_photos", open: true })).toBe(open);
    // A tab change does not shut it, so it is as the guest left it on coming back to the house.
    expect(run([{ type: "tab", tab: "g1" }, { type: "tab", tab: "house" }], open).housePhotosOpen).toBe(true);
  });

  it("sets the initial tab on offers_loaded until the guest picks a tab", () => {
    let s = run([{ type: "offers_loaded", initialTab: "g1", selectableIds: ids("a") }]);
    expect(s.tab).toBe("g1");
    s = run([{ type: "tab", tab: "house" }, { type: "offers_loaded", initialTab: "g2", selectableIds: ids("a") }], s);
    expect(s.tab).toBe("house");
    expect(s.tabChosenByGuest).toBe(true);
  });

  it("ignores a select of an id that is not selectable", () => {
    const loaded = run([{ type: "offers_loaded", initialTab: "g1", selectableIds: ids("a") }]);
    expect(pageReducer(loaded, { type: "select", offerId: "b" })).toBe(loaded);
    expect(pageReducer(initialPageState(), { type: "select", offerId: "a" }).selectedOfferId).toBeNull();
    expect(pageReducer(loaded, { type: "select", offerId: "a" }).selectedOfferId).toBe("a");
  });

  it("drops a selection that is no longer selectable after offers_loaded, and keeps one that still is", () => {
    const chosen = run([
      { type: "offers_loaded", initialTab: "g1", selectableIds: ids("a", "b") },
      { type: "select", offerId: "a" },
    ]);
    expect(pageReducer(chosen, { type: "offers_loaded", initialTab: "g1", selectableIds: ids("a") }).selectedOfferId).toBe("a");
    // Expiry: nothing is selectable.
    const expired = pageReducer(chosen, { type: "offers_loaded", initialTab: "g1", selectableIds: ids() });
    expect(expired.selectedOfferId).toBeNull();
    expect(pageReducer(expired, { type: "select", offerId: "a" }).selectedOfferId).toBeNull();
  });

  it("keeps the selection across tab changes and the closet state across selections (R05.4.2)", () => {
    const s = run([
      { type: "offers_loaded", initialTab: "g1", selectableIds: ids("a", "b") },
      { type: "select", offerId: "a" },
      { type: "closet", open: true },
      { type: "tab", tab: "g2" },
      { type: "select", offerId: "b" },
    ]);
    expect(s).toMatchObject({ tab: "g2", selectedOfferId: "b", closetOpen: true });
  });

  it("clears a selection, reveals batches and groups, and keeps photo pages per gallery", () => {
    const s = run([
      { type: "offers_loaded", initialTab: "g1", selectableIds: ids("a") },
      { type: "select", offerId: "a" },
      { type: "clear_selection" },
      { type: "show_more_rooms" },
      { type: "show_more_rates", group: "g1" },
      { type: "show_more_rates", group: "g1" },
      { type: "photo", gallery: "house", page: 3 },
      { type: "photo", gallery: "g1", page: 2 },
      { type: "photo", gallery: "g1", page: 0 },
      { type: "photo", gallery: "g1", page: 1.5 },
    ]);
    expect(s.selectedOfferId).toBeNull();
    expect(s.revealedBatches).toBe(2);
    expect([...s.expandedGroups]).toEqual(["g1"]);
    expect(photoPageOf(s, "house")).toBe(3);
    expect(photoPageOf(s, "g1")).toBe(2);
    expect(photoPageOf(s, "g2")).toBe(1);
    expect(photoPageOf(s, "constructor")).toBe(1);
  });

  it("sets and clears the notice without touching the selection", () => {
    const chosen = run([
      { type: "offers_loaded", initialTab: "g1", selectableIds: ids("a") },
      { type: "select", offerId: "a" },
    ]);
    const failed = pageReducer(chosen, { type: "notice", notice: "reserve_failed" });
    expect(failed).toMatchObject({ notice: "reserve_failed", selectedOfferId: "a" });
    expect(pageReducer(failed, { type: "notice", notice: null }).notice).toBeNull();
  });

  it("returns the same object when an event changes nothing", () => {
    const s = initialPageState();
    expect(pageReducer(s, { type: "closet", open: false })).toBe(s);
    expect(pageReducer(s, { type: "clear_selection" })).toBe(s);
    expect(pageReducer(s, { type: "notice", notice: null })).toBe(s);
  });
});

// Generators. Offer ids and group keys come from a small pool so that selects often hit a selectable id.
const idArb = fc.constantFrom("a", "b", "c", "d", "e");
const groupArb = fc.constantFrom("house", "g1", "g2", "g3+g4", "n:Garden Twin|2 single beds");
const idSetArb = fc.uniqueArray(idArb, { maxLength: 5 }).map((values) => new Set(values) as ReadonlySet<string>);

const systemEventArb: fc.Arbitrary<PageEvent> = fc.oneof(
  fc.record({ type: fc.constant("offers_loaded" as const), initialTab: groupArb, selectableIds: idSetArb }),
  fc.record({ type: fc.constant("notice" as const), notice: fc.constantFrom("taken" as const, "reserve_failed" as const, null) }),
);

const guestEventArb: fc.Arbitrary<PageEvent> = fc.oneof(
  fc.record({ type: fc.constant("tab" as const), tab: groupArb }),
  fc.record({ type: fc.constant("select" as const), offerId: idArb }),
  fc.constant({ type: "clear_selection" as const }),
  fc.record({ type: fc.constant("closet" as const), open: fc.boolean() }),
  fc.constant({ type: "show_more_rooms" as const }),
  fc.record({ type: fc.constant("show_more_rates" as const), group: groupArb }),
  fc.record({ type: fc.constant("photo" as const), gallery: groupArb, page: fc.integer({ min: 1, max: 40 }) }),
  fc.record({ type: fc.constant("house_photos" as const), open: fc.boolean() }),
);

const eventsArb = fc.array(fc.oneof(systemEventArb, guestEventArb), { maxLength: 40 });

// The views of Lights On and Witching Hour (src/theme/fright.ts viewOf), with and without reduced motion.
const VIEWS: readonly FrightView[] = [
  { presentation: "plain", scenery: "none", motion: "reduced" },
  { presentation: "full", scenery: "changing", motion: "full" },
  { presentation: "full", scenery: "changing", motion: "reduced" },
];
const WITCHING = VIEWS[1] as FrightView;

/** Holds the page state with the real reducer and reads the dial, as the page does. */
function Harness({ onState }: { onState: (state: PageState, dispatch: (event: PageEvent) => void) => void }) {
  const [state, dispatch] = useReducer(pageReducer, undefined, initialPageState);
  const view = useFrightView();
  onState(state, dispatch);
  return createElement("p", { "data-presentation": view.presentation }, view.presentation);
}

describe("properties", () => {
  afterEach(() => {
    act(() => dial.set(WITCHING));
  });

  // Feature: property-and-key-rack, Property 16: Dial changes never touch page state
  it("P05.16: a dial change between any events leaves the page state as it was", () => {
    fc.assert(
      fc.property(eventsArb, fc.array(fc.constantFrom(...VIEWS), { minLength: 1, maxLength: 4 }), (events, turns) => {
        let current = initialPageState();
        let dispatch: (event: PageEvent) => void = () => {};
        const { unmount, container } = render(
          createElement(Harness, {
            onState: (state: PageState, d: (event: PageEvent) => void) => {
              current = state;
              dispatch = d;
            },
          }),
        );
        try {
          for (const event of events) act(() => dispatch(event));
          const before = current;
          for (const view of turns) {
            act(() => dial.set(view));
            // The tree did render under the new flag.
            expect(container.querySelector("p")?.getAttribute("data-presentation")).toBe(view.presentation);
            // The very same object: no field of the state can have moved.
            expect(current).toBe(before);
          }
          // And the reducer reached the same state the pure fold does, whatever the dial was.
          expect(current).toEqual(run(events));
        } finally {
          unmount();
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: property-and-key-rack, Property 16: Dial changes never touch page state
  it("P05.16: the state has no field that depends on the presentation flag", () => {
    fc.assert(
      fc.property(eventsArb, (events) => {
        const keys = Object.keys(run(events)).sort();
        expect(keys).toEqual(
          ["closetOpen", "expandedGroups", "housePhotosOpen", "notice", "photoPage", "revealedBatches", "selectableIds", "selectedOfferId", "tab", "tabChosenByGuest"].sort(),
        );
      }),
      { numRuns: 100 },
    );
  });

  // Feature: property-and-key-rack, Property 10: Initial tab and empty initial selection
  it("P05.10 (state): no system event ever makes a selection", () => {
    fc.assert(
      fc.property(eventsArb, systemEventArb, (events, system) => {
        const before = run(events);
        const after = pageReducer(before, system);
        // A system event can keep or clear the selection, never set or change it.
        expect(after.selectedOfferId === null || after.selectedOfferId === before.selectedOfferId).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 10: Initial tab and empty initial selection
  it("P05.10 (state): with system events only, nothing is ever selected", () => {
    fc.assert(
      fc.property(fc.array(systemEventArb, { maxLength: 30 }), (events) => {
        let s = initialPageState();
        for (const e of events) {
          s = pageReducer(s, e);
          expect(s.selectedOfferId).toBeNull();
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: property-and-key-rack, Property 10: Initial tab and empty initial selection
  it("P05.10 (state): a selection is always an id the last offers_loaded called selectable", () => {
    fc.assert(
      fc.property(eventsArb, (events) => {
        let s = initialPageState();
        for (const e of events) {
          s = pageReducer(s, e);
          if (s.selectedOfferId !== null) expect(s.selectableIds.has(s.selectedOfferId)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: property-and-key-rack, Property 10: Initial tab and empty initial selection
  it("P05.10 (state): replaying the same guest events gives the same state", () => {
    fc.assert(
      fc.property(eventsArb, (events) => {
        expect(run(events)).toEqual(run(events));
      }),
      { numRuns: 100 },
    );
  });
});
