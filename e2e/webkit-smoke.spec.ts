import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import { iso, knockForTrials, open, openTrialsDoor, payButton, paymentHeading, readStay, signAndContinue, takeKey, TRIALS } from "./stay-support";

// WebKit smoke (frontend review X1): the booking flow from the search door to the Deed at both fright levels, and one look
// at the hall, in Playwright's WebKit. It runs only in the macOS job of ci.yml on a push to main (`npm run e2e:webkit`),
// in fixture mode. It is no evidence on Windows, where WebKit draws no 3D transforms and has no Web Audio.
const deedHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" });
const QUERY = new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" }).toString();
const HALL_BASELINE = "e2e/webkit-smoke.spec.ts-snapshots/hall-witching-hour-webkit-darwin.png";

test.describe("WebKit: search to the Deed", () => {
  test.use({ locale: "en-GB" });
  test.describe.configure({ timeout: 120_000 });
  for (const level of FRIGHT_LEVELS) {
    test(`the whole flow to the Deed at ${level}`, async ({ page }) => {
      await open(page, level);
      await knockForTrials(page);
      await openTrialsDoor(page);
      const stayId = await takeKey(page, TRIALS.happy);
      await signAndContinue(page);
      await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
      await expect(paymentHeading(page)).toBeFocused();
      await payButton(page).click();
      await expect(page).toHaveURL(new RegExp(`/confirmation/${stayId}$`));
      await expect(deedHeading(page)).toBeFocused({ timeout: 30_000 });
      const booked = await readStay(page, stayId);
      expect(booked.state).toBe("confirmed");
      await expect(page.locator('[data-slot="deed"] [data-part="code"]')).toHaveText(booked.booking?.code ?? "");
    });
  }
});

test.describe("WebKit: the hall", () => {
  test.describe.configure({ timeout: 90_000 });
  test("draws the corridor at Witching Hour", async ({ page }, info) => {
    await open(page, "witching-hour");
    await page.goto(`/results?${QUERY}`);
    await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });
    const hall = page.locator('[data-slot="results"] [data-slot="hall"]');
    await expect(hall).toBeVisible();
    await page.waitForTimeout(2000);
    // A baseline captured on the macOS runner is compared once it is committed; until then the check is that the corridor
    // drew something (a flat or empty picture compresses to a few kilobytes).
    if (existsSync(HALL_BASELINE)) {
      await expect(hall).toHaveScreenshot("hall-witching-hour.png", { maxDiffPixelRatio: 0.06, animations: "disabled" });
    } else {
      const shot = await hall.screenshot({ animations: "disabled" });
      await info.attach("hall-witching-hour.png", { body: shot, contentType: "image/png" });
      expect(shot.length, "the hall drew a flat or empty picture").toBeGreaterThan(30_000);
    }
  });
});
