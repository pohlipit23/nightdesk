// The room door assembled (tasks.md 5.3): the page with stub ports, a memory router and an injected clock.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate, useParams } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Offer, RoomsResponse } from "../../../shared/schemas/offer";
import type { ImagesResponse, PropertyContent } from "../../../shared/schemas/property";
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import { ApiClientError } from "../../lib/api/client";
import type { FrightView } from "../../theme/fright";
import { DoorRoute, RoomDoor } from "./index";
import type { DoorPorts } from "./index";

const fright = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => fright.view }));
const sound = vi.hoisted(() => ({ play: vi.fn() }));
vi.mock("../../sound/use-sound", () => ({
  useSound: () => ({ status: "ready", pressed: true, silentHere: false, play: sound.play, setAmbient: vi.fn(), toggle: vi.fn() }),
}));

const NOW = Date.parse("2026-11-01T12:00:00Z");

/** A local calendar date `days` from the real today: the query is decoded against the guest's own date. */
function iso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const QUERY = `?${new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" })}`;
const NAV = { v: 1, searchId: "s.e-1", searchStartedAt: NOW, hotelName: "Alder Quay Hotel", doorIndex: 0 };
const PLACE = { id: "nd-place-brindle", type: "place_id" as const, name: "Brindle Bay" };

function offer(id: string, amount: number, patch: Partial<Offer> = {}, room = { id: "r1", name: "Garden Twin" }): Offer {
  return {
    id,
    total: { amount, currency: "USD" },
    tax: { amount: 1000, currency: "USD" },
    refundable: true,
    freeCancellation: true,
    freeCancellationDeadline: "2026-12-08T18:00:00Z",
    cancellations: [],
    valueAdds: [],
    rooms: [
      { idx: 0, name: room.name, boardBasis: "Room only", boardCode: null, beds: ["2 single beds"], occupancy: 2, areaSqm: null, amenities: [], images: [], propertyRoomId: room.id },
    ],
    ...patch,
  };
}

const ROOMS: RoomsResponse = {
  offers: [
    offer("o-cheap-blocked", 30000, { refundable: false }),
    offer("o-garden", 41237),
    offer("o-attic", 52000, {}, { id: "r2", name: "Attic Single" }),
  ],
  boardLabels: {},
};

const CONTENT: PropertyContent = {
  id: "h1",
  name: "Alder Quay Hotel",
  stars: 4,
  type: null,
  address: "12 Quay Lane",
  coordinates: null,
  checkIn: "15:00",
  checkOut: "11:00",
  descriptions: { overview: "A quiet hotel by the water." },
  amenities: [],
  fees: { mandatory: [], optional: [] },
  onsitePayments: { currency: null, types: [] },
  policies: [],
  guestRating: null,
} as PropertyContent;

const IMAGES: ImagesResponse = { images: [], hasMore: false, totalCount: 0 };

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const apiError = (code: string, status: number) => new ApiClientError({ code, message: code, correlationId: "test" } as never, status);

function portsWith(patch: Partial<DoorPorts> = {}, now = NOW) {
  const api = {
    getProperty: vi.fn(() => Promise.resolve(CONTENT)),
    getPropertyImages: vi.fn(() => Promise.resolve(IMAGES)),
    getRooms: vi.fn(() => Promise.resolve(ROOMS)),
  };
  const ports: DoorPorts = {
    api,
    createStay: vi.fn(() => Promise.resolve({ stayId: "stay-1" })),
    search: { search: vi.fn(), places: vi.fn() },
    runSearch: vi.fn(() => Promise.resolve({ kind: "not_found" as const })),
    clock: { now: () => now },
    ...patch,
  };
  return { ports, api };
}

function Ledger() {
  const { stayId } = useParams();
  return <p>Ledger {stayId}</p>;
}

function renderDoor(ports: DoorPorts, entry: { search?: string; state?: unknown } = { search: QUERY, state: NAV }) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/hotel/h1", search: entry.search ?? "", state: entry.state }]}>
      <Routes>
        <Route path="/hotel/:id" element={<RoomDoor ports={ports} />} />
        <Route path="/ledger/:stayId" element={<Ledger />} />
        <Route path="/results" element={<p>Results</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const keyOf = (name: RegExp) => screen.getByRole("option", { name });

/** The door opens on the house overview: a room's keys are on its plate. */
async function openRoom(user: ReturnType<typeof userEvent.setup>, name: RegExp = /^Garden Twin/) {
  await user.click(await screen.findByRole("tab", { name }));
}

beforeEach(() => {
  fright.view = { presentation: "full", scenery: "changing", motion: "full" };
  sound.play.mockClear();
});
afterEach(() => cleanup());

describe("PropertyPage", () => {
  it("starts the content, image and offer requests together, and renders each as it arrives", async () => {
    const content = deferred<PropertyContent>();
    const rooms = deferred<RoomsResponse>();
    const { ports, api } = portsWith();
    api.getProperty.mockReturnValue(content.promise);
    api.getRooms.mockReturnValue(rooms.promise);
    renderDoor(ports);
    expect(api.getProperty).toHaveBeenCalledTimes(1);
    expect(api.getPropertyImages).toHaveBeenCalledTimes(1);
    expect(api.getRooms).toHaveBeenCalledTimes(1);
    expect(api.getRooms).toHaveBeenCalledWith("s.e-1", "h1", "USD", expect.any(AbortSignal));
    // The navigation state names the door until the content arrives.
    expect(screen.getByRole("heading", { level: 1, name: "Alder Quay Hotel" })).toBeInTheDocument();
    const live = document.querySelector<HTMLElement>('[data-slot="door-notices"] [role="status"]')!;
    expect(within(live).getByText("Checking the rooms")).toBeInTheDocument();
    await act(async () => rooms.resolve(ROOMS));
    expect(await screen.findByRole("tablist", { name: "The house and its rooms" })).toBeInTheDocument();
    await act(async () => content.resolve(CONTENT));
    expect(screen.getByText(/4 stars\. 12 Quay Lane\./)).toBeInTheDocument();
    expect(api.getRooms).toHaveBeenCalledTimes(1);
  });

  it("opens on the house overview, with the rooms beside the photographs, and selects no key", async () => {
    const { ports } = portsWith();
    renderDoor(ports);
    const list = await screen.findByRole("region", { name: "Rooms and rates" });
    expect(screen.getByRole("tab", { name: /^The house/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /^Garden Twin/ })).toHaveAttribute("aria-selected", "false");
    // The overview's grid: the photographs, the rooms and the text, in that order in the DOM (amended 2026-11-22,
    // owner: the photographs first on a phone; on a wide door they are on the left).
    const panel = list.closest<HTMLElement>('[data-slot="door-panel"][data-kind="house"]')!;
    expect([...panel.querySelectorAll(":scope > [data-area]")].map((el) => el.getAttribute("data-area"))).toEqual(["view", "offers", "text"]);
    expect(within(panel).getByRole("region", { name: "Hotel details" }).closest('[data-area="text"]')).not.toBeNull();
    expect(within(list).getByRole("heading", { level: 3, name: "Garden Twin" })).toBeInTheDocument();
    expect(within(list).getByText("Rooms from USD 300")).toBeInTheDocument();
    // No key is in hand until the guest takes one.
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.queryByText("Choose a key first")).toBeNull();
  });

  it("shows the wait in the rooms' place while the offers load, then the rooms in the same place, on the same overview", async () => {
    const rooms = deferred<RoomsResponse>();
    const { ports, api } = portsWith();
    api.getRooms.mockReturnValue(rooms.promise);
    renderDoor(ports);
    await screen.findByText(/4 stars\. 12 Quay Lane\./);
    const wait = document.querySelector<HTMLElement>('[data-slot="rooms-wait"]')!;
    expect(wait).not.toBeNull();
    expect(wait.closest('[data-area="offers"]')).not.toBeNull();
    expect(within(wait).getByText("For 3 nights and 2 guests. The house and its photographs are here meanwhile.")).toBeInTheDocument();
    // No skeleton key and no room plate while the rooms are checked; the house plate is already up.
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.getAttribute("aria-label"))).toEqual(["The house, Photographs and details"]);
    const house = document.querySelector('[data-slot="door-panel"][data-kind="house"]');
    const gallery = document.querySelector('[data-area="view"]');
    await act(async () => rooms.resolve(ROOMS));
    expect(await screen.findByRole("region", { name: "Rooms and rates" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="rooms-wait"]')).toBeNull();
    // The same overview, not a rebuilt one, and still on the house plate.
    expect(document.querySelector('[data-slot="door-panel"][data-kind="house"]')).toBe(house);
    expect(document.querySelector('[data-area="view"]')).toBe(gallery);
    expect(screen.getByRole("tab", { name: /^The house/ })).toHaveAttribute("aria-selected", "true");
  });

  it("lists the first four rooms on the overview, and opens the list for a key taken in a room past them", async () => {
    const user = userEvent.setup();
    const { ports, api } = portsWith();
    const six = Array.from({ length: 6 }, (_, i) => offer(`six-${i + 1}`, 10000 + i * 1000, {}, { id: `six-room-${i + 1}`, name: `Six Room ${i + 1}` }));
    api.getRooms.mockReturnValue(Promise.resolve({ offers: six, boardLabels: {} }));
    renderDoor(ports);
    const list = await screen.findByRole("region", { name: "Rooms and rates" });
    const shownRooms = () => within(screen.getByRole("region", { name: "Rooms and rates" })).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(shownRooms()).toEqual(["Six Room 1", "Six Room 2", "Six Room 3", "Six Room 4"]);
    expect(within(list).getByRole("button", { name: "More behind this door View more rooms (2 more)" })).toHaveAttribute("aria-expanded", "false");
    // The guest takes a key on the sixth room's own plate, then goes back to the overview: that room is listed.
    await openRoom(user, /^Six Room 6/);
    await user.click(keyOf(/USD\s150\stotal/));
    await user.click(screen.getByRole("tab", { name: /^The house/ }));
    expect(shownRooms()).toHaveLength(6);
    expect(within(list).getByRole("button", { name: /^Fold the rest away/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("opens a room's plate from the overview, or takes a rate there with its key in hand", async () => {
    const user = userEvent.setup();
    const { ports } = portsWith();
    renderDoor(ports);
    const list = await screen.findByRole("region", { name: "Rooms and rates" });
    await user.click(within(list).getByRole("button", { name: "Open this room, Attic Single" }));
    expect(screen.getByRole("tab", { name: /^Attic Single/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /^Attic Single/ })).toHaveFocus();
    await user.click(screen.getByRole("tab", { name: /^The house/ }));
    const overview = screen.getByRole("region", { name: "Rooms and rates" });
    await user.click(within(overview).getByRole("button", { name: /^USD\s412\stotal/ }));
    expect(screen.getByRole("tab", { name: /^Garden Twin/ })).toHaveAttribute("aria-selected", "true");
    const key = screen.getByRole("option", { name: /USD\s412\stotal/ });
    expect(key).toHaveAttribute("aria-selected", "true");
    expect(key).toHaveFocus();
    expect(screen.getByRole("button", { name: "Take this key, reserve this room" })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("shows the curse clause and the closet for the chosen key, and goes to the ledger once the stay is made", async () => {
    const user = userEvent.setup();
    const { ports } = portsWith();
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    expect(sound.play).toHaveBeenCalledWith("key-jingle");
    expect(screen.getByRole("heading", { name: /The curse clause/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Skeletons in the closet/ })).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(ports.createStay).toHaveBeenCalledWith({
      propertyId: "h1",
      searchId: "s.e-1",
      offerId: "o-garden",
      search: { checkIn: iso(20), checkOut: iso(23), rooms: [{ adults: 2, children: [] }], currency: "USD" },
    });
    expect(await screen.findByText("Ledger stay-1")).toBeInTheDocument();
  });

  it("puts the terms and the fee clock in their own area beside the keys, and Take this key strikes the clock and proceeds", async () => {
    const user = userEvent.setup();
    const { ports, api } = portsWith();
    const terms = {
      freeCancellationDeadline: "2026-12-08T18:00:00Z",
      cancellations: [
        { from: "2026-10-20T00:00:00Z", to: "2026-12-08T18:00:00Z", fee: { amount: 0, currency: "USD" } },
        { from: "2026-12-08T18:00:00Z", to: "2026-12-10T15:00:00Z", fee: { amount: 20000, currency: "USD" } },
      ],
    };
    api.getRooms.mockReturnValue(
      Promise.resolve({ offers: [offer("o-garden", 41237, terms), offer("o-garden-2", 45000, { ...terms, freeCancellationDeadline: "2026-12-07T18:00:00Z", cancellations: [{ ...terms.cancellations[0]!, to: "2026-12-07T18:00:00Z" }, { ...terms.cancellations[1]!, from: "2026-12-07T18:00:00Z" }] })], boardLabels: {} }),
    );
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    const clock = document.querySelector<HTMLElement>('[data-slot="fee-clock"]')!;
    const area = clock.closest('[data-area="terms"]')!;
    expect(area).toHaveAttribute("data-slot", "offer-terms");
    expect(area.querySelector('[data-slot="curse-clause"]')).not.toBeNull();
    const panel = area.closest('[data-slot="door-panel"]')!;
    expect(area.parentElement).toBe(panel);
    // The terms sit outside the keys and the bar, and between them in the page order.
    const rates = panel.querySelector('[data-slot="room-rates"]')!;
    const foot = panel.querySelector('[data-area="foot"]')!;
    expect(rates.contains(area)).toBe(false);
    expect(rates.compareDocumentPosition(area) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(area.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(foot).toHaveTextContent("Taking this key accepts its cancellation terms.");
    // The real clock of the page (1 Nov) is the clock's now: it stands at the last free minute, with no controls.
    expect(clock.querySelector('[data-part="time"]')).toHaveTextContent("8 Dec 2026, 17:59 UTC");
    expect(clock.querySelector('[data-part="fee"]')).toHaveTextContent("USD 200");
    expect(within(clock).queryAllByRole("button")).toHaveLength(0);
    // Another key: the clock reads its own terms, with no stamp.
    sound.play.mockClear();
    await user.click(screen.getByRole("option", { name: /USD\s450\stotal/ }));
    const next = document.querySelector<HTMLElement>('[data-slot="fee-clock"]')!;
    expect(next.querySelector('[data-part="time"]')).toHaveTextContent("7 Dec 2026, 17:59 UTC");
    expect(sound.play).not.toHaveBeenCalledWith("ledger-stamp");
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    const requests = api.getRooms.mock.calls.length;
    sound.play.mockClear();
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(sound.play).toHaveBeenCalledWith("ledger-stamp");
    expect(api.getRooms.mock.calls.length).toBe(requests);
    expect(ports.createStay).toHaveBeenCalledWith({
      propertyId: "h1",
      searchId: "s.e-1",
      offerId: "o-garden",
      search: { checkIn: iso(20), checkOut: iso(23), rooms: [{ adults: 2, children: [] }], currency: "USD" },
    });
    expect(await screen.findByText("Ledger stay-1")).toBeInTheDocument();
  });
  it("clears the key, says it was taken and reloads the offers once on offer_unavailable", async () => {
    const user = userEvent.setup();
    const { ports, api } = portsWith({ createStay: vi.fn(() => Promise.reject(apiError("offer_unavailable", 409))) });
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(await screen.findByText("That key has just been taken")).toBeInTheDocument();
    expect(api.getRooms).toHaveBeenCalledTimes(2);
    for (const option of screen.getAllByRole("option")) expect(option).toHaveAttribute("aria-selected", "false");
  });

  it("treats 410 search_expired from Take this key as an expired search: keys struck, Search again takes focus", async () => {
    const user = userEvent.setup();
    // The Worker answers 410 when the stay's dates, party or currency differ from the signed search.
    const { ports } = portsWith({ createStay: vi.fn(() => Promise.reject(apiError("search_expired", 410))) });
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(await screen.findByText("The night has moved on")).toBeInTheDocument();
    expect(screen.getByText("These prices have expired")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search again" })).toHaveFocus();
    for (const option of screen.getAllByRole("option")) expect(option).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Take this key, reserve this room" })).toHaveAttribute("aria-disabled", "true");
  });

  it("sends one stay request at a time across the plates, and a late taken clears only the key that was sent", async () => {
    const user = userEvent.setup();
    const stay = deferred<{ stayId: string }>();
    const createStay = vi.fn(() => stay.promise);
    const { ports, api } = portsWith({ createStay });
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    // Another plate's bar while the first request runs: held, no second request.
    await user.click(screen.getByRole("tab", { name: /^Attic Single/ }));
    const attic = screen.getByRole("option", { name: /USD\s520\stotal/ });
    await user.click(attic);
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(createStay).toHaveBeenCalledTimes(1);
    await act(async () => stay.reject(apiError("offer_unavailable", 409)));
    expect(await screen.findByText("That key has just been taken")).toBeInTheDocument();
    expect(api.getRooms).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("option", { name: /USD\s520\stotal/ })).toHaveAttribute("aria-selected", "true");
  });

  it("does not leave for the ledger when the guest stepped away before the stay answered", async () => {
    const user = userEvent.setup();
    const stay = deferred<{ stayId: string }>();
    const { ports } = portsWith({ createStay: vi.fn(() => stay.promise) });
    const view = renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    view.unmount();
    await act(async () => stay.resolve({ stayId: "late" }));
    expect(screen.queryByText("Ledger late")).toBeNull();
  });

  it("keeps the key and says when a hold lapses on too_many_stays", async () => {
    const user = userEvent.setup();
    const error = new ApiClientError({ code: "too_many_stays", message: "x", correlationId: "t", retryAfter: 600 } as never, 429);
    const { ports } = portsWith({ createStay: vi.fn(() => Promise.reject(error)) });
    renderDoor(ports);
    await openRoom(user);
    const key = screen.getByRole("option", { name: /USD\s412\stotal/ });
    await user.click(key);
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(await screen.findByText("The desk can only hold three rooms for you")).toBeInTheDocument();
    expect(screen.getByText(/^Wait until \d\d:\d\d, when a hold lapses\.$/)).toBeInTheDocument();
    expect(key).toHaveAttribute("aria-selected", "true");
  });

  it("treats offers past the search lifetime as expired: every key struck, reserve disabled, Search again", async () => {
    const { ports, api } = portsWith({}, NOW + SEARCH_LIFETIME_MS + 1);
    renderDoor(ports);
    expect(await screen.findByText("The night has moved on")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search again" })).toBeInTheDocument();
    // Expired without a request (R05.7.1).
    expect(api.getRooms).not.toHaveBeenCalled();
  });

  it("expires a ready door when the lifetime runs out while it is open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let now = NOW;
      const { ports } = portsWith({ clock: { now: () => now } });
      renderDoor(ports);
      await openRoom(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }));
      now = NOW + SEARCH_LIFETIME_MS + 1;
      await act(async () => {
        vi.advanceTimersByTime(SEARCH_LIFETIME_MS + 1);
      });
      expect(await screen.findByText("The night has moved on")).toBeInTheDocument();
      for (const option of screen.getAllByRole("option")) expect(option).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByRole("button", { name: "Take this key, reserve this room" })).toHaveAttribute("aria-disabled", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the tab, the key and the closet when the dial turns to Lights On and back (P05.16 at page level)", async () => {
    const user = userEvent.setup();
    const { ports, api } = portsWith();
    const view = renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: /Skeletons in the closet/ }));
    expect(document.querySelector('[data-drawn="true"]')).not.toBeNull();
    fright.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    view.rerender(
      <MemoryRouter initialEntries={[{ pathname: "/hotel/h1", search: QUERY, state: NAV }]}>
        <Routes>
          <Route path="/hotel/:id" element={<RoomDoor ports={ports} />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(document.querySelector('[data-drawn="true"]')).toBeNull();
    expect(document.querySelector('[data-slot="door-scenery"]')).toBeNull();
    expect(keyOf(/USD\s412\stotal/)).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /^Garden Twin/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: /Skeletons in the closet/ })).toHaveAttribute("aria-expanded", "true");
    expect(api.getRooms).toHaveBeenCalledTimes(1);
    expect(api.getProperty).toHaveBeenCalledTimes(1);
  });

  it("shows the rates under the navigation state's name when the content fails, with Try again for the details", async () => {
    const { ports, api } = portsWith();
    api.getProperty.mockReturnValue(Promise.reject(apiError("partner_unavailable", 502)));
    renderDoor(ports);
    expect(await screen.findByText("Hotel details are unavailable right now")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Alder Quay Hotel" })).toBeInTheDocument();
    expect(await screen.findByRole("tablist")).toBeInTheDocument();
    const notices = document.querySelector<HTMLElement>('[data-slot="door-notices"]')!;
    await userEvent.setup().click(within(notices).getByRole("button", { name: "Try again" }));
    expect(api.getProperty).toHaveBeenCalledTimes(2);
  });

  it("uses 'Hotel details unavailable' as the h1 when the content fails and nothing names the hotel", async () => {
    const { ports, api } = portsWith();
    api.getProperty.mockReturnValue(Promise.reject(apiError("internal", 500)));
    renderDoor(ports, { search: QUERY });
    expect(await screen.findByRole("heading", { level: 1, name: "Hotel details unavailable" })).toBeInTheDocument();
  });

  it("says there is no such door on a 404, with a way back to results", async () => {
    const { ports, api } = portsWith();
    api.getProperty.mockReturnValue(Promise.reject(apiError("not_found", 404)));
    renderDoor(ports);
    expect(await screen.findByText("No such door on this floor")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to results" }).getAttribute("href")).toMatch(/^\/results\?/);
  });

  it("shows the Check rates form without a navigation state, and sends no offers request", async () => {
    const { ports, api } = portsWith();
    renderDoor(ports, { search: QUERY });
    expect(await screen.findByRole("heading", { name: "Check rates" })).toBeInTheDocument();
    expect(api.getRooms).not.toHaveBeenCalled();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("shows the empty door with Change dates when the search has no offers", async () => {
    const user = userEvent.setup();
    const { ports, api } = portsWith();
    api.getRooms.mockReturnValue(Promise.resolve({ offers: [], boardLabels: {} }));
    renderDoor(ports);
    expect(await screen.findByText("Nothing is raked on this door")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Change dates" }));
    expect(screen.getByRole("heading", { name: "Check rates" })).toBeInTheDocument();
  });

  it("keeps the rate-limit wait up while its Try again sends the stay, and starts a fresh countdown on a second 429", async () => {
    const user = userEvent.setup();
    const limited = () => new ApiClientError({ code: "rate_limited", message: "x", correlationId: "t", retryAfter: 0 } as never, 429);
    const second = deferred<{ stayId: string }>();
    const createStay = vi.fn().mockRejectedValueOnce(limited()).mockReturnValueOnce(second.promise);
    const { ports } = portsWith({ createStay });
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(retry).toHaveFocus();
    await user.click(retry);
    expect(createStay).toHaveBeenCalledTimes(2);
    // The wait that sent the stay is still there, with its focus, while the answer is pending.
    expect(screen.getByRole("button", { name: "Try again" })).toBe(retry);
    expect(retry).toHaveFocus();
    await act(async () => second.reject(limited()));
    expect(await screen.findByRole("button", { name: "Try again" })).not.toBe(retry);
  });

  it("retires a rate-limit wait when the guest takes another key, which then needs its own press", async () => {
    const user = userEvent.setup();
    const createStay = vi.fn(() => Promise.reject(new ApiClientError({ code: "rate_limited", message: "x", correlationId: "t", retryAfter: 0 } as never, 429)));
    const { ports } = portsWith({ createStay });
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /^Attic Single/ }));
    await user.click(screen.getByRole("option", { name: /USD\s520\stotal/ }));
    expect(screen.queryByRole("heading", { name: "The spirits are restless" })).toBeNull();
    expect(createStay).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Take this key, reserve this room" })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("shows an offer id the partner sent twice as one key, its first", async () => {
    const { ports, api } = portsWith();
    api.getRooms.mockReturnValue(Promise.resolve({ offers: [offer("dup", 100, { refundable: false }), offer("dup", 200)], boardLabels: {} }));
    renderDoor(ports);
    await userEvent.setup().click(await screen.findByRole("tab", { name: /^Garden Twin/ }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: /non-refundable/ })).toBeInTheDocument();
  });

  it("keeps the hall's name when the details come with a blank name", async () => {
    const { ports, api } = portsWith();
    api.getProperty.mockReturnValue(Promise.resolve({ ...CONTENT, name: " " }));
    renderDoor(ports);
    await screen.findByText(/4 stars\. 12 Quay Lane\./);
    expect(screen.getByRole("heading", { level: 1, name: "Alder Quay Hotel" })).toBeInTheDocument();
  });

  it("takes the whole page for a session the stay could not get, and its Try again sends the stay for the same key", async () => {
    const user = userEvent.setup();
    const createStay = vi.fn().mockRejectedValueOnce(new Error("turnstile_failed")).mockResolvedValueOnce({ stayId: "stay-2" });
    const { ports } = portsWith({ createStay });
    renderDoor(ports);
    await openRoom(user);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
    expect(await screen.findByRole("heading", { name: "The night clerk needs to see your face" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
    const retry = screen.getByRole("button", { name: "Try again" });
    expect(retry).toHaveFocus();
    await user.click(retry);
    expect(createStay).toHaveBeenLastCalledWith(expect.objectContaining({ offerId: "o-garden" }));
    expect(await screen.findByText("Ledger stay-2")).toBeInTheDocument();
  });

  it("retires a reserve wait once the offers expire, leaving Search again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let now = NOW;
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const createStay = vi.fn(() => Promise.reject(new ApiClientError({ code: "rate_limited", message: "x", correlationId: "t", retryAfter: 30 } as never, 429)));
      const { ports } = portsWith({ createStay, clock: { now: () => now } });
      renderDoor(ports);
      await openRoom(user);
      await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
      await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
      expect(await screen.findByRole("heading", { name: "The spirits are restless" })).toBeInTheDocument();
      now = NOW + SEARCH_LIFETIME_MS + 1;
      await act(async () => {
        vi.advanceTimersByTime(SEARCH_LIFETIME_MS + 1);
      });
      expect(await screen.findByRole("button", { name: "Search again" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "The spirits are restless" })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds Search again while a stay request runs on an expired door", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let now = NOW;
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const stay = deferred<{ stayId: string }>();
      const { ports } = portsWith({ createStay: vi.fn(() => stay.promise), clock: { now: () => now } });
      renderDoor(ports);
      await openRoom(user);
      await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
      await user.click(screen.getByRole("button", { name: "Take this key, reserve this room" }));
      now = NOW + SEARCH_LIFETIME_MS + 1;
      await act(async () => {
        vi.advanceTimersByTime(SEARCH_LIFETIME_MS + 1);
      });
      expect(await screen.findByRole("button", { name: "Search again" })).toHaveAttribute("aria-disabled", "true");
      await act(async () => stay.resolve({ stayId: "late-but-made" }));
      expect(await screen.findByText("Ledger late-but-made")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the struck plates on show while Search again refreshes an expired door (R05.7.5)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let now = NOW;
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const search = deferred<{ kind: "found"; searchId: string; startedAt: number; location: typeof PLACE }>();
      const { ports } = portsWith({ runSearch: vi.fn(() => search.promise), clock: { now: () => now } });
      renderDoor(ports);
      const plate = await screen.findByRole("tab", { name: /^Garden Twin/ });
      await user.click(plate);
      now = NOW + SEARCH_LIFETIME_MS + 1;
      await act(async () => {
        vi.advanceTimersByTime(SEARCH_LIFETIME_MS + 1);
      });
      await user.click(await screen.findByRole("button", { name: "Search again" }));
      expect(screen.getByText("Checking the rooms")).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /^Garden Twin/ })).toBe(plate);
      for (const option of screen.getAllByRole("option")) expect(option).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByRole("button", { name: "Take this key, reserve this room" })).toHaveAttribute("aria-disabled", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves focus to the first date field when Change dates opens Check rates", async () => {
    const user = userEvent.setup();
    const { ports, api } = portsWith();
    api.getRooms.mockReturnValue(Promise.resolve({ offers: [], boardLabels: {} }));
    renderDoor(ports);
    const change = await screen.findByRole("button", { name: "Change dates" });
    change.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Check rates" })).toBeInTheDocument();
    expect(document.activeElement?.closest('[data-slot="check-rates"]')).not.toBeNull();
    expect(document.activeElement?.tagName).toBe("INPUT");
  });

  it("does not search by name while nothing names the hotel, and keeps the form", async () => {
    const user = userEvent.setup();
    const { ports, api } = portsWith();
    api.getProperty.mockReturnValue(Promise.reject(apiError("internal", 500)));
    renderDoor(ports, { search: QUERY });
    await screen.findByText("Hotel details are unavailable right now");
    await user.click(screen.getByRole("button", { name: "Check rates" }));
    expect(ports.runSearch).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Check rates" })).toBeInTheDocument();
    const notices = document.querySelector<HTMLElement>('[data-slot="door-notices"]')!;
    expect(within(notices).getByRole("button", { name: "Try again" })).toHaveFocus();
  });

  it("mounts a fresh door for another history entry, but keeps it through its own search's replace", async () => {
    const user = userEvent.setup();
    const { ports } = portsWith({
      runSearch: vi.fn(() => Promise.resolve({ kind: "found" as const, searchId: "s-door", startedAt: NOW, location: PLACE })),
    });
    function Nav() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => void navigate(`/hotel/h1${QUERY}`)}>
          Another entry
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={[{ pathname: "/hotel/h1", search: QUERY }]}>
        <Nav />
        <Routes>
          <Route path="/hotel/:id" element={<DoorRoute ports={ports} />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("button", { name: "Check rates" }));
    // The search replaced the entry with its token: the same door, now with the rooms it found.
    const plate = await screen.findByRole("tab", { name: /^Garden Twin/ });
    await user.click(plate);
    await user.click(screen.getByRole("option", { name: /USD\s412\stotal/ }));
    expect(screen.getByRole("tab", { name: /^Garden Twin/ })).toBe(plate);
    // Another entry for the same hotel is another visit: Check rates again, nothing chosen carried over.
    await user.click(screen.getByRole("button", { name: "Another entry" }));
    expect(await screen.findByRole("heading", { name: "Check rates" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("keeps the plain door mounted through a Check rates search and its rooms request, naming the nights and guests asked for", async () => {
    const user = userEvent.setup();
    const search = deferred<{ kind: "found"; searchId: string; startedAt: number; location: typeof PLACE }>();
    const rooms = deferred<RoomsResponse>();
    const { ports, api } = portsWith({ runSearch: vi.fn(() => search.promise) });
    api.getRooms.mockReturnValue(rooms.promise);
    render(
      <MemoryRouter initialEntries={[{ pathname: "/hotel/h1", search: QUERY }]}>
        <Routes>
          <Route path="/hotel/:id" element={<DoorRoute ports={ports} />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("button", { name: "Check rates" }));
    // The search by name runs: the wait names what the guest asked for, though no search is in force yet.
    const wall = document.querySelector('[data-slot="door-wall"][data-kind="house-only"]');
    const details = screen.getByRole("region", { name: "Hotel details" });
    expect(wall).not.toBeNull();
    expect(screen.getByText("For 3 nights and 2 guests. The house and its photographs are here meanwhile.")).toBeInTheDocument();
    // It finds the hotel, and the rooms request runs: still the same door, the same details, no tabs yet.
    await act(async () => search.resolve({ kind: "found", searchId: "s-door", startedAt: NOW, location: PLACE }));
    await waitFor(() => expect(api.getRooms).toHaveBeenCalled());
    expect(document.querySelector('[data-slot="rooms-wait"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="door-wall"][data-kind="house-only"]')).toBe(wall);
    expect(screen.getByRole("region", { name: "Hotel details" })).toBe(details);
    expect(screen.queryByRole("tablist")).toBeNull();
    await act(async () => rooms.resolve(ROOMS));
    expect(await screen.findByRole("tab", { name: /^Garden Twin/ })).toBeInTheDocument();
  });

  it("jingles once for a new key taken from the overview, and not for the key already in hand", async () => {
    const user = userEvent.setup();
    const { ports } = portsWith();
    renderDoor(ports);
    const list = await screen.findByRole("region", { name: "Rooms and rates" });
    await user.click(within(list).getByRole("button", { name: /^USD\s412\stotal/ }));
    expect(sound.play.mock.calls.filter(([cue]) => cue === "key-jingle")).toHaveLength(1);
    await user.click(screen.getByRole("tab", { name: /^The house/ }));
    await user.click(within(screen.getByRole("region", { name: "Rooms and rates" })).getByRole("button", { name: /^USD\s412\stotal/ }));
    expect(sound.play.mock.calls.filter(([cue]) => cue === "key-jingle")).toHaveLength(1);
  });

  it("offers a non-refundable rate as a key that can be taken (owner, 2026-11-21)", async () => {
    const { ports, api } = portsWith();
    api.getRooms.mockReturnValue(Promise.resolve({ offers: [offer("x", 100, { refundable: false })], boardLabels: {} }));
    renderDoor(ports);
    await openRoom(userEvent.setup());
    expect(screen.queryByText(/None of these rates can be booked here/)).toBeNull();
    expect(screen.getByRole("option")).not.toHaveAttribute("aria-disabled", "true");
  });
});
