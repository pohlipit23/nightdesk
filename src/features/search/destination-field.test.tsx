// The Destination field's talking board: its room is held before the chunk arrives (the input and the form below
// do not move when it lands), and its matches are keyed by the places' own keys.
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Place } from "../../../shared/schemas/place";
import type { FrightView } from "../../theme/fright";
import type { Board } from "./use-board";

const costume = vi.hoisted(() => ({
  board: null as Board | null,
  pending: true,
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
  listeners: new Set<() => void>(),
}));

vi.mock("../../theme/fright", () => ({ useFrightView: () => costume.view }));
vi.mock("./use-board", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    costume.listeners.add(listener);
    return () => costume.listeners.delete(listener);
  };
  return {
    useBoardStatus: () => {
      const board = useSyncExternalStore(subscribe, () => costume.board);
      const pending = useSyncExternalStore(subscribe, () => costume.pending && costume.board === null);
      return { board, pending };
    },
  };
});

import { doorCopy } from "./copy";
import { DestinationField } from "./destination-field";
import type { FormDraft } from "./form-draft";
import { PLACES_CEILING_MS, PLACES_QUIET_MS, PLACES_SLOW_MS } from "./use-places";
import type { PlacesDeps } from "./use-places";

const notify = () => act(() => costume.listeners.forEach((listener) => listener()));
async function arrive() {
  costume.board = await import("./board");
  notify();
}

const SPRINGFIELDS: Place[] = [
  { id: "nd-place-springfield-a", name: "Springfield", locationType: "place_id" },
  { id: "nd-place-springfield-b", name: "Springfield", locationType: "place_id" },
];

function Harness({ places = [], deps }: { places?: Place[]; deps?: PlacesDeps }) {
  const [text, setText] = useState("");
  const [location, setLocation] = useState<FormDraft["location"]>(null);
  return (
    <DestinationField
      text={text}
      location={location}
      onChange={(patch) => {
        if (patch.text !== undefined) setText(patch.text);
        if (patch.location !== undefined) setLocation(patch.location);
      }}
      placesDeps={
        deps ?? {
        fetchPlaces: async () => places,
        setTimer: (fn) => setTimeout(fn, 0),
        clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
        }
      }
    />
  );
}

const room = () => document.querySelector('[data-part="board-room"]') as HTMLElement | null;
const boardEl = () => document.querySelector('[data-slot="talking-board"]') as HTMLElement | null;
const input = () => screen.getByRole("combobox", { name: new RegExp(doorCopy.destination.label) });

function reset(view: FrightView, pending: boolean) {
  costume.board = null;
  costume.pending = pending;
  costume.view = view;
}
const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };

describe("DestinationField's board room", () => {
  it("is there from the first Witching Hour paint, empty, and the board lands in the same room without moving the input", async () => {
    reset(WITCHING, true);
    render(<Harness />);
    const before = room();
    expect(before).not.toBeNull();
    expect(before).toHaveAttribute("aria-hidden", "true");
    expect(boardEl()).toBeNull();
    // The room carries the drawing's size for its ratio (search-door.css reads these two).
    expect(before?.style.getPropertyValue("--board-w")).toMatch(/^\d+$/);
    expect(before?.style.getPropertyValue("--board-h")).toMatch(/^\d+$/);
    // The input sits after the room, and keeps its place in the document when the board arrives.
    const field = input();
    const where = field.closest('[data-part="where"]') as HTMLElement;
    const order = () => [...where.children].map((el) => el.getAttribute("data-part") ?? el.getAttribute("data-slot"));
    const sequence = order();
    await arrive();
    expect(boardEl()).not.toBeNull();
    expect(room()).toBe(before);
    expect(room()?.contains(boardEl())).toBe(true);
    expect(order()).toEqual(sequence);
    expect(input()).toBe(field);
  });

  it("is not drawn at Lights On, and is let go when the costume could not load", () => {
    reset(LIGHTS_ON, false);
    const plain = render(<Harness />);
    expect(room()).toBeNull();
    plain.unmount();
    reset(WITCHING, false);
    render(<Harness />);
    expect(room()).toBeNull();
    expect(boardEl()).toBeNull();
    expect(input()).toBeInTheDocument();
  });
});

describe("DestinationField's board matches", () => {
  it("draws two places that share a name as two matches, keyed by their own keys, with no key warning", async () => {
    reset(WITCHING, false);
    costume.board = await import("./board");
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const user = userEvent.setup();
      render(<Harness places={SPRINGFIELDS} />);
      await user.click(input());
      await user.keyboard("Spr");
      await waitFor(() => expect(document.querySelectorAll('[data-slot="talking-board"] [data-part="matches"] li')).toHaveLength(2));
      expect([...document.querySelectorAll('[data-slot="talking-board"] [data-part="matches"] li')].map((li) => li.textContent)).toEqual(["Springfield", "Springfield"]);
      expect(await screen.findAllByRole("option", { name: "Springfield" })).toHaveLength(2);
      expect(warn.mock.calls.flat().join(" ")).not.toMatch(/same key|unique "key"/);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("DestinationField's slow lookup (R04.1.12, R04.1.13, amended 2026-12-01)", () => {
  /** Timers the test fires by delay, and a places API that answers only when told to. */
  function slowDeps() {
    const timers = new Map<number, { ms: number; fn: () => void }>();
    let next = 1;
    const answers: ((p: Place[]) => void)[] = [];
    const deps: PlacesDeps = {
      fetchPlaces: () => new Promise<Place[]>((resolve) => answers.push(resolve)),
      setTimer: (fn, ms) => {
        const id = next++;
        timers.set(id, { ms, fn });
        return id;
      },
      clearTimer: (id) => {
        timers.delete(id as number);
      },
    };
    const fire = (ms: number) =>
      act(async () => {
        for (const [id, t] of [...timers]) {
          if (t.ms !== ms) continue;
          timers.delete(id);
          t.fn();
        }
      });
    return { deps, answers, fire };
  }
  const status = () => document.querySelector('[data-slot="combobox-status"]');

  it("says the directory is slow once in the polite status, then offers Try again at the ceiling", async () => {
    reset(LIGHTS_ON, false);
    const s = slowDeps();
    const user = userEvent.setup();
    render(<Harness deps={s.deps} />);
    await user.click(input());
    await user.keyboard("Bri");
    await s.fire(PLACES_QUIET_MS);
    expect(status()).toHaveTextContent(doorCopy.destination.loading);
    expect(status()).toHaveAttribute("aria-live", "polite");
    await s.fire(PLACES_SLOW_MS);
    expect(status()).toHaveTextContent(doorCopy.destination.slow);
    expect(screen.queryByText(doorCopy.destination.error)).toBeNull();
    await s.fire(PLACES_CEILING_MS);
    expect(document.getElementById("destination-error")).toHaveTextContent(doorCopy.destination.error);
    expect(input()).toHaveAccessibleDescription(new RegExp(doorCopy.destination.error));
    expect(input()).toHaveValue("Bri");
    await user.click(screen.getByRole("button", { name: doorCopy.destination.retry }));
    expect(document.getElementById("destination-error")).toBeNull();
    expect(status()).toHaveTextContent(doorCopy.destination.loading);
    await act(async () => s.answers.at(-1)?.([SPRINGFIELDS[0] as Place]));
    expect(await screen.findByRole("option", { name: "Springfield" })).toBeInTheDocument();
  });

  it("never shows the slow line for an answer before the slow mark", async () => {
    reset(LIGHTS_ON, false);
    const s = slowDeps();
    const user = userEvent.setup();
    render(<Harness deps={s.deps} />);
    await user.click(input());
    await user.keyboard("Spr");
    await s.fire(PLACES_QUIET_MS);
    await act(async () => s.answers[0]?.(SPRINGFIELDS));
    await s.fire(PLACES_SLOW_MS);
    expect(document.body).not.toHaveTextContent(doorCopy.destination.slow);
    expect(await screen.findAllByRole("option", { name: "Springfield" })).toHaveLength(2);
  });
});
