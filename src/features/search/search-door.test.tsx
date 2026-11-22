import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../../../shared/schemas/place";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({
  view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView,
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

const WITCHING: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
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
  state.view = WITCHING;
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
        router={createMemoryRouter([{ path: "/", element: <SearchDoor mode="page" initial={{ ...CURRENT, filter: { stars: [4] } }} invalid={[]} /> }])}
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

  it("focuses its heading, shows the count and offers one Knock, the same as at / (owner ruling 2026-11-22)", async () => {
    openInPlace();
    const heading = screen.getByRole("heading", { level: 2, name: "Night Desk, Search hotels" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByText("8 hotels found")).toBeInTheDocument();
    const go = document.querySelector('[data-part="go"]') as HTMLElement;
    const buttons = within(go).getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName(doorCopy.knock.name);
    expect(buttons[0]).toHaveAttribute("data-variant", "primary");
    expect(buttons[0]).toHaveTextContent(`${doorCopy.knock.text} ${doorCopy.knock.small}`);
    expect(screen.queryByRole("button", { name: /walk the hall|show results|knock again/i })).toBeNull();
  });

  it("focuses Stay dates for Change dates", async () => {
    openInPlace("stay-dates");
    await waitFor(() => expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveFocus());
  });

  it("walks back to the hall with no search when Knock finds nothing changed", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("button", { name: doorCopy.knock.name }));
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
    expect(spies.onKnockAgain).not.toHaveBeenCalled();
  });

  it("walks back with no search after a sort or filter change, which already applies to the hall", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("checkbox", { name: "4 stars" }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, filter: { stars: [4] } });
    await user.click(screen.getByRole("button", { name: doorCopy.knock.name }));
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
    expect(spies.onKnockAgain).not.toHaveBeenCalled();
  });

  it("searches when Knock finds the party changed", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("button", { name: "Increase adults in room 1" }));
    await user.click(screen.getByRole("button", { name: doorCopy.knock.name }));
    expect(spies.onKnockAgain).toHaveBeenCalledTimes(1);
    const sent = spies.onKnockAgain.mock.calls[0]?.[0];
    expect(sent?.location).toEqual(CURRENT.location);
    expect(sent?.rooms).toEqual([{ adults: 3, children: [] }]);
    expect(spies.onWalkTheHall).not.toHaveBeenCalled();
  });

  it("keeps Knock disabled with its reasons in place, and pressing it then neither searches nor walks back", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(destination());
    await user.keyboard("{Backspace}");
    const button = screen.getByRole("button", { name: doorCopy.knock.name });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-describedby", "knock-reasons");
    expect(screen.getByText(doorCopy.reasons.chooseDestination)).toBeInTheDocument();
    await user.click(button);
    expect(spies.onKnockAgain).not.toHaveBeenCalled();
    expect(spies.onWalkTheHall).not.toHaveBeenCalled();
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

  it("closes only the calendar opened by focusing Check-in on Escape, then walks back (R04.2.8, R04.10.4)", async () => {
    const user = userEvent.setup();
    const spies = openInPlace("stay-dates");
    const picker = () => document.querySelector('[data-part="picker"]') as HTMLElement;
    await waitFor(() => expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveFocus());
    await waitFor(() => expect(picker()).toHaveAttribute("data-open"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(picker()).not.toHaveAttribute("data-open"));
    expect(spies.onWalkTheHall).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
  });

  it("walks back on Escape when focus has fallen to the page body", async () => {
    const spies = openInPlace();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
  });

  it("discards unsent destination, dates and party but keeps sort and filters when walking back on Escape", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("button", { name: "Increase adults in room 1" }));
    await typeDates(user, "01/01/2027", "05/01/2027");
    await user.click(screen.getByRole("checkbox", { name: "4 stars" }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, filter: { stars: [4] } });
    await waitFor(() => expect(document.querySelector("[data-open]")).toBeNull());
    await user.keyboard("{Escape}");
    expect(spies.onWalkTheHall).toHaveBeenCalledTimes(1);
    expect(spies.onKnockAgain).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Change search and filters" }));
    expect(screen.getByText("2 adults, 1 room")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toHaveValue("14/12/2026");
    expect(screen.getByRole("checkbox", { name: "4 stars" })).toHaveAttribute("aria-checked", "true");
  });

  it("applies Stars and the sort at once", async () => {
    const user = userEvent.setup();
    const spies = openInPlace();
    await user.click(screen.getByRole("checkbox", { name: "4 stars" }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, filter: { stars: [4] } });
    await user.click(screen.getByRole("combobox", { name: named(doorCopy.sort) }));
    await user.click(await screen.findByRole("option", { name: "Price low to high" }));
    expect(spies.onSortOrFilterChange).toHaveBeenLastCalledWith({ ...CURRENT, sort: "price_asc", filter: { stars: [4] } });
  });

  it("offers no price ceiling and no hotel name filter (R04.8.2)", () => {
    openInPlace();
    expect(screen.queryByRole("textbox", { name: /maximum total price|cost under/i })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /hotel name|are called/i })).toBeNull();
    expect(document.querySelector('[data-field="price"], [data-field="name"]')).toBeNull();
    // The filters left are Stars and Sort by; Knock is enabled with nothing to refuse.
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    expect(screen.getByRole("button", { name: doorCopy.knock.name })).not.toHaveAttribute("aria-disabled");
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

describe("SearchDoor talking board costume (R07.3)", () => {
  const COSTUME = '[data-slot="talking-board"], [data-slot="candelabra"], [data-slot="pricks"], [data-slot="corner-words"]';
  const board = () => document.querySelector('[data-slot="talking-board"]') as HTMLElement | null;
  const candelabra = (room: number) => document.querySelector(`[data-slot="candelabra"][data-room="${room}"]`) as SVGElement | null;
  const lit = () => document.querySelector('[data-slot="talking-board"] [data-part="letter"][data-lit]')?.textContent ?? null;
  const costumeArrived = () => waitFor(() => expect(board()).not.toBeNull(), { timeout: 5000 });

  it("dresses the real controls once the costume has loaded, and every real control is still there", async () => {
    openPage();
    // The fields are there first; the costume joins them after first paint.
    expect(destination()).toBeInTheDocument();
    await costumeArrived();
    expect(board()).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector('[data-slot="search-door"]')).toHaveAttribute("data-board");
    expect(destination()).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: doorCopy.stayDates.checkOut })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Increase adults in room 1" })).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    expect(screen.getByRole("combobox", { name: named(doorCopy.sort) })).toBeInTheDocument();
    expect(knock()).toBeInTheDocument();
    // Every piece of the costume is hidden from assistive technology.
    for (const piece of document.querySelectorAll(COSTUME)) expect(piece.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("glides the planchette to each typed letter and lays the matches along the bottom edge", async () => {
    const user = userEvent.setup();
    openPage();
    await costumeArrived();
    await user.click(destination());
    await user.keyboard("Bri");
    await waitFor(() => expect(lit()).toBe("I"), { timeout: 3000 });
    expect(destination()).toHaveValue("Bri");
    await screen.findByRole("option", { name: BRINDLE.name }, { timeout: 5000 });
    // The board's own copy of the match is decoration; the listbox holds the one real option.
    await waitFor(() => expect(document.querySelector('[data-slot="talking-board"] [data-part="matches"]')).toHaveTextContent(BRINDLE.name));
    expect(screen.getAllByRole("option", { name: BRINDLE.name })).toHaveLength(1);
  });

  it("jumps the planchette to the last letter with no glide at reduced motion (R07.3.9)", async () => {
    const user = userEvent.setup();
    state.view = { presentation: "full", scenery: "changing", motion: "reduced" };
    openPage();
    await costumeArrived();
    expect(board()).toHaveAttribute("data-glide", "off");
    await user.click(destination());
    await user.keyboard("Bri");
    expect(lit()).toBe("I");
  });

  it("lights one candelabra per room: a tall candle per adult, a taper per child", async () => {
    const user = userEvent.setup();
    openPage();
    await costumeArrived();
    await waitFor(() => expect(candelabra(1)).not.toBeNull());
    const count = (room: number, kind: string) => candelabra(room)?.querySelectorAll(`[data-part="candle"][data-kind="${kind}"]`).length;
    expect(count(1, "adult")).toBe(2);
    expect(count(1, "child")).toBe(0);
    await user.click(screen.getByRole("button", { name: "Increase adults in room 1" }));
    expect(count(1, "adult")).toBe(3);
    await user.click(screen.getByRole("button", { name: "Increase children in room 1" }));
    expect(count(1, "child")).toBe(1);
    await user.click(screen.getByRole("button", { name: "Decrease adults in room 1" }));
    expect(count(1, "adult")).toBe(2);
    expect(candelabra(2)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Increase rooms" }));
    expect(candelabra(2)).not.toBeNull();
    expect(count(2, "adult")).toBe(2);
    expect(document.querySelectorAll('[data-slot="candelabra"]')).toHaveLength(2);
  });

  it("pricks the checked stars into a corner and sets the sort as corner words", async () => {
    const user = userEvent.setup();
    openPage();
    await costumeArrived();
    await waitFor(() => expect(document.querySelector('[data-slot="pricks"]')).not.toBeNull());
    const pricks = () => document.querySelector('[data-slot="pricks"]') as SVGElement;
    expect(pricks()).toHaveAttribute("data-lit", "0");
    await user.click(screen.getByRole("checkbox", { name: "4 stars" }));
    expect(pricks()).toHaveAttribute("data-lit", "1");
    expect(screen.getByRole("checkbox", { name: "4 stars" })).toHaveAttribute("aria-checked", "true");
    expect(document.querySelector('[data-slot="corner-words"]')).toHaveTextContent("recommended");
    await user.click(screen.getByRole("combobox", { name: named(doorCopy.sort) }));
    await user.click(await screen.findByRole("option", { name: "Price low to high" }));
    expect(document.querySelector('[data-slot="corner-words"]')).toHaveTextContent("price low to high");
  });

  it("draws every day of the calendar as a moon once the costume has loaded, and the dates still type", async () => {
    const user = userEvent.setup();
    openPage();
    await costumeArrived();
    await typeDates(user);
    await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
    const dialog = await screen.findByRole("dialog", { name: "Choose dates" });
    await waitFor(() => expect(dialog.querySelectorAll('svg[data-part="moon"]').length).toBeGreaterThan(27));
    expect(within(dialog).getByRole("gridcell", { name: "Monday, 14 December 2026" })).toBeInTheDocument();
    expect(within(dialog).getByText("Stay: 2 nights")).toBeInTheDocument();
  });

  it("draws no board, no moons, no candles, no stars and no corner words at Lights On (R07.3.9)", async () => {
    const user = userEvent.setup();
    state.view = LIGHTS_ON;
    openPage();
    // Give an idle load every chance to start: nothing may arrive.
    await new Promise((r) => setTimeout(r, 150));
    expect(document.querySelector(COSTUME)).toBeNull();
    expect(document.querySelector('[data-slot="search-door"]')).not.toHaveAttribute("data-board");
    await user.click(screen.getByRole("textbox", { name: doorCopy.stayDates.checkIn }));
    const dialog = await screen.findByRole("dialog", { name: "Choose dates" });
    expect(dialog.querySelector('svg[data-part="moon"]')).toBeNull();
    // The plain boxed form is whole: real controls, plain labels, Knock.
    expect(destination()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Increase adults in room 1" })).toBeInTheDocument();
    expect(knock()).toBeInTheDocument();
  });
});
