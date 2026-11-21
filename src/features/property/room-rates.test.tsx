import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc from "fast-check";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Offer } from "../../../shared/schemas/offer";
import RoomRates from "./room-rates";
import type { OfferView, RoomGroup } from "./types";
import type { FrightView } from "../../theme/fright";
import type { FrightLevel } from "../../theme/tokens";

const fright = vi.hoisted(() => ({ view: { presentation: "full", scenery: "still", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => fright.view }));

const VIEWS: Record<FrightLevel, FrightView> = {
  "lights-on": { presentation: "plain", scenery: "none", motion: "reduced" },
  dusk: { presentation: "full", scenery: "still", motion: "full" },
  "witching-hour": { presentation: "full", scenery: "changing", motion: "full" },
};
const sound = vi.hoisted(() => ({ play: vi.fn() }));
vi.mock("../../sound/use-sound", () => ({
  useSound: () => ({ status: "ready", pressed: true, silentHere: false, play: sound.play, setAmbient: vi.fn(), toggle: vi.fn() }),
}));

// Groups are built by hand from the lane 0 types (tasks.md: lane B never builds them with lane A code).
function viewOf(id: string, amount: number, selectable = true): OfferView {
  const offer: Offer = {
    id,
    total: { amount, currency: "USD" },
    tax: null,
    refundable: selectable,
    freeCancellation: selectable,
    freeCancellationDeadline: "2026-12-08T18:00:00Z",
    cancellations: [],
    valueAdds: [],
    rooms: [
      { idx: 0, name: "Garden Twin", boardBasis: "Room only", boardCode: null, beds: [], occupancy: 2, areaSqm: null, amenities: [], images: [], propertyRoomId: "r1" },
    ],
  };
  return {
    offer,
    selectable,
    // Only expiry blocks a key, so an unselectable key here is an expired one.
    blockedReason: selectable ? null : "expired",
    termsNote: null,
    label: `Garden Twin, room only, ${selectable ? "free cancellation until 8 Dec 2026, 18:00 UTC" : "non-refundable"}, USD ${amount / 100} total, ${id}`,
    board: "Room only",
    groupName: "Garden Twin",
    endedDeadline: null,
  };
}

function groupOf(views: OfferView[], key = "g1"): RoomGroup {
  const bookable = views.filter((v) => v.selectable);
  return {
    key,
    name: "Garden Twin",
    rooms: views[0]?.offer.rooms ?? [],
    occupancy: 2,
    images: [],
    offers: views,
    fromTotal: bookable[0]?.offer.total ?? null,
  };
}

function Rates({ group, initial = null, onSelect }: { group: RoomGroup; initial?: string | null; onSelect?: (id: string) => void }) {
  const [selected, setSelected] = useState<string | null>(initial);
  const [expanded, setExpanded] = useState(false);
  return (
    <RoomRates
      group={group}
      selectedOfferId={selected}
      expanded={expanded}
      onSelect={(id) => {
        onSelect?.(id);
        setSelected(id);
      }}
      onShowMore={() => setExpanded(true)}
      terms={<p>Terms of {selected}</p>}
      markHeight={80}
    />
  );
}

const options = () => screen.queryAllByRole("option");

beforeEach(() => sound.play.mockClear());
afterEach(() => {
  fright.view = VIEWS.dusk;
});

describe("RoomRates", () => {
  it("is one named single-select Listbox with one option per offer and nothing else", () => {
    const group = groupOf([viewOf("a", 21600), viewOf("b", 23900), viewOf("c", 30000, false)]);
    render(<Rates group={group} />);
    const list = screen.getByRole("listbox", { name: "Rates for Garden Twin" });
    expect(list).not.toHaveAttribute("aria-multiselectable", "true");
    expect(options().map((o) => o.textContent)).toEqual(group.offers.map((v) => expect.stringContaining(v.label)));
    expect(options()).toHaveLength(3);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Raked into the door");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Rates, lowest total first");
  });

  it("selects nothing on its own", () => {
    render(<Rates group={groupOf([viewOf("a", 21600), viewOf("b", 23900)])} />);
    expect(options().filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(0);
    expect(screen.queryByText(/Terms of/)).not.toBeInTheDocument();
  });

  it("arrow keys move focus without selecting or jingling, and skip keys that cannot be taken", async () => {
    const onSelect = vi.fn();
    render(<Rates group={groupOf([viewOf("a", 21600), viewOf("b", 23900, false), viewOf("c", 30000)])} onSelect={onSelect} />);
    await userEvent.tab();
    expect(document.activeElement).toBe(options()[0]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(options()[2]);
    expect(onSelect).not.toHaveBeenCalled();
    expect(sound.play).not.toHaveBeenCalled();
    expect(options()[1]).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith("c");
    expect(options()[2]).toHaveAttribute("aria-selected", "true");
  });

  it("jingles once per new selection, not again for the same key, and never for a disabled key", async () => {
    const onSelect = vi.fn();
    render(<Rates group={groupOf([viewOf("a", 21600), viewOf("b", 23900, false), viewOf("c", 30000)])} onSelect={onSelect} />);
    await userEvent.click(options()[0] as HTMLElement);
    expect(sound.play).toHaveBeenCalledTimes(1);
    expect(sound.play).toHaveBeenCalledWith("key-jingle");
    await userEvent.click(options()[0] as HTMLElement);
    expect(sound.play).toHaveBeenCalledTimes(1);
    await userEvent.click(options()[1] as HTMLElement);
    expect(sound.play).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls).toEqual([["a"]]);
    await userEvent.click(options()[2] as HTMLElement);
    expect(sound.play).toHaveBeenCalledTimes(2);
  });

  it("shows the terms only while the selected key is in this group", () => {
    const group = groupOf([viewOf("a", 21600), viewOf("b", 23900)]);
    const { unmount } = render(<Rates group={group} initial="b" />);
    expect(screen.getByText("Terms of b")).toBeInTheDocument();
    unmount();
    render(<Rates group={group} initial="elsewhere" />);
    expect(screen.queryByText(/Terms of/)).not.toBeInTheDocument();
    expect(options().filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(0);
  });

  it("draws five keys, then adds the rest to the same list with typeset totals and focuses the first added", async () => {
    const views = Array.from({ length: 7 }, (_, i) => viewOf(`k${i}`, 20000 + i * 100));
    render(<Rates group={groupOf(views)} />);
    expect(options()).toHaveLength(5);
    expect(document.querySelectorAll('[data-part="key"][data-drawn="true"]')).toHaveLength(5);
    await userEvent.click(screen.getByRole("button", { name: "Show more rates" }));
    expect(screen.getAllByRole("listbox")).toHaveLength(1);
    expect(options()).toHaveLength(7);
    expect(document.querySelectorAll('[data-part="key"][data-drawn="true"]')).toHaveLength(5);
    expect(document.querySelectorAll('[data-part="key"][data-drawn="false"] [data-part="total-type"]')).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Show more rates" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(options()[5]);
    await userEvent.click(options()[6] as HTMLElement);
    expect(options()[6]).toHaveAttribute("aria-selected", "true");
    expect(sound.play).toHaveBeenCalledTimes(1);
  });

  it("after Show more rates focuses the first revealed key that can be taken", async () => {
    const views = Array.from({ length: 8 }, (_, i) => viewOf(`k${i}`, 20000 + i * 100, i !== 5));
    render(<Rates group={groupOf(views)} />);
    await userEvent.click(screen.getByRole("button", { name: "Show more rates" }));
    expect(document.activeElement).toBe(options()[6]);
  });

  it("keeps a selection that moved past the first five keys on show", () => {
    const views = Array.from({ length: 7 }, (_, i) => viewOf(`k${i}`, 20000 + i * 100));
    render(<Rates group={groupOf(views)} initial="k6" />);
    expect(options()).toHaveLength(7);
    expect(options()[6]).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("button", { name: "Show more rates" })).not.toBeInTheDocument();
    expect(screen.getByText("Terms of k6")).toBeInTheDocument();
  });

  it("keeps the list open after a forced opening when a first key is then chosen", async () => {
    const views = Array.from({ length: 7 }, (_, i) => viewOf(`k${i}`, 20000 + i * 100));
    render(<Rates group={groupOf(views)} initial="k6" />);
    await userEvent.click(options()[0] as HTMLElement);
    expect(options()).toHaveLength(7);
    expect(screen.queryByRole("button", { name: "Show more rates" })).not.toBeInTheDocument();
  });

  it("has no Show more rates Button for five keys or fewer", () => {
    render(<Rates group={groupOf(Array.from({ length: 5 }, (_, i) => viewOf(`k${i}`, 20000 + i)))} />);
    expect(screen.queryByRole("button", { name: "Show more rates" })).not.toBeInTheDocument();
  });

  describe("properties", () => {
    // Feature: property-and-key-rack, Property 9: One key per offer, at most 5 drawn per group, at most 30 before any press, all reachable
    it("P05.9 (rendered): no key without an offer, no offer twice, at most 5 drawn", async () => {
      const groups = fc
        .array(fc.record({ amount: fc.integer({ min: 0, max: 1_000_000 }), selectable: fc.boolean() }), { minLength: 1, maxLength: 14 })
        .map((rows) => groupOf(rows.map((r, i) => viewOf(`o${i}`, r.amount, r.selectable))));
      await fc.assert(
        fc.asyncProperty(groups, fc.boolean(), fc.constantFrom<FrightLevel>("dusk", "lights-on"), async (group, press, level) => {
          fright.view = VIEWS[level];
          render(<Rates group={group} />);
          try {
            const more = screen.queryByRole("button", { name: "Show more rates" });
            expect(more !== null).toBe(group.offers.length > 5);
            if (press && more) await act(async () => more.click());
            const shown = options();
            const expected = press && more ? group.offers.length : Math.min(5, group.offers.length);
            expect(shown).toHaveLength(expected);
            const labels = shown.map((o) => o.querySelector('[data-part="label"]')?.textContent);
            expect(new Set(labels).size).toBe(shown.length);
            expect(labels).toEqual(group.offers.slice(0, expected).map((v) => v.label));
            const drawn = document.querySelectorAll('[data-part="key"][data-drawn="true"]').length;
            expect(drawn).toBeLessThanOrEqual(5);
            if (level === "lights-on") expect(document.querySelector('[data-mode="drawn"]')).toBeNull();
          } finally {
            cleanup();
          }
        }),
        { numRuns: 100 },
      );
    }, 60_000);
  });
});
