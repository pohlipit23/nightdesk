import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../../../shared/schemas/place";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "still", motion: "full" } as FrightView,
  places: [] as Place[],
  fail: false,
  calls: [] as string[],
}));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));
vi.mock("../../lib/api/places", async (original) => ({
  ...(await original<typeof import("../../lib/api/places")>()),
  fetchPlaces: async (q: string) => {
    state.calls.push(q);
    if (state.fail) throw new Error("offline");
    return state.places;
  },
}));

import { normalizeSearchState, searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { doorCopy } from "./copy";
import SearchPage from "./index";
import { SearchDoor } from "./search-door";
import { reportOutcome } from "./search-outcome";
import type { SearchOutcome } from "./types";

const DUSK: FrightView = { presentation: "full", scenery: "still", motion: "full" };
const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const BRINDLE: Place = { id: "nd-place-brindle", name: "Brindle Bay", locationType: "place_id" };
const OAKHURST: Place = { id: "nd-place-oakhurst", name: "Oakhurst", locationType: "place_id" };

const CURRENT: SearchState = normalizeSearchState({
  location: { id: BRINDLE.id, type: "place_id", name: BRINDLE.name },
  checkIn: "2026-12-14",
  checkOut: "2026-12-16",
  rooms: [{ adults: 2, children: [] }],
});

beforeEach(() => {
  // Only the date is fixed: the door's timers (places quiet period, filter quiet period) stay real.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 21, 10, 0, 0));
  state.view = DUSK;
  state.places = [BRINDLE, OAKHURST];
  state.fail = false;
  state.calls = [];
});

afterEach(() => {
  vi.useRealTimers();
});

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

/** The door at `/`, kept mounted after Knock navigates, so the test can watch the Knock Promise. */
function openPage(path = "/") {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <SearchDoor mode="page" initial={{}} invalid={[]} />
            <Where />
            <Outlet />
          </>
        ),
        children: [
          { path: "/", element: null },
          { path: "/results", element: null },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

/** A costume-labelled field is named by its costume words, then its plain label: "Where, Destination". */
const named = (field: { costume: string; label: string }) => `${field.costume}, ${field.label}`;

const knock = () => screen.getByRole("button", { name: doorCopy.knock.name });
const destination = () => screen.getByRole("combobox", { name: named(doorCopy.destination) });

async function chooseBrindle(user: ReturnType<typeof userEvent.setup>) {
  await user.click(destination());
  await user.keyboard("Bri");
  const option = await screen.findByRole("option", { name: BRINDLE.name }, { timeout: 5000 });
  await user.click(option);
}

async function typeDates(user: ReturnType<typeof userEvent.setup>, checkIn = "14/12/2026", checkOut = "16/12/2026") {
  await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
  await user.keyboard(`${checkIn}{Enter}`);
  await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkOut }));
  await user.keyboard(`${checkOut}{Enter}`);
}

describe("SearchDoor at /", () => {
  it("disables Knock with a reason per failing field, described by the reasons", () => {
    openPage();
    const button = knock();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-describedby", "knock-reasons");
    const reasons = within(document.getElementById("knock-reasons") as HTMLElement).getAllByRole("listitem");
    expect(reasons.map((r) => r.textContent)).toEqual([doorCopy.reasons.chooseDestination, doorCopy.reasons.chooseDates]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("Night Desk, Search hotels");
  });

  it("goes from Destination to Knock by keyboard and navigates to /results with the search", async () => {
    const user = userEvent.setup();
    openPage();
    await user.click(destination());
    await user.keyboard("Bri");
    await screen.findByRole("option", { name: BRINDLE.name }, { timeout: 5000 });
    await user.keyboard("{ArrowDown}{Enter}");
    expect(destination()).toHaveValue(BRINDLE.name);
    await user.tab();
    expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveFocus();
    await user.keyboard("14/12/2026");
    await user.tab();
    await user.keyboard("16/12/2026");
    await user.tab();
    expect(screen.getByText("2 nights")).toBeInTheDocument();
    for (let i = 0; i < 40 && document.activeElement !== knock(); i++) await user.tab();
    expect(knock()).toHaveFocus();
    expect(knock()).not.toHaveAttribute("aria-disabled");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe(
        "/results?loc=nd-place-brindle&lt=place_id&ln=Brindle+Bay&in=2026-12-14&out=2026-12-16&rooms=2",
      ),
    );
    act(() => reportOutcome(searchKey(CURRENT), { kind: "results" }));
  });

  it("keeps Knock pending until the search reports its first outcome", async () => {
    const user = userEvent.setup();
    openPage();
    await chooseBrindle(user);
    await typeDates(user);
    await user.click(knock());
    await waitFor(() => expect(knock()).toHaveAttribute("data-pending"));
    act(() => reportOutcome(searchKey(CURRENT), { kind: "empty" }));
    await waitFor(() => expect(knock()).not.toHaveAttribute("data-pending"));
  });

  it("settles Knock after 30 seconds without an answer", async () => {
    const user = userEvent.setup();
    openPage();
    await chooseBrindle(user);
    await typeDates(user);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] });
    fireEvent.click(knock());
    expect(knock()).toHaveAttribute("data-pending");
    await act(async () => {
      vi.advanceTimersByTime(29_999);
    });
    expect(knock()).toHaveAttribute("data-pending");
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(knock()).not.toHaveAttribute("data-pending");
  });

  it("lists places under a Places group, and states an empty answer without a group", async () => {
    const user = userEvent.setup();
    openPage();
    await user.click(destination());
    await user.keyboard("Bri");
    expect(await screen.findByText(doorCopy.destination.placesGroup, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(doorCopy.destination.hotelsGroup)).toBeNull();
    state.places = [];
    await user.keyboard("x");
    expect(await screen.findByText(doorCopy.destination.empty, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(doorCopy.destination.placesGroup)).toBeNull();
  });

  it("sends no lookup under 3 characters", async () => {
    const user = userEvent.setup();
    openPage();
    await user.click(destination());
    await user.keyboard("Br");
    await new Promise((r) => setTimeout(r, 400));
    expect(state.calls).toEqual([]);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows a failed lookup under the field and repeats it on Try again", async () => {
    const user = userEvent.setup();
    state.fail = true;
    openPage();
    await user.click(destination());
    await user.keyboard("Brindle");
    const retry = await screen.findByRole("button", { name: doorCopy.destination.retry }, { timeout: 5000 });
    expect(screen.getByText(doorCopy.destination.error, { selector: "span" })).toBeInTheDocument();
    state.fail = false;
    await user.click(retry);
    await waitFor(() => expect(state.calls).toEqual(["Brindle", "Brindle"]));
    expect(destination()).toHaveValue("Brindle");
  });

  it("clears the chosen place when the text is edited", async () => {
    const user = userEvent.setup();
    openPage();
    await chooseBrindle(user);
    await typeDates(user);
    expect(knock()).not.toHaveAttribute("aria-disabled");
    await user.click(destination());
    await user.keyboard("{Backspace}");
    expect(knock()).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(doorCopy.reasons.chooseDestination)).toBeInTheDocument();
  });

  it("asks for each child age before Knock is enabled", async () => {
    const user = userEvent.setup();
    openPage();
    await chooseBrindle(user);
    await typeDates(user);
    await user.click(screen.getByRole("button", { name: "Increase children in room 1" }));
    expect(screen.getByText("Enter the age of child 1 in room 1.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Age of child 1 in room 1" })).toHaveAttribute("aria-invalid", "true");
    expect(knock()).toHaveAttribute("aria-disabled", "true");
    await user.type(screen.getByRole("textbox", { name: "Age of child 1 in room 1" }), "7");
    await user.tab();
    expect(knock()).not.toHaveAttribute("aria-disabled");
    expect(screen.getByText("2 adults, 1 child, 1 room")).toBeInTheDocument();
    // An age out of range is refused, not clamped to 17: the field names its range and Knock waits.
    const age = screen.getByRole("textbox", { name: "Age of child 1 in room 1" });
    await user.clear(age);
    await user.type(age, "18");
    await user.tab();
    expect(screen.getByText("Age of child 1 in room 1 - enter a whole number from 0 to 17.")).toBeInTheDocument();
    expect(knock()).toHaveAttribute("aria-disabled", "true");
  });

  it("draws no raked mark at Lights On", () => {
    state.view = LIGHTS_ON;
    render(
      <RouterProvider
        router={createMemoryRouter([{ path: "/", element: <SearchDoor mode="page" initial={{ ...CURRENT, filter: { priceMax: 600 } }} invalid={[]} /> }])}
      />,
    );
    expect(document.querySelector('[data-slot="raked"]')).toBeNull();
    expect(screen.getByRole("combobox", { name: named(doorCopy.destination) })).toHaveValue(BRINDLE.name);
    expect(screen.getByText("2 adults, 1 room")).toBeInTheDocument();
  });
});

describe("SearchPage", () => {
  it("gives each history entry of / its own door", async () => {
    const router = createMemoryRouter([{ path: "/", element: <SearchPage /> }], { initialEntries: ["/?loc=nd-place-brindle&lt=place_id&ln=Brindle+Bay"] });
    render(<RouterProvider router={router} />);
    expect(destination()).toHaveValue(BRINDLE.name);
    await act(() => router.navigate("/?loc=nd-place-oakhurst&lt=place_id&ln=Oakhurst"));
    expect(destination()).toHaveValue(OAKHURST.name);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
    await act(() => router.navigate(-1));
    expect(destination()).toHaveValue(BRINDLE.name);
  });

  it("prefills from its query, names the invalid details and titles the page", async () => {
    const router = createMemoryRouter([{ path: "/", element: <SearchPage /> }], {
      initialEntries: [{ pathname: "/", search: "?loc=nd-place-brindle&lt=place_id&ln=Brindle+Bay&rooms=1_2", state: { invalid: ["in", "out", "rooms", "nope"] } }],
    });
    render(<RouterProvider router={router} />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(screen.getByText("Some details were missing or not valid: Stay dates, Guests.")).toBeInTheDocument();
    expect(h1).toHaveAttribute("aria-describedby", "door-notice");
    expect(destination()).toHaveValue(BRINDLE.name);
    // Rooms were named invalid, so the valid-looking rooms of the query are not put back.
    expect(screen.getByText("2 adults, 1 room")).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("Search hotels - Night Desk"));
    await waitFor(() => expect(h1).toHaveFocus());
  });
});

describe("SearchDoor in place", () => {
  interface Spies {
    onKnockAgain: ReturnType<typeof vi.fn<(next: SearchState) => Promise<SearchOutcome>>>;
    onSortOrFilterChange: ReturnType<typeof vi.fn<(next: SearchState) => void>>;
    onWalkTheHall: ReturnType<typeof vi.fn<() => void>>;
  }

  /** The results page's part: it owns the search and shows the door until the guest walks back. */
  function Hall({ spies, focus = "heading" }: { spies: Spies; focus?: "heading" | "stay-dates" }) {
    const [search, setSearch] = useState(CURRENT);
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Change search and filters
        </button>
        <output data-testid="search">{searchKey(search)}</output>
        {open && (
          <SearchDoor
            mode="in-place"
            state={search}
            countText="8 hotels found"
            focus={focus}
            onKnockAgain={spies.onKnockAgain}
            onSortOrFilterChange={(next) => {
              spies.onSortOrFilterChange(next);
              setSearch(next);
            }}
            onWalkTheHall={() => {
              spies.onWalkTheHall();
              setOpen(false);
            }}
          />
        )}
      </>
    );
  }

  function openInPlace(focus?: "heading" | "stay-dates") {
    const spies: Spies = {
      onKnockAgain: vi.fn(async () => ({ kind: "results" }) as SearchOutcome),
      onSortOrFilterChange: vi.fn(),
      onWalkTheHall: vi.fn(),
    };
    render(<RouterProvider router={createMemoryRouter([{ path: "/results", element: <Hall spies={spies} focus={focus} /> }], { initialEntries: ["/results"] })} />);
    return spies;
  }

  it("focuses its heading, shows the count and offers Knock again and Walk the hall", async () => {
    openInPlace();
    const heading = screen.getByRole("heading", { level: 2, name: "Night Desk, Search hotels" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByText("8 hotels found")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: doorCopy.knockAgain.name })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: doorCopy.walkTheHall.name })).toBeInTheDocument();
  });

  it("focuses Stay dates for Change dates", async () => {
    openInPlace("stay-dates");
    await waitFor(() => expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveFocus());
  });

  it("knocks again with the same search even when nothing changed", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("button", { name: doorCopy.knockAgain.name }));
    expect(spies.onKnockAgain).toHaveBeenCalledWith(CURRENT);
  });

  it("closes only an open list on Escape, then walks back on the next Escape", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(destination());
    await user.keyboard("{Control>}a{/Control}Oak");
    await screen.findByRole("option", { name: OAKHURST.name }, { timeout: 5000 });
    await user.keyboard("{Escape}");
    expect(spies.onWalkTheHall).not.toHaveBeenCalled();
    expect(destination()).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("option", { name: OAKHURST.name })).toBeNull());
    await user.keyboard("{Escape}");
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("combobox", { name: named(doorCopy.destination) })).toBeNull();
  });

  it("walks back on Escape when focus has fallen to the page body", async () => {
    const spies = openInPlace();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
  });

  it("discards unsent destination, dates and party but keeps sort and filters when walking back", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("button", { name: "Increase adults in room 1" }));
    await typeDates(user, "01/01/2027", "05/01/2027");
    await user.click(screen.getByRole("checkbox", { name: "4 stars" }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, filter: { stars: [4] } });
    await user.click(screen.getByRole("button", { name: doorCopy.walkTheHall.name }));
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Change search and filters" }));
    expect(screen.getByText("2 adults, 1 room")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveValue("14/12/2026");
    expect(screen.getByRole("checkbox", { name: "4 stars" })).toHaveAttribute("aria-checked", "true");
  });

  it("applies the name filter on Enter and the sort at once", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.type(screen.getByRole("textbox", { name: named(doorCopy.name) }), "Inn{Enter}");
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, filter: { name: "Inn" } });
    await user.click(screen.getByRole("combobox", { name: named(doorCopy.sort) }));
    await user.click(await screen.findByRole("option", { name: "Price low to high" }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, sort: "price_asc", filter: { name: "Inn" } });
  });

  it("applies a typed price once it has stayed unchanged for 400 ms", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.type(screen.getByRole("textbox", { name: named(doorCopy.priceMax) }), "600");
    expect(spies.onSortOrFilterChange).not.toHaveBeenCalled();
    await waitFor(() => expect(spies.onSortOrFilterChange).toHaveBeenCalledWith({ ...CURRENT, filter: { priceMax: 600 } }), { timeout: 5000 });
    expect(spies.onSortOrFilterChange).toHaveBeenCalledTimes(1);
  });

  it("refuses a price out of range on Enter and keeps the last ceiling in force", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    const price = screen.getByRole("textbox", { name: named(doorCopy.priceMax) });
    await user.type(price, "0{Enter}");
    expect(screen.getByText("Maximum total price - enter a whole number from 1 to 999,999.", { selector: "[data-slot=field-error]" })).toBeInTheDocument();
    expect(price).toHaveAttribute("aria-invalid", "true");
    await user.tab();
    await new Promise((r) => setTimeout(r, 500));
    expect(spies.onSortOrFilterChange).not.toHaveBeenCalled();
  });

  it("applies each filter on its own: a Stars click does not publish a name still being typed", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.type(screen.getByRole("textbox", { name: named(doorCopy.name) }), "Inn");
    await user.click(screen.getByRole("checkbox", { name: "4 stars" }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, filter: { stars: [4] } });
    await waitFor(() => expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, filter: { stars: [4], name: "Inn" } }), {
      timeout: 5000,
    });
  });

  it("blocks Knock again while the price field holds a refused value", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.type(screen.getByRole("textbox", { name: named(doorCopy.priceMax) }), "0");
    const again = screen.getByRole("button", { name: doorCopy.knockAgain.name });
    expect(again).toHaveAttribute("aria-disabled", "true");
    await user.click(again);
    expect(spies.onKnockAgain).not.toHaveBeenCalled();
  });

  it("clears every filter and keeps the sort", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("checkbox", { name: "5 stars" }));
    await user.click(screen.getByRole("button", { name: doorCopy.clearFilters }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith(CURRENT);
    expect(screen.queryByRole("button", { name: doorCopy.clearFilters })).toBeNull();
    expect(screen.getByRole("combobox", { name: named(doorCopy.sort) })).toHaveFocus();
  });
});
