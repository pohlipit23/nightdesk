import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Layout guards from the whole-journey polish pass, fixture mode at Witching Hour: the brass plate over the hall keeps
// clear of the first door's blade sign with a long destination at mid widths, and on a 320 px phone every key's
// total has the first row to itself, so the words under it never break inside a word.

const WIDGET_STUB = `
window.turnstile = {
  render(_container, options) { setTimeout(() => options.callback("XXXX.DUMMY.TOKEN.XXXX"), 0); return "w"; },
  remove() {},
};
`;

function iso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const query = (name: string, rooms = "2") =>
  new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: name, in: iso(20), out: iso(23), rooms }).toString();

async function open(page: Page) {
  const [a, b, c] = randomBytes(3);
  await page.setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) => route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }));
  await page.route("https://img.example.test/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript(() => window.localStorage.setItem("nd-fright", "witching-hour"));
}

const LONG = "Saint-Remy-de-Provence, Bouches-du-Rhone, France";

for (const size of [
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1199, height: 700 },
]) {
  test(`${size.width}x${size.height}: a long destination leaves the plate clear of the first blade sign`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    // A large party too: the dates and the party are the longest summary line.
    await page.goto(`/results?${query(LONG, "2:5,9_2")}`);
    const plate = page.locator('[data-slot="brass-plate"]');
    await expect(plate).toContainText("found", { timeout: 20_000 });
    // The dates still show: only the place is cut short.
    await expect(plate.locator('[data-part="keep"]').first()).toBeVisible();
    // Let the walk to the first door finish (--nd-dur-walk), then compare boxes.
    await page.waitForTimeout(1200);
    const box = await plate.boundingBox();
    const sign = await page.locator('[data-slot="hall"] [data-part="leaf"][data-door-index="0"]').evaluate((leaf) => {
      const el = leaf.closest('[data-part="segment"]')?.querySelector('[data-part="sign"]') ?? document.querySelector('[data-slot="hall"] [data-part="sign"]');
      const r = el?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    });
    expect(box).not.toBeNull();
    expect(sign).not.toBeNull();
    const overlaps =
      box!.x < sign!.x + sign!.width && sign!.x < box!.x + box!.width && box!.y < sign!.y + sign!.height && sign!.y < box!.y + box!.height;
    expect(overlaps, `plate ${JSON.stringify(box)} and sign ${JSON.stringify(sign)}`).toBe(false);
  });
}

test("320 px: every key's total has the first row, and the words under it are whole", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  await page.goto(`/results?${query("Brindle Bay")}`);
  const option = page.getByRole("listbox", { name: "Hotels" }).getByRole("option").first();
  await expect(option).toBeAttached({ timeout: 20_000 });
  await option.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/hotel\//);
  // The door opens on the house overview (amended 2026-11-22): the first room's plate holds the keys.
  await page.getByRole("region", { name: "Rooms and rates" }).getByRole("button", { name: /^Open this room/ }).first().click({ timeout: 20_000 });
  const keys = page.getByRole("tabpanel").locator('[data-slot="listbox-item"][data-part="key"]');
  await expect(keys.first()).toBeVisible({ timeout: 20_000 });
  for (const key of await keys.all()) {
    const total = await key.locator('[data-part="total"]').boundingBox();
    const words = await key.locator('[data-part="name"]').boundingBox();
    expect(total && words, "a key has a total and words").toBeTruthy();
    // The words start under the total, not beside it.
    expect(words!.y).toBeGreaterThanOrEqual(total!.y + total!.height - 1);
    expect(words!.x).toBeLessThanOrEqual(total!.x + 4);
    // "Non-refundable" sits on one line: it no longer breaks inside the word.
    const fob = key.locator('[data-part="fob"]');
    if ((await fob.count()) > 0 && /refundable/i.test((await fob.textContent()) ?? "")) {
      expect((await fob.boundingBox())!.height).toBeLessThanOrEqual(34);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
