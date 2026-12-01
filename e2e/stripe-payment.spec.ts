import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";
import {
  axe,
  call,
  deedUnderScare,
  knockForTrials,
  open as openStay,
  openTrialsDoor,
  payButton,
  paymentHeading,
  raw,
  readStay,
  signAndContinue,
  takeKey,
  toPrebook,
  TRIALS,
  watchScare,
} from "./stay-support";

// Stripe test mode through the hosted page (spec 08, task 3.4), fixture mode. These specs run in the `stripe-test`
// Playwright project, against the second preview server (PAYMENT_PROVIDER=stripe-test, playwright.config.ts). The fixture
// gateway stands in for Stripe and the hosted page does not exist: the navigation to https://checkout.stripe.com is
// intercepted and fulfilled with a redirect to the success or the cancel address, as Stripe's own page would send the
// guest. The fixture gateway reads its scenario from the offer id (`nd-fixture-offer-pay-<scenario>`; any other offer is
// a paid session), so a trials room chooses how the payment ends. Nothing here calls Stripe or the live partner.

const open = (page: Page, level: FrightLevel) => openStay(page, level, "wide", "stripe-test");

const deedHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" });
const failedHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "The ferryman turned back Payment did not go through" });

const BOOKED = 30_000;
const CHECKOUT = "https://checkout.stripe.com";
const TEST_CARD_NOTICE = "Test mode. Use card 4242 4242 4242 4242, any future date, any three digits.";

type Outcome = "success" | "cancel";

/**
 * Takes over the navigation to the hosted checkout page and sends the guest back as that page would. `visits` lists
 * every address the browser was sent to; `outcome` can be changed between presses.
 */
async function interceptCheckout(page: Page, stayId: string, outcome: { current: Outcome }) {
  const visits: string[] = [];
  await page.route(`${CHECKOUT}/**`, async (route) => {
    visits.push(route.request().url());
    const origin = new URL(page.url()).origin;
    const back = outcome.current === "success" ? `/confirmation/${stayId}?payment=return` : `/payment/${stayId}?payment=cancelled`;
    await route.fulfill({ status: 302, headers: { location: `${origin}${back}` } });
  });
  return visits;
}

/** The POSTs the browser makes to one of the stay's payment routes. */
function watchPosts(page: Page, route: "payment" | "payment/check" | "payment/restart"): string[] {
  const posts: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname.endsWith(`/${route}`) && /\/api\/stays\/[^/]+\//.test(req.url())) posts.push(req.url());
  });
  return posts;
}

/** The ready stay for `offerId`, through the API, opened on its payment page. */
async function toPaymentPage(page: Page, offerId: string) {
  const view = await toPrebook(page, offerId);
  expect(view.state).toBe("ready_for_payment");
  await page.goto(`/payment/${view.stayId}`);
  await expect(paymentHeading(page)).toBeFocused({ timeout: 15_000 });
  await expect(payButton(page)).toBeVisible();
  return view;
}

test.describe("Stripe test mode through the hosted page", () => {
  test.use({ locale: "en-GB" });
  test.describe.configure({ timeout: 90_000 });

  for (const level of FRIGHT_LEVELS) {
    test(`pays on the hosted page and returns to a Deed with the booking code, at ${level}`, async ({ page }) => {
      await open(page, level);
      const view = await toPaymentPage(page, TRIALS.happy);
      // The test card is on the page before Pay; the page itself is accessible.
      await expect(page.getByText(TEST_CARD_NOTICE)).toBeVisible();
      expect(await axe(page), "payment page").toEqual([]);

      const visits = await interceptCheckout(page, view.stayId, { current: "success" });
      const presses = watchPosts(page, "payment");
      const checks = watchPosts(page, "payment/check");
      // The lift (spec lift-scare, amended 2026-12-01, owner): Pay was pressed in this tab before the hosted page, so the
      // return ends the ride with the scare at Witching Hour, however fast the booking lands. Nothing is faked.
      const scared = await watchScare(page);
      await payButton(page).click();

      await expect(page).toHaveURL(new RegExp(`/confirmation/${view.stayId}$`), { timeout: BOOKED });
      // At Witching Hour the scare plays over the Deed, which is already focused, booked and announced beneath it.
      if (level === "witching-hour") await deedUnderScare(page, BOOKED);
      await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
      await expect(page.getByRole("status").filter({ hasText: "Your booking is confirmed. The deed of stay is below." })).toHaveCount(1);
      expect(await scared(), "the scare shows at Witching Hour only").toBe(level === "witching-hour");
      // The scare leaves by its 2.5 s cap (amended 2026-12-01, owner).
      await expect(page.locator('[data-part="lift-scare"]')).toHaveCount(0, { timeout: 3000 });
      // One press went to the hosted page once; the return was checked once, and the address query is gone.
      expect(presses).toHaveLength(1);
      expect(visits).toHaveLength(1);
      expect(new URL(visits[0] ?? "").origin).toBe(CHECKOUT);
      expect(checks).toHaveLength(1);

      const booked = await readStay(page, view.stayId);
      expect(booked.state).toBe("confirmed");
      expect(booked.payment).toEqual({ mode: "stripe-test", status: "paid" });
      expect(booked.booking?.code).toBeTruthy();
      const deed = page.locator('[data-slot="deed"]');
      await expect(deed).not.toHaveAttribute("data-demo", "");
      await expect(deed.locator('[data-part="code"]')).toHaveText(booked.booking?.code ?? "");
      await expect(deed.getByText("Demonstration - not a booking")).toHaveCount(0);
      expect(await axe(page), "deed").toEqual([]);
      // Nothing the browser holds says anything about Stripe: no session, no charge, no checkout address.
      expect(await page.content()).not.toMatch(/cs_test_|pi_test_|checkout\.stripe\.com/);
    });
  }

  test("the whole flow by the doors and keys reaches the hosted page and a Deed at witching-hour", async ({ page }) => {
    await open(page, "witching-hour");
    await knockForTrials(page);
    await openTrialsDoor(page);
    const stayId = await takeKey(page, TRIALS.happy);
    await signAndContinue(page);
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    await expect(paymentHeading(page)).toBeFocused();
    const visits = await interceptCheckout(page, stayId, { current: "success" });
    await payButton(page).click();
    await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
    expect(visits).toHaveLength(1);
    expect((await readStay(page, stayId)).state).toBe("confirmed");
  });

  for (const level of FRIGHT_LEVELS) {
    test(`a return from the hosted page without paying says nothing was charged and lets the guest pay again, at ${level}`, async ({ page }) => {
      await open(page, level);
      const view = await toPaymentPage(page, "nd-fixture-offer-pay-cancelled");
      const outcome = { current: "cancel" as Outcome };
      const visits = await interceptCheckout(page, view.stayId, outcome);
      const restarts = watchPosts(page, "payment/restart");
      await payButton(page).click();

      // Back on the payment page, the query stripped, the notice said once, Pay offered again.
      await expect(page.getByText("Payment was cancelled. Nothing was charged.")).toBeVisible({ timeout: BOOKED });
      await expect(page).toHaveURL(new RegExp(`/payment/${view.stayId}$`));
      await expect(payButton(page)).toBeEnabled();
      await expect(page.locator('[data-slot="deed"]')).toHaveCount(0);
      expect(restarts).toHaveLength(1);
      expect(visits).toHaveLength(1);
      const stay = await readStay(page, view.stayId);
      expect(stay.state).toBe("ready_for_payment");
      expect(stay.payment).toEqual({ mode: "stripe-test", status: "unpaid" });
      expect(stay.booking).toBeNull();
      expect(await axe(page), "cancelled payment page").toEqual([]);

      // Pay again sends the guest to the hosted page again, and a payment this time books.
      outcome.current = "success";
      await payButton(page).click();
      await expect.poll(() => visits.length, { timeout: BOOKED }).toBe(2);
    });
  }

  test("a stay's own trials room reaches the hosted page, and a cancel there leaves the stay payable, at lights-on", async ({ page }) => {
    await open(page, "lights-on");
    await knockForTrials(page);
    await openTrialsDoor(page);
    const stayId = await takeKey(page, "nd-fixture-offer-pay-cancelled");
    await signAndContinue(page);
    await expect(paymentHeading(page)).toBeFocused();
    await interceptCheckout(page, stayId, { current: "cancel" });
    await payButton(page).click();
    await expect(page.getByText("Payment was cancelled. Nothing was charged.")).toBeVisible({ timeout: BOOKED });
    await expect(payButton(page)).toBeEnabled();
    expect((await readStay(page, stayId)).state).toBe("ready_for_payment");
  });

  for (const [offerId, label] of [
    ["nd-fixture-offer-pay-expired", "a hosted page that ran out"],
    ["nd-fixture-offer-pay-unpaid", "a hosted page that took nothing"],
  ] as const) {
    for (const level of FRIGHT_LEVELS) {
      test(`${label}: the desk says the payment did not go through, books nothing and offers Pay again, at ${level}`, async ({ page }) => {
        await open(page, level);
        const view = await toPaymentPage(page, offerId);
        const visits = await interceptCheckout(page, view.stayId, { current: "success" });
        const checks = watchPosts(page, "payment/check");
        await payButton(page).click();

        await expect(failedHeading(page)).toBeFocused({ timeout: BOOKED });
        await expect(page.getByText("Nothing was charged and nothing was booked.")).toBeVisible();
        await expect(page.locator('[data-slot="deed"]')).toHaveCount(0);
        await expect(page.getByRole("link", { name: "Search again" })).toHaveAttribute("href", new RegExp(`^/hotel/${TRIALS.hotel}\\?`));
        expect(visits).toHaveLength(1);
        expect(checks).toHaveLength(1);
        const stay = await readStay(page, view.stayId);
        expect(stay.state).toBe("payment_failed");
        expect(stay.payment).toEqual({ mode: "stripe-test", status: "failed" });
        expect(stay.booking).toBeNull();
        expect(await axe(page), "payment failed").toEqual([]);

        // Pay again returns to the payment page with Pay available, while the hold lasts.
        await page.getByRole("button", { name: "Pay again", exact: true }).click();
        await expect(paymentHeading(page)).toBeFocused({ timeout: 15_000 });
        await expect(payButton(page)).toBeEnabled();
        expect((await readStay(page, view.stayId)).state).toBe("ready_for_payment");
      });
    }
  }

  test("a return visited twice settles once: one booking, the same code, nothing booked again", async ({ page }) => {
    await open(page, "lights-on");
    const view = await toPaymentPage(page, TRIALS.happy);
    await interceptCheckout(page, view.stayId, { current: "success" });
    await payButton(page).click();
    await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
    const first = await readStay(page, view.stayId);
    expect(first.state).toBe("confirmed");

    // The guest opens the return link again, as a reload or a second tab would.
    const checks = watchPosts(page, "payment/check");
    await page.goto(`/confirmation/${view.stayId}?payment=return`);
    await expect(deedHeading(page)).toBeFocused({ timeout: BOOKED });
    await expect(page.locator('[data-slot="deed"] [data-part="code"]')).toHaveText(first.booking?.code ?? "");
    await expect.poll(() => checks.length, { timeout: 10_000 }).toBeLessThanOrEqual(1);

    // And the check route itself, called twice more, answers with the stay as it is.
    for (let i = 0; i < 2; i += 1) {
      const again = await call<{ state: string; booking: { code: string } | null; payment: { status: string } }>(page.request, "POST", `/api/stays/${view.stayId}/payment/check`, {});
      expect(again.state).toBe("confirmed");
      expect(again.booking?.code).toBe(first.booking?.code);
      expect(again.payment.status).toBe("paid");
    }
    expect((await readStay(page, view.stayId)).booking).toEqual(first.booking);
  });

  test("a return that was never paid is not believed: the address alone books nothing", async ({ page }) => {
    await open(page, "lights-on");
    const view = await toPaymentPage(page, "nd-fixture-offer-pay-unpaid");
    // The guest was never sent to the hosted page, so the stay is not paying and the return is a request for a stay that cannot be checked.
    const res = await raw(page.request, "POST", `/api/stays/${view.stayId}/payment/check`, {});
    expect(res.status).toBe(409);
    await page.goto(`/confirmation/${view.stayId}?payment=return`);
    await expect(paymentHeading(page)).toBeFocused({ timeout: 15_000 });
    await expect(page.locator('[data-slot="deed"]')).toHaveCount(0);
    const stay = await readStay(page, view.stayId);
    expect(stay.state).toBe("ready_for_payment");
    expect(stay.booking).toBeNull();
  });
});
