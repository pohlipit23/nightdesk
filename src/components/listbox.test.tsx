import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Listbox, ListboxItem } from "./listbox";

describe("Listbox", () => {
  it("is named and marks the selected option", async () => {
    const onValueChange = vi.fn();
    render(
      <Listbox aria-label="Breakfast" defaultValue="none" onValueChange={onValueChange}>
        <ListboxItem value="none">Not included</ListboxItem>
        <ListboxItem value="included">Included</ListboxItem>
      </Listbox>,
    );
    expect(screen.getByRole("listbox", { name: "Breakfast" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Not included" })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("option", { name: "Included" }));
    expect(onValueChange).toHaveBeenCalledWith("included", expect.anything());
    expect(screen.getByRole("option", { name: "Included" })).toHaveAttribute("data-selected");
  });

  it("moves selection with the arrow keys", async () => {
    render(
      <Listbox aria-label="Breakfast" defaultValue="none">
        <ListboxItem value="none">Not included</ListboxItem>
        <ListboxItem value="included">Included</ListboxItem>
      </Listbox>,
    );
    await userEvent.tab();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: "Included" })).toHaveAttribute("aria-selected", "true");
  });
});
