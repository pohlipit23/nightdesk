import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

vi.mock("../../theme/fright", () => ({
  useFrightView: (): FrightView => ({ presentation: "full", scenery: "changing", motion: "full" }),
}));

import { doorCopy } from "./copy";
import { StayDatesField } from "./stay-dates-field";

const TODAY = "2026-11-21";

function Harness({ onRange, initial = null }: { onRange: (range: [string, string] | null) => void; initial?: [string, string] | null }) {
  const [range, setRange] = useState<[string, string] | null>(initial);
  return (
    <>
      <button type="button">Before</button>
      <StayDatesField
        range={range}
        showError={false}
        today={TODAY}
        onRangeChange={(next) => {
          setRange(next);
          onRange(next);
        }}
        onInvalidChange={() => {}}
      />
      <button type="button">After</button>
    </>
  );
}

function setup(initial: [string, string] | null = null) {
  const onRange = vi.fn<(range: [string, string] | null) => void>();
  const user = userEvent.setup();
  render(<Harness onRange={onRange} initial={initial} />);
  return { user, onRange };
}

const checkIn = () => screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn });
const checkOut = () => screen.getByRole("textbox", { name: doorCopy.stayDates.checkOut });
const picker = () => document.querySelector('[data-part="picker"]') as HTMLElement;
const calendar = () => screen.queryByRole("dialog", { name: "Choose dates" });
const isOpen = () => picker().hasAttribute("data-open");
const tick = () => new Promise((r) => setTimeout(r, 50));

describe("StayDatesField opens the calendar from its inputs (R04.2.8)", () => {
  it("opens when Check-in takes focus by Tab, leaves focus in the input, and typing still commits", async () => {
    const { user, onRange } = setup();
    await user.click(screen.getByRole("button", { name: "Before" }));
    await user.tab();
    expect(checkIn()).toHaveFocus();
    await waitFor(() => expect(isOpen()).toBe(true));
    expect(calendar()).not.toBeNull();
    await tick();
    expect(checkIn()).toHaveFocus();

    await user.keyboard("14/12/2026");
    expect(checkIn()).toHaveValue("14/12/2026");
    await user.tab();
    expect(checkOut()).toHaveFocus();
    expect(isOpen()).toBe(true);
    await user.keyboard("16/12/2026{Enter}");
    expect(onRange).toHaveBeenLastCalledWith(["2026-12-14", "2026-12-16"]);
    // The range finished by typing closes the calendar, and focus stays where the guest typed.
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(checkOut()).toHaveFocus();
  });

  it("keeps the calendar open when a new Check-in is typed beside an existing Check-out", async () => {
    const { user, onRange } = setup(["2026-12-14", "2026-12-16"]);
    await user.click(checkIn());
    await waitFor(() => expect(isOpen()).toBe(true));
    await user.clear(checkIn());
    await user.keyboard("10/12/2026");
    await user.tab();
    expect(onRange).toHaveBeenLastCalledWith(["2026-12-10", "2026-12-16"]);
    await tick();
    expect(checkOut()).toHaveFocus();
    expect(isOpen()).toBe(true);
    // Finishing the range at Check-out closes it.
    await user.clear(checkOut());
    await user.keyboard("18/12/2026{Enter}");
    expect(onRange).toHaveBeenLastCalledWith(["2026-12-10", "2026-12-18"]);
    await waitFor(() => expect(isOpen()).toBe(false));
  });

  it("opens on a click of either input", async () => {
    const { user } = setup();
    await user.click(checkOut());
    await waitFor(() => expect(isOpen()).toBe(true));
    expect(checkOut()).toHaveFocus();
    // A press on the other input keeps it open rather than closing and reopening it.
    await user.click(checkIn());
    expect(checkIn()).toHaveFocus();
    expect(isOpen()).toBe(true);
  });

  it("closes on Escape and stays closed until the guest clicks an input again", async () => {
    const { user } = setup();
    await user.click(checkIn());
    await waitFor(() => expect(isOpen()).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(isOpen()).toBe(false));
    await tick();
    expect(isOpen()).toBe(false);
    expect(checkIn()).toHaveFocus();
    await user.click(checkIn());
    await waitFor(() => expect(isOpen()).toBe(true));
  });

  it("closes when focus leaves the field, and opens again when it comes back", async () => {
    const { user } = setup();
    await user.click(checkIn());
    await waitFor(() => expect(isOpen()).toBe(true));
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Before" })).toHaveFocus();
    await waitFor(() => expect(isOpen()).toBe(false));
    await user.tab();
    expect(checkIn()).toHaveFocus();
    await waitFor(() => expect(isOpen()).toBe(true));
  });

  it("closes when Tab leaves the field forward", async () => {
    const { user } = setup();
    await user.click(checkOut());
    await waitFor(() => expect(isOpen()).toBe(true));
    for (let i = 0; i < 12 && document.activeElement !== screen.getByRole("button", { name: "After" }); i++) await user.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
    await waitFor(() => expect(isOpen()).toBe(false));
  });

  it("moves focus into the open calendar on Alt+Down", async () => {
    const { user } = setup();
    await user.click(checkIn());
    await waitFor(() => expect(isOpen()).toBe(true));
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    const dialog = calendar() as HTMLElement;
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).toHaveAttribute("data-slot", "calendar-day");
  });

  it("closes once the check-out date is picked, and the returned focus does not reopen it", async () => {
    const { user, onRange } = setup();
    await user.click(checkIn());
    await waitFor(() => expect(isOpen()).toBe(true));
    const dialog = calendar() as HTMLElement;
    const day = (name: string) => within(dialog).getByRole("gridcell", { name });
    await user.click(day("Monday, 23 November 2026"));
    expect(isOpen()).toBe(true);
    await user.click(day("Wednesday, 25 November 2026"));
    expect(onRange).toHaveBeenLastCalledWith(["2026-11-23", "2026-11-25"]);
    await waitFor(() => expect(isOpen()).toBe(false));
    await tick();
    expect(isOpen()).toBe(false);
    expect(within(picker()).getByRole("textbox", { name: doorCopy.stayDates.checkOut })).toHaveValue("25/11/2026");
  });
});
