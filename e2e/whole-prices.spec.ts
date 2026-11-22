import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import { TRIALS, iso, open, payButton, paymentHeading, toPrebook } from "./stay-support";

// Whole-number prices (amended 2026-11-22): the results hall and list, the room door (plates, keys, reserve bar,
// closet, curse clause) show whole units; the payment page keeps exact cents. Fixture mode. The fixture search
// has totals of 312.5, 276.4 and 189.9, and the fixture rooms have taxes of 58.32 and the like, so a price shown
// with a fraction would be seen here.

/** A currency code, a space, then an amount with a fraction: "USD 312.50". Prices only; partner text is not matched. */
const DECIMAL_PRICE = /\b[A-Z]{3}[\s\u00a0]\d[\d,]*\.\d/;

const QUERY = new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" }).toString();

const hotelOption = (page: Page, index: number) => page.getByRole("listbox", { name: "Hotels" }).getByRole("option").nth(index);

async function openResults(page: Page) {
  await page.goto(`/results?${QUERY}`);
  await expect(hotelOption(page, 0)).toBeAttached({ timeout: 20_000 });
  await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });
}

for (const level of FRIGHT_LEVELS) {
  test(`${level}: the results show whole-number prices`, async ({ page }) => {
    await open(page, level);
    await openResults(page);

    const options = await page.getByRole("listbox", { name: "Hotels" }).getByRole("option").allTextContents();
    expect(options.length).toBeGreaterThan(0);
    for (const text of options) expect(text, "a hotel in the list").not.toMatch(DECIMAL_PRICE);
    // The fixture's 312.50, 276.40 and 189.90 are the nearest whole units, halves up.
    const all = options.join(" | ").replace(/\u00a0/g, " ");
    expect(all).toContain("USD 313");
    expect(all).toContain("USD 276");
    expect(all).toContain("USD 190");

    const visible = await page.locator("body").innerText();
    expect(visible, "the results page").not.toMatch(DECIMAL_PRICE);
  });
}

test("the hotel page shows whole-number prices: plates, keys, reserve bar, closet and curse clause", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "witching-hour");
  await openResults(page);
  await hotelOption(page, 0).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/hotel\//);
  await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 3000 });
  const keys = page.locator('[data-slot="listbox-item"][data-part="key"]:not([aria-disabled="true"])');
  // The door opens on the house overview (amended 2026-11-22): its rooms and rates are whole numbers too.
  await expect(page.getByRole("region", { name: "Rooms and rates" })).toBeVisible({ timeout: 20_000 });
  expect(await page.locator("body").innerText(), "the house overview").not.toMatch(DECIMAL_PRICE);
  await page.getByRole("tab", { name: /^Standard Double Room/ }).click();
  await expect(keys.first()).toBeVisible();
  await keys.first().click();
  await page.getByRole("button", { name: /Skeletons in the closet/ }).click();
  await expect(page.getByText("Room price before tax")).toBeVisible();
  await expect(page.getByRole("heading", { name: /The curse clause/ })).toBeVisible();

  const text = await page.locator("body").innerText();
  expect(text, "the hotel page").not.toMatch(DECIMAL_PRICE);
  const line = async (label: string, exact = false) =>
    Number(
      (await page.getByText(label, { exact }).locator("xpath=following-sibling::dd").innerText()).replace(/\u00a0/g, " ").replace(/^USD /, "").replace(/,/g, ""),
    );
  // The fixture's cheapest key is USD 429.00 with 51.48 of taxes: shown as 429 and 51, and the room price is the
  // shown total minus the shown taxes (378; its exact 377.52 would also round to 378), so the three lines add up.
  const total = await line("Total charged now");
  const tax = await line("Taxes", true);
  const before = await line("Room price before tax");
  expect(Number.isInteger(total) && Number.isInteger(tax) && Number.isInteger(before)).toBe(true);
  expect(before + tax).toBe(total);
  expect([total, tax]).toEqual([429, 51]);
  for (const key of await page.locator('[data-slot="listbox-item"][data-part="key"]').all()) {
    await expect(key.locator('[data-part="label"]')).toHaveText(/USD\s[\d,]+ total$/);
  }
});

test("the payment page keeps exact cents, in the total, the Pay control and the closet", async ({ page }) => {
  await open(page, "witching-hour");
  const view = await toPrebook(page, TRIALS.happy);
  // The stay is read in the browser; give its total a fraction (the fixture trials stay is a whole USD 300).
  await page.route(/\/api\/stays\/[^/?]+(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as { data: { total: { amount: number }; acknowledgedTotal: { amount: number }; offer: { total: { amount: number }; tax: { amount: number } | null } } };
    body.data.total.amount = 30050;
    body.data.acknowledgedTotal.amount = 30050;
    body.data.offer.total.amount = 30050;
    if (body.data.offer.tax !== null) body.data.offer.tax.amount = 3617;
    return route.fulfill({ response, json: body });
  });
  await page.goto(`/payment/${view.stayId}`);
  await expect(paymentHeading(page)).toBeVisible();
  await expect(payButton(page)).toHaveAccessibleName(/^Pay the ferryman, pay USD\s300\.50 and book$/);
  const text = (await page.locator("body").innerText()).replace(/\u00a0/g, " ");
  expect(text).toContain("USD 300.50");
  expect(text).toMatch(DECIMAL_PRICE);
  await expect(page.getByText("Total charged now").locator("xpath=following-sibling::dd")).toHaveText(/USD\s300\.50/);
  await expect(page.getByText("Taxes", { exact: true }).locator("xpath=following-sibling::dd")).toHaveText(/USD\s36\.17/);
});
