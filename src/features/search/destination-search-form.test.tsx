import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { CITIES } from "../../../shared/destinations/cities";
import { decodeSearch } from "../../lib/handoff/search-url";
import { doorCopy } from "./copy";
import { DestinationSearchForm } from "./destination-search-form";

const LONDON = CITIES.find((c) => c.slug === "london")!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 21, 10, 0, 0));
  state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
});
afterEach(() => vi.useRealTimers());

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function open(ensureSession: () => Promise<void> = () => Promise.resolve(), onStayChange = vi.fn()) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <section data-slot="search-door" data-mode="destination">
              <DestinationSearchForm city={LONDON} ensureSession={ensureSession} onStayChange={onStayChange} />
            </section>
            <Where />
            <Outlet />
          </>
        ),
        children: [
          { path: "/hotels/london", element: null },
          { path: "/results", element: null },
        ],
      },
    ],
    { initialEntries: ["/hotels/london"] },
  );
  render(<RouterProvider router={router} />);
  return { onStayChange };
}

const knock = () => screen.getByRole("button", { name: doorCopy.knock.name });
const reasons = () => within(document.getElementById("destination-reasons") as HTMLElement).getAllByRole("listitem").map((li) => li.textContent);

async function typeDates(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
  await user.keyboard("14/12/2026{Enter}");
  await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkOut }));
  await user.keyboard("16/12/2026{Enter}");
}

describe("DestinationSearchForm", () => {
  it("is the door with the city on the plate, no Destination field and no filters", () => {
    open();
    expect(screen.getByRole("heading", { level: 2 })).toHaveAccessibleName("London, Search hotels");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.querySelector('[data-part="filters-heading"]')).toBeNull();
    expect(document.querySelector('[data-grid="filters"]')).toBeNull();
    expect(document.querySelector('[data-slot="search-door"] [data-part="door"] [data-part="plate"]')).not.toBeNull();
  });

  it("keeps Knock focusable and disabled with the door's reasons, then searches the city", async () => {
    const user = userEvent.setup();
    open();
    expect(knock()).toHaveAttribute("aria-disabled", "true");
    expect(knock()).toHaveAttribute("aria-describedby", "destination-reasons");
    expect(reasons()).toEqual([doorCopy.reasons.chooseDates]);

    await typeDates(user);
    expect(knock()).not.toHaveAttribute("aria-disabled");
    await user.click(knock());
    const where = new URL(screen.getByTestId("where").textContent ?? "", "https://x.test");
    expect(where.pathname).toBe("/results");
    const decoded = decodeSearch(where.searchParams, "2026-11-21");
    expect(decoded.ok && decoded.state).toEqual({
      location: { id: LONDON.placeId, type: "place_id", name: "London" },
      checkIn: "2026-12-14",
      checkOut: "2026-12-16",
      rooms: [{ adults: 2, children: [] }],
    });
  });

  it("holds rooms, adults and children to their limits and asks for each child's age", async () => {
    const user = userEvent.setup();
    open();
    await typeDates(user);
    const up = (name: string) => screen.getByRole("button", { name });
    for (let i = 0; i < 5; i += 1) await user.click(up("Increase rooms"));
    expect(screen.getByRole("textbox", { name: "Rooms" })).toHaveValue("4");
    expect(up("Increase rooms")).toHaveAttribute("aria-disabled", "true");
    for (let i = 0; i < 6; i += 1) await user.click(up("Increase adults in room 1"));
    expect(screen.getByRole("textbox", { name: "Adults in room 1" })).toHaveValue("6");
    for (let i = 0; i < 5; i += 1) await user.click(up("Increase children in room 1"));
    expect(screen.getByRole("textbox", { name: "Children in room 1" })).toHaveValue("4");
    expect(reasons()).toEqual([1, 2, 3, 4].map((c) => `Enter the age of child ${c} in room 1.`));
    for (const c of [1, 2, 3, 4]) {
      await user.type(screen.getByRole("textbox", { name: `Age of child ${c} in room 1` }), "17");
      await user.tab();
    }
    expect(knock()).not.toHaveAttribute("aria-disabled");
  });

  it("starts the session once on first focus, and a failure leaves the form usable", async () => {
    const user = userEvent.setup();
    const ensure = vi.fn(() => Promise.reject(new Error("turnstile")));
    open(ensure);
    expect(ensure).not.toHaveBeenCalled();
    await typeDates(user);
    await user.click(screen.getByRole("button", { name: "Increase rooms" }));
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(knock()).not.toHaveAttribute("aria-disabled");
    await user.click(knock());
    expect(screen.getByTestId("where").textContent).toMatch(/^\/results\?/);
  });

  it("reports the stay for the hotel links once the dates are valid", async () => {
    const user = userEvent.setup();
    const { onStayChange } = open();
    await waitFor(() => expect(onStayChange).toHaveBeenCalledWith(null));
    await typeDates(user);
    expect(onStayChange).toHaveBeenLastCalledWith({ checkIn: "2026-12-14", checkOut: "2026-12-16", rooms: [{ adults: 2, children: [] }] });
  });
});
