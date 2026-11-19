import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DatePicker, DatePickerContent, DatePickerHint, DatePickerInput, DatePickerTrigger } from "./date-picker";

function Example({ onValueChange }: { onValueChange?: (value: unknown) => void }) {
  return (
    <DatePicker defaultValue="2026-12-10" onValueChange={onValueChange}>
      <DatePickerInput aria-label="Check-in" />
      <DatePickerTrigger>Choose date</DatePickerTrigger>
      <DatePickerHint />
      <DatePickerContent />
    </DatePicker>
  );
}

describe("DatePicker", () => {
  it("shows the value and opens the calendar from the trigger", async () => {
    render(<Example />);
    expect(screen.getByRole("textbox", { name: "Check-in" })).not.toHaveValue("");
    const trigger = screen.getByRole("button", { name: /Choose date/ });
    await userEvent.click(trigger);
    expect(await screen.findByRole("grid")).toBeInTheDocument();
  });

  it("closes with Escape and returns focus to the trigger", async () => {
    render(<Example />);
    const trigger = screen.getByRole("button", { name: /Choose date/ });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("grid");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(trigger).toHaveFocus());
  });

  it("chooses a day", async () => {
    const onValueChange = vi.fn();
    render(<Example onValueChange={onValueChange} />);
    await userEvent.click(screen.getByRole("button", { name: /Choose date/ }));
    const days = await screen.findAllByRole("gridcell");
    const target = days.find((d) => d.textContent === "15" && !d.hasAttribute("data-outside")) ?? days[0];
    await userEvent.click(target as HTMLElement);
    expect(onValueChange).toHaveBeenCalled();
    expect(String(onValueChange.mock.calls.at(-1)?.[0])).toBe("2026-12-15");
  });
});
