import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { iso, open } from "./stay-support";

// The hall on a phone (frontend review X2): a vertical swipe on the corridor walks it and does not scroll the page
// (touch-action: pan-x pinch-zoom on the view), and on a small phone the Walk buttons are reached by scrolling the page.
const QUERY = new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" }).toString();
const VIEW = '[data-slot="results"] [data-slot="hall"] [data-part="view"]';
const option = (page: Page, index: number) => page.getByRole("listbox", { name: "Hotels" }).getByRole("option").nth(index);

test.describe("the hall on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });

  async function toHall(page: Page) {
    await open(page, "witching-hour");
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(`/results?${QUERY}`);
    await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });
    await expect(option(page, 0)).toHaveAttribute("tabindex", "0");
    await expect(page.locator(VIEW)).toBeVisible();
    await page.waitForTimeout(1500);
  }

  test("a vertical swipe on the corridor walks it and leaves the page where it was", async ({ page }) => {
    await toHall(page);
    const view = (await page.locator(VIEW).boundingBox())!;
    const x = view.x + view.width / 2;
    // The middle of the part of the view that is on screen, so the swipe starts and ends on the corridor itself.
    const mid = (Math.max(view.y, 0) + Math.min(view.y + view.height, 667)) / 2;
    const startY = mid + 90;
    const top = mid - 90;
    const cdp = await page.context().newCDPSession(page);
    const before = await page.evaluate(() => window.scrollY);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: startY }] });
    for (let i = 1; i <= 6; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: startY - ((startY - top) * i) / 6 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(option(page, 1)).toHaveAttribute("tabindex", "0");
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test("the Walk buttons are reached by scrolling the page on a small phone, and work", async ({ page }) => {
    await toHall(page);
    const next = page.getByRole("button", { name: /next hotel/i });
    await next.scrollIntoViewIfNeeded();
    const box = (await next.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(667);
    await next.tap();
    await expect(option(page, 1)).toHaveAttribute("tabindex", "0");
    await page.getByRole("button", { name: /previous hotel/i }).tap();
    await expect(option(page, 0)).toHaveAttribute("tabindex", "0");
  });
});
