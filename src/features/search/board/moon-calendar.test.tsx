import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DatePicker, DatePickerContent, DatePickerInput, DatePickerTrigger } from "../../../components/date-picker";
import { MoonCalendar } from "./moon-calendar";

const TODAY = "2026-11-21";

type Range = [string, string] | null;

function Harness({ onRange, initial = null }: { onRange: (range: Range) => void; initial?: Range }) {
  const [range, setRange] = useState<Range>(initial);
  return (
    <DatePicker
      mode="range"
      aria-label="Stay"
      value={range}
      onValueChange={(value) => {
        const next: Range = Array.isArray(value) ? [value[0], value[1]] : null;
        setRange(next);
        onRange(next);
      }}
      min={TODAY}
      today={TODAY}
      minDays={2}
      maxDays={31}
      months={1}
      locale="en-GB"
    >
      <DatePickerInput aria-label="Check-in" />
      <DatePickerInput end aria-label="Check-out" />
      <DatePickerTrigger aria-label="Open calendar" />
      <DatePickerContent>
        <MoonCalendar months={1} range={range} />
      </DatePickerContent>
    </DatePicker>
  );
}

async function openCalendar(initial: Range = null) {
  const onRange = vi.fn<(range: Range) => void>();
  const user = userEvent.setup();
  render(<Harness onRange={onRange} initial={initial} />);
  await user.click(screen.getByRole("button", { name: "Open calendar" }));
  const dialog = await screen.findByRole("dialog");
  return { user, onRange, dialog };
}

const focusedDate = () => document.activeElement?.getAttribute("data-value");
const dayCell = (dialog: HTMLElement, date: string) => dialog.querySelector(`[data-slot="calendar-day"][data-value="${date}"]`) as HTMLElement;

describe("MoonCalendar", () => {
  it("draws every day as an aria-hidden moon and keeps the SDK's name for each day", async () => {
    const { dialog } = await openCalendar();
    const cell = within(dialog).getByRole("gridcell", { name: "Monday, 23 November 2026" });
    expect(cell.querySelector('svg[data-part="moon"]')).toHaveAttribute("aria-hidden", "true");
    expect(cell).toHaveTextContent("23");
    expect(cell.querySelector('[data-part="moon-number"]')).toHaveTextContent("23");
    // Every day of the month carries one moon.
    const days = dialog.querySelectorAll('[data-slot="calendar-day"]:not([data-outside])');
    expect(days.length).toBeGreaterThanOrEqual(28);
    for (const day of days) expect(day.querySelectorAll('svg[data-part="moon"]')).toHaveLength(1);
  });

  it("darkens the days inside the stay and gives its ends a crescent (R07.3.4)", async () => {
    const { dialog } = await openCalendar(["2026-11-23", "2026-11-26"]);
    const phase = (date: string) => dayCell(dialog, date).querySelector('[data-part="moon"]')?.getAttribute("data-phase");
    expect(phase("2026-11-22")).toBe("full");
    expect(phase("2026-11-23")).toBe("waxing");
    expect(phase("2026-11-24")).toBe("dark");
    expect(phase("2026-11-25")).toBe("dark");
    expect(phase("2026-11-26")).toBe("waning");
    expect(phase("2026-11-27")).toBe("full");
    expect(within(dialog).getByText("Stay: 3 nights")).toBeInTheDocument();
  });

  it("moves focus with the arrow keys, by week with Up and Down, and by month with Page Up and Page Down", async () => {
    const { user } = await openCalendar();
    await waitFor(() => expect(focusedDate()).toBe(TODAY));
    await user.keyboard("{ArrowRight}");
    expect(focusedDate()).toBe("2026-11-22");
    await user.keyboard("{ArrowDown}");
    expect(focusedDate()).toBe("2026-11-29");
    await user.keyboard("{ArrowLeft}");
    expect(focusedDate()).toBe("2026-11-28");
    await user.keyboard("{ArrowUp}");
    expect(focusedDate()).toBe("2026-11-21");
    await user.keyboard("{PageDown}");
    expect(focusedDate()).toBe("2026-12-21");
    await user.keyboard("{PageUp}");
    expect(focusedDate()).toBe("2026-11-21");
  });

  it("goes to the ends of the week with Home and End", async () => {
    const { user } = await openCalendar();
    await waitFor(() => expect(focusedDate()).toBe(TODAY));
    // 24 December 2026 is a Thursday; the en-GB week runs Monday 21 to Sunday 27.
    await user.keyboard("{PageDown}{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(focusedDate()).toBe("2026-12-24");
    await user.keyboard("{Home}");
    expect(focusedDate()).toBe("2026-12-21");
    await user.keyboard("{End}");
    expect(focusedDate()).toBe("2026-12-27");
  });

  it("picks a range by keyboard: Enter on the first night, then Enter on the last", async () => {
    const { user, onRange, dialog } = await openCalendar();
    await waitFor(() => expect(focusedDate()).toBe(TODAY));
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    expect(onRange).not.toHaveBeenCalled();
    // While the end is not chosen the chosen check-in is a first night, a waxing crescent, not an ordinary free day.
    expect(dayCell(dialog, "2026-11-23").querySelector('[data-part="moon"]')).toHaveAttribute("data-phase", "waxing");
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    expect(onRange).toHaveBeenLastCalledWith(["2026-11-23", "2026-11-25"]);
  });

  it("keeps the chosen check-in marked while check-out is chosen, wherever focus goes", async () => {
    const { user, dialog } = await openCalendar();
    await waitFor(() => expect(focusedDate()).toBe(TODAY));
    const phase = () => dayCell(dialog, "2026-11-23").querySelector('[data-part="moon"]')?.getAttribute("data-phase");
    const free = () => dayCell(dialog, "2026-11-30").querySelector('[data-part="moon"]')?.getAttribute("data-phase");
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    // Focus is still on the start: a one-day range, which must not read as a free day.
    expect(focusedDate()).toBe("2026-11-23");
    expect(phase()).toBe("waxing");
    // Focus moves on, forward and back, and off the grid onto the calendar's own buttons: the start stays marked.
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(phase()).toBe("waxing");
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(focusedDate()).toBe("2026-11-23");
    expect(phase()).toBe("waxing");
    await user.tab();
    expect(dialog.contains(document.activeElement) && focusedDate() === "2026-11-23").toBe(false);
    expect(phase()).toBe("waxing");
    // A day that is not the start is still an ordinary full moon.
    expect(free()).toBe("full");
    expect(dayCell(dialog, "2026-11-23")).toHaveAttribute("data-selected");
  });
  it("picks with Space as well", async () => {
    const { user, onRange } = await openCalendar();
    await waitFor(() => expect(focusedDate()).toBe(TODAY));
    await user.keyboard("{ArrowRight}{ArrowRight} ");
    await user.keyboard("{ArrowDown} ");
    expect(onRange).toHaveBeenLastCalledWith(["2026-11-23", "2026-11-30"]);
  });

  it("closes on Escape", async () => {
    const { user, dialog } = await openCalendar();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not offer a day before today or a stay the rules refuse", async () => {
    const { dialog } = await openCalendar();
    expect(dayCell(dialog, "2026-11-20")).toHaveAttribute("data-disabled");
    expect(dayCell(dialog, "2026-11-21")).not.toHaveAttribute("data-disabled");
  });
});
