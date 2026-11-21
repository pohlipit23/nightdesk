// The costume adds a candelabra row to each room and a line of corner words under Sort by. Their rows are held from
// the first Witching Hour paint (search-door.css), so a door centred on a tall screen does not change height, and the
// inputs under them do not move, when the chunk arrives. This file has the costume module to itself: the load is
// shared per page, so it is still on its way when the door first renders.
import { render, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const view = vi.hoisted(() => ({ current: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => view.current }));

import { SearchDoor } from "./search-door";

function open() {
  const router = createMemoryRouter([{ path: "/", element: <SearchDoor mode="page" initial={{}} invalid={[]} /> }], { initialEntries: ["/"] });
  return render(<RouterProvider router={router} />);
}

const candles = () => document.querySelector('[data-slot="search-door"] [data-part="room"] > [data-part="candles"]');
const corner = () => document.querySelector('[data-slot="search-door"] [data-part="corner-room"]');

describe("the rows the costume adds to the form", () => {
  it("holds a candelabra row per room and the corner words line before the chunk arrives, and fills the same elements", async () => {
    const { unmount } = open();
    const row = candles();
    const line = corner();
    expect(row).not.toBeNull();
    expect(line).not.toBeNull();
    expect(row?.querySelector('[data-slot="candelabra"]')).toBeNull();
    expect(line?.querySelector('[data-slot="corner-words"]')).toBeNull();

    await waitFor(() => expect(row?.querySelector('[data-slot="candelabra"]')).not.toBeNull(), { timeout: 5000 });
    expect(candles()).toBe(row);
    expect(corner()).toBe(line);
    expect(line?.querySelector('[data-slot="corner-words"]')).not.toBeNull();
    unmount();
  });

  it("holds nothing at Lights On", async () => {
    view.current = { presentation: "plain", scenery: "none", motion: "reduced" };
    const { unmount } = open();
    await new Promise((r) => setTimeout(r, 100));
    expect(candles()).toBeNull();
    expect(corner()).toBeNull();
    unmount();
  });
});