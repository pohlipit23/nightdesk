import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Locator, Page, TestInfo } from "@playwright/test";
import type { FrightLevel } from "../src/theme/tokens";
import { TRIALS, axe, knockForTrials, open, openTrialsDoor } from "./stay-support";

// The last free minute (spec last-free-minute; reworked 2026-12-03, owner): a read-only clock in the selected key's
// terms, which stand in their own area of the room door. It names the last free minute and the fee after it, and
// "Take this key" (which accepts the terms) strikes it. The browser clock is held by the test, and every expected
// date and fee is derived from that time and the offer the page loaded, never typed in from the fixture.

/** The browser's time for the room flow: before the trial offer's first fee change, whatever today is. */
const CONTROLLED = Date.parse("2026-12-05T10:00:00Z");
const MINUTE = 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TAKE = "Take this key, reserve this room";

interface LoadedOffer {
  id: string;
  total: { amount: number; currency: string };
  cancellations: { from: string; to: string | null; fee: { amount: number; currency: string } }[];
}

/** "8 Dec 2026, 17:59 UTC" for an instant, as the readout writes a time whose terms are all in UTC. */
function utc(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

/** "USD 100": whole units, as the room door shows money. */
function whole(m: { amount: number; currency: string }): string {
  return `${m.currency}\u00a0${Math.round(m.amount / 100)}`;
}

/** The first fee rise after `now` in the loaded terms, the fee before it and the fee from it. */
function firstRise(offer: LoadedOffer, now: number) {
  const steps = [...offer.cancellations].sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
  const covering = (t: number) => steps.find((s) => Date.parse(s.from) <= t && (s.to === null || t < Date.parse(s.to)));
  const rise = steps.map((s) => Date.parse(s.from)).find((t) => t > now && covering(t)?.fee.amount !== covering(t - 1)?.fee.amount);
  if (rise === undefined) throw new Error("the loaded offer has no fee change after the controlled time");
  return { at: rise, before: covering(rise - MINUTE)!.fee, after: covering(rise)!.fee };
}

const clock = (page: Page) => page.getByRole("tabpanel").locator('[data-slot="fee-clock"]');
const readout = (page: Page, part: "time" | "fee") => clock(page).locator(`[data-part="${part}"]`);
const take = (page: Page) => page.getByRole("tabpanel").getByRole("button", { name: TAKE });

/** Search, the hall, the trials door and the Trial Twin's key in hand, with the browser clock held. Returns the loaded offer. */
async function roomWithKey(page: Page, level: FrightLevel, size: "wide" | "narrow" = "wide"): Promise<LoadedOffer> {
  await open(page, level, size);
  await page.clock.install({ time: CONTROLLED });
  const offers: LoadedOffer[] = [];
  page.on("response", async (r) => {
    if (!/\/api\/search\/[^/]+\/rooms/.test(r.url()) || r.status() !== 200) return;
    try {
      const body = (await r.json()) as { data: { offers: LoadedOffer[] } };
      offers.push(...body.data.offers);
    } catch {
      // A body the page abandoned: the next read has the same offers.
    }
  });
  await knockForTrials(page);
  await openTrialsDoor(page);
  await takeTrialKey(page, "Trial Twin");
  await expect(clock(page)).toBeVisible();
  const offer = offers.findLast((o) => o.id === TRIALS.happy);
  expect(offer, "the rooms response carries the trial offer").toBeDefined();
  return offer!;
}

async function takeTrialKey(page: Page, room: string) {
  await page.getByRole("tab", { name: new RegExp(`^${room.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, sleeps `) }).click();
  const key = page.getByRole("tabpanel").locator('[data-slot="listbox-item"][data-part="key"]:not([aria-disabled="true"])').first();
  await key.click();
  await expect(key.locator('[data-part="state"]')).toHaveText("in your hand");
}

/** Holds the stay request for a moment, so the strike can be seen and photographed before the page turns. */
async function holdStays(page: Page, ms = 1500) {
  await page.route("**/api/stays", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  });
}

interface Strike {
  targets: string[];
  boxes: string[];
  footOpacity: string;
  effectMs: number[];
  stamped: boolean;
}

/**
 * Records, inside the browser, the moment the strike begins: where it landed, the boxes, and its effects' lengths.
 * The watch is in place when this resolves; the returned function waits for the record.
 */
async function watchStrike(page: Page): Promise<() => Promise<Strike>> {
  await page.getByRole("tabpanel").evaluate((p) => {
    const w = window as unknown as { __ndStrike?: Strike };
    delete w.__ndStrike;
    void new Promise<Strike>((resolve) => {
        const boxes = () =>
          ['[data-area="view"]', '[data-slot="room-rates"]', '[data-area="foot"]'].map((s) => {
            const r = p.querySelector(s)?.getBoundingClientRect();
            return r ? [r.x, r.y, r.width, r.height].map(Math.round).join(",") : "none";
          });
        const observer = new MutationObserver(() => {
          const stamped = [...p.querySelectorAll("[data-fee-stamp]")];
          if (stamped.length === 0) return;
          observer.disconnect();
          const foot = p.querySelector('[data-area="foot"]');
          resolve({
            targets: stamped.map((el) => el.getAttribute("data-slot") ?? el.tagName),
            boxes: boxes(),
            footOpacity: foot ? getComputedStyle(foot).opacity : "none",
            effectMs: stamped.flatMap((el) => el.getAnimations({ subtree: true })).map((a) => Number(a.effect?.getComputedTiming().endTime ?? Number.POSITIVE_INFINITY)),
            stamped: p.querySelector('[data-slot="fee-ledger"] [data-part="ink"][data-mode="stamp"]') !== null,
          });
        });
        observer.observe(p, { attributes: true, subtree: true, attributeFilter: ["data-fee-stamp"] });
      }).then((strike) => {
        w.__ndStrike = strike;
      });
  });
  return async () => {
    const handle = await page.waitForFunction(() => (window as unknown as { __ndStrike?: Strike }).__ndStrike);
    return (await handle.jsonValue()) as Strike;
  };
}

const restBoxes = (page: Page) =>
  page.getByRole("tabpanel").evaluate((p) =>
    ['[data-area="view"]', '[data-slot="room-rates"]', '[data-area="foot"]'].map((s) => {
      const r = p.querySelector(s)?.getBoundingClientRect();
      return r ? [r.x, r.y, r.width, r.height].map(Math.round).join(",") : "none";
    }),
  );

async function shot(page: Page, testInfo: TestInfo, name: string, target?: Locator) {
  const path = testInfo.outputPath(`${name}.png`);
  await (target ?? page).screenshot({ path, animations: "disabled" });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.describe("the fee clock on the room door", () => {
  test("stands at the last free minute beside the keys, and Take this key strikes only the terms and proceeds", async ({ page }, testInfo) => {
    const offer = await roomWithKey(page, "witching-hour");
    const rise = firstRise(offer, CONTROLLED);
    await expect(readout(page, "time")).toHaveText(utc(rise.at - MINUTE));
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await expect(clock(page).getByRole("button")).toHaveCount(0);
    // The terms fill the side beside the keys on a wide door.
    const panel = page.getByRole("tabpanel");
    const keys = (await panel.locator('[data-slot="room-rates"]').boundingBox())!;
    const terms = (await panel.locator('[data-area="terms"]').boundingBox())!;
    expect(terms.x).toBeGreaterThanOrEqual(keys.x + keys.width);
    await expect(panel.locator('[data-area="foot"]')).toContainText("Taking this key accepts its cancellation terms.");
    await shot(page, testInfo, "room-door-wide-before");

    await holdStays(page);
    await take(page).scrollIntoViewIfNeeded();
    const rest = await restBoxes(page);
    const strike = await watchStrike(page);
    const created = page.waitForResponse((r) => r.url().endsWith("/api/stays") && r.request().method() === "POST");
    await take(page).click();
    const seen = await strike();
    expect(seen.targets).toEqual(["offer-terms"]);
    expect(seen.boxes).toEqual(rest);
    expect(seen.footOpacity).toBe("1");
    expect(seen.stamped).toBe(true);
    expect(seen.effectMs.length).toBeGreaterThanOrEqual(2);
    for (const ms of seen.effectMs) expect(ms).toBeLessThanOrEqual(1000);
    await page.waitForTimeout(600);
    await shot(page, testInfo, "room-door-wide-after");
    const response = await created;
    expect(response.status()).toBe(201);
    expect((response.request().postDataJSON() as { offerId?: string }).offerId).toBe(TRIALS.happy);
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
  });

  test("reads another key's own terms, and keeps them through a level switch", async ({ page }) => {
    const offer = await roomWithKey(page, "witching-hour");
    const rise = firstRise(offer, CONTROLLED);
    await page.getByRole("button", { name: /^Lights on/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-fright", "lights-on");
    await expect(readout(page, "time")).toHaveText(utc(rise.at - MINUTE));
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await expect(clock(page).locator('[data-slot="clock-face"], [data-slot="fee-ledger"]')).toHaveCount(0);
    await page.getByRole("button", { name: /^Lights off/ }).click();
    await expect(clock(page).locator('[data-slot="clock-face"]')).toHaveCount(1);
    await takeTrialKey(page, "Trial Twin, price rises at the hold");
    await expect(readout(page, "time")).toHaveText(utc(rise.at - MINUTE));
    await expect(clock(page).locator('[data-part="ink"]')).toHaveCount(0);
  });

  test("strikes and proceeds by keyboard alone", async ({ page }) => {
    await roomWithKey(page, "witching-hour");
    await holdStays(page);
    const button = take(page);
    for (let i = 0; i < 80 && !(await button.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
    const strike = await watchStrike(page);
    await page.keyboard.press("Enter");
    expect((await strike()).stamped).toBe(true);
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
  });

  test("plays no cue when the sound is muted", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("nd-sound", "off");
      const w = window as unknown as { __ndSources: number };
      w.__ndSources = 0;
      for (const name of ["createOscillator", "createBufferSource"] as const) {
        const original = AudioContext.prototype[name] as (...args: unknown[]) => unknown;
        (AudioContext.prototype as unknown as Record<string, unknown>)[name] = function (this: AudioContext, ...args: unknown[]) {
          w.__ndSources += 1;
          return original.apply(this, args);
        };
      }
    });
    await roomWithKey(page, "witching-hour");
    await holdStays(page);
    await expect(page.getByRole("banner").getByRole("button", { name: "Sound" })).toHaveAttribute("aria-pressed", "false");
    const before = await page.evaluate(() => (window as unknown as { __ndSources: number }).__ndSources);
    const strike = await watchStrike(page);
    await take(page).click();
    expect((await strike()).stamped).toBe(true);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __ndSources: number }).__ndSources)).toBe(before);
  });

  test("runs no animation and no strike at Lights On, and still proceeds", async ({ page }) => {
    await roomWithKey(page, "lights-on");
    await holdStays(page);
    await expect(clock(page).locator('[data-slot="clock-face"], [data-slot="fee-ledger"]')).toHaveCount(0);
    await take(page).click();
    await page.waitForTimeout(300);
    const animations = await page.getByRole("tabpanel").locator('[data-area="terms"]').evaluate((el) =>
      el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
    );
    expect(animations).toBe(0);
    await expect(page.locator("[data-fee-stamp]")).toHaveCount(0);
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
  });

  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`has no serious or critical axe violations at ${level}`, async ({ page }) => {
      await roomWithKey(page, level);
      expect(await axe(page)).toEqual([]);
    });
  }
});

test.describe("the fee clock on a phone", () => {
  test.use({ hasTouch: true });

  test("puts the terms between the keys and the reserve bar at 320 px, and a tap strikes", async ({ page }, testInfo) => {
    const offer = await roomWithKey(page, "witching-hour", "narrow");
    await page.setViewportSize({ width: 320, height: 720 });
    const rise = firstRise(offer, CONTROLLED);
    const panel = page.getByRole("tabpanel");
    const keys = (await panel.locator('[data-slot="room-rates"]').boundingBox())!;
    const terms = (await panel.locator('[data-area="terms"]').boundingBox())!;
    expect(terms.y).toBeGreaterThanOrEqual(keys.y + keys.height);
    await clock(page).scrollIntoViewIfNeeded();
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await shot(page, testInfo, "room-door-phone-before");
    await holdStays(page);
    const strike = await watchStrike(page);
    await take(page).tap();
    expect((await strike()).targets).toEqual(["offer-terms"]);
    await page.waitForTimeout(600);
    await shot(page, testInfo, "room-door-phone-after");
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
  });
});

test.describe("the gallery's sample room rate", () => {
  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`opens on its link at 17:59 with USD 162 from 18:00, and its sample Take this key strikes at ${level}`, async ({ page }) => {
      await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
      await page.goto("/gallery#last-free-minute");
      const section = page.getByRole("region", { name: "Sample room rate" });
      await expect(section).toBeVisible();
      await expect(section).toBeInViewport();
      const part = (name: string) => section.locator(`[data-slot="fee-clock"] [data-part="${name}"]`);
      await expect(part("time")).toHaveText("8 Dec 2026, 17:59 UTC");
      await expect(part("fee")).toHaveText("USD\u00a0162");
      await section.getByRole("button", { name: "Take this key (sample)" }).click();
      await expect(section.getByRole("status")).toHaveText("A sample. Nothing was booked.");
      const ink = section.locator('[data-part="ink"][data-mode="stamp"]');
      if (level === "witching-hour") await expect(ink).toBeAttached();
      else await expect(ink).toHaveCount(0);
      const results = await new AxeBuilder({ page }).include('[aria-label="Sample room rate"]').analyze();
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    });
  }
});
