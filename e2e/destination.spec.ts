// The destination pages in the app (.kiro/specs/destination-pages-seo, task 4, Requirements 5, 6 and 9.4, 9.5): the
// search door with the city fixed, the walk to /results, one theme at both levels, not found, the article unchanged
// by the SPA, and the door looking exactly like the one at `/`. Fixture mode: a search for a real place id gets the
// fixture's complete result list (worker/partner/fixtures.ts answers any place id it does not reserve).
import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { decodeSearch } from "../src/lib/handoff/search-url";
import { open } from "./stay-support";

// London's partner place id, as committed in shared/destinations/cities.ts (that module imports JSON, which the test
// runner's loader is not asked to read).
const LONDON = { placeId: "178279" };
const DAY = 86_400_000;
// The browser's clock: 10:00 UTC today, fixed for the test, so the stay dates below are its dates.
const NOW = Math.floor(Date.now() / DAY) * DAY + 10 * 3_600_000;
const isoAt = (days: number) => new Date(NOW + days * DAY).toISOString().slice(0, 10);
const typedAt = (days: number) => isoAt(days).split("-").reverse().join("/");

test.use({ locale: "en-GB", timezoneId: "UTC" });

/** Every console error or warning of the page, kept for the check at the end of each test. */
function watchConsole(page: Page): string[] {
  const messages: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") messages.push(`${m.type()}: ${m.text()} (${page.url()})`);
  });
  page.on("pageerror", (e) => messages.push(`pageerror: ${e.message}`));
  return messages;
}

/** The sample hotel photos are hotlinked from the partner's image host; answer them here, with no network. */
async function stubPhotos(page: Page) {
  await page.route("https://i.travelapi.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#556"/></svg>',
    }),
  );
}

async function openCity(page: Page, level: "witching-hour" | "lights-on", path = "/hotels/london") {
  await open(page, level);
  await stubPhotos(page);
  await page.clock.install({ time: NOW });
  await page.goto(path);
}

const door = (page: Page) => page.locator('[data-part="form-slot"] [data-part="door"]');

test("a walk from /hotels/london to /results with two rooms and a child aged 7", async ({ page }) => {
  const messages = watchConsole(page);
  await openCity(page, "witching-hour");
  await expect(door(page)).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);

  await page.getByRole("textbox", { name: "Check-in" }).click();
  await page.keyboard.type(typedAt(20));
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Check-out" }).click();
  await page.keyboard.type(typedAt(23));
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Increase rooms" }).click();
  await page.getByRole("button", { name: "Increase children in room 1" }).click();
  await page.getByRole("textbox", { name: "Age of child 1 in room 1" }).fill("7");
  await page.keyboard.press("Tab");

  const knock = page.getByRole("button", { name: "Knock, search hotels" });
  await expect(knock).not.toHaveAttribute("aria-disabled", "true");
  await knock.click();
  await page.waitForURL(/\/results\?/);

  const decoded = decodeSearch(new URL(page.url()).searchParams, isoAt(0));
  expect(decoded.ok && decoded.state).toEqual({
    location: { id: LONDON.placeId, type: "place_id", name: "London" },
    checkIn: isoAt(20),
    checkOut: isoAt(23),
    rooms: [
      { adults: 2, children: [7] },
      { adults: 2, children: [] },
    ],
  });
  // The hall arrives: the fixture's hotels are in the results list (the same data at every level).
  await expect(page.getByRole("listbox", { name: "Hotels" }).getByRole("option").first()).toBeAttached({ timeout: 20_000 });
  expect(messages).toEqual([]);
});

/** The scenery's running animations: how many, and whether each is playing. */
async function sceneryAnimations(page: Page) {
  await expect(page.locator('[data-part="walls"]')).toBeVisible();
  await expect(page.locator('[data-part="hero-scene"]')).toBeAttached();
  return page.evaluate(() => {
    const scenery = [...document.querySelectorAll('[data-part="walls"], [data-part="hero-scene"]')];
    const own = document.getAnimations().filter((a) => {
      const target = (a.effect as KeyframeEffect | null)?.target;
      return target instanceof Element && scenery.some((s) => s.contains(target));
    });
    return { count: own.length, running: own.filter((a) => a.playState === "running").length, names: own.map((a) => (a as CSSAnimation).animationName).sort() };
  });
}

test("at Lights On the same scenery shows and the same animations run as at Witching Hour", async ({ page }) => {
  const messages = watchConsole(page);
  await openCity(page, "witching-hour");
  const witching = await sceneryAnimations(page);
  expect(witching.count).toBeGreaterThan(0);
  expect(witching.running).toBe(witching.count);

  // Init scripts run in order on every load, so this one wins over the Witching Hour that open() set.
  await page.addInitScript(() => window.localStorage.setItem("nd-fright", "lights-on"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-fright", "lights-on");
  const lightsOn = await sceneryAnimations(page);
  expect(lightsOn).toEqual(witching);
  expect(messages).toEqual([]);
});

test("/hotels/nowhere shows not found", async ({ page }) => {
  const messages = watchConsole(page);
  await openCity(page, "witching-hour", "/hotels/nowhere");
  await expect(page.locator('[data-slot="shell-notice"][data-kind="not-found"]')).toBeVisible();
  await expect(page.locator('[data-part="destination"]')).toHaveCount(0);
  expect(messages).toEqual([]);
});

async function staticArticleText(browser: Browser, baseURL: string): Promise<string> {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto("/hotels/london");
  const text = await page.locator('[data-part="destination"]').evaluate((el) => el.textContent ?? "");
  await context.close();
  return text;
}

test("the article text is the static page's after the SPA starts", async ({ page, browser, baseURL }) => {
  const messages = watchConsole(page);
  const before = await staticArticleText(browser, baseURL ?? "");
  await openCity(page, "witching-hour");
  await expect(door(page)).toBeVisible();
  const after = await page.locator('[data-part="destination"]').evaluate((el) => {
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll('[data-part="form-slot"] > *, [data-part="hero-scene"]').forEach((n) => n.remove());
    return copy.textContent ?? "";
  });
  expect(after).toBe(before);
  expect(messages).toEqual([]);
});

const LOOK = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform", "color", "background-color", "background-image", "border-top-width", "border-top-style", "border-top-color", "border-radius", "box-shadow", "height", "padding-top", "padding-left", "rotate"];

/** The computed look of the door's plate, a date input, a stepper and Knock. */
async function doorLook(page: Page) {
  const parts = {
    plate: page.locator('[data-slot="search-door"] [data-part="plate"]'),
    checkIn: page.getByRole("textbox", { name: "Check-in" }),
    stepper: page.getByRole("button", { name: "Increase rooms" }),
    rooms: page.getByRole("textbox", { name: "Rooms" }),
    knock: page.getByRole("button", { name: "Knock, search hotels" }),
  };
  const out: Record<string, Record<string, string>> = {};
  for (const [name, locator] of Object.entries(parts)) {
    out[name] = await locator.evaluate((el, props) => {
      const style = getComputedStyle(el);
      return Object.fromEntries(props.map((p) => [p, style.getPropertyValue(p)]));
    }, LOOK);
  }
  return out;
}

for (const width of [1200, 390]) {
  test(`at ${width} px the destination door looks like the door at /`, async ({ page }) => {
    const messages = watchConsole(page);
    await openCity(page, "witching-hour", "/");
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('[data-slot="search-door"][data-mode="page"]')).toBeVisible();
    const home = await doorLook(page);
    await page.goto("/hotels/london");
    await expect(door(page)).toBeVisible();
    const destination = await doorLook(page);
    expect(destination).toEqual(home);
    expect(messages).toEqual([]);
  });
}
