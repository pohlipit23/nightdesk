// The costume's chunk can resolve while the calendar is open. The popup keeps the calendar it opened with until it
// closes, so the day the guest is on is never unmounted; the moons are there the next time it opens.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import type { Board } from "./use-board";

const costume = vi.hoisted(() => ({ board: null as Board | null, listeners: new Set<() => void>() }));

vi.mock("../../theme/fright", () => ({
  useFrightView: (): FrightView => ({ presentation: "full", scenery: "changing", motion: "full" }),
}));
// The chunk's arrival is the test's to time: `arrive()` is the lazy import resolving.
vi.mock("./use-board", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useBoard: () =>
      useSyncExternalStore(
        (listener) => {
          costume.listeners.add(listener);
          return () => costume.listeners.delete(listener);
        },
        () => costume.board,
      ),
  };
});

import { doorCopy } from "./copy";
import { StayDatesField } from "./stay-dates-field";

const TODAY = "2026-11-21";

function Harness() {
  const [range, setRange] = useState<[string, string] | null>(null);
  return <StayDatesField range={range} showError={false} today={TODAY} onRangeChange={setRange} onInvalidChange={() => {}} />;
}

async function arrive() {
  const loaded = await import("./board");
  costume.board = loaded;
  act(() => {
    for (const listener of [...costume.listeners]) listener();
  });
}

async function leave() {
  costume.board = null;
  act(() => {
    for (const listener of [...costume.listeners]) listener();
  });
}

const picker = () => document.querySelector('[data-part="picker"]') as HTMLElement;
const isOpen = () => picker().hasAttribute("data-open");
const moons = (dialog: HTMLElement) => dialog.querySelectorAll('svg[data-part="moon"]').length;

describe("StayDatesField when the costume arrives with the calendar open", () => {
  it("keeps the focused day, the started range and the plain calendar until the popup closes", async () => {
    costume.board = null;
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
    await waitFor(() => expect(isOpen()).toBe(true));
    const dialog = screen.getByRole("dialog", { name: "Choose dates" });
    expect(moons(dialog)).toBe(0);

    // The guest moves into the plain calendar by keyboard and starts a range.
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    const focused = document.activeElement as HTMLElement;
    expect(focused).toHaveAttribute("data-slot", "calendar-day");
    expect(focused).toHaveAttribute("data-value", "2026-11-23");

    // The chunk resolves now: focus stays on the very same day button, and the calendar is still the plain one.
    await arrive();
    expect(document.activeElement).toBe(focused);
    expect(focused.isConnected).toBe(true);
    expect(moons(dialog)).toBe(0);
    expect(isOpen()).toBe(true);

    // The range goes on from where it was started.
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    await waitFor(() => expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkOut })).toHaveValue("25/11/2026"));
    expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveValue("23/11/2026");
    await waitFor(() => expect(isOpen()).toBe(false));

    // The next time it opens, every day is a moon.
    await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
    await waitFor(() => expect(isOpen()).toBe(true));
    const again = screen.getByRole("dialog", { name: "Choose dates" });
    await waitFor(() => expect(moons(again)).toBeGreaterThan(27));
    expect(within(again).getByRole("gridcell", { name: "Monday, 23 November 2026" })).toBeInTheDocument();
  });

  it("drops the moons when the costume goes while the popup is open, on the same focused day, and opens plain next time", async () => {
    costume.board = await import("./board");
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
    await waitFor(() => expect(isOpen()).toBe(true));
    const dialog = screen.getByRole("dialog", { name: "Choose dates" });
    await waitFor(() => expect(moons(dialog)).toBeGreaterThan(27));

    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    const focused = document.activeElement as HTMLElement;
    expect(focused).toHaveAttribute("data-value", "2026-11-23");

    // Lights On arrives with the popup open: no moon stays, and the guest is still on the very same day button.
    await leave();
    expect(moons(dialog)).toBe(0);
    expect(dialog.querySelector('[data-part="moon-nights"]')).toBeNull();
    expect(document.activeElement).toBe(focused);
    expect(focused.isConnected).toBe(true);
    expect(focused).toHaveTextContent("23");
    expect(isOpen()).toBe(true);

    // The range goes on from where it was started.
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    await waitFor(() => expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkOut })).toHaveValue("25/11/2026"));
    await waitFor(() => expect(isOpen()).toBe(false));

    // Closed and plain: the SDK's own calendar, with none of the costume's parts.
    await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
    await waitFor(() => expect(isOpen()).toBe(true));
    const again = screen.getByRole("dialog", { name: "Choose dates" });
    expect(again.querySelector('[data-part="moon-head"]')).toBeNull();
    expect(moons(again)).toBe(0);
  });
});
