import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";
import { knockForTrials, open as openForStay, openTrialsDoor, takeKey, TRIALS } from "./stay-support";

// Front desk search, fixture mode: the search door at /, Knock, the hall or list at /results, the door
// opened with its handoff to /hotel/:id, and the way back. Most tests open /results with the URL Knock
// produces (resultsHref(state)); the first test walks the whole flow from /.

// Stands in for Cloudflare's api.js; the token is Cloudflare's published dummy token for the test secret.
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

function resultsUrl(loc = "nd-place-brindle", name = "Brindle Bay"): string {
  const q = new URLSearchParams({ loc, lt: "place_id", ln: name, in: iso(20), out: iso(23), rooms: "2" });
  return `/results?${q.toString()}`;
}

async function open(page: Page, level: FrightLevel) {
  const [a, b, c] = randomBytes(3);
  await page.setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) =>
    route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }),
  );
  // Partner thumbnails point at a test host that does not exist; answer at once so rows settle.
  await page.route("https://img.example.test/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
  const streams: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/search")) streams.push(req.url());
  });
  return { streams };
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join(" | ")}]`);
}

const plate = (page: Page) => page.getByRole("button", { name: "Change search and filters" });
const plateBox = (page: Page) => page.locator('[data-slot="brass-plate"]');
const hotelOption = (page: Page, index: number) => page.getByRole("listbox", { name: "Hotels" }).getByRole("option").nth(index);

/** "14/12/2026": the door's date fields read day, month, year (en-GB locale below). */
function typed(days: number): string {
  const [y, m, d] = iso(days).split("-");
  return `${d}/${m}/${y}`;
}

test.describe("from the search door", () => {
  test.use({ locale: "en-GB" });

  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`${level}: / -> Knock -> /results -> open a hotel -> back -> in-place door`, async ({ page }) => {
      // The whole journey with four axe passes takes about 25 s alone, close to the default 30 s when the
      // suite runs in parallel.
      test.setTimeout(60_000);
      const { streams } = await open(page, level);
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1, name: /search hotels/i })).toBeVisible();
      expect(await axe(page), "/").toEqual([]);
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
      expect(new URLSearchParams(query).get("ln")).toBe("Brindle Bay");
      await expect(plateBox(page)).toContainText("8 hotels found");
      expect(await axe(page), "/results").toEqual([]);

      await hotelOption(page, 0).focus();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/hotel\//);
      expect(new URL(page.url()).pathname).toBe("/hotel/nd-h-1003");
      expect(new URL(page.url()).search).toBe(query);
      const nav = await page.evaluate(() => (window.history.state as { usr?: unknown } | null)?.usr);
      expect(nav).toMatchObject({ v: 1, hotelName: "The Brindle House", doorIndex: 2 });

      const before = streams.length;
      await page.goBack();
      await expect(hotelOption(page, 2)).toBeFocused();
      expect(streams.length).toBe(before);

      // The search door in place over the results, with one Knock as at `/` (owner ruling 2026-11-22).
      // Nothing changed: Knock goes back to the hall with no new search.
      await plate(page).click();
      await expect(page.getByRole("heading", { level: 2, name: /search hotels/i })).toBeFocused();
      expect(await axe(page), "door in place").toEqual([]);
      const door = page.locator('[data-slot="search-door"]');
      await expect(door.locator('[data-part="go"]').getByRole("button")).toHaveCount(1);
      await expect(page.getByRole("button", { name: /walk the hall|show results|knock again/i })).toHaveCount(0);
      await door.getByRole("button", { name: "Knock, search hotels" }).click();
      await expect(plate(page)).toBeFocused();
      expect(streams.length).toBe(before);
      expect(new URL(page.url()).search).toBe(query);

      // A changed party: the same Knock runs the new search.
      await plate(page).click();
      await expect(page.getByRole("heading", { level: 2, name: /search hotels/i })).toBeFocused();
      await door.getByRole("button", { name: "Increase adults in room 1" }).click();
      await door.getByRole("button", { name: "Knock, search hotels" }).click();
      await expect(door).toHaveCount(0);
      await expect.poll(() => new URLSearchParams(new URL(page.url()).search).get("rooms")).not.toBe(new URLSearchParams(query).get("rooms"));
      await expect.poll(() => streams.length).toBeGreaterThan(before);
    });
  }
});

test.describe("destination list", () => {
  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`${level}: typing Kuala Lumpur lists the city once, not its airport, territory or vicinity (autocomplete dedupe)`, async ({ page }) => {
      await open(page, level);
      await page.goto("/");
      await page.getByRole("combobox", { name: /destination/i }).click();
      await page.keyboard.type("Kuala Lumpur");
      const options = page.getByRole("option");
      await expect(options.first()).toContainText("Kuala Lumpur");
      const texts = (await options.allInnerTexts()).map((t) => t.trim());
      expect(texts.length).toBeGreaterThan(0);
      // The same city in the same country is listed once: the first part of the name is the city, the last the country.
      const cityAndCountry = texts.map((t) => {
        const parts = t.replace(/\([^)]*\)\s*$/, "").split(",").map((s) => s.trim());
        return `${parts[0]}|${parts.length > 1 ? parts[parts.length - 1] : ""}`.toLowerCase();
      });
      expect(new Set(cityAndCountry).size, `options: ${texts.join(" / ")}`).toBe(cityAndCountry.length);
      expect(texts.filter((t) => /KUL|Intl|^Federal Territory|Bird Park|Sentral|Stadium|Station|Deer Park|Hospital|Pavilion/.test(t))).toEqual([]);
      expect(texts).toHaveLength(1);
      await options.first().click();
      await expect(page.getByRole("combobox", { name: /destination/i })).toHaveValue("Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia");
    });
  }

  test("typing Bangkok lists the city and its province, with no districts, golf clubs, hospitals or city hall", async ({ page }) => {
    await open(page, "witching-hour");
    await page.goto("/");
    await page.getByRole("combobox", { name: /destination/i }).click();
    await page.keyboard.type("Bangkok");
    const options = page.getByRole("option");
    await expect(options.first()).toContainText("Bangkok");
    await expect(options).toHaveCount(2);
    const texts = (await options.allInnerTexts()).map((t) => t.trim());
    expect(texts.filter((t) => /Noi|Yai|Old Town|Golf|Hospital|City Hall|KidZania/.test(t)), texts.join(" / ")).toEqual([]);
    await options.first().click();
    await expect(page.getByRole("combobox", { name: /destination/i })).toHaveValue("Bangkok, Bangkok Province, Thailand");
  });

  test("typing Singapore lists the city-state once, not the country, the zoo or the river", async ({ page }) => {
    await open(page, "witching-hour");
    await page.goto("/");
    await page.getByRole("combobox", { name: /destination/i }).click();
    await page.keyboard.type("Singapore");
    const options = page.getByRole("option");
    await expect(options.first()).toContainText("Singapore");
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText("Singapore, Singapore");
    await options.first().click();
    await expect(page.getByRole("combobox", { name: /destination/i })).toHaveValue("Singapore, Singapore");
  });

  // Amended 2026-12-01 (R04.1.12, R04.1.13): a lookup that waits says so after 2 s, once, in the list's polite
  // status, and is given up at 12 s with the error and Try again. The places request is held by the test.
  test("a slow lookup says the directory is slow, then offers Try again, which lists the places", async ({ page }) => {
    test.setTimeout(60_000);
    await open(page, "lights-on");
    let hold = true;
    const held: Array<() => Promise<void>> = [];
    await page.route(/\/api\/places\?/, async (route) => {
      if (!hold) return route.continue();
      await new Promise<void>((resolve) => held.push(async () => resolve()));
      await route.abort().catch(() => undefined);
    });
    await page.goto("/");
    const field = page.getByRole("combobox", { name: /destination/i });
    await field.click();
    await page.keyboard.type("Bangkok");
    const status = page.locator('[data-slot="combobox-status"]');
    await expect(status).toHaveAttribute("aria-live", "polite");
    await expect(status).toHaveText("Looking up places");
    const typedAt = Date.now();
    await expect(status).toHaveText("Still looking. The directory is slow tonight.", { timeout: 5_000 });
    expect(Date.now() - typedAt, "the slow line waits for the slow mark").toBeGreaterThan(1_000);
    const error = page.locator("#destination-error");
    await expect(error).toContainText("Destination - the place list could not be loaded.", { timeout: 15_000 });
    await expect(field).toHaveValue("Bangkok");
    hold = false;
    for (const free of held.splice(0)) await free();
    await error.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("option").first()).toContainText("Bangkok");
    await expect(error).toHaveCount(0);
  });
});

test.describe("stay dates", () => {
  test.use({ locale: "en-GB" });

  test("witching-hour: focusing a date input opens the calendar, focus stays in it and typing works (R04.2.8)", async ({ page }) => {
    await open(page, "witching-hour");
    await page.goto("/");
    const checkIn = page.getByRole("textbox", { name: "Check-in" });
    const checkOut = page.getByRole("textbox", { name: "Check-out" });
    const calendar = page.getByRole("dialog", { name: "Choose dates" });
    await checkIn.click();
    await expect(calendar).toBeVisible();
    await expect(checkIn).toBeFocused();
    // Escape closes it and it stays closed; a click opens it again.
    await page.keyboard.press("Escape");
    await expect(calendar).toBeHidden();
    await expect(checkIn).toBeFocused();
    await checkIn.click();
    await expect(calendar).toBeVisible();
    await page.keyboard.type(typed(20));
    await expect(checkIn).toHaveValue(typed(20));
    await page.keyboard.press("Tab");
    await expect(checkOut).toBeFocused();
    await expect(calendar).toBeVisible();
    await page.keyboard.type(typed(23));
    await page.keyboard.press("Enter");
    // The range finished by typing closes the calendar.
    await expect(calendar).toBeHidden();
    await expect(page.getByText("3 nights")).toBeVisible();
  });

  test("witching-hour, narrow: the open calendar does not cover Check-out (R04.2.8)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "witching-hour");
    await page.goto("/");
    await page.getByRole("textbox", { name: "Check-in" }).click();
    const calendar = page.getByRole("dialog", { name: "Choose dates" });
    await expect(calendar).toBeVisible();
    const out = await page.getByRole("textbox", { name: "Check-out" }).boundingBox();
    const box = await calendar.boundingBox();
    expect(out && box).toBeTruthy();
    if (!out || !box) return;
    const overlaps = out.x < box.x + box.width && box.x < out.x + out.width && out.y < box.y + box.height && box.y < out.y + out.height;
    expect(overlaps).toBe(false);
  });
});

// The dates label sits directly over the inputs, under the raked date echoes (the order top to bottom: echoes,
// label, inputs), at both levels and both widths. Self-contained so it merges cleanly beside other stay-dates tests.
test.describe("stay dates label sits over the inputs", () => {
  test.use({ locale: "en-GB" });

  for (const level of ["witching-hour", "lights-on"] as const) {
    for (const width of [1100, 375]) {
      test(`${level} at ${width}px: the label is within 8px of Check-in${level === "witching-hour" ? " and the echo is above it" : ""}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await open(page, level);
        await page.goto("/");
        const field = page.locator('[data-field="stay-dates"]');
        const label = field.locator('[data-part="label"]');
        const checkIn = page.getByRole("textbox", { name: "Check-in" });
        const gap = async () => {
          const l = await label.boundingBox();
          const c = await checkIn.boundingBox();
          expect(l && c).toBeTruthy();
          return c && l ? c.y - (l.y + l.height) : Number.NaN;
        };
        await expect(checkIn).toBeVisible();
        expect(await gap()).toBeGreaterThanOrEqual(0);
        expect(await gap()).toBeLessThanOrEqual(8);
        // The page may scroll when the calendar opens, so the label is compared by its place in the document.
        const top = async () => ((await label.boundingBox())?.y ?? Number.NaN) + (await page.evaluate(() => window.scrollY));
        const before = await top();

        await checkIn.click();
        await page.keyboard.type(typed(20));
        await page.keyboard.press("Tab");
        await page.keyboard.type(typed(23));
        await page.keyboard.press("Enter");
        await expect(field.locator('[data-part="nights"]')).toHaveText("3 nights");
        expect(await gap()).toBeLessThanOrEqual(8);
        // The echo space is reserved: choosing dates does not move the label.
        expect(await top()).toBeCloseTo(before, 0);

        if (level === "witching-hour") {
          const echo = field.locator('[data-part="date-echo"]').first();
          await expect(echo.locator('[data-part="echo"]')).toBeVisible();
          const e = await echo.boundingBox();
          const l = await label.boundingBox();
          expect(e && l).toBeTruthy();
          if (e && l) expect(e.y + e.height).toBeLessThanOrEqual(l.y + 1);
        }
      });
    }
  }
});

// The talking board costume over the door (R07.3): arrives after first paint at Witching Hour, never at Lights On.
test.describe("talking board door", () => {
  test.use({ locale: "en-GB" });
  const COSTUME = '[data-slot="talking-board"], [data-slot="candelabra"], [data-slot="pricks"], [data-slot="corner-words"]';
  const board = (page: Page) => page.locator('[data-slot="talking-board"]');
  const lit = (page: Page) => page.locator('[data-slot="talking-board"] [data-part="letter"][data-lit]');

  test("witching-hour: the board spells what is typed, the candles follow the party, the days are moons, and axe is clean", async ({ page }) => {
    test.setTimeout(60_000);
    await open(page, "witching-hour");
    await page.goto("/");
    // The fields are there at once; the costume joins them.
    await expect(page.getByRole("combobox", { name: /destination/i })).toBeVisible();
    await expect(board(page)).toBeVisible();
    await expect(board(page)).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator('[data-slot="candelabra"]')).toHaveCount(1);
    expect(await axe(page), "/ with the costume").toEqual([]);

    await page.getByRole("combobox", { name: /destination/i }).click();
    await page.keyboard.type("Bri");
    // The planchette is on the last typed letter; the field shows exactly what was typed.
    await expect(lit(page)).toHaveText("I");
    await expect(page.getByRole("combobox", { name: /destination/i })).toHaveValue("Bri");
    // The matches lie along the board's bottom edge as decoration; the one real list is the listbox.
    await expect(page.locator('[data-slot="talking-board"] [data-part="matches"]')).toContainText("Brindle Bay");
    await expect(page.getByRole("option", { name: "Brindle Bay" })).toHaveCount(1);
    await page.getByRole("option", { name: "Brindle Bay" }).click();

    // Candles: a tall one per adult, a taper per child, one candelabra per room.
    const room1 = page.locator('[data-slot="candelabra"][data-room="1"]');
    await expect(room1.locator('[data-kind="adult"]')).toHaveCount(2);
    await page.getByRole("button", { name: "Increase children in room 1" }).click();
    await expect(room1.locator('[data-kind="child"]')).toHaveCount(1);
    await page.getByRole("button", { name: "Increase rooms" }).click();
    await expect(page.locator('[data-slot="candelabra"]')).toHaveCount(2);
    await page.getByRole("button", { name: "Decrease rooms" }).click();
    await page.getByRole("button", { name: "Decrease children in room 1" }).click();

    // Stars are pricked for the checked values; the checkbox keeps its own state.
    await page.getByRole("checkbox", { name: "4 stars" }).click();
    await expect(page.locator('[data-slot="pricks"]')).toHaveAttribute("data-lit", "1");
    await expect(page.getByRole("checkbox", { name: "4 stars" })).toBeChecked();

    // Moons: every day, darkened inside the stay, and the dates still type.
    await page.getByRole("textbox", { name: "Check-in" }).click();
    await page.keyboard.type(typed(20));
    await page.keyboard.press("Tab");
    await page.keyboard.type(typed(23));
    await page.getByRole("textbox", { name: "Check-in" }).click();
    const calendar = page.getByRole("dialog", { name: "Choose dates" });
    await expect(calendar).toBeVisible();
    await expect(calendar.locator('svg[data-part="moon"]').first()).toBeVisible();
    await expect(calendar.locator('[data-part="moon"][data-phase="dark"]').first()).toBeAttached();
    await expect(calendar.locator('[data-part="moon"][data-phase="waxing"]')).toHaveCount(1);
    await expect(calendar.locator('[data-part="moon"][data-phase="waning"]')).toHaveCount(1);
    await expect(calendar.getByText("Stay: 3 nights")).toBeVisible();
    expect(await axe(page), "/ with the moon calendar open").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(calendar).toBeHidden();
    await expect(page.getByText("3 nights", { exact: true })).toBeVisible();
    const knock = page.getByRole("button", { name: /search hotels/i });
    await expect(knock).not.toHaveAttribute("aria-disabled", "true");
  });

  test("witching-hour: long place labels never resize the board or move the form, and the echo rakes only new letters", async ({ page }) => {
    test.setTimeout(60_000);
    await open(page, "witching-hour");
    const long = [
      { id: "nd-place-kl", name: "Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia", locationType: "place_id" },
      { id: "nd-place-kl2", name: "Kuala Lumpur International Airport, Sepang, Selangor, Malaysia", locationType: "place_id" },
    ];
    await page.route("**/api/places*", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: { places: long } }) }));
    await page.goto("/");
    const input = page.getByRole("combobox", { name: /destination/i });
    await expect(board(page)).toBeVisible();
    const boardBox = async () => (await board(page).boundingBox())!;
    const svgBox = async () => (await page.locator('[data-slot="talking-board"] > svg').boundingBox())!;
    const before = { input: (await input.boundingBox())!, board: await boardBox() };

    await input.click();
    await page.keyboard.type("Kuala");
    // The echo is drawn; remember its strokes, then type on: the drawn strokes stay the same nodes.
    const strokes = page.locator('[data-slot="search-door"] [data-part="echo"] [data-part="stroke"]');
    await expect(strokes.first()).toBeVisible();
    await strokes.evaluateAll((els) => {
      (window as unknown as { __kept: unknown[] }).__kept = els;
    });
    await page.keyboard.type(" Lumpur", { delay: 30 });
    await expect(page.locator('[data-slot="talking-board"] [data-part="matches"]')).toContainText("Kuala Lumpur, Federal Territory");
    await expect(input).toHaveValue("Kuala Lumpur");

    const after = { input: (await input.boundingBox())!, board: await boardBox(), svg: await svgBox() };
    expect(after.svg.width).toBeLessThanOrEqual(after.board.width + 1);
    expect(after.board.width).toBeLessThanOrEqual(before.board.width + 1);
    expect(after.board.height).toBeLessThanOrEqual(before.board.height + 2);
    expect(Math.abs(after.input.y - before.input.y)).toBeLessThanOrEqual(2);

    expect(await strokes.evaluateAll((els) => (window as unknown as { __kept: Element[] }).__kept.every((el) => el.isConnected && (els as Element[]).includes(el)))).toBe(true);
  });

  test("lights-on: the plain boxed form, with no board, moons, candles, stars or corner words", async ({ page }) => {
    await open(page, "lights-on");
    await page.goto("/");
    await expect(page.getByRole("combobox", { name: /destination/i })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator(COSTUME)).toHaveCount(0);
    await page.getByRole("textbox", { name: "Check-in" }).click();
    await expect(page.getByRole("dialog", { name: "Choose dates" })).toBeVisible();
    await expect(page.locator('svg[data-part="moon"]')).toHaveCount(0);
    expect(await axe(page), "/ plain, calendar open").toEqual([]);
  });

  // Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored, so Witching Hour keeps its motion;
  // Lights On (the plain boxed form above) is what stops it.
  test("witching-hour with the OS asking for reduced motion: the planchette still glides, and the candle flames burn", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "witching-hour");
    await page.goto("/");
    await expect(board(page)).toHaveAttribute("data-glide", "on");
    const planchette = page.locator('[data-slot="talking-board"] [data-part="planchette"]');
    expect(await planchette.evaluate((el) => getComputedStyle(el).transitionProperty)).not.toBe("none");
    const flame = page.locator('[data-slot="candelabra"] [data-part="flame"]').first();
    expect(await flame.evaluate((el) => getComputedStyle(el).animationPlayState)).toBe("running");
  });
});

for (const level of FRIGHT_LEVELS) {
  test(`${level}: results, open door 3 from the list, hand off to /hotel/:id and come back`, async ({ page }) => {
    const { streams } = await open(page, level);
    const url = resultsUrl();
    await page.goto(url);
    await expect(page.locator("html")).toHaveAttribute("data-fright", level);
    await expect(page.getByRole("heading", { level: 1, name: /Search results/ })).toBeFocused();
    await expect(page.getByRole("progressbar", { name: "Search progress" })).toHaveCount(1);
    await expect(plateBox(page)).toContainText("8 hotels found");
    await expect(page.getByRole("progressbar", { name: "Search progress" })).toHaveAttribute("aria-valuenow", "100");
    await expect(page.getByRole("status").filter({ hasText: "8 hotels found" })).toHaveCount(1);
    expect(await axe(page)).toEqual([]);

    // The hall is drawn only above Lights On; the list is visible only at Lights On.
    if (level === "lights-on") {
      await expect(page.locator('[data-slot="hall-placeholder"], [data-slot="hall"]')).toHaveCount(0);
      await expect(hotelOption(page, 0)).toBeVisible();
    } else {
      await expect(page.locator('[data-slot="hotel-list"]')).toHaveClass(/sr-only/);
      await expect(page.locator('[data-slot="hall"]')).toBeVisible();
      // The hall bar walks and the list follows: walk on to door 2, then back to door 1.
      await page.getByRole("button", { name: /next hotel/i }).click();
      await expect(hotelOption(page, 1)).toHaveAttribute("tabindex", "0");
      await page.getByRole("button", { name: /previous hotel/i }).click();
      await expect(hotelOption(page, 0)).toHaveAttribute("tabindex", "0");
    }

    // Arrow to option 3 and open it with Enter.
    await hotelOption(page, 0).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(hotelOption(page, 2)).toBeFocused();
    expect(page.url()).toContain("/results?");
    await page.keyboard.press("Enter");

    await page.waitForURL(/\/hotel\//);
    const opened = new URL(page.url());
    expect(opened.pathname).toBe("/hotel/nd-h-1003");
    expect(opened.search).toBe(new URL(url, page.url()).search);
    await expect(page.getByRole("heading", { level: 1, name: "The Brindle House" })).toBeVisible();
    const nav = await page.evaluate(() => (window.history.state as { usr?: unknown } | null)?.usr);
    expect(nav).toMatchObject({ v: 1, hotelName: "The Brindle House", doorIndex: 2 });
    expect((nav as { searchId: string }).searchId).toEqual(expect.any(String));
    expect((nav as { searchStartedAt: number }).searchStartedAt).toBeGreaterThan(0);

    // Back: the same hotels at the same door, focus on its option, and no new search request.
    const before = streams.length;
    await page.goBack();
    await expect(hotelOption(page, 2)).toBeFocused();
    await expect(plateBox(page)).toContainText("8 hotels found");
    expect(streams.length).toBe(before);
  });
}

test.describe("back from the ledger", () => {
  test.use({ locale: "en-GB" });

  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`${level}: Back from the ledger to /results shows the presentation of the level (R04.12.8)`, async ({ page }) => {
      test.setTimeout(90_000);
      await openForStay(page, level);
      await knockForTrials(page);
      await openTrialsDoor(page);
      await takeKey(page, TRIALS.happy);
      await expect(page).toHaveURL(/\/ledger\//);

      for (let i = 0; i < 5 && !new URL(page.url()).pathname.startsWith("/results"); i++) {
        await page.goBack();
        await page.waitForLoadState();
      }
      await expect(page).toHaveURL(/\/results\?/);
      const list = page.locator('[data-slot="hotel-list"]');
      await expect(page.locator('[data-slot="brass-plate"]')).toContainText(/hotels? found/, { timeout: 20_000 });
      if (level === "witching-hour") {
        await expect(page.locator('[data-slot="hall"]')).toBeVisible();
        await expect(list).toHaveClass(/sr-only/);
      } else {
        await expect(page.locator('[data-slot="hall"]')).toHaveCount(0);
        await expect(list).not.toHaveClass(/sr-only/);
        await expect(page.getByRole("listbox", { name: "Hotels" }).getByRole("option").first()).toBeVisible();
      }
    });
  }
});

for (const level of ["witching-hour", "lights-on"] as const) {
  test(`${level}: keyboard only from the page to an open hotel`, async ({ page }) => {
    await open(page, level);
    await page.goto(resultsUrl());
    await expect(plateBox(page)).toContainText("8 hotels found");
    // From the h1, Tab reaches the plate, then the list.
    await page.keyboard.press("Tab");
    await expect(plate(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(hotelOption(page, 0)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(/\/hotel\/nd-h-1002\?/);
  });
}

for (const level of ["witching-hour", "lights-on"] as const) {
  test(`${level}: every state of /results has no serious or critical axe violations`, async ({ page }) => {
    await open(page, level);

    await page.goto(resultsUrl());
    await expect(page.getByRole("status").filter({ hasText: "Searching for hotels" })).toHaveCount(1);
    expect(await axe(page), "searching").toEqual([]);
    await expect(plateBox(page)).toContainText("8 hotels found");
    expect(await axe(page), "complete").toEqual([]);

    await page.goto(resultsUrl("nd-fixture-empty", "The Quiet Fells"));
    await expect(page.getByText("Nobody answers")).toBeVisible();
    await expect(page.getByRole("heading").getByText("No hotels found for these dates.")).toBeVisible();
    // (amended 2026-12-01, R04.11.4) In the hall the bar's reason is the same no-results line, not "No doors yet."
    if (level === "witching-hour") {
      await expect(page.getByRole("button", { name: "Open the door, view this hotel" })).toHaveAccessibleDescription("No hotels found for these dates.");
    }
    await expect(page.getByText("No doors yet.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Change dates" })).toBeVisible();
    expect(await axe(page), "empty").toEqual([]);

    await page.goto(resultsUrl("nd-fixture-500", "Nowhere"));
    await expect(page.getByText("The switchboard is silent")).toBeVisible();
    await expect(page.getByRole("button", { name: /search again/i })).toBeVisible();
    expect(await axe(page), "switchboard").toEqual([]);

    await page.goto(resultsUrl("nd-fixture-429", "Nowhere"));
    await expect(page.getByText("The spirits are restless")).toBeVisible();
    await expect(page.locator('[data-part="countdown"]')).toHaveText(/Too many searches right now - try again in \d+ seconds?\./);
    expect(await axe(page), "rate limited").toEqual([]);
  });
}

test("rate limited: the countdown retries once by itself, then offers Knock again", async ({ page }) => {
  test.setTimeout(60_000);
  const { streams } = await open(page, "witching-hour");
  await page.goto(resultsUrl("nd-fixture-429", "Nowhere"));
  await expect(page.locator('[data-part="countdown"]')).toHaveText(/try again in \d+ seconds?\./);
  const first = streams.length;
  await expect(page.getByRole("button", { name: /search again/i })).toBeVisible({ timeout: 20_000 });
  expect(streams.length).toBe(first + 1);
  await expect(page.getByRole("heading", { level: 2 })).toContainText("Too many searches right now.");
});

// Amended 2026-11-22 (owner ruling): Lights On, not the OS reduced-motion setting, is what stops the motion.
test("Lights On: nothing animates on /results", async ({ page }) => {
  await open(page, "lights-on");
  await page.goto(resultsUrl());
  await expect(plateBox(page)).toContainText("8 hotels found");
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  expect(running).toBe(0);
});
