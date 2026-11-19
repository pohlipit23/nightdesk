import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select, SelectContent, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "./select";

function Example({ onValueChange }: { onValueChange?: (value: unknown) => void }) {
  return (
    <Select placeholder="Any rating" onValueChange={onValueChange}>
      <SelectLabel>Rating</SelectLabel>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="3">3 and up</SelectItem>
        <SelectItem value="4">4 and up</SelectItem>
      </SelectContent>
    </Select>
  );
}

describe("Select", () => {
  it("is named by its label and opens with the keyboard", async () => {
    render(<Example />);
    const trigger = screen.getByRole("combobox", { name: /Rating/ });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("option", { name: "4 and up" })).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("chooses an option, reports it and returns focus to the trigger", async () => {
    const onValueChange = vi.fn();
    render(<Example onValueChange={onValueChange} />);
    const trigger = screen.getByRole("combobox", { name: /Rating/ });
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("option", { name: "4 and up" }));
    expect(onValueChange).toHaveBeenCalledWith("4", expect.anything());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveTextContent("4 and up");
  });
});
