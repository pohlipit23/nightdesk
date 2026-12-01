import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import { axe, knockForTrials, open, openTrialsDoor } from "./stay-support";

// Phone layout (frontend review U1 to U4): the search door, the results and the room door at 320, 375 and 412 px, at both
// fright levels, fixture mode. Dates are relative to the run's one reading of the clock (stay-support.ts); no network.
const WIDTHS = [320, 375, 412] as const;
const HEIGHT: Record<(typeof WIDTHS)[number], number> = { 320: 568, 375: 659, 412: 915 };
const HEADER_ROW = 60; // --shell-header: Sound's 44 px target and 8 px above and below

async function noOverflow(page: Page, width: number) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, "the page scrolls sideways").toBeLessThanOrEqual(width);
}
async function headerIsOneRow(page: Page) {
  const header = await page.locator('[data-shell="header"]').boundingBox();
  expect(header?.height ?? 0, "the header wrapped onto a second row").toBeLessThanOrEqual(HEADER_ROW + 1);
}
const intersects = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const width of WIDTHS) {
  for (const level of FRIGHT_LEVELS) {
    test.describe(`${width} px, ${level}`, () => {
      test.use({ viewport: { width, height: HEIGHT[width] } });

      test("the search door fits, its dates are as wide as each other, and the handprint keeps off the board", async ({ page }) => {
        await open(page, level);
        await page.setViewportSize({ width, height: HEIGHT[width] });
        await page.goto("/");
        await expect(page.getByRole("combobox", { name: /destination/i })).toBeVisible();
        await page.waitForTimeout(500);
        await noOverflow(page, width);
        await headerIsOneRow(page);
        const checkIn = (await page.getByRole("textbox", { name: "Check-in" }).boundingBox())!;
        const checkOut = (await page.getByRole("textbox", { name: "Check-out" }).boundingBox())!;
        expect(Math.round(checkIn.width)).toBe(Math.round(checkOut.width));
        // The calendar button has its own row under both dates, not beside one of them.
        const trigger = (await page.locator('[data-slot="search-door"] [data-part="dates"] [data-slot="date-picker-trigger"]').boundingBox())!;
        expect(trigger.y).toBeGreaterThanOrEqual(checkOut.y + checkOut.height);
        if (level === "witching-hour") {
          const board = (await page.locator('[data-slot="talking-board"]').boundingBox())!;
          const hands = page.locator('[data-slot="search-door"] [data-part="hand"]');
          expect(await hands.count()).toBeGreaterThan(0);
          for (let i = 0; i < (await hands.count()); i++) {
            const hand = (await hands.nth(i).boundingBox())!;
            expect(intersects(hand, board), `handprint ${i} overlaps the board`).toBe(false);
          }
        } else {
          await expect(page.locator('[data-slot="search-door"] [data-part="hand"]')).toHaveCount(0);
        }
        expect(await axe(page)).toEqual([]);
      });

      test("the results and the room door fit, and the rates start on the first screen", async ({ page }) => {
        test.setTimeout(90_000);
        await open(page, level);
        await page.setViewportSize({ width, height: HEIGHT[width] });
        await knockForTrials(page);
        await noOverflow(page, width);
        await headerIsOneRow(page);
        expect(await axe(page)).toEqual([]);
        await openTrialsDoor(page);
        await page.waitForTimeout(500);
        await noOverflow(page, width);
        await headerIsOneRow(page);
        const rates = (await page.getByRole("heading", { level: 2, name: /Rooms and rates/ }).first().boundingBox())!;
        if (width === 375) expect(rates.y, "the rates heading is below the first screen").toBeLessThan(HEIGHT[375]);
        expect(await axe(page)).toEqual([]);
      });
    });
  }
}

test.describe("the console stays clean", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test("no error or warning at /, /results, /hotel/:id and /gallery", async ({ page }) => {
    test.setTimeout(90_000);
    const messages: string[] = [];
    // The test harness injects its fright-level init script into every frame, including the gallery's sandboxed email
    // preview, which the browser refuses; that message is the harness's, not the app's.
    const harness = /sandboxed|allow-scripts|allow-same-origin/;
    page.on("console", (m) => {
      if ((m.type() === "error" || m.type() === "warning") && !harness.test(m.text())) messages.push(`${m.type()}: ${m.text()} (${page.url()})`);
    });
    page.on("pageerror", (e) => {
      if (!harness.test(e.message)) messages.push(`pageerror: ${e.message} (${page.url()})`);
    });
    await open(page, "witching-hour");
    await page.goto("/");
    await expect(page.getByRole("combobox", { name: /destination/i })).toBeVisible();
    await knockForTrials(page);
    await openTrialsDoor(page);
    await page.goto("/gallery");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(messages).toEqual([]);
  });
});
