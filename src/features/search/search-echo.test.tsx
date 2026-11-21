import { cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_ADULTS, MAX_CHILDREN, MAX_ROOMS } from "../../../shared/search-request-rules";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
}));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { DestinationField } from "./destination-field";
import { addDays, draftFrom, guestCount } from "./form-draft";
import type { FormDraft } from "./form-draft";
import { GuestsField } from "./guests-field";
import { SearchEcho } from "./search-echo";
import { SortAndFilters } from "./sort-and-filters";
import { StayDatesField } from "./stay-dates-field";
import type { PlacesDeps } from "./use-places";

const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const TODAY = "2026-11-21";

// A lookup that never answers: the property is about the echo, not the place list.
const quietPlaces: PlacesDeps = {
  fetchPlaces: () => new Promise(() => {}),
  setTimer: () => 0,
  clearTimer: () => {},
};

afterEach(() => {
  state.view = WITCHING;
});

const raked = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-slot="raked"]')];
const valueOf = (el: HTMLElement) => el.querySelector('[data-slot="raked-value"]')?.textContent ?? el.textContent;
const hidden = (el: HTMLElement) => el.closest('[aria-hidden="true"]') !== null;
const noop = () => {};

describe("SearchEcho", () => {
  it("draws nothing at Lights On, for text it cannot draw, over 12 characters or for no guests", () => {
    for (const element of [
      <SearchEcho key="a" kind="text" text="Lisbon" height={56} />,
      <SearchEcho key="b" kind="tally" count={3} height={56} />,
    ]) {
      state.view = LIGHTS_ON;
      const { container, unmount } = render(element);
      expect(container.innerHTML).toBe("");
      unmount();
    }
    state.view = WITCHING;
    for (const text of ["", "   ", "-", "日本", "Villa Santa Maria"]) {
      const { container, unmount } = render(<SearchEcho kind="text" text={text} height={56} />);
      expect(container.innerHTML).toBe("");
      unmount();
    }
    const { container } = render(<SearchEcho kind="tally" count={0} height={56} />);
    expect(container.innerHTML).toBe("");
  });

  it("draws the value inside an aria-hidden wrapper", () => {
    const { container } = render(<SearchEcho kind="text" text="Lisbon" height={56} chosen />);
    const [mark] = raked(container);
    expect(mark && valueOf(mark)).toBe("Lisbon");
    expect(mark?.dataset.state).toBe("chosen");
    expect(mark && hidden(mark)).toBe(true);
  });
});

const drawable = fc
  .array(fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+ "), { minLength: 1, maxLength: 12 })
  .map((chars) => chars.join(""))
  .filter((text) => text.trim() !== "");

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

describe("properties", () => {
  // Feature: front-desk-search, Property P04.15: Raked echoes equal their controls
  it("P04.15: the raked destination equals its control, no other field is raked, and none is drawn at Lights On", () => {
    fc.assert(
      fc.property(
        drawable,
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 1, max: 30 }),
        fc.array(fc.record({ adults: fc.integer({ min: 1, max: MAX_ADULTS }), children: fc.integer({ min: 0, max: MAX_CHILDREN }) }), {
          minLength: 1,
          maxLength: MAX_ROOMS,
        }),
        fc.uniqueArray(fc.constantFrom(3, 4, 5)),
        fc.boolean(),
        (text, offset, nights, rooms, stars, lightsOn) => {
          state.view = lightsOn ? LIGHTS_ON : WITCHING;
          const checkIn = addDays(TODAY, offset);
          const checkOut = addDays(checkIn, nights);
          const draft: FormDraft = {
            ...draftFrom({}),
            text,
            range: [checkIn, checkOut],
            stars,
            rooms: rooms.map((r) => ({ adults: r.adults, children: r.children, ages: Array.from({ length: r.children }, () => 5) })),
          };
          const { container } = render(
            <form>
              <DestinationField text={draft.text} location={null} onChange={noop} placesDeps={quietPlaces} />
              <StayDatesField range={draft.range} showError={false} today={TODAY} onRangeChange={noop} onInvalidChange={noop} />
              <GuestsField draft={draft} onDraft={noop} />
              <SortAndFilters draft={draft} onDraft={noop} />
            </form>,
          );
          try {
            const marks = raked(container);
            if (lightsOn) {
              expect(marks).toHaveLength(0);
              return;
            }
            for (const mark of marks) expect(hidden(mark)).toBe(true);

            const word = container.querySelector('[data-part="word"] [data-slot="raked"]') as HTMLElement;
            const input = container.querySelector('[data-slot="combobox-input"]') as HTMLInputElement;
            expect(valueOf(word)).toBe(input.value);

            // The dates are the typed inputs; the moon calendar is their costume, so no raked copy sits over them.
            const inputs = [...container.querySelectorAll<HTMLInputElement>('[data-slot="date-picker-input"]')];
            expect(inputs.map((i) => i.value)).toEqual([ddmmyyyy(checkIn), ddmmyyyy(checkOut)]);
            expect(container.querySelector('[data-field="stay-dates"] [data-slot="raked"]')).toBeNull();

            // The party is marked by the room candelabra, never by a raked tally beside it; the summary is plain type.
            expect(container.querySelector('[data-field="guests"] [data-slot="raked"]')).toBeNull();
            const counts = [...container.querySelectorAll<HTMLInputElement>('[data-part="room"] [data-slot="number-input-control"]')]
              .filter((i) => !(i.getAttribute("aria-labelledby") ?? "").includes("age"))
              .map((i) => Number(i.value));
            expect(guestCount(draft.rooms)).toBe(
              draft.rooms.reduce((sum, r) => sum + (r.adults ?? 0) + (r.children ?? 0), 0),
            );
            expect(counts.length).toBeGreaterThanOrEqual(draft.rooms.length * 2);

            // No filter value is raked: the price ceiling is gone from the door (R04.8.9 withdrawn).
            expect(container.querySelector('[data-field="price"], [data-field="name"]')).toBeNull();
            expect(container.querySelector(':is([data-field="stars"], [data-field="sort"]) [data-slot="raked"]')).toBeNull();
            expect(marks).toHaveLength(1);
          } finally {
            cleanup();
          }
        },
      ),
      { numRuns: 100 },
    );
  }, 120_000);
});
