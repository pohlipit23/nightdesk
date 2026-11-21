import { expect, test } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import {
  axe,
  button,
  call,
  continueButton,
  createStay,
  fillLead,
  holdFirstRequest,
  ledgerHeading,
  line,
  open,
  payButton,
  paymentHeading,
  pressContinue,
  signAndContinue,
  SIZES,
  toLedger,
  toPrebook,
  TRIALS,
  type Size,
  type View,
} from "./stay-support";

// Every trials scenario through the ledger UI in fixture mode (spec 06, lane B's scenario suite promoted to CI): each
// stay is made through the stay API with the browser's own session and opened at /ledger/:stayId, so the room door is
// not walked again here (stay-flow.spec.ts does that). Then every stay page state at every fright level and at both
// sizes, with axe.

test.describe("Ledger scenarios", () => {
  test("title list: only the partner's titles, and an empty save marks the lines", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, TRIALS.happy);
    await expect(ledgerHeading(page)).toBeFocused();
    await line(page, "lead.title").locator('[data-slot="select-trigger"]').click();
    expect((await page.getByRole("option").allTextContents()).map((t) => t.trim())).toEqual(["Mr", "Ms", "Mrs", "Dr"]);
    await page.keyboard.press("Escape");
    await pressContinue(page);
    const first = line(page, "lead.given").locator("input");
    await expect(first).toHaveAttribute("aria-invalid", "true");
    await expect(line(page, "lead.email").locator("input")).toHaveAttribute("aria-invalid", "true");
    await expect(line(page, "lead.title").locator('[data-slot="select-trigger"]')).toBeFocused();
  });

  test("happy path: the ledger saves, prebooks and opens the payment page", async ({ page }) => {
    await open(page, "witching-hour");
    const stayId = await toLedger(page, TRIALS.happy);
    // The lead guest's four lines, the rest of the party as read-only lines (amended 2026-11-21, owner UAT).
    await expect(page.locator('[data-slot="ledger"] [data-part="line"]')).toHaveCount(4);
    await expect(page.getByRole("region", { name: "Your party" }).getByRole("listitem")).toHaveText(["Lead guest", "With Adult 2"]);
    await signAndContinue(page);
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    await expect(paymentHeading(page)).toBeFocused();
    const view = await call<View & { travelers: { room: number; values: Record<string, string> }[] }>(page.request, "GET", `/api/stays/${stayId}`);
    expect(view.state).toBe("ready_for_payment");
    // Rooms by the offer's idx (numbered from 1); only the lead guest carries a title and names.
    expect(view.travelers.map((t) => [t.room, t.values.title ?? null])).toEqual([
      [1, "Ms"],
      [1, null],
    ]);
  });

  test("cart-price: the dialog, Escape to the banner with every forward action held, then accept", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, "nd-fixture-offer-cart-price");
    const dialog = page.getByRole("alertdialog", { name: "The price has shifted" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Was", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/^Up USD/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    const banner = page.getByRole("region", { name: "Price change" });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole("button", { name: "Accept new price" })).toBeFocused();
    await expect(continueButton(page)).toHaveAttribute("aria-disabled", "true");
    await banner.getByRole("button", { name: "Accept new price" }).click();
    await expect(banner).toHaveCount(0);
    await expect(continueButton(page)).not.toHaveAttribute("aria-disabled", "true");
  });

  test("cart-price: choose another room goes back to the hotel with no call", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, "nd-fixture-offer-cart-price");
    const calls: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "GET" && r.url().includes("/api/stays")) calls.push(r.url());
    });
    await page.getByRole("alertdialog").getByRole("button", { name: "Choose another room" }).click();
    await expect(page).toHaveURL(new RegExp(`/hotel/${TRIALS.hotel}\\?`));
    expect(calls).toEqual([]);
  });

  for (const [offer, words] of [
    ["nd-fixture-offer-prebook-up", /^Up USD/],
    ["nd-fixture-offer-prebook-down", /^Down USD.+, a saving$/],
  ] as const) {
    test(`${offer.replace("nd-fixture-offer-", "")}: the ledger hands the price check to the payment page`, async ({ page }) => {
      await open(page, "witching-hour");
      const stayId = await toLedger(page, offer);
      await signAndContinue(page);
      await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
      const view = await call<View>(page.request, "GET", `/api/stays/${stayId}`);
      expect(view.state).toBe("price_changed");
      expect(view.priceChange?.resumeTo).toBe("ready_for_payment");
      await expect(page.getByRole("alertdialog", { name: "The price has shifted" }).getByText(words)).toBeVisible();
    });
  }

  test("slips: the room slipped away, focus on the heading, no guest details", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, "nd-fixture-offer-slips");
    await signAndContinue(page);
    await expect(page.getByRole("heading", { level: 1, name: "This room slipped away The room is no longer available" })).toBeFocused();
    await expect(page.getByText("Ada")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Search again" })).toHaveAttribute("href", new RegExp(`^/hotel/${TRIALS.hotel}\\?`));
  });

  test("gone: the cart vanished, the hold has lapsed", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, "nd-fixture-offer-gone");
    await expect(page.getByRole("heading", { level: 1, name: /^(The hold has lapsed|This room slipped away)/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Search again" })).toBeVisible();
  });

  test("quiet: the price check went quiet, try again", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, "nd-fixture-offer-quiet");
    await signAndContinue(page);
    const quiet = page.getByText("The line went quiet. The price check did not finish - try again.");
    await expect(quiet).toBeVisible();
    await page.locator('[data-part="problem"]').getByRole("button", { name: "Try again" }).click();
    await expect(quiet).toBeVisible();
  });

  test("busy: a 429 countdown holds every action", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, "nd-fixture-offer-busy");
    await signAndContinue(page);
    await expect(page.getByText(/try again in \d+ seconds?/i).first()).toBeVisible();
    await expect(continueButton(page)).toHaveAttribute("aria-disabled", "true");
  });

  test("rejected: the partner refuses a postcode the ledger never asks for, a focused note on the block", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, "nd-fixture-offer-rejected");
    await signAndContinue(page);
    const note = page.locator('[data-section="guests"]').getByRole("alert");
    await expect(note).toHaveText("The booking system did not accept this booking's details. Try again, or choose another room.");
    await expect(note).toBeFocused();
    await expect(page.locator('[data-slot="ledger"] [aria-invalid="true"]')).toHaveCount(0);
  });

  test("cart-fails: no stay is made", async ({ page }) => {
    await open(page, "witching-hour");
    const created = await createStay(page, "nd-fixture-offer-cart-fails");
    expect(created.status).toBeGreaterThanOrEqual(400);
  });

  test("lapse by clock: the hold badge counts the last minutes, then the ledger lapses", async ({ page }) => {
    await open(page, "witching-hour");
    await page.clock.install();
    const stayId = await toLedger(page, TRIALS.happy);
    await expect(line(page, "lead.given")).toBeVisible();
    const view = await call<View>(page.request, "GET", `/api/stays/${stayId}`);
    const left = Date.parse(view.expiresAt) - Date.now();
    // The fixture hold is about 20 minutes, as on staging.
    expect(left).toBeGreaterThan(18 * 60_000);
    expect(left).toBeLessThan(21 * 60_000);
    const badge = page.locator('[data-part="details"] [data-slot="hold-badge"]');
    await expect(badge).toBeVisible();
    await page.clock.fastForward(left - 4 * 60_000);
    await expect(badge).toHaveText(/^Held until \d\d:\d\d, \d minutes? left$/);
    await page.clock.fastForward(5 * 60_000);
    await expect(page.getByRole("heading", { level: 1, name: "The hold has lapsed Your room is no longer held" })).toBeVisible();
    await expect(page.getByText("Ada")).toHaveCount(0);
  });

  test("one mutation at a time: a second press while saving starts nothing", async ({ page }) => {
    await open(page, "witching-hour");
    const stayId = await toLedger(page, TRIALS.happy);
    await fillLead(page);
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "GET" && r.url().includes(`/api/stays/${stayId}`)) writes.push(new URL(r.url()).pathname.split("/").pop() ?? "");
    });
    // The first travelers request is held until both retries have been pressed, however slow the runner is.
    const held = await holdFirstRequest(page, `**/api/stays/${stayId}/travelers`);
    await pressContinue(page);
    await held.intercepted;
    await pressContinue(page, { force: true });
    await pressContinue(page, { force: true });
    held.release();
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    // One run: the travelers, the contact and the price check, once each.
    expect(writes).toEqual(["travelers", "contact", "prebook"]);
  });

  // Signed in blood (UI redesign R07.8.4): a thumb held for about 900 ms signs, an early release signs nothing, and
  // Enter signs at once. The unit tests cover the gate's clock; this is the real pointer in the real page.
  test("hold to sign with the pointer: an early release signs nothing, a full hold goes on to payment", async ({ page }) => {
    await open(page, "witching-hour");
    const stayId = await toLedger(page, TRIALS.happy);
    await fillLead(page);
    const sign = continueButton(page);
    await expect(sign).toHaveAccessibleDescription("Hold to sign, or press Enter or Space");
    // The real pointer needs the button on screen.
    await sign.scrollIntoViewIfNeeded();
    const box = await sign.boundingBox();
    if (box === null) throw new Error("the sign button has no box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(sign).toHaveAttribute("data-holding", "");
    await page.waitForTimeout(300);
    await page.mouse.up();
    await page.waitForTimeout(1200);
    await expect(page).toHaveURL(new RegExp(`/ledger/${stayId}$`));
    await page.mouse.down();
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`), { timeout: 5000 });
    await page.mouse.up();
    await expect(paymentHeading(page)).toBeFocused();
  });

  // Hands on the glass (UI redesign R07.7): the cover is aria-hidden and inert, never takes focus, and is gone within
  // its cap; the route changed at once, and focus is on the payment page's heading.
  test("hands on the glass cover the step to payment and never take focus", async ({ page }) => {
    await open(page, "witching-hour");
    const stayId = await toLedger(page, TRIALS.happy);
    await fillLead(page);
    await pressContinue(page);
    const cover = page.locator('[data-slot="page-turn"]');
    await expect(cover).toBeAttached({ timeout: 8000 });
    await expect(cover).toHaveAttribute("aria-hidden", "true");
    await expect(cover).toHaveAttribute("inert", "");
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    await expect(cover.locator("button, a, input, select, textarea, [tabindex]")).toHaveCount(0);
    await expect(cover).toHaveCount(0, { timeout: 4000 });
    await expect(paymentHeading(page)).toBeFocused();
  });

  test("reduced motion: the step to payment is a cut, with no cover", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "witching-hour");
    const stayId = await toLedger(page, TRIALS.happy);
    await fillLead(page);
    await pressContinue(page);
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    await expect(page.locator('[data-slot="page-turn"]')).toHaveCount(0);
  });

  test("Lights On keeps the plain Continue button: one click goes on to payment", async ({ page }) => {
    await open(page, "lights-on");
    const stayId = await toLedger(page, TRIALS.happy);
    await fillLead(page);
    await expect(page.getByRole("button", { name: "Continue to payment", exact: true })).toBeVisible();
    await expect(page.locator('[data-slot="blood-echo"], canvas')).toHaveCount(0);
    await pressContinue(page);
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
  });

  test("reduced motion: nothing runs on the ledger", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "witching-hour");
    await toLedger(page, TRIALS.happy);
    // Valid entries draw the pen stroke and an empty save marks errors: neither may animate under reduced motion.
    await fillLead(page);
    await line(page, "lead.email").locator("input").fill("");
    await pressContinue(page);
    await expect(line(page, "lead.email").locator("input")).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(400);
    const running = await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().duration ?? 0) !== 0).length,
    );
    expect(running).toBe(0);
  });
});

// Every stay page state with axe, at each fright level and at 1440x900 and 390x844: the ledger (empty, marked,
// filled), the price dialog and banner, the payment page, the lapse page and the gate's not-found notice.
test.describe("Stay pages with axe", () => {
  test.describe.configure({ timeout: 90_000 });
  for (const level of FRIGHT_LEVELS) {
    for (const size of Object.keys(SIZES) as Size[]) {
      test(`${level} at ${SIZES[size].width}x${SIZES[size].height}`, async ({ page }) => {
        await open(page, level, size);
        const check = async (state: string) => expect(await axe(page), state).toEqual([]);

        await toLedger(page, TRIALS.happy);
        await expect(line(page, "lead.given")).toBeVisible();
        await check("ledger");
        await pressContinue(page);
        await expect(line(page, "lead.given").locator("input")).toHaveAttribute("aria-invalid", "true");
        await check("ledger with errors");
        await fillLead(page);
        await check("ledger filled");
        if (size === "narrow") {
          await button(page, "Stay details").click();
          await check("stay details open");
        }

        await toLedger(page, "nd-fixture-offer-cart-price");
        await expect(page.getByRole("alertdialog", { name: "The price has shifted" })).toBeVisible();
        await check("price dialog");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("region", { name: "Price change" })).toBeVisible();
        await check("price banner");

        const ready = await toPrebook(page, TRIALS.happy);
        await page.goto(`/payment/${ready.stayId}`);
        await expect(payButton(page)).toBeVisible();
        await check("payment");

        const slipped = await toPrebook(page, "nd-fixture-offer-slips");
        await page.goto(`/payment/${slipped.stayId}`);
        await expect(page.getByRole("heading", { level: 1, name: /^This room slipped away/ })).toBeVisible();
        await check("lapse");

        await page.goto("/ledger/0b6f3c2e-7d41-4a8e-9c55-2f1e8d7a6b90");
        await expect(page.getByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeVisible();
        await check("not found");
      });
    }
  }
});
