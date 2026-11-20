import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Checkbox, CheckboxGroup, CheckboxIndicator } from "./checkbox";

function Stars() {
  // Group values are strings (CheckboxGroup<T extends string>).
  const [value, setValue] = useState<string[]>([]);
  return (
    <>
      <CheckboxGroup aria-label="Stars" value={value} onValueChange={setValue}>
        {["3", "4", "5"].map((n) => (
          <label key={n}>
            <Checkbox value={n}>
              <CheckboxIndicator />
            </Checkbox>
            {n} stars
          </label>
        ))}
      </CheckboxGroup>
      <output data-testid="value">{value.join(",")}</output>
    </>
  );
}

describe("Checkbox", () => {
  it("keeps role checkbox with its label name and toggles with Space", async () => {
    const user = userEvent.setup();
    render(
      <Checkbox aria-label="Free cancellation only">
        <CheckboxIndicator />
      </Checkbox>,
    );
    const box = screen.getByRole("checkbox", { name: "Free cancellation only" });
    expect(box).toHaveAttribute("aria-checked", "false");
    expect(box).toHaveAttribute("data-slot", "checkbox");
    // The tick is drawn whenever the indicator is mounted, so unchecked must mean not mounted.
    const indicator = () => box.querySelector('[data-slot="checkbox-indicator"]');
    expect(indicator()).toBeNull();
    box.focus();
    await user.keyboard(" ");
    expect(box).toHaveAttribute("aria-checked", "true");
    expect(box).toHaveAttribute("data-checked");
    expect(indicator()).not.toBeNull();
    await user.keyboard(" ");
    expect(box).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(indicator()).toBeNull());
  });

  it("returns a group's values in checkbox order", async () => {
    const user = userEvent.setup();
    render(<Stars />);
    expect(screen.getByRole("group", { name: "Stars" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "5 stars" }));
    await user.click(screen.getByRole("checkbox", { name: "3 stars" }));
    expect(screen.getByTestId("value")).toHaveTextContent("3,5");
  });

  it("marks a kept-mounted indicator data-unchecked, which checkbox.css hides", async () => {
    const user = userEvent.setup();
    render(
      <Checkbox aria-label="Kept" defaultChecked>
        <CheckboxIndicator keepMounted />
      </Checkbox>,
    );
    const box = screen.getByRole("checkbox", { name: "Kept" });
    const indicator = () => box.querySelector('[data-slot="checkbox-indicator"]');
    expect(indicator()).toHaveAttribute("data-checked");
    await user.click(box);
    await waitFor(() => expect(indicator()).toHaveAttribute("data-unchecked"));
    expect(indicator()).not.toHaveAttribute("data-checked");
  });
});
