import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";

// The shell on its own: the header at every width (it never wraps the dial, and at 320 px it is two rows),
// the in-world route loading notice, and the 404 page, at every fright level and with axe.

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
    test(`${level} at ${size.width}: the header keeps its rows and the 404 page is a notice`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, level);
      await page.goto("/no-such-page");
      const h1 = page.getByRole("heading", { level: 1, name: "This corridor leads nowhere Page not found" });
      await expect(h1).toBeFocused();
      await expect(page).toHaveTitle("Page not found - Night Desk");
      await expect(page.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");

      // The dial: three items on one line each, all on one row, inside the viewport.
      const items = header(page).getByRole("radio");
      await expect(items).toHaveCount(3);
      const boxes = await Promise.all((await items.all()).map((item) => item.boundingBox()));
      const tops = new Set(boxes.map((b) => Math.round(b?.y ?? -1)));
      expect(tops.size, "the dial items share one row").toBe(1);
      for (const box of boxes) {
        expect(box?.height ?? 0).toBeLessThanOrEqual(48);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width);
      }
      // One row on a wide screen, two below 48rem (three only with the Lights On note under the dial).
      const height = (await header(page).boundingBox())?.height ?? 0;
      const wide = size.width >= 768;
      const rows = wide ? 1 : level === "lights-on" ? 3 : 2;
      expect(height).toBeLessThanOrEqual(wide ? 76 : rows === 2 ? 124 : 180);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      expect(await axe(page)).toEqual([]);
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

test("320 px: the header shrinks again when the Lights On note goes, and the scenes follow its height", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, "lights-on");
  await page.goto("/no-such-page");
  const measured = () => page.evaluate(() => document.documentElement.style.getPropertyValue("--shell-header"));
  const tall = (await header(page).boundingBox())?.height ?? 0;
  expect(tall).toBeGreaterThan(124);
  expect(await measured()).toBe(`${Math.round(tall)}px`);
  await header(page).getByRole("radio", { name: "Dusk" }).click();
  await expect.poll(async () => (await header(page).boundingBox())?.height ?? 0).toBeLessThanOrEqual(124);
  const short = (await header(page).boundingBox())?.height ?? 0;
  await expect.poll(measured).toBe(`${Math.round(short)}px`);
  // The 404 scene fills the rest of the viewport exactly: no scroll.
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(640);
});

test("reduced motion: the loading notice is simply there, with no movement", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "witching-hour");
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