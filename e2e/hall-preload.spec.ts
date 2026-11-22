import { expect, test } from "@playwright/test";
import { iso, open } from "./stay-support";

// The hall fetches the room's code and the walk-in's copy ahead, while it is on screen (hall-stage.tsx). A fetch
// ahead that fails (the network dropped for a moment) must not cost the guest the door once the network is back:
// the room's code and the copy are fetched again when they are needed, and the room opens, not the error page.

const QUERY = new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" }).toString();

test("a fetch ahead that failed while the hall was on screen still lets the door open the room", async ({ page }) => {
  await open(page, "witching-hour");
  let failing = false;
  const dropped: string[] = [];
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    if (failing) {
      dropped.push(route.request().url());
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await page.goto(`/results?${QUERY}`);
  await expect(page.locator('[data-slot="brass-plate"]')).toBeAttached({ timeout: 20_000 });
  // The network drops for the length of the fetch ahead.
  failing = true;
  await expect.poll(() => dropped.some((url) => /held-hall-preview/.test(url)), { timeout: 10_000 }).toBe(true);
  failing = false;
  await expect(page.locator('[data-slot="brass-plate"]')).toContainText("found", { timeout: 20_000 });
  const first = page.getByRole("listbox", { name: "Hotels" }).getByRole("option").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/hotel\//);
  await expect(page.locator('[data-slot="room-door"]')).toBeAttached({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('[data-slot="held-hall"]')).toHaveCount(0, { timeout: 5000 });
});

test("a door opened while the copy's code is still coming cuts to the room at once, with no dark wait", async ({ page }) => {
  await open(page, "witching-hour");
  // The copy's code never arrives while the test runs.
  await page.route(/held-hall-preview.*\.js$/, () => new Promise<void>(() => undefined));
  await page.goto(`/results?${QUERY}`);
  await expect(page.locator('[data-slot="brass-plate"]')).toContainText("found", { timeout: 20_000 });
  const first = page.getByRole("listbox", { name: "Hotels" }).getByRole("option").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/hotel\//);
  await expect(page.locator('[data-slot="room-door"]')).toBeAttached({ timeout: 20_000 });
  // A cut: the room is live at once, well inside the walk-in's own length (1.6 s, which the room would otherwise
  // spend inert and hidden waiting for the copy), and it has the focus.
  await expect(page.locator('[data-walk="in"]')).toHaveCount(0, { timeout: 600 });
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(page.locator('[data-slot="held-hall"]')).toHaveCount(0);
});
