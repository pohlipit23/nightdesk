import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";

// The room door at /hotel/:id, fixture mode: reached from the hall (walk-in, keys, the curse clause, the
// closet, "Take this key" to the ledger, and back to the hall), at every fright level, with axe; reduced
// motion; keyboard only; and the unhappy paths, served with page.route where the fixture partner has no
// case for them (worker/partner/fixtures.ts is not changed by this spec).

const WIDGET_STUB = `
window.turnstile = {
  render(_container, options) { setTimeout(() => options.callback("XXXX.DUMMY.TOKEN.XXXX"), 0); return "w"; },
  remove() {},
};
`;

/** A local calendar date `days` from today, as the guest's browser sees it. */
function iso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const QUERY = new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" }).toString();

async function open(page: Page, level: FrightLevel) {
  const [a, b, c] = randomBytes(3);
  await page.setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) =>
    route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }),
  );
  // Partner photographs point at a test host that does not exist; answer at once with a small picture.
  await page.route("https://img.example.test/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#556"/></svg>',
    }),
  );
  await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
  const rooms: string[] = [];
  page.on("request", (req) => {
    if (/\/api\/search\/[^/]+\/rooms/.test(req.url())) rooms.push(req.url());
  });
  return { rooms };
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join(" | ")}]`);
}

const hotelOption = (page: Page, index: number) => page.getByRole("listbox", { name: "Hotels" }).getByRole("option").nth(index);
const h1 = (page: Page) => page.getByRole("heading", { level: 1 });
const reserveButton = (page: Page) => page.getByRole("button", { name: "Take this key, reserve this room" });
const keys = (page: Page) => page.locator('[data-slot="listbox-item"][data-part="key"]');
const bookable = (page: Page) => page.locator('[data-slot="listbox-item"][data-part="key"]:not([aria-disabled="true"])');

/** /results, then the first door opened from the list with Enter: the hall hands over to /hotel/:id. */
async function openDoor(page: Page) {
  await page.goto(`/results?${QUERY}`);
  await expect(hotelOption(page, 0)).toBeAttached({ timeout: 20_000 });
  await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });
  await hotelOption(page, 0).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/hotel\//);
}

/** The door opens on the house overview (amended 2026-11-22): the first room's plate, from the rooms beside the photographs. */
async function openFirstRoom(page: Page) {
  await page.getByRole("region", { name: "Rooms and rates" }).getByRole("button", { name: /^Open this room/ }).first().click({ timeout: 20_000 });
}

const errorBody = (code: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ error: { code, message: code, correlationId: "e2e", ...extra } });

function offer(id: string, amount: number, patch: Record<string, unknown> = {}, rooms = [{ id: "e2e-r1", name: "Garden Twin" }]) {
  return {
    id,
    total: { amount, currency: "USD" },
    tax: { amount: Math.round(amount / 10), currency: "USD" },
    refundable: true,
    freeCancellation: true,
    freeCancellationDeadline: `${iso(15)}T18:00:00Z`,
    cancellations: [{ from: `${iso(15)}T18:00:00Z`, to: null, fee: { amount, currency: "USD" } }],
    valueAdds: [],
    rooms: rooms.map((room, idx) => ({
      idx,
      name: room.name,
      boardBasis: "Room only",
      boardCode: null,
      beds: ["1 double bed"],
      occupancy: 2,
      areaSqm: null,
      amenities: [],
      images: [],
      propertyRoomId: room.id,
    })),
    ...patch,
  };
}

const MIXED = {
  offers: [
    offer("e2e-nonref", 20000, { refundable: false, freeCancellation: false, freeCancellationDeadline: null }),
    offer("e2e-passed", 21000, { freeCancellationDeadline: "2020-01-01T00:00:00Z", cancellations: [] }),
    offer("e2e-noterms", 22000, { freeCancellationDeadline: null, cancellations: [] }),
    offer("e2e-g1", 30000),
    offer("e2e-g2", 31000),
    offer("e2e-g3", 32000),
    offer("e2e-g4", 33000),
    offer("e2e-multi", 70000, {}, [
      { id: "e2e-r1", name: "Garden Twin" },
      { id: "e2e-r2", name: "Attic Single" },
    ]),
  ],
  boardLabels: {},
};

const fulfillRooms = (body: unknown, status = 200) => (route: Route) =>
  route.fulfill({ status, contentType: "application/json", body: status === 200 ? JSON.stringify({ data: body }) : (body as string) });

for (const level of FRIGHT_LEVELS) {
  test(`${level}: hall -> door -> walk in -> photographs, plates, keys, closet, curse clause -> back -> take a key -> ledger`, async ({ page }) => {
    test.setTimeout(90_000);
    const { rooms } = await open(page, level);
    await openDoor(page);

    // The walk-in plays only above Lights On with full motion, ends within 1.6 s, and leaves focus on the h1.
    if (level !== "lights-on") await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toBeAttached();
    await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 3000 });
    await expect(h1(page)).toBeFocused();
    await expect(h1(page)).toHaveText("Alder Quay Hotel");
    expect(new URL(page.url()).search).toBe(`?${QUERY}`);
    expect(page.url()).not.toMatch(/[?&](sid|st)=/);

    // The door opens on the house overview (amended 2026-11-22, hotel overview): the rooms and their rates beside the
    // photographs, the text under both, no plate opened for the guest and no key in hand.
    const plates = page.getByRole("tablist", { name: "The house and its rooms" }).getByRole("tab");
    await expect(plates.first()).toHaveAccessibleName("The house, Photographs and details");
    await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(/^The house/);
    const roomList = page.getByRole("region", { name: "Rooms and rates" });
    await expect(roomList).toBeVisible();
    await expect(page.locator('[data-slot="rooms-wait"]')).toHaveCount(0);
    await expect(keys(page)).toHaveCount(0);
    expect(rooms.length).toBe(1);
    if (level === "lights-on") await expect(page.locator('[data-slot="wall-marks"]')).toHaveCount(0);
    expect(await axe(page), "house overview").toEqual([]);

    // A room's plate from the overview: its keys, none in the guest's hand.
    await roomList.getByRole("button", { name: /^Open this room/ }).first().click();
    await expect(page.getByRole("tab", { selected: true })).not.toHaveAccessibleName(/^The house/);
    await expect(keys(page).first()).toBeVisible();
    for (const key of await keys(page).all()) await expect(key).toHaveAttribute("aria-selected", "false");
    await expect(reserveButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Choose a key first")).toBeVisible();

    // Every raked total has its text twin; Lights On draws nothing.
    const drawn = page.locator('[data-part="key"][data-drawn="true"]');
    if (level === "lights-on") {
      await expect(drawn).toHaveCount(0);
      await expect(page.locator('[data-frame="gashes"]')).toHaveCount(0);
    } else {
      expect(await drawn.count()).toBeGreaterThan(0);
      await expect(page.locator('[data-frame="gashes"]').first()).toBeAttached();
    }
    for (const key of await keys(page).all()) {
      await expect(key.locator('[data-part="label"]')).toHaveText(/USD\s[\d,]+ total$/);
    }
    expect(await axe(page), "room door").toEqual([]);

    // The house tab (amended 2026-11-22, image mosaic): the mosaic of the hotel's photographs, a tile's full size
    // dialog and back. The fixture hotel has six photographs, so the mosaic holds them all and the viewer is not offered.
    await page.getByRole("tab", { name: "The house, Photographs and details" }).click();
    const housePanel = page.getByRole("tabpanel");
    const mosaic = housePanel.locator('[data-slot="photo-mosaic"]');
    await expect(mosaic).toBeVisible();
    await expect(mosaic.locator('[data-part="tile"]')).toHaveCount(6);
    await expect(housePanel.getByRole("button", { name: "Browse every photograph" })).toHaveCount(0);
    const tile = mosaic.getByRole("button", { name: "Full size, Lobby" });
    await tile.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("img", { name: "Lobby" })).toBeVisible();
    expect(await axe(page), "full size").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(tile).toBeFocused();

    // Back to the room plate, take a key in hand: the curse clause and the closet come with it.
    await page.getByRole("tab", { name: /^Standard Double Room/ }).click();
    await bookable(page).first().click();
    await expect(bookable(page).first()).toHaveAttribute("aria-selected", "true");
    await expect(bookable(page).first().locator('[data-part="state"]')).toHaveText("in your hand");
    if (level === "lights-on") await expect(page.locator('[data-slot="door-scenery"]')).toHaveCount(0);
    else await expect(page.locator('[data-slot="door-scenery"]')).toHaveCount(1);
    await expect(page.getByRole("heading", { name: /The curse clause/ })).toBeVisible();
    const closet = page.getByRole("button", { name: /Skeletons in the closet/ });
    await closet.click();
    await expect(closet).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("Room price before tax")).toBeVisible();
    await expect(reserveButton(page)).not.toHaveAttribute("aria-disabled", "true");
    expect(await axe(page), "key in hand").toEqual([]);

    // Back to the hall: the same search at the same door, and no new search.
    await page.getByRole("button", { name: "Back to the hall, back to results" }).click();
    await page.waitForURL(/\/results\?/);
    await expect(hotelOption(page, 0)).toBeFocused();

    // In again, take the key: the stay is made and the ledger route opens.
    await hotelOption(page, 0).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/hotel\//);
    await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 3000 });
    await openFirstRoom(page);
    await bookable(page).first().click();
    const created = page.waitForResponse((r) => r.url().endsWith("/api/stays") && r.request().method() === "POST");
    await reserveButton(page).click();
    expect((await created).status()).toBe(201);
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
    const stayId = decodeURIComponent(new URL(page.url()).pathname.split("/").pop() ?? "");
    const stay = await page.request.get(`/api/stays/${encodeURIComponent(stayId)}`);
    expect(stay.status()).toBe(200);
    expect(((await stay.json()) as { data: { stayId: string } }).data.stayId).toBe(stayId);
  });
}

test.describe("the whole journey", () => {
  test.use({ locale: "en-GB" });

  /** "14/12/2026": the search door's date fields read day, month, year in en-GB. */
  const typed = (days: number) => iso(days).split("-").reverse().join("/");

  test("witching-hour: / -> Knock -> /results -> /hotel/:id -> Back to the hall -> in again -> take a key -> /ledger/:stayId", async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, "witching-hour");
    await page.goto("/");
    await page.getByRole("combobox", { name: /destination/i }).click();
    await page.keyboard.type("Bri");
    await page.getByRole("option", { name: "Brindle Bay" }).click();
    await page.getByRole("textbox", { name: "Check-in" }).click();
    await page.keyboard.type(typed(20));
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "Check-out" }).click();
    await page.keyboard.type(typed(23));
    await page.keyboard.press("Enter");
    const knock = page.getByRole("button", { name: /search hotels/i });
    await expect(knock).not.toHaveAttribute("aria-disabled", "true");
    await knock.click();
    await page.waitForURL(/\/results\?/);
    const query = new URL(page.url()).search;
    await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });

    await hotelOption(page, 0).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/hotel\//);
    expect(new URL(page.url()).search).toBe(query);
    await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 3000 });
    await expect(h1(page)).toBeFocused();
    await expect(page.getByRole("region", { name: "Rooms and rates" })).toBeVisible();

    await page.getByRole("button", { name: "Back to the hall, back to results" }).click();
    await page.waitForURL(/\/results\?/);
    expect(new URL(page.url()).search).toBe(query);
    await expect(hotelOption(page, 0)).toBeFocused();

    await page.keyboard.press("Enter");
    await page.waitForURL(/\/hotel\//);
    await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 3000 });
    await openFirstRoom(page);
    await bookable(page).first().click();
    const created = page.waitForResponse((r) => r.url().endsWith("/api/stays") && r.request().method() === "POST");
    await reserveButton(page).click();
    expect((await created).status()).toBe(201);
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
    expect(await page.evaluate(() => (window.history.state as { usr?: unknown } | null)?.usr ?? null)).toBeNull();
  });
});

// The camera walk-in (spec ui-redesign, W3): the hall stays over the room, frozen, for the move; Back plays it in
// reverse and the hall comes back at the door that was opened. A direct load plays no move at all.
test("witching-hour: the hall's camera walks into the room and back out, over a room that is there from the first frame", async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, "witching-hour");
  await page.goto(`/results?${QUERY}`);
  await expect(hotelOption(page, 0)).toBeAttached({ timeout: 20_000 });
  await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });
  // A recorder in the page takes each copy's state the moment it appears, so a slow machine cannot miss it.
  await page.evaluate(() => {
    const w = window as unknown as { __copies: { node: Element; state: Record<string, unknown> }[] };
    w.__copies = [];
    new MutationObserver(() => {
      const copy = document.querySelector<HTMLElement>('[data-slot="held-hall"]');
      if (!copy || w.__copies.some((c) => c.node === copy)) return;
      const hall = copy.querySelector<HTMLElement>('[data-slot="hall"]');
      const room = document.querySelector<HTMLElement>('[data-slot="room-door"]');
      w.__copies.push({
        node: copy,
        state: {
          ariaHidden: copy.getAttribute("aria-hidden"),
          inert: copy.hasAttribute("inert"),
          direction: copy.dataset.direction,
          camera: hall?.dataset.camera,
          opening: copy.querySelector<HTMLElement>("[data-opening]")?.dataset.doorIndex,
          yaw: hall?.style.getPropertyValue("--hall-yaw"),
          roomInert: room?.inert ?? null,
        },
      });
    }).observe(document, { childList: true, subtree: true });
  });
  await hotelOption(page, 1).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/hotel\//);
  await expect(h1(page)).toBeFocused({ timeout: 15_000 });
  const copies = () => page.evaluate(() => (window as unknown as { __copies: { state: unknown }[] }).__copies.map((c) => c.state));

  // The frozen hall was over the room, inert and aria-hidden, playing the move at the door that was opened (door 2,
  // on the right, so the yaw is positive); the room was already in the page, inert until the move ended.
  expect(await copies()).toEqual([
    { ariaHidden: "true", inert: true, direction: "in", camera: "in", opening: "1", yaw: "90deg", roomInert: true },
  ]);
  // The move is over: the copy is gone, the room is the page again, and the focus is on its heading.
  await expect(page.locator('[data-slot="held-hall"]')).toHaveCount(0, { timeout: 5000 });
  expect(await page.locator('[data-slot="room-door"]').evaluate((el) => (el as HTMLElement).inert)).toBe(false);

  // Back: the move plays in reverse over the room, then the held hall is back at door 2 with its option focused.
  await page.getByRole("button", { name: "Back to the hall, back to results" }).click();
  await page.waitForURL(/\/results\?/);
  await expect(hotelOption(page, 1)).toBeFocused({ timeout: 15_000 });
  expect(((await copies()) as { direction: string }[]).map((c) => c.direction)).toEqual(["in", "out"]);
  await expect(page.locator('[data-slot="held-hall"]')).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator('[data-slot="hall"]')).toHaveCount(1);
  expect(await axe(page)).toEqual([]);
});

test("a direct load of a room plays no camera move and no overlay", async ({ page }) => {
  await open(page, "witching-hour");
  await page.goto(`/hotel/nd-h-1001?${QUERY}`);
  await expect(h1(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0);
  expect(await page.locator('[data-slot="room-door"]').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
});

// Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored; Lights On is what stops the motion.
test("Lights On: no walk-in and nothing running on the room door", async ({ page }) => {
  await open(page, "lights-on");
  await openDoor(page);
  await expect(h1(page)).toBeFocused();
  await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0);
  await openFirstRoom(page);
  await expect(keys(page).first()).toBeVisible();
  await bookable(page).first().click();
  await page.waitForTimeout(400);
  const running = await page.evaluate(
    () => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().duration ?? 0) !== 0).length,
  );
  expect(running).toBe(0);
  expect(await axe(page)).toEqual([]);
});

for (const level of ["witching-hour", "lights-on"] as const) {
  test(`${level}: keyboard only from the h1 through a plate, a key, the closet and Take this key`, async ({ page }) => {
    await open(page, level);
    await openDoor(page);
    await expect(h1(page)).toBeFocused();
    // The door opens on the house overview while the rooms are checked; the rooms' plates join the house's plate only
    // when they answer, so wait for them before browsing the plates (else the arrow wraps back to the house).
    await expect(page.getByRole("region", { name: "Rooms and rates" })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.getByRole("tab").count()).toBeGreaterThan(1);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("tab", { selected: true })).toBeFocused();
    await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(/^The house/);
    // The plates browse with the arrow keys and open with Enter (manual activation): the first room's plate.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("tab", { selected: true })).not.toHaveAccessibleName(/^The house/);
    // On to the first key of the rates, past the photographs.
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      if (await page.evaluate(() => document.activeElement?.getAttribute("role") === "option")) break;
    }
    const focused = page.locator('[role="option"]:focus');
    await expect(focused).toHaveCount(1);
    // Arrow keys browse without selecting (manual activation); Space takes the key.
    if ((await focused.getAttribute("aria-disabled")) === "true") await page.keyboard.press("ArrowDown");
    await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(page.locator('[role="option"]:focus')).toHaveAttribute("aria-selected", "true");
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      if (await page.evaluate(() => document.activeElement?.getAttribute("aria-expanded") !== null)) break;
    }
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /Skeletons in the closet/ })).toHaveAttribute("aria-expanded", "true");
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press("Tab");
      if (await reserveButton(page).evaluate((el) => el === document.activeElement)) break;
    }
    await expect(reserveButton(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/ledger\//);
  });
}

test("phone: the reserve bar stays at the foot of the viewport while the panel runs on below", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "witching-hour");
  await openDoor(page);
  await openFirstRoom(page);
  await expect(keys(page).first()).toBeVisible();
  const panelBottom = await page.locator('[data-slot="door-panel"][data-kind="room"]').first().evaluate((el) => el.getBoundingClientRect().bottom);
  expect(panelBottom).toBeGreaterThan(844);
  // Opening a room moves focus to its plate, and the browser scrolls it into view; a loaded machine may take a frame or
  // two to settle the scroll, so the pinned bar is polled rather than read once.
  const barBottom = async () => {
    const bar = await reserveButton(page).boundingBox();
    return bar === null ? Number.POSITIVE_INFINITY : bar.y + bar.height;
  };
  await expect.poll(barBottom).toBeLessThanOrEqual(844);
  // The room's photographs come before the rates on a phone (amended 2026-11-24, owner), in the DOM as on screen.
  const order = await page.evaluate(() => {
    const panel = document.querySelector('[data-slot="door-panel"][data-kind="room"]:not([hidden])');
    const rates = panel?.querySelector('[data-area="offers"]');
    const view = panel?.querySelector('[data-area="view"]');
    if (!rates || !view) return null;
    return { inDom: (view.compareDocumentPosition(rates) & Node.DOCUMENT_POSITION_FOLLOWING) > 0, above: view.getBoundingClientRect().top < rates.getBoundingClientRect().top };
  });
  expect(order).toEqual({ inDom: true, above: true });
});

test.describe("unhappy paths", () => {
  test("mixed offers: every rate can be taken with its terms on the fob, two plates, a multi-room plate, Show more rates", async ({ page }) => {
    await open(page, "witching-hour");
    await page.route(/\/api\/search\/[^/]+\/rooms/, fulfillRooms(MIXED));
    await openDoor(page);
    const garden = page.getByRole("tab", { name: /^Garden Twin, sleeps 2, from/ });
    await openFirstRoom(page);
    await expect(garden).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: /^Garden Twin and Attic Single, sleeps 4/ })).toBeVisible();
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByRole("listbox", { name: "Rates for Garden Twin" })).toBeVisible();
    // Total ascending: the three keys without an open free window come first. Any staging rate can be booked
    // (owner, 2026-11-21), so none is disabled; each fob says what its terms are.
    await expect(keys(page)).toHaveCount(5);
    await expect(keys(page).nth(0)).not.toHaveAttribute("aria-disabled", "true");
    await expect(keys(page).nth(0)).toContainText("Non-refundable");
    await expect(keys(page).nth(1)).toContainText("Free cancellation ended");
    await expect(keys(page).nth(2)).toContainText("No cancellation terms were provided");
    await page.getByRole("button", { name: "Show more rates" }).click();
    await expect(keys(page)).toHaveCount(7);
    await expect(keys(page).nth(5)).toHaveAttribute("data-drawn", "false");
    expect(await axe(page)).toEqual([]);
  });

  test("empty offers: Nothing is raked on this door, and Change dates opens Check rates", async ({ page }) => {
    await open(page, "witching-hour");
    await page.route(/\/api\/search\/[^/]+\/rooms/, fulfillRooms({ offers: [], boardLabels: {} }));
    await openDoor(page);
    await expect(page.getByText("Nothing is raked on this door")).toBeVisible();
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await page.getByRole("button", { name: "Change dates" }).click();
    await expect(page.getByRole("heading", { name: "Check rates" })).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test("410 on rooms: The night has moved on, with Search again", async ({ page }) => {
    await open(page, "witching-hour");
    await page.route(/\/api\/search\/[^/]+\/rooms/, fulfillRooms(errorBody("search_expired"), 410));
    await openDoor(page);
    await expect(page.getByText("The night has moved on")).toBeVisible();
    await expect(page.getByText("These prices have expired")).toBeVisible();
    await expect(page.getByRole("button", { name: "Search again" })).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test("429 on rooms: the spirits are restless, with a live countdown", async ({ page }) => {
    await open(page, "witching-hour");
    await page.route(/\/api\/search\/[^/]+\/rooms/, fulfillRooms(errorBody("rate_limited", { retryAfter: 5 }), 429));
    await openDoor(page);
    await expect(page.getByText("The spirits are restless")).toBeVisible();
    await expect(page.locator('[data-slot="api-error-countdown"]')).toHaveText(/Try again in \d+ seconds?\./);
    expect(await axe(page)).toEqual([]);
  });

  test("offer_unavailable on Take this key: the key is cleared, the offers reload once", async ({ page }) => {
    const { rooms } = await open(page, "witching-hour");
    await page.route("**/api/stays", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 409, contentType: "application/json", body: errorBody("offer_unavailable") })
        : route.fallback(),
    );
    await openDoor(page);
    await openFirstRoom(page);
    await bookable(page).first().click();
    await reserveButton(page).click();
    await expect(page.getByText("That key has just been taken")).toBeVisible();
    await expect.poll(() => rooms.length).toBe(2);
    await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
  });

  test("410 search_expired on Take this key (criteria differ from the signed search): The night has moved on", async ({ page }) => {
    await open(page, "witching-hour");
    await page.route("**/api/stays", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 410, contentType: "application/json", body: errorBody("search_expired") })
        : route.fallback(),
    );
    await openDoor(page);
    await openFirstRoom(page);
    await bookable(page).first().click();
    await reserveButton(page).click();
    await expect(page.getByText("The night has moved on")).toBeVisible();
    await expect(page.getByRole("button", { name: "Search again" })).toBeFocused();
    await expect(reserveButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(page).toHaveURL(/\/hotel\//);
    expect(await axe(page)).toEqual([]);
  });

  test("content 404: No such door on this floor", async ({ page }) => {
    await open(page, "witching-hour");
    await page.goto(`/hotel/nd-fixture-404?${QUERY}`);
    await expect(page.getByText("No such door on this floor")).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to results" })).toHaveAttribute("href", `/results?${QUERY}`);
    expect(await axe(page)).toEqual([]);
  });

  test("direct load without a navigation state: Check rates, then the property search finds the rooms", async ({ page }) => {
    test.setTimeout(90_000);
    const { rooms } = await open(page, "witching-hour");
    await page.goto(`/hotel/nd-h-1001?${QUERY}`);
    await expect(page.getByRole("heading", { name: "Check rates" })).toBeVisible();
    await expect(page.getByRole("tablist")).toHaveCount(0);
    expect(rooms.length).toBe(0);
    expect(await axe(page), "check rates").toEqual([]);
    await page.getByRole("button", { name: "Check rates" }).click();
    await expect(page.getByRole("tablist", { name: "The house and its rooms" })).toBeVisible({ timeout: 60_000 });
    expect(rooms.length).toBe(1);
    // The new search lives in page memory: never in the URL, and no navigation state claims the hall.
    expect(page.url()).not.toMatch(/[?&](sid|st)=/);
    const nav = await page.evaluate(() => (window.history.state as { usr?: unknown } | null)?.usr ?? null);
    expect(nav).not.toHaveProperty("searchId");
    expect(nav).not.toHaveProperty("v");
    // Back goes to results with the search, since the page was not reached from the hall.
    await page.getByRole("button", { name: "Back to the hall, back to results" }).click();
    await page.waitForURL(/\/results\?/);
  });
});

// The house's image mosaic and its short text box (amended 2026-11-22, image mosaic). Reached by a direct load, which
// shows the house panel on its own; the fixture hotel has six photographs, and page.route serves other counts.
const HOTEL = "/hotel/nd-h-1001";
const LONG_TEXT = (n: number) =>
  Array.from({ length: n }, (_, i) => `Sentence ${i + 1} of the partner's description, set in the plain voice of a hotel brochure.`).join(" ");

/** Serves `count` photographs for the hotel (ids and captions invented), or leaves the fixture's six when null. */
async function servePhotos(page: Page, count: number | null, hold?: Promise<void>) {
  if (hold) {
    await page.unroute("https://img.example.test/**");
    await page.route("https://img.example.test/**", async (route) => {
      await hold;
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#556"/></svg>',
      });
    });
  }
  if (count === null) return;
  await page.route("**/api/properties/nd-h-1001/images*", (route) => {
    const images = Array.from({ length: count }, (_, i) => ({
      id: `e2e-img-${i + 1}`,
      urls: { sm: `https://img.example.test/p/${i + 1}-sm.jpg`, md: `https://img.example.test/p/${i + 1}-md.jpg`, lg: `https://img.example.test/p/${i + 1}-lg.jpg` },
      caption: i % 2 === 0 ? `Caption ${i + 1}` : null,
    }));
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: { images, hasMore: false, totalCount: count } }) });
  });
}

/** The hotel's text made long, so its box has something to scroll. */
async function serveLongText(page: Page) {
  await page.route("**/api/properties/nd-h-1001", async (route) => {
    const res = await route.fetch();
    const json = (await res.json()) as { data: { descriptions: Record<string, string> } };
    json.data.descriptions = { overview: LONG_TEXT(12), rooms: LONG_TEXT(8), dining: LONG_TEXT(6) };
    await route.fulfill({ response: res, json });
  });
}

const tilesOf = (page: Page) => page.locator('[data-slot="photo-mosaic"] [data-part="tile"]');

for (const level of ["witching-hour", "lights-on"] as const) {
  test.describe(`${level}: the house mosaic`, () => {
    test.beforeEach(async ({ page }) => {
      await open(page, level);
    });

    test("is there with the hotel's own photographs, each in its own box, framed and graded for the level", async ({ page }) => {
      await page.goto(`${HOTEL}?${QUERY}`);
      const mosaic = page.locator('[data-slot="photo-mosaic"]');
      await expect(mosaic).toBeVisible({ timeout: 20_000 });
      await expect(mosaic).toHaveAttribute("data-count", "6");
      await expect(tilesOf(page)).toHaveCount(6);
      await expect(mosaic).toHaveAttribute("data-frame", level === "witching-hour" ? "gashes" : "plain");
      // Alt per R05.2.2: the caption, else "Photo N of <hotel>".
      const alts = await tilesOf(page).locator("img").evaluateAll((imgs) => imgs.map((i) => i.getAttribute("alt")));
      expect(alts).toEqual(["Front of the house", "Lobby", "Standard double room", "Breakfast room", "Photo 5 of Alder Quay Hotel", "Corridor on the second floor"]);
      // The first is eager and the rest lazy; each has a size hint, and the large one is the larger box.
      const loading = await tilesOf(page).locator("img").evaluateAll((imgs) => imgs.map((i) => i.getAttribute("loading")));
      expect(loading).toEqual(["eager", "lazy", "lazy", "lazy", "lazy", "lazy"]);
      for (const img of await tilesOf(page).locator("img").all()) {
        await expect(img).toHaveAttribute("width", /^\d+$/);
        await expect(img).toHaveAttribute("height", /^\d+$/);
      }
      const boxes = await tilesOf(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width * el.getBoundingClientRect().height));
      expect(boxes[0]).toBeGreaterThan(Math.max(...boxes.slice(1)) * 2);
      // Grade: lamplight at Witching Hour, none at Lights On. At Witching Hour each photograph peeks through its own
      // opening (a clip, with the rim drawn by its wrapper); at Lights On it is whole (amended 2026-11-22, hotel overview).
      const filter = await tilesOf(page).first().locator("img").evaluate((el) => getComputedStyle(el).filter);
      const clips = await tilesOf(page).locator("img").evaluateAll((imgs) => imgs.map((i) => getComputedStyle(i).clipPath));
      const rim = await tilesOf(page).first().locator('[data-part="peek"]').evaluate((el) => getComputedStyle(el).filter);
      if (level === "witching-hour") {
        expect(filter).toContain("sepia");
        for (const clip of clips) expect(clip).toMatch(/^url\(/);
        expect(new Set(clips).size).toBe(clips.length);
        expect(rim).toContain("drop-shadow");
        await expect(page.locator('[data-frame="gashes"]')).toHaveCount(1);
      } else {
        expect(filter).toBe("none");
        for (const clip of clips) expect(clip).toBe("none");
        expect(rim).toBe("none");
        await expect(page.locator('[data-frame="gashes"]')).toHaveCount(0);
      }
      expect(await axe(page), "mosaic").toEqual([]);
    });

    test("holds its box still while the photographs load", async ({ page }) => {
      let release!: () => void;
      const hold = new Promise<void>((resolve) => (release = resolve));
      await servePhotos(page, null, hold);
      await page.goto(`${HOTEL}?${QUERY}`);
      await expect(tilesOf(page)).toHaveCount(6, { timeout: 20_000 });
      const measure = () =>
        page.evaluate(() => [...document.querySelectorAll('[data-slot="photo-mosaic"], [data-slot="photo-mosaic"] [data-part="tile"]')].map((el) => {
          const r = el.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100);
        }));
      // The hotel's name swaps to the display face when it loads, which shifts the heading and the panel under it (seen in
      // the full suite); that is not the photographs, so the shift is counted from after the faces are in.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      // Nothing has arrived: the boxes are already their size.
      expect(await page.evaluate(() => [...document.querySelectorAll("img")].some((i) => i.closest('[data-slot="photo-mosaic"]') && i.naturalWidth > 0))).toBe(false);
      const before = await measure();
      for (const [, , width, height] of before) {
        expect(width).toBeGreaterThan(40);
        expect(height).toBeGreaterThan(30);
      }
      await page.evaluate(() => {
        const w = window as unknown as { __shift: number };
        w.__shift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) w.__shift += (entry as unknown as { value: number; hadRecentInput: boolean }).hadRecentInput ? 0 : (entry as unknown as { value: number }).value;
        }).observe({ type: "layout-shift", buffered: false });
      });
      release();
      await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-slot="photo-mosaic"] img')].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
      expect(await measure()).toEqual(before);
      expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift)).toBe(0);
    });

    test("opens a tile's photograph in the full size dialog by keyboard and gives focus back to the tile", async ({ page }) => {
      await page.goto(`${HOTEL}?${QUERY}`);
      await expect(tilesOf(page)).toHaveCount(6, { timeout: 20_000 });
      // Tab from the first tile forward: the tiles are in gallery order, each a named button.
      await tilesOf(page).first().focus();
      await expect(tilesOf(page).first()).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(tilesOf(page).nth(1)).toBeFocused();
      await expect(tilesOf(page).nth(1)).toHaveAccessibleName("Full size, Lobby");
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("img", { name: "Lobby" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(tilesOf(page).nth(1)).toBeFocused();
      await page.keyboard.press("Space");
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(tilesOf(page).nth(1)).toBeFocused();
    });

    test("a short text box that scrolls and takes the keyboard", async ({ page }) => {
      await serveLongText(page);
      await page.goto(`${HOTEL}?${QUERY}`);
      const box = page.getByRole("region", { name: "Hotel details" });
      await expect(box).toBeVisible({ timeout: 20_000 });
      const sizes = await box.evaluate((el) => ({ box: el.getBoundingClientRect().height, text: el.scrollHeight, client: el.clientHeight }));
      expect(sizes.box).toBeLessThanOrEqual(256);
      // The box is as wide as the photographs and the rooms together (amended 2026-11-22, hotel overview), so the
      // sections sit side by side and the text runs fewer lines than in the old narrow column.
      expect(sizes.text).toBeGreaterThan(sizes.client * 2);
      // Focusable, and the keys scroll it: the whole text is still reachable.
      await expect(box).toHaveAttribute("tabindex", "0");
      await box.focus();
      await expect(box).toBeFocused();
      expect(await box.evaluate((el) => el.scrollTop)).toBe(0);
      await page.keyboard.press("PageDown");
      await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await page.keyboard.press("End");
      await expect.poll(() => box.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop))).toBeLessThanOrEqual(1);
      // The end of the text is the last line of the last list; the whole of it can be read.
      await expect(box.locator("li").last()).toBeInViewport();
      expect(await axe(page), "text box").toEqual([]);
    });

    for (const [count, shown] of [
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [7, 7],
      [10, 7],
    ] as const) {
      test(`${count} photograph${count === 1 ? "" : "s"}: ${shown} tile${shown === 1 ? "" : "s"}, none empty${count > 7 ? ", and every photograph one press away" : ""}`, async ({ page }) => {
        await servePhotos(page, count);
        await page.goto(`${HOTEL}?${QUERY}`);
        await expect(tilesOf(page)).toHaveCount(shown, { timeout: 20_000 });
        await expect(page.locator('[data-slot="photo-mosaic"]')).toHaveAttribute("data-count", String(shown));
        await expect.poll(() => tilesOf(page).evaluateAll((els) => els.every((el) => el.querySelectorAll("img").length === 1 && el.getBoundingClientRect().width > 40))).toBe(true);
        await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-slot="photo-mosaic"] img')].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
        // The tiles close up, with no hole: each area of the grid is covered by a tile, so the tiles' boxes
        // together are the mosaic's box (to the pixel, less the gaps between them).
        const gaps = await page.evaluate(() => {
          const grid = document.querySelector<HTMLElement>('[data-slot="photo-mosaic"]')!;
          const cells = [...grid.querySelectorAll<HTMLElement>('[data-part="tile"]')].map((t) => t.getBoundingClientRect());
          const g = grid.getBoundingClientRect();
          // Sample the grid on a coarse lattice: every point must be inside a tile or inside a gap of at most 8 px.
          const holes: string[] = [];
          for (let x = g.left + 2; x < g.right - 2; x += 6) {
            for (let y = g.top + 2; y < g.bottom - 2; y += 6) {
              const near = cells.some((c) => x >= c.left - 9 && x <= c.right + 9 && y >= c.top - 9 && y <= c.bottom + 9);
              if (!near) holes.push(`${Math.round(x)},${Math.round(y)}`);
            }
          }
          return holes;
        });
        expect(gaps).toEqual([]);
        const more = page.getByRole("button", { name: "Browse every photograph" });
        if (count <= 7) {
          await expect(more).toHaveCount(0);
        } else {
          await expect(more).toHaveAttribute("aria-expanded", "false");
          await more.click();
          await expect(more).toHaveAttribute("aria-expanded", "true");
          const viewer = page.getByRole("region", { name: "Photos of Alder Quay Hotel" });
          await expect(viewer).toBeVisible();
          // The thumbnail strip sits beside the carousel region, in the same viewer: one button per photograph.
          await expect(page.locator('[data-slot="photo-viewer"] [data-part="thumbs"] button')).toHaveCount(count);
          await viewer.getByRole("button", { name: "Next photograph" }).click();
          await expect(viewer.locator('[data-part="caption"] b')).toHaveText(/^Photograph 2/);
          await viewer.getByRole("button", { name: "Full size", exact: true }).click();
          await expect(page.getByRole("dialog")).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(viewer.getByRole("button", { name: "Full size", exact: true })).toBeFocused();
        }
        expect(await axe(page), `${count} photographs`).toEqual([]);
      });
    }

    test("a tile opens the full size dialog at its own photograph, and the viewer under the mosaic then stands on it", async ({ page }) => {
      await servePhotos(page, 9);
      await page.goto(`${HOTEL}?${QUERY}`);
      await expect(tilesOf(page)).toHaveCount(7, { timeout: 20_000 });
      await tilesOf(page).nth(4).click();
      await expect(page.getByRole("dialog").getByRole("img", { name: "Caption 5" })).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Browse every photograph" }).click();
      await expect(page.locator('[data-slot="photo-viewer"] [data-part="caption"] b')).toHaveText(/^Photograph 5/);
    });

    // Amended 2026-11-22 (owner: the photographs first on a phone, compact enough to reach the first rooms).
    // Amended 2026-11-28 (owner decision 2, frontend review follow-ups: shorter gashes on a phone): the large tile is 5:2.
    for (const [count, lastRow] of [[7, 3], [6, 2], [5, 1]] as const) {
      test(`phone, ${count} photographs: the large tile across at 5:2, the rest three to a row, a last row of ${lastRow} across, and no sideways scroll`, async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await servePhotos(page, count);
        await page.goto(`${HOTEL}?${QUERY}`);
        await expect(tilesOf(page)).toHaveCount(count, { timeout: 20_000 });
        const grid = page.locator('[data-slot="photo-mosaic"]');
        const g = (await grid.boundingBox())!;
        const t = await tilesOf(page).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
        // The large tile spans the width, at 5:2.
        expect(Math.abs(t[0]!.w - g.width)).toBeLessThan(1);
        expect(Math.abs(t[0]!.w / t[0]!.h - 5 / 2)).toBeLessThan(0.03);
        // Then three to a row (2, 3 and 4 side by side), every small tile as short as the first.
        expect(t[1]!.y).toBeGreaterThan(t[0]!.y + t[0]!.h - 1);
        expect(t[2]!.y).toBeCloseTo(t[1]!.y, 0);
        expect(t[3]!.y).toBeCloseTo(t[1]!.y, 0);
        expect(t[2]!.x).toBeGreaterThan(t[1]!.x + t[1]!.w - 1);
        for (const tile of t.slice(1)) expect(Math.abs(tile.h - t[1]!.h)).toBeLessThan(6);
        // The last row is shared out across the width: its tiles start at the left edge and end at the right.
        const last = t.slice(count - lastRow);
        for (const tile of last) expect(tile.y).toBeCloseTo(last[0]!.y, 0);
        expect(Math.abs(last[0]!.x - g.x)).toBeLessThan(1);
        expect(Math.abs(last.at(-1)!.x + last.at(-1)!.w - (g.x + g.width))).toBeLessThan(1);
        // Compact: the whole mosaic is well under half the screen's height.
        expect(g.height).toBeLessThan(812 / 2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(await axe(page), "phone mosaic").toEqual([]);
      });
    }

    test("the wide layout: the photographs beside the rooms' column, large tile beside four small ones, the text under both", async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 900 });
      await servePhotos(page, 5);
      await page.goto(`${HOTEL}?${QUERY}`);
      await expect(tilesOf(page)).toHaveCount(5, { timeout: 20_000 });
      const t = await tilesOf(page).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
      // The large tile is as wide as two small ones and as tall as two rows; b and c share a row, d and e the next.
      expect(t[0]!.w).toBeGreaterThan(t[1]!.w * 1.9);
      expect(t[0]!.h).toBeGreaterThan(t[1]!.h * 1.9);
      expect(t[1]!.y).toBeCloseTo(t[2]!.y, 0);
      expect(t[3]!.y).toBeCloseTo(t[4]!.y, 0);
      expect(t[3]!.y).toBeGreaterThan(t[1]!.y);
      expect(t[1]!.x).toBeGreaterThan(t[0]!.x + t[0]!.w - 1);
      // The rooms' column (here Check rates: a direct load has no search) beside the photographs, and the text box
      // under both, as wide as both (amended 2026-11-22, hotel overview).
      const box = (await page.getByRole("region", { name: "Hotel details" }).boundingBox())!;
      const offers = (await page.locator('[data-kind="house"] > [data-area="offers"]').boundingBox())!;
      const mosaic = (await page.locator('[data-slot="photo-mosaic"]').boundingBox())!;
      expect(offers.x).toBeGreaterThan(mosaic.x + mosaic.width - 1);
      expect(Math.abs(offers.y - mosaic.y)).toBeLessThan(40);
      expect(box.y).toBeGreaterThan(Math.max(mosaic.y + mosaic.height, offers.y + offers.height) - 1);
      expect(box.width).toBeGreaterThan(mosaic.width + offers.width);
    });
  });
}

test("Lights On: nothing on the mosaic is moving", async ({ page }) => {
  await open(page, "lights-on");
  await page.goto(`${HOTEL}?${QUERY}`);
  await expect(tilesOf(page)).toHaveCount(6, { timeout: 20_000 });
  await page.waitForTimeout(400);
  const running = await page.evaluate(
    () => document.getAnimations().filter((a) => a.playState === "running" && (a.effect as KeyframeEffect | null)?.target?.closest('[data-slot="photo-mosaic"]') != null).length,
  );
  expect(running).toBe(0);
  const transition = await tilesOf(page).first().locator("img").evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(transition).toMatch(/^0s(, 0s)*$/);
});
// The house overview (amended 2026-11-22, hotel overview): while the rooms are checked the wait stands in the rooms'
// place, beside the photographs; when they answer, the rooms settle into that place. The door stays on the overview,
// nothing above the rooms moves and nothing scrolls. The rooms request is held here so the wait can be seen.
for (const level of ["witching-hour", "lights-on"] as const) {
  test(`${level}: the wait in the rooms' place while the rates load, then the rooms in that place, with nothing moved`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, level);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/search\/[^/]+\/rooms/, async (route) => {
      await held;
      await route.continue();
    });
    await openDoor(page);
    const wait = page.locator('[data-slot="rooms-wait"]');
    await expect(wait).toBeVisible({ timeout: 20_000 });
    await expect(wait).toContainText("Checking the rooms");
    await expect(wait).toContainText("For 3 nights and 2 guests.");
    // The wait is in the rooms' column, beside the photographs; the live region says the same words.
    await expect(page.locator('[data-kind="house"] > [data-area="offers"] [data-slot="rooms-wait"]')).toHaveCount(1);
    await expect(page.locator('[data-slot="door-notices"] [data-part="checking"]')).toHaveText("Checking the rooms");
    await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(/^The house/);
    await expect(keys(page)).toHaveCount(0);
    if (level === "lights-on") await expect(wait.locator('[data-part="scene"]')).toHaveCount(0);
    else await expect(wait.locator('[data-part="strip"]')).toBeAttached();
    await expect(page.locator('[data-slot="photo-mosaic"] [data-part="tile"]').first()).toBeVisible();
    expect(await axe(page), "wait").toEqual([]);

    const where = () =>
      page.evaluate(() =>
        ['[data-slot="room-plates"]', '[data-slot="photo-mosaic"]', '[data-kind="house"] > [data-area="offers"]'].map((s) => {
          const r = document.querySelector(s)!.getBoundingClientRect();
          return [Math.round(r.x), Math.round(r.y), Math.round(r.width)];
        }),
      );
    const before = await where();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const mosaic = await page.locator('[data-slot="photo-mosaic"]').elementHandle();
    release();
    const list = page.getByRole("region", { name: "Rooms and rates" });
    await expect(list).toBeVisible({ timeout: 20_000 });
    await expect(wait).toHaveCount(0);
    // The same overview: still on the house plate, the same photographs element, nothing above the rooms moved,
    // and the page did not scroll.
    await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(/^The house/);
    expect(await mosaic!.evaluate((el) => el.isConnected)).toBe(true);
    expect(await where()).toEqual(before);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    await expect(page.locator('[data-slot="door-notices"] [data-part="checking"]')).toHaveCount(0);
    expect(await axe(page), "rooms").toEqual([]);
  });
}

// The overview as the claw-marked door (the owner's pick of three looks, 2026-11-22; the others were removed).
test.describe("the overview's claw-marked door", () => {
  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`at ${level}: rooms beside the photographs, the text under both, axe clean`, async ({ page }) => {
      test.setTimeout(60_000);
      await open(page, level);
      await openDoor(page);
      const list = page.getByRole("region", { name: "Rooms and rates" });
      await expect(list).toBeVisible({ timeout: 20_000 });
      const rooms = (await list.boundingBox())!;
      const mosaic = (await page.locator('[data-slot="photo-mosaic"]').boundingBox())!;
      const text = (await page.getByRole("region", { name: "Hotel details" }).boundingBox())!;
      // The photographs on the left, the rooms beside them on the right, the text box under both.
      expect(mosaic.x + mosaic.width).toBeLessThanOrEqual(rooms.x + 1);
      expect(text.y).toBeGreaterThan(Math.max(rooms.y + rooms.height, mosaic.y + mosaic.height) - 1);
      await expect(page.locator('[data-slot="photo-mosaic"]')).toHaveAttribute("data-frame", level === "lights-on" ? "plain" : "gashes");
      await expect(page.locator('[data-slot="wall-marks"]')).toHaveCount(level === "lights-on" ? 0 : 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await axe(page), level).toEqual([]);
    });
  }

  // Amended 2026-11-22 (owner): on a phone the photographs come first, so they are on the first screen.
  test("phone: the photographs first, on the first screen, then the rooms, then the text, and no sideways scroll", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, "witching-hour");
    await openDoor(page);
    const list = page.getByRole("region", { name: "Rooms and rates" });
    await expect(list).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 5000 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const rooms = (await list.boundingBox())!;
    const mosaic = (await page.locator('[data-slot="photo-mosaic"]').boundingBox())!;
    const text = (await page.getByRole("region", { name: "Hotel details" }).boundingBox())!;
    expect(rooms.y).toBeGreaterThan(mosaic.y + mosaic.height - 1);
    expect(text.y).toBeGreaterThan(rooms.y + rooms.height - 1);
    // The first photograph is wholly inside the first viewport, and the rooms start soon after the photographs.
    const first = (await page.locator('[data-slot="photo-mosaic"] [data-part="tile"]').first().boundingBox())!;
    expect(first.y).toBeGreaterThanOrEqual(0);
    expect(first.y + first.height).toBeLessThanOrEqual(812);
    expect(rooms.y).toBeLessThan(812 * 1.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

// Amended 2026-11-22 (owner): the overview lists the first four rooms; "More behind this door" shows the rest in place.
test.describe("the overview's first four rooms", () => {
  const SIX = {
    offers: Array.from({ length: 6 }, (_, i) => offer(`e2e-six-${i + 1}`, 20000 + i * 1000, {}, [{ id: `e2e-six-r${i + 1}`, name: `Room ${i + 1}` }])),
    boardLabels: {},
  };
  const roomHeadings = (page: Page) => page.getByRole("region", { name: "Rooms and rates" }).getByRole("heading", { level: 3 });

  for (const [label, size] of [["wide", { width: 1280, height: 900 }], ["phone", { width: 375, height: 812 }]] as const) {
    test(`${label}: four rooms and the control; the keyboard shows the rest with focus on the fifth room and folds them with focus kept`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(size);
      await open(page, "witching-hour");
      await page.route(/\/api\/search\/[^/]+\/rooms/, fulfillRooms(SIX));
      await openDoor(page);
      await expect(roomHeadings(page)).toHaveCount(4, { timeout: 20_000 });
      // The walk-in ends by moving focus to the room's heading. On a slow runner that lands after the rooms do, so wait
      // for it before focusing a control, or the heading takes the Enter meant for "More behind this door".
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused({ timeout: 10_000 });
      await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 5000 });
      const more = page.getByRole("button", { name: "More behind this door View more rooms (2 more)", exact: true });
      await expect(more).toHaveAttribute("aria-expanded", "false");
      // The text box sits right under the photographs and the four rooms.
      const list = (await page.getByRole("region", { name: "Rooms and rates" }).boundingBox())!;
      const text = (await page.getByRole("region", { name: "Hotel details" }).boundingBox())!;
      expect(text.y).toBeGreaterThan(list.y + list.height - 1);
      expect(await axe(page), "folded").toEqual([]);

      await more.focus();
      await page.keyboard.press("Enter");
      await expect(roomHeadings(page)).toHaveCount(6);
      await expect(page.getByRole("region", { name: "Rooms and rates" }).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: "Room 5", exact: true }) })).toBeFocused();
      const fold = page.getByRole("button", { name: "Fold the rest away Show fewer rooms", exact: true });
      await expect(fold).toHaveAttribute("aria-expanded", "true");
      expect(await axe(page), "open").toEqual([]);
      await fold.focus();
      await page.keyboard.press("Enter");
      await expect(roomHeadings(page)).toHaveCount(4);
      await expect(more).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }

  test("a key taken on a plate past the first four leaves that room listed on the overview", async ({ page }) => {
    test.setTimeout(60_000);
    await open(page, "witching-hour");
    await page.route(/\/api\/search\/[^/]+\/rooms/, fulfillRooms(SIX));
    await openDoor(page);
    await page.getByRole("tab", { name: /^Room 6, sleeps / }).click({ timeout: 20_000 });
    await bookable(page).first().click();
    await page.getByRole("tab", { name: /^The house/ }).click();
    await expect(roomHeadings(page)).toHaveCount(6);
    await expect(page.getByRole("button", { name: /^Fold the rest away/ })).toHaveAttribute("aria-expanded", "true");
  });
});
