// The guests field marks the party once. At Witching Hour, with the talking board costume arrived, that mark is each
// room's candelabra; the raked tally the door used to draw is never drawn beside the candles. At Lights On, and while the
// costume is still on its way, the plain summary in type is the only mark. The hint line says "One candle each" only
// while candles are on the door.
import { cleanup, render, screen } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_ADULTS, MAX_CHILDREN, MAX_ROOMS } from "../../../shared/search-request-rules";
import type { FrightView } from "../../theme/fright";
import { Candelabra } from "./board/candelabra";

const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
  /** The costume status the door's hook reports: not yet arrived by default. */
  arrived: false,
  pending: true,
}));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));
vi.mock("./use-board", () => ({
  useBoardStatus: () => ({ board: state.arrived ? { Candelabra } : null, pending: state.pending }),
}));

import { doorCopy } from "./copy";
import { draftFrom, guestCount, partySummary } from "./form-draft";
import type { FormDraft } from "./form-draft";
import { GuestsField } from "./guests-field";

afterEach(() => {
  cleanup();
  state.view = WITCHING;
  state.arrived = false;
  state.pending = true;
});

const noop = () => {};
const draftOf = (rooms: Array<{ adults: number; children: number }>): FormDraft => ({
  ...draftFrom({}),
  rooms: rooms.map((r) => ({ adults: r.adults, children: r.children, ages: Array.from({ length: r.children }, () => 5) })),
});

function mount(draft: FormDraft) {
  return render(<GuestsField draft={draft} onDraft={noop} />);
}

/** Every drawn mark of the party: a raked tally or a candle. */
const markers = (root: HTMLElement) => ({
  tally: root.querySelectorAll('[data-field="guests"] [data-slot="raked"]').length,
  candelabra: root.querySelectorAll('[data-slot="candelabra"]').length,
});

describe("GuestsField marks the party once", () => {
  it("draws the candelabra and no raked tally once the costume has arrived, and keeps the summary in type", () => {
    state.arrived = true;
    state.pending = false;
    const draft = draftOf([{ adults: 2, children: 1 }]);
    const { container } = mount(draft);
    expect(markers(container)).toEqual({ tally: 0, candelabra: 1 });
    expect(container.querySelector('[data-slot="candelabra"]')).toHaveAttribute("data-candles", "3");
    const summary = container.querySelector("#party-summary");
    expect(summary?.textContent).toBe("2 adults, 1 child, 1 room");
    expect(summary?.closest('[aria-hidden="true"]')).toBeNull();
    expect(screen.getByText(doorCopy.guests.candles)).toBeInTheDocument();
    expect(container.textContent).not.toContain("One mark each");
  });

  it("draws no marker, only the plain summary, while the costume is still coming, and holds the candelabra row", () => {
    const { container } = mount(draftOf([{ adults: 3, children: 0 }]));
    expect(markers(container)).toEqual({ tally: 0, candelabra: 0 });
    expect(container.querySelector('[data-part="room"] > [data-part="candles"]')).not.toBeNull();
    expect(container.querySelector("#party-summary")?.textContent).toBe("3 adults, 1 room");
    expect(screen.queryByText(doorCopy.guests.candles)).toBeNull();
  });

  it("draws no marker at Lights On and holds no candelabra row", () => {
    state.view = LIGHTS_ON;
    state.pending = false;
    const { container } = mount(draftOf([{ adults: 2, children: 0 }]));
    expect(markers(container)).toEqual({ tally: 0, candelabra: 0 });
    expect(container.querySelector('[data-part="candles"]')).toBeNull();
    expect(container.querySelector("#party-summary")?.textContent).toBe("2 adults, 1 room");
    expect(screen.queryByText(doorCopy.guests.candles)).toBeNull();
  });

  // Feature: ui-redesign, the party is marked by one kind of marker at a time, and its count is the party.
  it("never shows a raked tally with the candelabra, and its candles equal the guests, for any party and any costume state", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ adults: fc.integer({ min: 1, max: MAX_ADULTS }), children: fc.integer({ min: 0, max: MAX_CHILDREN }) }), {
          minLength: 1,
          maxLength: MAX_ROOMS,
        }),
        fc.constantFrom("arrived", "coming", "lights-on"),
        (rooms, costume) => {
          state.view = costume === "lights-on" ? LIGHTS_ON : WITCHING;
          state.arrived = costume === "arrived";
          state.pending = costume === "coming";
          const draft = draftOf(rooms);
          const { container } = mount(draft);
          try {
            const found = markers(container);
            expect(found.tally).toBe(0);
            expect(found.candelabra).toBe(costume === "arrived" ? rooms.length : 0);
            if (costume === "arrived") {
              const candles = [...container.querySelectorAll('[data-slot="candelabra"]')].reduce(
                (sum, el) => sum + Number(el.getAttribute("data-candles")),
                0,
              );
              expect(candles).toBe(guestCount(draft.rooms));
            }
            expect(container.querySelector("#party-summary")?.textContent).toBe(partySummary(draft.rooms));
          } finally {
            cleanup();
          }
        },
      ),
      { numRuns: 60 },
    );
  }, 60_000);
});
