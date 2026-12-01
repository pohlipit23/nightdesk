import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import {
  axe,
  bookWithoutPress,
  deedUnderScare,
  knockForTrials,
  open,
  openTrialsDoor,
  payButton,
  paymentHeading,
  readStay,
  signAndContinue,
  takeKey,
  toPrebook,
  TRIALS,
  watchScare,
} from "./stay-support";

// Payment to the Deed (spec 08, task 2.3), fixture mode. The e2e Worker runs PAYMENT_PROVIDER=test-balance
// (playwright.config.ts): pressing Pay books the stay from the fixture balance, and the page moves to
// /confirmation/:stayId, which waits for the hotel and then shows the Deed with the partner's booking code, or says the
// hotel did not confirm. The scenario rooms of the trials hotel (e2e/stay-support.ts) choose how the booking ends.
// The keyboard-only walk to the Deed is the last test of stay-flow.spec.ts.

const deedHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" });
const waitingHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "The desk is on the line Confirming your booking" });
const refusedHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "The desk could not book it Booking not confirmed" });

const BOOKED = 30_000;

/** Animations that are running and are not instant: the ambient motion Lights On has to stop. */
const runningAnimations = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().duration ?? 0) !== 0).length);

/** The stay API's POST /payment calls the page makes. */
function watchPayments(page: Page): string[] {
  const posts: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && /\/api\/stays\/[^/]+\/payment$/.test(new URL(req.url()).pathname)) posts.push(req.url());
  });
  return posts;
}

/** The ready stay for `offerId` opened on its payment page. */
async function toPaymentPage(page: Page, offerId: string) {
  const view = await toPrebook(page, offerId);
  expect(view.state).toBe("ready_for_payment");
  await page.goto(`/payment/${view.stayId}`);
  // The payment page is a lazy chunk; on a loaded runner its first load can outlast the default 5 s.
  await expect(paymentHeading(page)).toBeFocused({ timeout: 15_000 });
  await expect(payButton(page)).toBeVisible();
  return view;
}

test.describe("Pay to the Deed", () => {
  test.use({ locale: "en-GB" });
  test.describe.configure({ timeout: 90_000 });

  for (const level of FRIGHT_LEVELS) {
    test(`the whole flow through Pay to the Deed at ${level}, with axe on the confirmation page`, async ({ page }) => {
      await open(page, level);
      await knockForTrials(page);
      await openTrialsDoor(page);
      const stayId = await takeKey(page, TRIALS.happy);
      await signAndContinue(page);
      await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
      await expect(paymentHeading(page)).toBeFocused();
      const posts = watchPayments(page);
      await payButton(page).click();

      await expect(page).toHaveURL(new RegExp(`/confirmation/${stayId}$`));
      await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
      const booked = await readStay(page, stayId);
      expect(booked.state).toBe("confirmed");
      expect(booked.payment).toEqual({ mode: "test-balance", status: "paid" });
      expect(booked.booking?.code).toBeTruthy();
      // One press, one call.
      expect(posts).toHaveLength(1);

      // The real booking code on a deed that is not the demonstration.
      const deed = page.locator('[data-slot="deed"]');
      await expect(deed).not.toHaveAttribute("data-demo", "");
      await expect(deed.locator('[data-part="code"]')).toHaveText(booked.booking?.code ?? "");
      await expect(deed.getByText("The Trial Rooms", { exact: true })).toBeVisible();
      await expect(deed.getByText("Demonstration - not a booking")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Start a new search" })).toHaveAttribute("href", "/");
      expect(await axe(page), "deed").toEqual([]);

      // The booked stay's payment page is not a way back to Pay: it goes to its Deed.
      await page.goto(`/payment/${stayId}`);
      await expect(page).toHaveURL(new RegExp(`/confirmation/${stayId}$`));
      await expect(deedHeading(page)).toBeFocused();
    });
  }

  for (const level of FRIGHT_LEVELS) {
    test(`a booking the hotel has not answered yet stays on the waiting page at ${level}, with axe`, async ({ page }) => {
      await open(page, level);
      const view = await toPaymentPage(page, "nd-fixture-offer-book-pending");
      await payButton(page).click();
      await expect(page).toHaveURL(new RegExp(`/confirmation/${view.stayId}$`));
      await expect(waitingHeading(page)).toBeFocused({ timeout: BOOKED });
      const sentence = "The desk is confirming your booking with the hotel. This can take a minute.";
      await expect(page.locator('[data-kind="waiting"] [data-part="note"]').first()).toHaveText(sentence);
      await expect(page.getByRole("status").filter({ hasText: sentence })).toHaveCount(1);
      // The lift rides with the stay at Witching Hour only, its needle at the real state; it is scenery, so nothing names it.
      await expect(page.locator('[data-part="lift"]')).toHaveCount(level === "witching-hour" ? 1 : 0);
      if (level === "witching-hour") {
        await expect(page.locator('[data-part="lift"]')).toHaveAttribute("aria-hidden", "true");
        await expect(page.locator('[data-part="lift-needle"]')).toHaveAttribute("data-needle", "booking");
      }
      expect(await axe(page), "waiting").toEqual([]);
      // Past two reads (3 s apart): still waiting, nothing booked, nothing refused, no deed.
      await page.waitForTimeout(7000);
      await expect(waitingHeading(page)).toBeVisible();
      await expect(page.locator('[data-slot="deed"]')).toHaveCount(0);
      await expect(refusedHeading(page)).toHaveCount(0);
      expect((await readStay(page, view.stayId)).state).toBe("booking");
      // Reloading the page reads the same stay and says the same thing.
      await page.reload();
      await expect(waitingHeading(page)).toBeVisible();
      expect(await axe(page), "waiting after a reload").toEqual([]);
    });
  }

  // The lift (spec lift-scare, amended 2026-12-01, owner): the guest pressed Pay in this visit, so the ride ends with a
  // scare at Witching Hour when the Deed first shows, even though the fixture Worker books before the page's first read.
  // Nothing is faked: Pay, the Worker's own booking, the Deed.
  for (const level of FRIGHT_LEVELS) {
    test(`the ride ends on the Deed at ${level}: the Deed is there and announced while the scare plays, and a key ends it`, async ({ page }) => {
      await open(page, level);
      const scared = await watchScare(page);
      const view = await toPaymentPage(page, TRIALS.happy);
      await payButton(page).click();
      await expect(page).toHaveURL(new RegExp(`/confirmation/${view.stayId}$`));
      const scare = page.locator('[data-part="lift-scare"]');
      if (level === "witching-hour") {
        // While the overlay covers the page, the Deed is under it: focused, with its booking code, and announced.
        await deedUnderScare(page, BOOKED);
        await page.keyboard.press("Shift");
        await expect(scare).toHaveCount(0, { timeout: 500 });
      } else {
        await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
        await page.waitForTimeout(400);
        expect(await scared(), "a scare was drawn at Lights On").toBe(false);
        expect(await runningAnimations(page), "deed").toBe(0);
      }
      await expect(deedHeading(page)).toBeFocused();
      await expect(page.getByRole("status").filter({ hasText: "Your booking is confirmed. The deed of stay is below." })).toHaveCount(1);
      const booked = await readStay(page, view.stayId);
      await expect(page.locator('[data-slot="deed"] [data-part="code"]')).toHaveText(booked.booking?.code ?? "");
      await expect(page.locator('[data-part="lift"]')).toHaveCount(0);
      expect(await axe(page), "deed after the ride").toEqual([]);
      if (level === "witching-hour") {
        // A reload of the booked stay is not a second ride.
        await page.reload();
        await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
        await page.waitForTimeout(400);
        await expect(scare).toHaveCount(0);
      }
    });
  }

  test("a confirmation opened with no Pay press this visit shows the Deed with no scare, at witching-hour", async ({ page }) => {
    await open(page, "witching-hour");
    const scared = await watchScare(page);
    const booked = await bookWithoutPress(page, TRIALS.happy);
    await page.goto(`/confirmation/${booked.stayId}`);
    await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
    await expect(page.locator('[data-slot="deed"] [data-part="code"]')).toHaveText(booked.booking?.code ?? "");
    await page.waitForTimeout(600);
    expect(await scared(), "a scare was drawn with no Pay press").toBe(false);
    expect(await axe(page), "deed").toEqual([]);
  });

  test("the waiting lift fills the screen at witching-hour, its plate says the status, and the header controls stay reachable", async ({ page }) => {
    await open(page, "witching-hour");
    const view = await toPaymentPage(page, "nd-fixture-offer-book-pending");
    await payButton(page).click();
    await expect(page).toHaveURL(new RegExp(`/confirmation/${view.stayId}$`));
    await expect(waitingHeading(page)).toBeFocused({ timeout: BOOKED });
    const lift = page.locator('[data-part="lift"]');
    await expect(lift).toBeVisible();
    const viewport = page.viewportSize();
    const box = await lift.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x).toBe(0);
    expect(box?.y).toBe(0);
    expect(box?.width).toBe(viewport?.width);
    expect(box?.height).toBe(viewport?.height);
    // The plate is the only words the eye sees; the notice's words are kept for assistive technology.
    await expect(lift.locator('[data-part="lift-plate"]')).toHaveText("Booking your room. This can take a few minutes. Nothing more to do.");
    await expect(lift.locator('[data-part="lift-plate"]')).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "The desk is confirming your booking with the hotel. This can take a minute." })).toHaveCount(1);
    // The header is a strip over the top of the lift: its controls are visible, on top, focusable and operable.
    const header = page.locator('[data-shell="header"]');
    const lamp = header.getByRole("button", { name: "Lights on, plain list, no motion" });
    const sound = header.getByRole("button", { name: "Sound" });
    for (const control of [lamp, sound]) {
      await expect(control).toBeVisible();
      const at = await control.boundingBox();
      const onTop = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x as number, y as number)?.closest('[data-shell="header"]') !== null,
        [(at?.x ?? 0) + (at?.width ?? 0) / 2, (at?.y ?? 0) + (at?.height ?? 0) / 2],
      );
      expect(onTop, "the header control is not covered by the lift").toBe(true);
      await control.focus();
      await expect(control).toBeFocused();
    }
    expect(await axe(page), "full-screen waiting lift").toEqual([]);
    // The lamp works over the lift: Lights On takes the lift away and leaves the plain notice.
    await lamp.click();
    await expect(lift).toHaveCount(0);
    await expect(waitingHeading(page)).toBeVisible();
    await expect(page.getByText("This page updates by itself.")).toBeVisible();
  });

  // 402 BFF-PAY-INSUFFICIENT (balance short) and a booking the hotel refuses both end in booking_failed, with nothing charged.
  for (const [offerId, label] of [
    ["nd-fixture-offer-balance-short", "the balance is short"],
    ["nd-fixture-offer-book-failed", "the hotel refuses the booking"],
  ] as const) {
    for (const level of FRIGHT_LEVELS) {
      test(`${label}: the desk says it could not book it and that nothing was charged, at ${level}`, async ({ page }) => {
        await open(page, level);
        const view = await toPaymentPage(page, offerId);
        const posts = watchPayments(page);
        await payButton(page).click();
        await expect(page).toHaveURL(new RegExp(`/confirmation/${view.stayId}$`));
        await expect(refusedHeading(page)).toBeFocused({ timeout: BOOKED });
        await expect(page.getByText("The hotel did not confirm this booking. Nothing was charged. Search again for another room.")).toBeVisible();
        // Nothing here claims a refund, a card charge or a booking.
        await expect(page.getByText(/refund/i)).toHaveCount(0);
        await expect(page.locator('[data-slot="deed"]')).toHaveCount(0);
        // At Witching Hour the lift hangs between floors, dark and still; no scare plays for a refusal.
        await expect(page.locator('[data-part="lift"][data-stage="stopped"]')).toHaveCount(level === "witching-hour" ? 1 : 0);
        await expect(page.locator('[data-part="lift-scare"]')).toHaveCount(0);
        await expect(page.getByRole("link", { name: "Search again" })).toHaveAttribute("href", new RegExp(`^/hotel/${TRIALS.hotel}\\?`));
        const stay = await readStay(page, view.stayId);
        expect(stay.state).toBe("booking_failed");
        // A short balance never reached a booking; a refusal leaves the failed one.
        expect(stay.booking === null || stay.booking.status === "failed").toBe(true);
        expect(posts).toHaveLength(1);
        expect(await axe(page), "refusal").toEqual([]);

        // The refusal is final: the payment page sends the stay here and offers no second Pay.
        await page.goto(`/payment/${view.stayId}`);
        await expect(page).toHaveURL(new RegExp(`/confirmation/${view.stayId}$`));
        await expect(refusedHeading(page)).toBeFocused();
        await expect(payButton(page)).toHaveCount(0);
      });
    }
  }
});

// Amended 2026-11-22 (owner ruling): Lights On, not the OS reduced-motion setting, is what stops the motion.
test.describe("Pay to the Deed: motion", () => {
  test.describe.configure({ timeout: 90_000 });

  /** Records whether a page turn's cover was ever put into the document. */
  async function watchPageTurns(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as { __nd_turned: boolean };
      w.__nd_turned = false;
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element && (node.matches('[data-slot="page-turn"]') || node.querySelector('[data-slot="page-turn"]'))) w.__nd_turned = true;
          }
        }
      }).observe(document, { childList: true, subtree: true });
    });
    return () => page.evaluate(() => (window as unknown as { __nd_turned: boolean }).__nd_turned);
  }

  test("Lights On: Pay to the waiting page is a cut, with no animation and no canvas", async ({ page }) => {
    await open(page, "lights-on");
    const turned = await watchPageTurns(page);
    await toPaymentPage(page, "nd-fixture-offer-book-pending");
    expect(await runningAnimations(page), "payment page").toBe(0);
    await payButton(page).click();
    await expect(waitingHeading(page)).toBeFocused({ timeout: BOOKED });
    await page.waitForTimeout(400);
    expect(await runningAnimations(page), "waiting page").toBe(0);
    await expect(page.locator('[data-part="lift"], [data-part="lift-scare"]')).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(0);
    expect(await turned(), "a page turn was drawn").toBe(false);
  });

  test("Lights On: Pay to the Deed is a cut, with no animation, no canvas and nothing drawn on the deed", async ({ page }) => {
    await open(page, "lights-on");
    const turned = await watchPageTurns(page);
    await toPaymentPage(page, TRIALS.happy);
    await payButton(page).click();
    await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
    await page.waitForTimeout(400);
    expect(await runningAnimations(page), "deed").toBe(0);
    await expect(page.locator("canvas")).toHaveCount(0);
    await expect(page.locator('[data-slot="page-turn"]')).toHaveCount(0);
    expect(await turned(), "a page turn was drawn").toBe(false);
    await expect(page.locator('[data-slot="deed"] [data-slot="desk-seal"], [data-part="candlelight"], [data-part="filed-note"]')).toHaveCount(0);
  });

  test("Witching Hour with the OS asking for reduced motion: Pay still plays the hands on the glass on its way to the confirmation", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "witching-hour");
    const turned = await watchPageTurns(page);
    // The turn's stage is a lazy chunk fetched in the idle after the page opens; a stage that arrives after the press plays nothing by design.
    const stage = page.waitForResponse(/\/page-turn-stage-[^/]*\.js$/, { timeout: 15_000 });
    const view = await toPaymentPage(page, TRIALS.happy);
    await stage;
    await payButton(page).click();
    await expect(page).toHaveURL(new RegExp(`/confirmation/${view.stayId}$`));
    await expect.poll(turned, { timeout: 8000 }).toBe(true);
    await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
    await expect(page.locator('[data-slot="page-turn"]')).toHaveCount(0, { timeout: 4000 });
  });
});
