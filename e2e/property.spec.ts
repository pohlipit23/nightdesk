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

    // The first plate with a bookable key is open, and no key is in the guest's hand.
    const plates = page.getByRole("tablist", { name: "The house and its rooms" }).getByRole("tab");
    await expect(plates.first()).toHaveAccessibleName("The house, Photographs and details");
    await expect(page.getByRole("tab", { selected: true })).not.toHaveAccessibleName(/^The house/);
    await expect(keys(page).first()).toBeVisible();
    for (const key of await keys(page).all()) await expect(key).toHaveAttribute("aria-selected", "false");
    await expect(reserveButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Choose a key first")).toBeVisible();
    expect(rooms.length).toBe(1);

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
      await expect(key.locator('[data-part="label"]')).toHaveText(/USD\s[\d,]+(\.\d\d)? total$/);
    }
    expect(await axe(page), "room door").toEqual([]);

    // Photographs through the gashes: the house tab, next photograph, the full size dialog and back.
    await page.getByRole("tab", { name: "The house, Photographs and details" }).click();
    const housePanel = page.getByRole("tabpanel");
    await expect(housePanel.locator('[data-slot="photo-viewer"][data-gallery="house"]')).toBeVisible();
    await housePanel.getByRole("button", { name: "Next photograph" }).click();
    await expect(housePanel.locator('[data-part="caption"] b')).toHaveText(/^Photograph 2/);
    const fullSize = housePanel.getByRole("button", { name: "Full size", exact: true });
    await fullSize.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(await axe(page), "full size").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(fullSize).toBeFocused();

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
    await expect(bookable(page).first()).toBeVisible();

    await page.getByRole("button", { name: "Back to the hall, back to results" }).click();
    await page.waitForURL(/\/results\?/);
    expect(new URL(page.url()).search).toBe(query);
    await expect(hotelOption(page, 0)).toBeFocused();

    await page.keyboard.press("Enter");
    await page.waitForURL(/\/hotel\//);
    await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 3000 });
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

test("reduced motion: no walk-in and nothing running on the room door", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "witching-hour");
  await openDoor(page);
  await expect(h1(page)).toBeFocused();
  await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0);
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
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, level);
    await openDoor(page);
    await expect(h1(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("tab", { selected: true })).toBeFocused();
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
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "witching-hour");
  await openDoor(page);
  await expect(keys(page).first()).toBeVisible();
  const panelBottom = await page.locator('[data-slot="door-panel"][data-kind="room"]').first().evaluate((el) => el.getBoundingClientRect().bottom);
  expect(panelBottom).toBeGreaterThan(844);
  const bar = await reserveButton(page).boundingBox();
  expect(bar).not.toBeNull();
  expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeLessThanOrEqual(844);
  // The rates come before the photographs on a phone, in the DOM as on screen.
  const order = await page.evaluate(() => {
    const panel = document.querySelector('[data-slot="door-panel"][data-kind="room"]');
    const rates = panel?.querySelector('[data-area="offers"]');
    const view = panel?.querySelector('[data-area="view"]');
    return rates && view ? rates.compareDocumentPosition(view) & Node.DOCUMENT_POSITION_FOLLOWING : -1;
  });
  expect(order).toBeGreaterThan(0);
});

test.describe("unhappy paths", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("mixed offers: every rate can be taken with its terms on the fob, two plates, a multi-room plate, Show more rates", async ({ page }) => {
    await open(page, "witching-hour");
    await page.route(/\/api\/search\/[^/]+\/rooms/, fulfillRooms(MIXED));
    await openDoor(page);
    const garden = page.getByRole("tab", { name: /^Garden Twin, sleeps 2, from/ });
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
