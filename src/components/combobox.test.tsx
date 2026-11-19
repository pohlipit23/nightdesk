import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList } from "./combobox";

function Example({ onValueChange }: { onValueChange?: (value: unknown) => void }) {
  return (
    <Combobox onValueChange={onValueChange}>
      <ComboboxLabel>Place</ComboboxLabel>
      <ComboboxInput placeholder="Where to" />
      <ComboboxContent>
        <ComboboxList>
          <ComboboxItem value="lisbon">Lisbon</ComboboxItem>
          <ComboboxItem value="lima">Lima</ComboboxItem>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

describe("Combobox", () => {
  it("is named by its label, opens on arrow down and closes on Escape with focus kept", async () => {
    render(<Example />);
    const input = screen.getByRole("combobox", { name: "Place" });
    await userEvent.click(input);
    await userEvent.keyboard("{ArrowDown}");
    expect(await screen.findByRole("option", { name: "Lisbon" })).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Escape}");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveFocus();
  });

  it("filters while typing and reports the chosen value", async () => {
    const onValueChange = vi.fn();
    render(<Example onValueChange={onValueChange} />);
    const input = screen.getByRole("combobox", { name: "Place" });
    await userEvent.click(input);
    await userEvent.type(input, "lis");
    expect(screen.queryByRole("option", { name: "Lima" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("option", { name: "Lisbon" }));
    expect(onValueChange).toHaveBeenCalledWith("lisbon", expect.anything());
    expect(input).toHaveValue("Lisbon");
  });
});
