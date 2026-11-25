import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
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
    await expect(page.getByRole("region", { name: "Your party" }).getByRole("listitem")).toHaveText(["With Adult 2"]);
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
    // A real thumb press (amended 2026-11-22, owner feedback): the print presses in where the pointer went down.
    const press = sign.locator('[data-slot="thumb-press"]');
    await expect(press).toHaveAttribute("data-phase", "pressing");
    const centre = await press.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    expect(Math.abs(centre.x - x)).toBeLessThan(3);
    expect(Math.abs(centre.y - y)).toBeLessThan(3);
    // Kept short, so a loaded machine still releases before the ~900 ms hold signs.
    await page.waitForTimeout(150);
    // Partway through the hold the blood has spread part of the way from the core (it grows linearly to 80%), not inked
    // the whole print at once.
    const radius = await press
      .locator('[data-part="press-blood"]')
      .evaluate((el) => Number(/circle\(([\d.]+)%/.exec(getComputedStyle(el).clipPath)?.[1] ?? Number.NaN));
    expect(radius).toBeGreaterThan(0.5);
    expect(radius).toBeLessThan(76);
    // The pointer is over the button the whole hold, and still the drawn print stays stepped back under the thumb.
    await expect.poll(() => sign.locator('svg[data-part="sign-thumb"]').evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    await page.mouse.up();
    // Lifted early: the thumb takes its print with it and nothing is signed.
    await expect(press).toHaveAttribute("data-phase", "lifted");
    await page.waitForTimeout(1200);
    await expect(page).toHaveURL(new RegExp(`/ledger/${stayId}$`));
    // Held to the end: the thumb leaves its print, smudged, on the sheet as the signature.
    const held = await holdFirstRequest(page, `**/api/stays/${stayId}/prebook`);
    await page.mouse.down();
    await held.intercepted;
    await expect(press).toHaveAttribute("data-phase", "signed");
    await page.mouse.up();
    await expect(press).toHaveAttribute("data-phase", "signed");
    held.release();
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`), { timeout: 5000 });
    await expect(paymentHeading(page)).toBeFocused();
  });

  // The desk's seal on the payment sheet (amended 2026-11-22, owner feedback): on the narrowest phone the wax goes under
  // the scrawl instead of past the paper's edge, and the scrawl keeps the size its drips are placed on.
  test("the sealed countersignature stays on the sheet at 320 px", async ({ page }) => {
    await open(page, "witching-hour", "narrow");
    const stayId = await toLedger(page, TRIALS.happy);
    await fillLead(page);
    await pressContinue(page);
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    await page.setViewportSize({ width: 320, height: 720 });
    const sheet = page.locator('[data-slot="payment-page"] [data-part="sheet"]');
    const seal = sheet.locator('[data-slot="desk-seal"]');
    await seal.scrollIntoViewIfNeeded();
    const edge = await sheet.evaluate((el) => el.getBoundingClientRect().right);
    for (const part of ['[data-part="seal-mark"]', '[data-part="wax-seal"]']) {
      const right = await seal.locator(part).evaluate((el) => el.getBoundingClientRect().right);
      expect(right, part).toBeLessThanOrEqual(edge);
    }
    expect(await seal.locator('[data-part="seal-mark"]').evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(95);
  });

  // The press follows what a touch screen reports: the contact's size and its pressure (PointerEvent.width, height and
  // pressure). A synthetic touch with a broad contact and a firm press makes a larger, deeper print than the mouse does.
  test("a touch press is as wide as the contact and as deep as the pressure the device reports", async ({ page }) => {
    await open(page, "witching-hour");
    await toLedger(page, TRIALS.happy);
    await fillLead(page);
    const sign = continueButton(page);
    await sign.scrollIntoViewIfNeeded();
    const box = await sign.boundingBox();
    if (box === null) throw new Error("the sign button has no box");
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 3 };
    const touch = { pointerId: 41, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true, button: 0, buttons: 1, ...at };
    await sign.dispatchEvent("pointerdown", { ...touch, width: 48, height: 56, pressure: 0.9 });
    const press = sign.locator('[data-slot="thumb-press"]');
    await expect(press).toHaveAttribute("data-phase", "pressing");
    expect(await press.evaluate((el) => el.style.getPropertyValue("--press-size"))).toBe("73px");
    expect(await press.evaluate((el) => el.style.getPropertyValue("--press-depth"))).toBe("0.9");
    // The paper dents: the hollow under a firm press is dark.
    expect(Number(await press.locator('[data-part="dent"]').evaluate((el) => getComputedStyle(el).opacity))).toBeGreaterThan(0.2);
    await sign.dispatchEvent("pointermove", { ...touch, width: 48, height: 56, pressure: 0.4 });
    expect(await press.evaluate((el) => el.style.getPropertyValue("--press-depth"))).toBe("0.4");
    await sign.dispatchEvent("pointercancel", { ...touch, buttons: 0 });
    await expect(press).toHaveAttribute("data-phase", "lifted");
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

  // Amended 2026-11-22 (owner ruling): Lights On, not the OS reduced-motion setting, is what stops the motion.
  test("Lights On: the step to payment is a cut, with no cover", async ({ page }) => {
    await open(page, "lights-on");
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

  test("Lights On: nothing runs on the ledger", async ({ page }) => {
    await open(page, "lights-on");
    await toLedger(page, TRIALS.happy);
    // Valid entries draw the pen stroke and an empty save marks errors: neither may animate at Lights On.
    await fillLead(page);
    await line(page, "lead.email").locator("input").fill("");
    await pressContinue(page);
    await expect(line(page, "lead.email").locator("input")).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(400);
    const running = await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().duration ?? 0) !== 0).length,
    );
    expect(running).toBe(0);
    // Still blood and no drips: the echoes are dried and there is no canvas to run them on.
    await expect(page.locator('[data-slot="ledger"] canvas')).toHaveCount(0);
    await expect(page.locator('[data-slot="ledger"] [data-slot="blood-echo"]:not([data-dry])')).toHaveCount(0);
  });
});

// The contract sheet (the owner's pick "Signed in blood", amended 2026-11-22, ledger and payment layout): one parchment
// sheet headed Terms of residence, a sentence of contract, entries (a label on the left, the value on a rule to its
// right, written in blood at Witching Hour), a thumbprint at the foot, and errors as dried-brown margin notes.
test.describe("The contract sheet", () => {
  const TRANSPARENT = /^rgba\(0, 0, 0, 0\)$|^transparent$/;
  const sheetOf = (page: Page) => page.locator('[data-slot="ledger"] [data-part="sheet"]');
  const css = (locator: Locator, prop: string) => locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
  const box = async (locator: Locator) => {
    const b = await locator.boundingBox();
    if (b === null) throw new Error("no box");
    return b;
  };

  for (const size of ["wide", "narrow"] as const) {
    test(`Witching Hour at ${size}: the heading, the sentence, entries on rules in blood, the thumb at the foot`, async ({ page }) => {
      await open(page, "witching-hour", size);
      await toLedger(page, TRIALS.happy);
      await fillLead(page);
      const sheet = sheetOf(page);
      // One sheet; its heading in small capitals over a heavy ink rule.
      await expect(sheet).toHaveCount(1);
      const heading = sheet.getByRole("heading", { level: 2, name: "Terms of residence Guest details" });
      await expect(heading).toBeVisible();
      expect(await css(heading, "border-bottom-width")).toBe("3px");
      expect(await css(heading.locator('[data-slot="costume-name"]'), "text-transform")).toBe("uppercase");
      // The sentence of contract, from the held stay's real room, hotel and nights.
      await expect(sheet.locator('[data-part="terms-clause"]')).toHaveText(
        "The undersigned takes Trial Twin at The Trial Rooms for two nights and agrees to the house rules, which are few and are enforced.",
      );
      // Entries: Name, Letters to, With. Each is a two-column row: the label left of the value, the value on a 1px ink rule.
      const rows = sheet.locator('[data-part="entry"]');
      await expect(rows).toHaveCount(3);
      await expect(rows.locator('[data-part="entry-label"]')).toHaveText(["Name", "Letters to", "With"]);
      for (const [i, row] of (await rows.all()).entries()) {
        const label = await box(row.locator('[data-part="entry-label"]'));
        const value = await box(row.locator(i === 2 ? '[data-part="entry-value"]' : '[data-part="ink"]').first());
        expect(label.x + label.width, `entry ${i}: the label is left of the value`).toBeLessThanOrEqual(value.x + 1);
        if (i < 2) expect(await css(row.locator('[data-part="ink"]').first(), "border-bottom-width")).toBe("1px");
      }
      // No boxed form chrome: the real controls have no border and no fill, and sit on the sheet.
      for (const key of ["lead.given", "lead.family", "lead.email"]) {
        const input = line(page, key).locator("input");
        expect(await css(input, "border-top-width")).toBe("0px");
        expect(await css(input, "background-color")).toMatch(TRANSPARENT);
        // The control is still the real, focusable input; its own glyphs are clear, the blood echo draws what was typed.
        expect(await css(input, "color")).toMatch(TRANSPARENT);
        await input.focus();
        await expect(input).toBeFocused();
      }
      const name = line(page, "lead.given");
      const echo = name.locator('[data-slot="blood-echo"] [data-part="text"]');
      await expect(echo).toHaveText("Ada");
      expect(await css(echo, "color")).toMatch(/^rgb\((217, 24, 34|125, 11, 16)\)$/);
      // The guest's name is signed in the blood script (amended 2026-11-22, owner feedback): one weight, never synthesised.
      expect(await css(echo, "font-family")).toMatch(/^"Night Desk Blood Script"/);
      expect(await css(echo, "font-weight")).toBe("400");
      expect(await css(name.locator("input"), "font-family")).toBe(await css(echo, "font-family"));
      await expect(name.locator('[data-slot="blood-echo"]')).toHaveAttribute("aria-hidden", "true");
      // The foot: the thumbprint to sign, below every entry, with its words beside it.
      const sign = continueButton(page);
      await sign.scrollIntoViewIfNeeded();
      await expect(sign).toHaveAttribute("data-sign", "");
      await expect(sign.locator('svg[data-part="sign-thumb"] path')).not.toHaveCount(0);
      await expect(page.locator('[data-part="sign-prompt"]')).toHaveText("Press and hold your thumb here to sign and go to payment");
      const last = await box(rows.last());
      const foot = await box(sign);
      expect(foot.y).toBeGreaterThanOrEqual(last.y + last.height);
      // Money, dates and terms are never in blood: the summary beside or above the sheet has no echo.
      await expect(page.locator('[data-slot="stay-summary"] [data-slot="blood-echo"], [data-slot="stay-summary"] canvas')).toHaveCount(0);
      // The page does not scroll sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });

    test(`Witching Hour at ${size}: an error is a dried-brown margin note under its entry, not red text under a box`, async ({ page }) => {
      await open(page, "witching-hour", size);
      await toLedger(page, TRIALS.happy);
      await pressContinue(page);
      const notes = sheetOf(page).locator('[data-part="error"]');
      await expect(notes).toHaveCount(4);
      for (const note of await notes.all()) {
        const colour = await css(note, "color");
        // Not the error ember and not the wet blood: the dried colour, with a bar on its inner edge.
        expect(colour).not.toBe("rgb(232, 131, 79)");
        expect(colour).not.toBe("rgb(217, 24, 34)");
        expect(await css(note, "border-inline-start-width")).toBe("3px");
        expect(await css(note, "font-style")).toBe("italic");
      }
      // It hangs out into the label column (the margin) and sits under the entry's rule.
      const email = line(page, "lead.email");
      const note = await box(email.locator('[data-part="error"]'));
      const rule = await box(email.locator('[data-part="ink"]'));
      const label = await box(sheetOf(page).locator('[data-entry="email"] [data-part="entry-label"]'));
      expect(note.x).toBeLessThanOrEqual(label.x + 1);
      expect(note.y).toBeGreaterThanOrEqual(rule.y + rule.height);
      await expect(email.locator("input")).toHaveAttribute("aria-invalid", "true");
      await expect(email.locator("input")).toHaveAccessibleDescription(/Email address - enter this detail\./);
    });
  }

  test("Lights On: the same sheet in plain ink, with no blood, no drips and one plain Continue button", async ({ page }) => {
    await open(page, "lights-on");
    await toLedger(page, TRIALS.happy);
    await fillLead(page);
    const sheet = sheetOf(page);
    await expect(sheet.getByRole("heading", { level: 2, name: "Terms of residence Guest details" })).toBeVisible();
    await expect(sheet.locator('[data-part="terms-clause"]')).toBeVisible();
    await expect(sheet.locator('[data-part="entry"]')).toHaveCount(3);
    await expect(sheet.locator('[data-slot="blood-echo"], [data-slot="blood-underline"], canvas')).toHaveCount(0);
    // The control's own ink text is the entry here: visible, not clear.
    const input = line(page, "lead.given").locator("input");
    expect(await css(input, "color")).not.toMatch(TRANSPARENT);
    expect(await css(input, "border-top-width")).toBe("0px");
    await expect(continueButton(page)).not.toHaveAttribute("data-sign", "");
  });
});

// The same sheet on the payment page, countersigned (amended 2026-11-22): the guest's entries in dried blood, then the
// money, dates and terms in plain type, and the guest's thumbprint beside the desk's countersignature. Pay is live (test-balance).
test.describe("The contract sheet, countersigned", () => {
  const css = (locator: Locator, prop: string) => locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
  const box = async (locator: Locator) => {
    const b = await locator.boundingBox();
    if (b === null) throw new Error("no box");
    return b;
  };

  for (const size of ["wide", "narrow"] as const) {
    test(`Witching Hour at ${size}: the entries dried in blood, the money in ink, the thumbprint beside the countersignature`, async ({ page }) => {
      await open(page, "witching-hour", size);
      const ready = await toPrebook(page, TRIALS.happy);
      await page.goto(`/payment/${ready.stayId}`);
      await expect(payButton(page)).toBeVisible();
      const sheet = page.locator('[data-slot="payment-page"] [data-part="sheet"]');
      await expect(sheet.getByRole("heading", { level: 2, name: "The book of accounts Your stay and its price" })).toBeVisible();
      await expect(sheet.locator('[data-part="terms-clause"]')).toContainText("Ada Lantern takes Trial Twin at The Trial Rooms for two nights");
      await expect(sheet.locator('[data-part="entry-label"]')).toContainText(["Name", "Letters to"]);
      const name = sheet.locator('[data-entry="name"] [data-part="entry-value"]');
      await expect(name).toHaveText("Ada Lantern");
      // Dried blood, a heavy display hand, on a 1px ink rule; the label is in the left column.
      expect(await css(name, "color")).toBe("rgb(125, 11, 16)");
      expect(await css(name, "border-bottom-width")).toBe("1px");
      const label = await box(sheet.locator('[data-entry="name"] [data-part="entry-label"]'));
      const value = await box(name);
      expect(label.x + label.width).toBeLessThanOrEqual(value.x + 1);
      // Money, dates and terms are in ink.
      for (const money of await sheet.locator('[data-part="tot"] b').all()) expect(await css(money, "color")).toBe("rgb(29, 19, 11)");
      for (const fact of await sheet.locator('[data-part="facts"] dd').all()) expect(await css(fact, "color")).toBe("rgb(29, 19, 11)");
      // The foot: the thumbprint, then the desk's countersignature beside it, on the same row.
      const print = sheet.locator('svg[data-part="signed-thumb"]');
      const desk = sheet.locator('[data-part="countersign-line"]');
      await print.scrollIntoViewIfNeeded();
      await expect(desk).toHaveText("Countersigned by the night desk");
      const [p, d] = [await box(print), await box(desk)];
      expect(p.x + p.width).toBeLessThanOrEqual(d.x + 1);
      // Beside it: the two share a row, so their vertical spans overlap.
      expect(d.y).toBeLessThanOrEqual(p.y + p.height);
      expect(d.y + d.height).toBeGreaterThanOrEqual(p.y);
      // Pay is live (the e2e Worker runs test-balance), with its note that a press accepts the terms.
      await expect(payButton(page)).not.toHaveAttribute("aria-disabled", "true");
      await expect(payButton(page)).toHaveAccessibleDescription("Pressing Pay accepts the cancellation terms shown above.");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }

  test("Lights On: the same sheet in plain ink, the countersignature as words, nothing drawn", async ({ page }) => {
    await open(page, "lights-on");
    const ready = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${ready.stayId}`);
    await expect(payButton(page)).toBeVisible();
    const sheet = page.locator('[data-slot="payment-page"] [data-part="sheet"]');
    await expect(sheet.getByRole("heading", { level: 2, name: "The book of accounts Your stay and its price" })).toBeVisible();
    await expect(sheet.locator('[data-entry="name"] [data-part="entry-value"]')).toHaveText("Ada Lantern");
    expect(await css(sheet.locator('[data-entry="name"] [data-part="entry-value"]'), "color")).toBe("rgb(29, 19, 11)");
    await expect(sheet.getByText("Countersigned by the night desk")).toBeVisible();
    await expect(sheet.locator('[data-part="countersign"] svg')).toHaveCount(0);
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
