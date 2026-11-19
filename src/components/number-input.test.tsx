import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "./number-input";

describe("NumberInput", () => {
  it("steps with the buttons and reports the value", async () => {
    const onValueChange = vi.fn();
    render(
      <NumberInput defaultValue={2} min={1} max={4} onValueChange={onValueChange}>
        <NumberInputGroup>
          <NumberInputDecrement aria-label="Fewer guests">-</NumberInputDecrement>
          <NumberInputControl aria-label="Guests" />
          <NumberInputIncrement aria-label="More guests">+</NumberInputIncrement>
        </NumberInputGroup>
      </NumberInput>,
    );
    const control = screen.getByRole("textbox", { name: "Guests" });
    expect(control).toHaveValue("2");
    await userEvent.click(screen.getByRole("button", { name: "More guests" }));
    expect(onValueChange).toHaveBeenLastCalledWith(3, expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Fewer guests" }));
    expect(onValueChange).toHaveBeenLastCalledWith(2, expect.anything());
  });

  it("moves with the arrow keys and stops at the bounds", async () => {
    render(
      <NumberInput defaultValue={4} min={1} max={4}>
        <NumberInputGroup>
          <NumberInputControl aria-label="Guests" />
        </NumberInputGroup>
      </NumberInput>,
    );
    const control = screen.getByRole("textbox", { name: "Guests" });
    await userEvent.click(control);
    await userEvent.keyboard("{ArrowUp}");
    expect(control).toHaveValue("4");
    await userEvent.keyboard("{ArrowDown}");
    expect(control).toHaveValue("3");
  });
});

