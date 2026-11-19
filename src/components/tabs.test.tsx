import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./tabs";

describe("Tabs", () => {
  it("names the list, selects with arrows and shows the matching panel", async () => {
    const onValueChange = vi.fn();
    render(
      <Tabs defaultValue="rooms" onValueChange={onValueChange}>
        <TabsList aria-label="Hotel">
          <TabsTab value="rooms">Rooms</TabsTab>
          <TabsTab value="photos">Photos</TabsTab>
        </TabsList>
        <TabsPanel value="rooms">The rooms.</TabsPanel>
        <TabsPanel value="photos">The photographs.</TabsPanel>
      </Tabs>,
    );
    expect(screen.getByRole("tablist", { name: "Hotel" })).toBeInTheDocument();
    const rooms = screen.getByRole("tab", { name: "Rooms" });
    expect(rooms).toHaveAttribute("aria-selected", "true");
    rooms.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenCalledWith("photos", expect.anything());
    expect(screen.getByRole("tab", { name: "Photos" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Photos" })).toHaveTextContent("The photographs.");
  });
});
