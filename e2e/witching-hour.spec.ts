import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { TRIALS, iso, ledgerHeading, open, paymentHeading, toLedger, toPrebook } from "./stay-support";

// Witching Hour against Lights On (amended 2026-11-21, owner UAT: D11, R02.3.11, R02.3.12), fixture mode. Each
// page shows its Witching Hour touches at Witching Hour and none at Lights On; moving the lamp on the brand
// changes the page within two seconds without a reload; and under reduced motion every Witching Hour movement
// is paused.

const QUERY = new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" }).toString();
const WITCHING_ANIMATIONS = ["nd-witching-gutter", "hall-lamp-dies"];

/** A computed property of an element's pseudo-element. */
function pseudo(page: Page, selector: string, which: "::before" | "::after", prop: string): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate((el, [w, p]) => getComputedStyle(el, w).getPropertyValue(p as string), [which, prop] as const);
}

/** The play state of every Witching Hour animation on the page, pseudo-elements included. */
function witchingAnimations(page: Page): Promise<Array<{ name: string; state: string }>> {
  return page.evaluate(
    (names) =>
      document
        .getAnimations()
        .filter((a): a is CSSAnimation => a instanceof CSSAnimation && names.includes(a.animationName))
        .map((a) => ({ name: a.animationName, state: a.playState })),
    WITCHING_ANIMATIONS,
  );
}

/**
 * A lamp change shows within two seconds: the fade has visibly begun by then. It then settles at its end; under
 * a loaded test machine frames come slowly, so the settled value gets longer.
 */
async function settles(page: Page, selector: string, which: "::before" | "::after", end: 0 | 1) {
  const opacity = async () => Number(await pseudo(page, selector, which, "opacity"));
  // Begun: the opacity has moved, or its transition is running (a starved machine may not have painted yet).
  const begun = async () =>
    (await opacity()) !== 1 - end ||
    (await page
      .locator(selector)
      .first()
      .evaluate(
        (el, w) =>
          el
            .getAnimations({ subtree: true })
            .some((a) => a instanceof CSSTransition && a.transitionProperty === "opacity" && (a.effect as KeyframeEffect | null)?.pseudoElement === w),
        which,
      ));
  await expect.poll(begun, { timeout: 2000 }).toBe(true);
  await expect.poll(opacity, { timeout: 15_000 }).toBe(end);
}

const main = (page: Page) => page.locator('[data-shell="main"]');
// The lamp on the dot of the i in the brand: "Lights on, plain list" while at Witching Hour, "Lights off, the
// hall" while at Lights On.
const toLightsOn = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Lights on, plain list" });
const toWitchingHour = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Lights off, the hall" });

async function toResults(page: Page) {
  await page.goto(`/results?${QUERY}`);
  await expect(page.locator('[data-slot="brass-plate"]')).toContainText("found", { timeout: 20_000 });
  await expect(page.locator('[data-slot="hall"] [data-part="figure"]')).toBeAttached();
}

async function toProperty(page: Page) {
  await page.goto(`/hotel/nd-h-1001?${QUERY}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-slot="room-door"]')).toBeAttached();
}

async function toLedgerPage(page: Page) {
  await toLedger(page, TRIALS.happy);
  await expect(ledgerHeading(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-slot="ledger"] [data-part="sheet"]')).toBeVisible();
}

async function toPaymentPage(page: Page) {
  const view = await toPrebook(page, TRIALS.happy);
  await page.goto(`/payment/${view.stayId}`);
  await expect(paymentHeading(page)).toBeVisible({ timeout: 20_000 });
}

test.describe("Witching Hour differs from Lights On", () => {
  // Each test walks a whole stay or waits out a creep; give a loaded machine room.
  test.describe.configure({ timeout: 90_000 });

  test("the hall: a figure with lit eyes, a lamp that dies and a deeper dark at Witching Hour, a plain list at Lights On", async ({ page }) => {
    await open(page, "witching-hour");
    await toResults(page);
    await expect(main(page)).toHaveAttribute("data-scenery", "changing");
    await expect(page.locator('[data-slot="hall"] [data-part="dying-lamp"]')).toHaveCount(1);
    await expect(page.locator('[data-slot="hall"] [data-part="figure-eyes"] circle')).toHaveCount(2);
    await settles(page, '[data-slot="hall"] > [data-part="vignette"]', "::after", 1);
    const running = await witchingAnimations(page);
    expect(running.map((a) => a.name)).toContain("hall-lamp-dies");
    expect(running.every((a) => a.state !== "paused")).toBe(true);

    // The lamp, without a reload: the change shows within two seconds. Lights On is the plain list, with no
    // hall and none of the Witching Hour touches.
    await toLightsOn(page).click();
    await expect(main(page)).toHaveAttribute("data-scenery", "none", { timeout: 2000 });
    await expect(page.locator('[data-slot="results"]')).toHaveAttribute("data-presentation", "list", { timeout: 2000 });
    await expect(page.locator('[data-slot="hall"]')).toHaveCount(0, { timeout: 2000 });
    await expect(page.locator('[data-slot="hall"] [data-part="dying-lamp"]')).toHaveCount(0);
    await expect(page.locator('[data-slot="hall"] [data-part="figure-eyes"]')).toHaveCount(0);
    expect(await witchingAnimations(page)).toEqual([]);

    // And back: the hall returns, with its Witching Hour touches, again without a reload.
    await toWitchingHour(page).click();
    await expect(main(page)).toHaveAttribute("data-scenery", "changing", { timeout: 2000 });
    await expect(page.locator('[data-slot="hall"] [data-part="dying-lamp"]')).toHaveCount(1, { timeout: 2000 });
    await expect(page.locator('[data-slot="hall"] [data-part="figure-eyes"] circle')).toHaveCount(2);
    await settles(page, '[data-slot="hall"] > [data-part="vignette"]', "::after", 1);
  });

  test("the room door: a darker edge, a guttering glow and a deeper grade at Witching Hour only", async ({ page }) => {
    await open(page, "lights-on");
    await toProperty(page);
    const door = '[data-slot="room-door"]';
    expect(await pseudo(page, door, "::before", "opacity")).toBe("0");
    expect(await pseudo(page, door, "::after", "opacity")).toBe("0");
    expect(await witchingAnimations(page)).toEqual([]);

    await toWitchingHour(page).click();
    await settles(page, door, "::before", 1);
    await settles(page, door, "::after", 1);
    expect(await pseudo(page, door, "::after", "animation-name")).toBe("nd-witching-gutter");
    expect((await witchingAnimations(page)).some((a) => a.state === "running")).toBe(true);
    const photo = page.locator('[data-slot="photo-viewer"] [data-part="photo"] img, [data-slot="photo-mosaic"] [data-part="tile"] img').first();
    if ((await photo.count()) > 0) {
      await expect.poll(() => photo.evaluate((el) => getComputedStyle(el).filter)).toContain("saturate(0.7)");
    }

    await toLightsOn(page).click();
    await settles(page, door, "::before", 0);
    await settles(page, door, "::after", 0);
    expect(await pseudo(page, door, "::after", "animation-name")).toBe("none");
  });

  for (const [name, goTo, sheet] of [
    ["the ledger", toLedgerPage, '[data-slot="ledger"] [data-part="sheet"]'],
    ["the payment page", toPaymentPage, '[data-slot="payment-page"] [data-part="sheet"]'],
  ] as const) {
    test(`${name}: a guttering scene, a slipped plate and scratched, aged paper at Witching Hour only`, async ({ page }) => {
      await open(page, "witching-hour");
      await goTo(page);
      await expect(main(page)).toHaveAttribute("data-scenery", "changing");
      const scene = '[data-slot="stay-scene"]';
      await settles(page, scene, "::before", 1);
      await settles(page, scene, "::after", 1);
      expect(await pseudo(page, scene, "::after", "animation-name")).toBe("nd-witching-gutter");
      expect(await pseudo(page, sheet, "::after", "content")).toBe('""');
      expect(await page.locator(sheet).evaluate((el) => getComputedStyle(el).boxShadow)).toContain("inset");
      // Still typeset: nothing raked on these pages at any level.
      await expect(page.locator('[data-slot="raked"]')).toHaveCount(0);
      // The scratches sit in the sheet's right margin, clear of its content box.
      const clear = await page.locator(sheet).evaluate((el) => {
        const pad = Number.parseFloat(getComputedStyle(el).paddingInlineEnd);
        const after = getComputedStyle(el, "::after");
        return { pad, reach: Number.parseFloat(after.insetInlineEnd) + Number.parseFloat(after.inlineSize) };
      });
      expect(clear.reach).toBeLessThanOrEqual(clear.pad);

      await toLightsOn(page).click();
      await expect(main(page)).toHaveAttribute("data-scenery", "none");
      await settles(page, scene, "::before", 0);
      await settles(page, scene, "::after", 0);
      expect(await pseudo(page, scene, "::after", "animation-name")).toBe("none");
      expect(await pseudo(page, sheet, "::after", "content")).toBe("none");
      expect(await page.locator(sheet).evaluate((el) => getComputedStyle(el).boxShadow)).not.toContain("inset");
    });
  }
});

test.describe("Witching Hour under reduced motion", () => {
  test.describe.configure({ timeout: 90_000 });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "witching-hour");
  });

  test("the hall keeps its still parts and moves nothing: the lamp stays lit, the figure never creeps", async ({ page }) => {
    await toResults(page);
    await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
    // The lamp is there and lit, with no animation to run.
    await expect(page.locator('[data-slot="hall"] [data-part="dying-lamp"]')).toHaveAttribute("data-still", "");
    expect(await pseudo(page, '[data-slot="hall"] [data-part="dying-lamp"]', "::after", "opacity")).toBe("1");
    expect((await witchingAnimations(page)).filter((a) => a.state === "running")).toEqual([]);
    const figure = () => page.locator('[data-slot="hall"] [data-part="figure"]').evaluate((el) => (el as HTMLElement).style.getPropertyValue("--figure"));
    const start = await figure();
    // Longer than the creep's idle wait (4.5 s) and its dip.
    await page.waitForTimeout(6500);
    await expect(page.locator('[data-slot="hall"]')).not.toHaveAttribute("data-creeping");
    await expect(page.locator('[data-slot="hall"] [data-part="dip"]')).not.toHaveAttribute("data-dip");
    expect(await figure()).toBe(start);
    expect((await witchingAnimations(page)).filter((a) => a.state === "running")).toEqual([]);
  });

  for (const [name, goTo] of [
    ["the room door", toProperty],
    ["the ledger", toLedgerPage],
    ["the payment page", toPaymentPage],
  ] as const) {
    test(`${name}: the glow does not gutter`, async ({ page }) => {
      await goTo(page);
      await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
      const animations = await witchingAnimations(page);
      expect(animations.map((a) => a.name)).toContain("nd-witching-gutter");
      expect(animations.filter((a) => a.state === "running")).toEqual([]);
      // A lamp change is made at once: no fade to wait for under reduced motion.
      const scene = name === "the room door" ? '[data-slot="room-door"]' : '[data-slot="stay-scene"]';
      expect(await pseudo(page, scene, "::before", "opacity")).toBe("1");
      await toLightsOn(page).click();
      await expect(main(page)).toHaveAttribute("data-scenery", "none");
      expect(await pseudo(page, scene, "::before", "opacity")).toBe("0");
      expect(await pseudo(page, scene, "::after", "opacity")).toBe("0");
    });
  }
});
