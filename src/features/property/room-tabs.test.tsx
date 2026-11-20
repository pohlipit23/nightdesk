import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Money } from "../../../shared/money";
import RoomTabs from "./room-tabs";
import type { RoomGroup } from "./types";

// Groups are built by hand from the lane 0 types (tasks.md: lane B never builds them with lane A code).
function groupOf(key: string, name: string, fromTotal: Money | null, occupancy: number | null = 2): RoomGroup {
  return { key, name, rooms: [], occupancy, images: [], offers: [], fromTotal };
}

const twin = groupOf("g:twin", "Garden Twin", { amount: 41237, currency: "USD" });
const attic = groupOf("g:attic", "Attic Single", { amount: 21600, currency: "USD" }, null);
const suite = groupOf("g:suite", "Tower Suite", null, 4);
const loft = groupOf("g:loft", "Loft", { amount: 90000, currency: "USD" });

function Door({ batches, initialTab = "house", onTab }: { batches: RoomGroup[][]; initialTab?: string; onTab?: (tab: string) => void }) {
  const [tab, setTab] = useState(initialTab);
  const [revealed, setRevealed] = useState(1);
  const visible = batches.slice(0, revealed).flat();
  return (
    <RoomTabs
      groups={batches.flat()}
      visibleGroups={visible}
      tab={tab}
      onTab={(next) => {
        onTab?.(next);
        setTab(next);
      }}
      hasMoreRooms={revealed < batches.length}
      onShowMoreRooms={() => setRevealed((r) => r + 1)}
      house={<p>The house panel</p>}
      panel={(group) => <p>Panel of {group.name}</p>}
    />
  );
}

describe("RoomTabs", () => {
  it("names the tab list and puts the house first, then one plate per visible group in order", () => {
    render(<Door batches={[[attic, twin, suite]]} />);
    expect(screen.getByRole("tablist", { name: "The house and its rooms" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.getAttribute("aria-label"))).toEqual([
      "The house, Photographs and details",
      "Attic Single, from USD\u00a0216",
      "Garden Twin, sleeps 2, from USD\u00a0412.37",
      "Tower Suite, sleeps 4, no bookable rate",
    ]);
  });

  it("shows each plate's words, with no number the data lacks", () => {
    render(<Door batches={[[attic, twin, suite]]} />);
    const [house, a, t, s] = screen.getAllByRole("tab");
    expect(house).toHaveTextContent("The house Photographs and details");
    expect(a).toHaveTextContent(/^Attic Single from USD\s216$/);
    expect(t).toHaveTextContent(/^Garden Twin sleeps 2 from USD\s412\.37$/);
    expect(s).toHaveTextContent(/^Tower Suite sleeps 4 no bookable rate$/);
    expect(a?.querySelector('[data-part="plate-occ"]')).toBeNull();
  });

  it("shows the panel of the tab it is given", () => {
    render(<Door batches={[[attic, twin]]} initialTab="g:twin" />);
    expect(screen.getByRole("tab", { name: /Garden Twin/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Panel of Garden Twin")).toBeInTheDocument();
    expect(screen.queryByText("The house panel")).not.toBeInTheDocument();
  });

  it("moves between plates with the arrows and changes tab only on Enter or a press", async () => {
    const onTab = vi.fn();
    render(<Door batches={[[attic, twin]]} onTab={onTab} />);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getAllByRole("tab")[0]);
    await userEvent.keyboard("{ArrowRight}");
    expect(onTab).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(onTab).toHaveBeenCalledWith("g:attic");
    expect(screen.getByText("Panel of Attic Single")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Garden Twin/ }));
    expect(onTab).toHaveBeenLastCalledWith("g:twin");
  });

  it("Show more rooms adds the next run of plates and focuses the first added plate", async () => {
    render(<Door batches={[[attic, twin], [suite, loft]]} />);
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Show more rooms" }));
    expect(screen.getAllByRole("tab")).toHaveLength(5);
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /Tower Suite/ }));
    expect(screen.queryByRole("button", { name: "Show more rooms" })).not.toBeInTheDocument();
  });

  it("falls back to the house when the chosen plate's group is gone", () => {
    const props = { groups: [attic], tab: "g:twin", onTab: () => {}, hasMoreRooms: false, onShowMoreRooms: () => {}, house: <p>The house panel</p>, panel: (g: RoomGroup) => <p>Panel of {g.name}</p> };
    render(<RoomTabs {...props} visibleGroups={[attic]} />);
    expect(screen.getByRole("tab", { name: /The house/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("The house panel")).toBeInTheDocument();
  });

  it("moves focus only when the press added plates after the ones shown", async () => {
    const onShow = vi.fn();
    const props = { groups: [attic, twin, suite], tab: "house", onTab: () => {}, hasMoreRooms: true, onShowMoreRooms: onShow, house: <p>House</p>, panel: (g: RoomGroup) => <p>{g.name}</p> };
    const { rerender } = render(<RoomTabs {...props} visibleGroups={[attic]} />);
    const more = screen.getByRole("button", { name: "Show more rooms" });
    await userEvent.click(more);
    expect(onShow).toHaveBeenCalledTimes(1);
    // The groups are replaced instead of extended: focus stays on the button.
    rerender(<RoomTabs {...props} visibleGroups={[twin, suite]} />);
    expect(document.activeElement).toBe(more);
    // A later growth is not taken for the reveal.
    rerender(<RoomTabs {...props} visibleGroups={[twin, suite, loft]} />);
    expect(document.activeElement).toBe(more);
  });

  it("moves focus after a reveal even when a shown key holds a line break", async () => {
    const odd = groupOf("n:Garden\nTwin|", "Garden Twin", { amount: 30000, currency: "USD" });
    render(<Door batches={[[odd], [suite]]} />);
    await userEvent.click(screen.getByRole("button", { name: "Show more rooms" }));
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /Tower Suite/ }));
  });

  it("forgets a press that revealed nothing, so a later reload does not move focus", async () => {
    const props = { groups: [attic, twin], tab: "house", onTab: () => {}, hasMoreRooms: true, onShowMoreRooms: () => {}, house: <p>House</p>, panel: (g: RoomGroup) => <p>{g.name}</p> };
    const { rerender } = render(<RoomTabs {...props} visibleGroups={[attic]} />);
    const more = screen.getByRole("button", { name: "Show more rooms" });
    await userEvent.click(more);
    rerender(<RoomTabs {...props} visibleGroups={[attic, twin]} />);
    expect(document.activeElement).toBe(more);
  });

  it("has no Show more rooms Button when every plate is shown", () => {
    render(<Door batches={[[attic, twin]]} />);
    expect(screen.queryByRole("button", { name: "Show more rooms" })).not.toBeInTheDocument();
  });
});
