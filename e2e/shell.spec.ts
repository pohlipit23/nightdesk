import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";

// The shell on its own: the header at every width (one row of 60 px, the brand with its lamp and Sound; below
// 48rem the Lights On note takes a second row), the in-world route loading notice, and the 404 page, at every
// fright level and with axe.

/** The header is one row of this many pixels: Sound's 44 px target with 8 px above and below. */
const ONE_ROW = 60;

const SIZES = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 320, height: 640 },
] as const;

async function open(page: Page, level: FrightLevel) {
  await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.help}`);
}

const header = (page: Page) => page.getByRole("banner");

/**
 * Opens `path` with its route's code held back. A navigation inside the app keeps the old page up while the
 * code loads (the router's transition), so the fallback shows on a fresh load: the shell's own scripts, learnt
 * from a load of "/", pass; any other script waits until the returned release is called.
 */
async function holdRouteCode(page: Page, path: string): Promise<() => void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const shellScripts = new Set(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((e) => e.name)
        .filter((n) => n.endsWith(".js")),
    ),
  );
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\.js$/, async (route) => {
    if (!shellScripts.has(route.request().url())) await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "domcontentloaded" });
  return release;
}

for (const level of FRIGHT_LEVELS) {
  for (const size of SIZES) {
    test(`${level} at ${size.width}: the header keeps its one row and the 404 page is a notice`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, level);
      await page.goto("/no-such-page");
      const h1 = page.getByRole("heading", { level: 1, name: "This corridor leads nowhere Page not found" });
      await expect(h1).toBeFocused();
      await expect(page).toHaveTitle("Page not found - Night Desk");
      await expect(page.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");

      // The lamp on the dot of the i: visible, at least 24 by 24, inside the header and on the brand's letters.
      const lamp = header(page).locator('[data-slot="brand-lamp"]');
      await expect(header(page).getByRole("button", { name: level === "lights-on" ? "Lights off, the hall" : "Lights on, plain list, no motion" })).toBeVisible();
      await expect(lamp).toBeVisible();
      const lampBox = await lamp.boundingBox();
      const headerBox = await header(page).boundingBox();
      const brandBox = await header(page).locator('[data-part="brand"]').boundingBox();
      expect(lampBox?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(lampBox?.height ?? 0).toBeGreaterThanOrEqual(24);
      expect(lampBox?.x ?? -1).toBeGreaterThanOrEqual((headerBox?.x ?? 0) - 0.5);
      expect(lampBox?.y ?? -1).toBeGreaterThanOrEqual((headerBox?.y ?? 0) - 0.5);
      expect((lampBox?.x ?? 0) + (lampBox?.width ?? 0)).toBeLessThanOrEqual((headerBox?.x ?? 0) + (headerBox?.width ?? 0) + 0.5);
      expect((lampBox?.y ?? 0) + (lampBox?.height ?? 0)).toBeLessThanOrEqual((headerBox?.y ?? 0) + (headerBox?.height ?? 0) + 0.5);
      const lampCentre = { x: (lampBox?.x ?? 0) + (lampBox?.width ?? 0) / 2, y: (lampBox?.y ?? 0) + (lampBox?.height ?? 0) / 2 };
      expect(lampCentre.x).toBeGreaterThanOrEqual(brandBox?.x ?? Number.POSITIVE_INFINITY);
      expect(lampCentre.x).toBeLessThanOrEqual((brandBox?.x ?? 0) + (brandBox?.width ?? 0));
      expect(lampCentre.y).toBeGreaterThanOrEqual(brandBox?.y ?? Number.POSITIVE_INFINITY);
      expect(lampCentre.y).toBeLessThanOrEqual((brandBox?.y ?? 0) + (brandBox?.height ?? 0));
      // One row everywhere. Amended 2026-11-28 (frontend review follow-ups, R14): below 48rem the Lights On note is visually
      // hidden in a live region and describes Sound, so it no longer adds a second row.
      const height = headerBox?.height ?? 0;
      expect(height).toBeGreaterThanOrEqual(ONE_ROW - 1);
      expect(height).toBeLessThanOrEqual(ONE_ROW + 1);
      if (level === "lights-on" && size.width < 768) {
        await expect(header(page).getByRole("button", { name: "Sound" })).toHaveAccessibleDescription(/Silent at Lights On/);
      }
      // The scenes that fill the rest of the viewport follow the header's height.
      await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--shell-header"))).toBe(`${Math.round(height)}px`);
      // Nothing overflows sideways: neither the header nor the page.
      expect(await header(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);      expect(await axe(page)).toEqual([]);
    });
  }

  test(`${level}: a slow route shows "One moment" with what is loading, then the page`, async ({ page }) => {
    await open(page, level);
    const release = await holdRouteCode(page, "/payment/s1");
    // The status region is there at once and empty; the words and the notice come once the load is slow.
    const region = page.locator('[data-part="loading-status"]');
    await expect(region).toHaveAttribute("role", "status");
    const status = page.getByRole("status").filter({ hasText: "One moment. Loading the payment page" });
    await expect(status).toBeVisible();
    // The notice itself fades in (the region carries no animation of its own).
    await expect(page.locator('[data-slot="shell-notice"][data-kind="loading"]')).toHaveCSS("opacity", "1");
    expect(await axe(page)).toEqual([]);
    release();
    await expect(page.getByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeVisible();
    await expect(status).toHaveCount(0);
  });
}

// Amended 2026-11-28 (frontend review follow-ups, R14): the note no longer grows the header, so the header is one row
// with and without it, and the change of status is announced in the live region instead.
test("320 px: the header stays one row when the Lights On note goes, and the scenes follow its height", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, "lights-on");
  await page.goto("/no-such-page");
  const measured = () => page.evaluate(() => document.documentElement.style.getPropertyValue("--shell-header"));
  const tall = (await header(page).boundingBox())?.height ?? 0;
  expect(tall).toBeLessThanOrEqual(ONE_ROW + 1);
  await expect(header(page).getByRole("status")).toHaveText(/Silent at Lights On/);
  await expect.poll(measured).toBe(`${Math.round(tall)}px`);
  // The lamp leaves Lights On: Sound has its sound back and the note goes.
  await header(page).getByRole("button", { name: "Lights off, the hall" }).click();
  await expect(header(page).getByRole("button", { name: "Lights on, plain list, no motion" })).toBeVisible();
  await expect(header(page).locator('[data-slot="sound-note"]')).toHaveCount(0);
  await expect.poll(async () => (await header(page).boundingBox())?.height ?? 0).toBeLessThanOrEqual(ONE_ROW + 1);
  const short = (await header(page).boundingBox())?.height ?? 0;
  expect(short).toBeLessThanOrEqual(tall);
  await expect.poll(measured).toBe(`${Math.round(short)}px`);
  expect(await header(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // The 404 scene fills the rest of the viewport exactly: no scroll.
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(640);
});
// Amended 2026-11-22 (owner ruling): Lights On, not the OS reduced-motion setting, is what stops the motion.
test("Lights On: the loading notice is simply there, with no movement", async ({ page }) => {
  await open(page, "lights-on");
  const release = await holdRouteCode(page, "/ledger/s1");
  const notice = page.locator('[data-slot="shell-notice"][data-kind="loading"]');
  await expect(notice).toHaveText("One moment. Loading the guest details");
  await page.waitForTimeout(400);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  expect(running).toBe(0);
  // Opacity only: nothing moves.
  const transform = await notice.evaluate((el) => getComputedStyle(el).transform);
  expect(transform).toBe("none");
  release();
});