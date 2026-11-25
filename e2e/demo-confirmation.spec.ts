import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import {
  asPaymentNone,
  axe,
  CONTACT,
  continueButton,
  fillLead,
  knockForTrials,
  LEAD,
  open,
  openTrialsDoor,
  payButton,
  paymentHeading,
  pressContinue,
  takeKey,
  toPrebook,
  TRIALS,
} from "./stay-support";

// "Skip payment (demo)" (amended 2026-11-22, owner feedback: "mock the standard confirmation page skipping payment"):
// while card payment is closed, the payment page offers a demo way to the Deed of stay, built from the stay's own
// details. It must never book or pay: no write to the stay API or anywhere else, and the confirmation says plainly it
// is a demonstration. Fixture mode, the trials hotel (e2e/stay-support.ts).
// The e2e Worker runs test-balance, where Pay is live and the skip is hidden, so every test here reads its stay as mode none (asPaymentNone).

const skipButton = (page: Page) => page.getByRole("button", { name: /^Skip payment \(demo\)/ });
const demoHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Deed of stay Booking confirmation, demonstration" });

/** Every request the page makes that could change something: anything but a GET, and any URL that names a booking or a payment. */
function watchWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    const risky = r.method() !== "GET" || /\/(book|booking|bookings|pay|payment|payments|confirm|checkout)(\/|$)/i.test(url.pathname.replace(/^\/payment\/[^/]+$/, ""));
    if (risky) writes.push(`${r.method()} ${url.pathname}`);
  });
  return writes;
}

test.describe("Skip payment (demo)", () => {
  for (const level of FRIGHT_LEVELS) {
    test(`at ${level}: the demo confirmation shows this stay, says it is a demonstration, and nothing is booked or paid`, async ({ page }) => {
      await open(page, level);
      await asPaymentNone(page);
      const ready = await toPrebook(page, TRIALS.happy);
      await page.goto(`/payment/${ready.stayId}`);
      await expect(paymentHeading(page)).toBeFocused();
      // Pay stays present and inactive with its note; the demo way is beside it, with its own note.
      await expect(payButton(page)).toHaveAttribute("aria-disabled", "true");
      await expect(payButton(page)).toHaveAccessibleDescription(/Card payment opens in the next release/);
      const skip = skipButton(page);
      await expect(skip).toHaveAccessibleDescription(/Nothing is booked and nothing is charged/);

      const writes = watchWrites(page);
      await skip.click();
      await expect(page).toHaveURL(/\/confirmation\/demo$/);
      await expect(demoHeading(page)).toBeFocused();
      const deed = page.locator('[data-slot="deed"]');
      await expect(deed).toHaveAttribute("data-demo", "");
      await expect(deed.getByText("Demonstration - not a booking")).toBeVisible();
      await expect(page.getByText(/Nothing was booked and nothing was charged/)).toBeVisible();
      // This stay's own details, typeset.
      await expect(deed.getByText("The Trial Rooms", { exact: true })).toBeVisible();
      await expect(deed.locator("dd", { hasText: `${LEAD.first_name} ${LEAD.last_name}` })).toBeVisible();
      await expect(deed.getByText(/ to .+, 2 nights$/)).toBeVisible();
      await expect(deed.getByText("1 room, 2 adults")).toBeVisible();
      await expect(deed.locator('[data-part="code"]')).toHaveText("ND-DEMO-0001");
      // The name signed in the blood script at Witching Hour; plain ink at Lights On.
      const signature = deed.locator('[data-part="signed"] [data-slot="blood-echo"]');
      await expect(signature).toHaveText(`${LEAD.first_name} ${LEAD.last_name}`);
      if (level === "witching-hour") {
        await expect(signature).toHaveAttribute("data-hand", "script");
        expect(await signature.locator('[data-part="text"]').evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"Night Desk Blood Script"/);
        await expect(deed.locator('[data-slot="desk-seal"] [data-part="wax-seal"]')).toBeVisible();
      } else {
        await expect(deed.locator('canvas, [data-slot="desk-seal"]')).toHaveCount(0);
      }
      // Money, dates and terms in ink, never in blood.
      expect(await deed.locator('[data-part="total"]').evaluate((el) => getComputedStyle(el).color)).toBe("rgb(29, 19, 11)");
      // Nothing was written anywhere: no stay call, no booking, no payment.
      await page.waitForTimeout(500);
      expect(writes).toEqual([]);
      expect(await axe(page)).toEqual([]);
    });
  }

  test("goes to the confirmation under hands on the glass at Witching Hour", async ({ page }) => {
    await open(page, "witching-hour");
    await asPaymentNone(page);
    const ready = await toPrebook(page, TRIALS.happy);
    // The stage is a lazy chunk, fetched in the idle a few seconds after a turn route opens. A guest who skips at once
    // fetches it on the press, and a stage that arrives after the smear has started plays nothing by design; under a
    // loaded full suite that made this test flaky, so it waits for the chunk as a guest who reads the page would.
    const stage = page.waitForResponse(/\/page-turn-stage-[^/]*\.js$/, { timeout: 15_000 });
    await page.goto(`/payment/${ready.stayId}`);
    await expect(paymentHeading(page)).toBeFocused();
    await stage;
    await skipButton(page).click();
    const cover = page.locator('[data-slot="page-turn"]');
    await expect(cover).toBeAttached({ timeout: 8000 });
    await expect(cover).toHaveAttribute("aria-hidden", "true");
    await expect(page).toHaveURL(/\/confirmation\/demo$/);
    await expect(cover).toHaveCount(0, { timeout: 4000 });
    await expect(demoHeading(page)).toBeFocused();
  });

  test("Start a new search leaves no deed behind: Back does not reopen it with the guest's name", async ({ page }) => {
    await open(page, "lights-on");
    await asPaymentNone(page);
    const ready = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${ready.stayId}`);
    await expect(paymentHeading(page)).toBeFocused();
    await skipButton(page).click();
    await expect(demoHeading(page)).toBeFocused();
    await expect(page.locator('[data-slot="deed"]').getByText("Quoted total")).toBeVisible();
    await page.getByRole("link", { name: "Start a new search" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/payment/${ready.stayId}$`));
    await expect(page.locator('[data-slot="deed"]')).toHaveCount(0);
  });

  test("a demo confirmation link opened on its own is not a confirmation", async ({ page }) => {
    await open(page, "witching-hour");
    await page.goto("/confirmation/demo");
    await expect(page.getByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeFocused();
    await expect(page.locator('[data-slot="deed"]')).toHaveCount(0);
  });

  test("the whole walk: search, the hotel, the ledger with the name signed in blood, payment, then the demo confirmation", async ({ page }) => {
    await open(page, "witching-hour");
    await asPaymentNone(page);
    await knockForTrials(page);
    await openTrialsDoor(page);
    const stayId = await takeKey(page, TRIALS.happy);
    await fillLead(page);
    // The name is written in the blood script on the ledger.
    const echo = page.locator('[data-key="lead.family"] [data-slot="blood-echo"]');
    await expect(echo).toHaveAttribute("data-hand", "script");
    await expect(echo).toHaveText(LEAD.last_name);
    await expect(continueButton(page)).toHaveAttribute("data-sign", "");
    await pressContinue(page);
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    await expect(paymentHeading(page)).toBeFocused();
    const name = page.locator('[data-slot="payment-page"] [data-entry="name"] [data-part="entry-value"]');
    await expect(name).toHaveText(`${LEAD.first_name} ${LEAD.last_name}`);
    expect(await name.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"Night Desk Blood Script"/);
    await expect(page.locator('[data-slot="payment-page"] [data-entry="email"] [data-part="entry-value"]')).toHaveText(CONTACT.values.email);
    const writes = watchWrites(page);
    await skipButton(page).click();
    await expect(page).toHaveURL(/\/confirmation\/demo$/);
    await expect(demoHeading(page)).toBeFocused();
    await page.waitForTimeout(300);
    expect(writes).toEqual([]);
  });

  // Amended 2026-11-22 (owner ruling): Lights On, not the OS reduced-motion setting, is what stops the motion.
  test("Lights On: the demo confirmation is still, with nothing running", async ({ page }) => {
    await open(page, "lights-on");
    await asPaymentNone(page);
    const ready = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${ready.stayId}`);
    await expect(paymentHeading(page)).toBeFocused();
    await skipButton(page).click();
    await expect(demoHeading(page)).toBeFocused();
    await expect(page.locator('[data-slot="page-turn"]')).toHaveCount(0);
    await page.waitForTimeout(400);
    const running = await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().duration ?? 0) !== 0).length,
    );
    expect(running).toBe(0);
    await expect(page.locator("canvas")).toHaveCount(0);
  });
});
