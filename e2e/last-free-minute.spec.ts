import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Locator, Page, TestInfo } from "@playwright/test";
import type { FrightLevel } from "../src/theme/tokens";
import { TRIALS, axe, knockForTrials, open, openTrialsDoor } from "./stay-support";

// The last free minute (spec last-free-minute, task 5): the fee clock beside the selected key's curse clause, in the
// real room flow in fixture mode, with the browser clock held by the test. Every expected date and fee is derived
// from that time and the offer the page loaded, never typed in from the fixture.

/** The browser's time for the room flow: before the trial offer's first fee change, whatever today is. */
const CONTROLLED = Date.parse("2026-12-05T10:00:00Z");
const MINUTE = 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
const control = (page: Page, name: string) => clock(page).getByRole("button", { name, exact: true });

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

/** Records every /api request the page makes from now on. */
function watchApi(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) seen.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });
  return seen;
}

async function shot(page: Page, testInfo: TestInfo, name: string, target?: Locator) {
  const path = testInfo.outputPath(`${name}.png`);
  await (target ?? page).screenshot({ path, animations: "disabled" });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.describe("the fee clock on the room door", () => {
  test("gives the derived fee the minute before the deadline and at it, without any request, and Take this key proceeds", async ({ page }, testInfo) => {
    const offer = await roomWithKey(page, "witching-hour");
    const rise = firstRise(offer, CONTROLLED);
    await expect(readout(page, "time")).toHaveText(utc(rise.at - MINUTE));
    await expect(readout(page, "fee")).toHaveText(whole(rise.before));
    await shot(page, testInfo, "room-door-wide-before");
    const api = watchApi(page);
    await control(page, "At deadline").click();
    await expect(readout(page, "time")).toHaveText(utc(rise.at));
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await expect(clock(page).locator('[data-part="ink"][data-mode="stamp"]')).toBeAttached();
    await page.waitForTimeout(1100);
    await shot(page, testInfo, "room-door-wide-after");
    await control(page, "Before deadline").click();
    await expect(readout(page, "fee")).toHaveText(whole(rise.before));
    await control(page, "At deadline").click();
    expect(api, "winding the clock makes no request").toEqual([]);
    const [created] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/stays") && r.request().method() === "POST"),
      page.getByRole("button", { name: "Take this key, reserve this room" }).click(),
    ]);
    expect(created.status()).toBe(201);
    expect((created.request().postDataJSON() as { offerId?: string }).offerId).toBe(TRIALS.happy);
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
  });

  test("starts again for another key, and keeps the preview through a level switch", async ({ page }) => {
    const offer = await roomWithKey(page, "witching-hour");
    const rise = firstRise(offer, CONTROLLED);
    await control(page, "At deadline").click();
    await expect(readout(page, "time")).toHaveText(utc(rise.at));
    await page.getByRole("button", { name: /^Lights on/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-fright", "lights-on");
    await expect(readout(page, "time")).toHaveText(utc(rise.at));
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await expect(clock(page).locator('[data-slot="clock-face"]')).toHaveCount(0);
    await page.getByRole("button", { name: /^Lights off/ }).click();
    await expect(readout(page, "time")).toHaveText(utc(rise.at));
    // Another key on another plate: its clock opens at its own starting time, with no stamp.
    await takeTrialKey(page, "Trial Twin, price rises at the hold");
    await expect(readout(page, "time")).toHaveText(utc(rise.at - MINUTE));
    await expect(clock(page).locator('[data-part="ink"]')).toHaveCount(0);
  });

  test("works by keyboard alone", async ({ page }) => {
    const offer = await roomWithKey(page, "witching-hour");
    const rise = firstRise(offer, CONTROLLED);
    const before = control(page, "Before deadline");
    for (let i = 0; i < 60 && !(await before.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(before).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(control(page, "At deadline")).toBeFocused();
    const ring = await control(page, "At deadline").evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(ring).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Space");
    await expect(readout(page, "fee")).toHaveText(whole(rise.before));
    await expect(clock(page).locator('[data-part="live"]')).toHaveText(new RegExp(`Cancellation fee ${whole(rise.before).replace("\u00a0", ".")}`));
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
    await expect(page.getByRole("banner").getByRole("button", { name: "Sound" })).toHaveAttribute("aria-pressed", "false");
    const before = await page.evaluate(() => (window as unknown as { __ndSources: number }).__ndSources);
    await control(page, "At deadline").click();
    await expect(clock(page).locator('[data-part="ink"][data-mode="stamp"]')).toBeAttached();
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __ndSources: number }).__ndSources)).toBe(before);
  });

  test("shakes only the rates panel for under a second at Witching Hour, leaving the photographs and the reserve bar in place", async ({ page }) => {
    await roomWithKey(page, "witching-hour");
    const panel = page.getByRole("tabpanel");
    const boxes = () =>
      panel.evaluate((p) =>
        ['[data-area="view"]', '[data-area="foot"]'].map((s) => {
          const r = p.querySelector(s)?.getBoundingClientRect();
          return r ? [r.x, r.y, r.width, r.height].map(Math.round).join(",") : "none";
        }),
      );
    // In view first, so the press itself scrolls nothing and the boxes compare in one viewport.
    await control(page, "At deadline").scrollIntoViewIfNeeded();
    const rest = await boxes();
    // The browser records the stamp itself: where it landed, how long it stayed, and the boxes and the reserve bar's
    // opacity at the moment it began, so a slow runner cannot miss it.
    const watched = panel.evaluate(
      (p) =>
        new Promise<{ targets: string[]; lastedMs: number; boxes: string[]; footOpacity: string; effectMs: number[] }>((resolve) => {
          const box = () =>
            ['[data-area="view"]', '[data-area="foot"]'].map((s) => {
              const r = p.querySelector(s)?.getBoundingClientRect();
              return r ? [r.x, r.y, r.width, r.height].map(Math.round).join(",") : "none";
            });
          let began = 0;
          let seen: { boxes: string[]; footOpacity: string; effectMs: number[] } | null = null;
          const observer = new MutationObserver(() => {
            const stamped = [...p.querySelectorAll("[data-fee-stamp]")];
            if (stamped.length > 0 && began === 0) {
              began = performance.now();
              const foot = p.querySelector('[data-area="foot"]');
              // The darken and the shake as the browser scheduled them: each one's whole length, delay included.
              const effectMs = stamped.flatMap((el) => el.getAnimations({ subtree: true })).map((a) => {
                const t = a.effect?.getComputedTiming();
                return Number(t?.endTime ?? Number.POSITIVE_INFINITY);
              });
              seen = { boxes: box(), footOpacity: foot ? getComputedStyle(foot).opacity : "none", effectMs };
              (window as unknown as { __ndTargets: string[] }).__ndTargets = stamped.map((el) => el.getAttribute("data-slot") ?? el.tagName);
            } else if (stamped.length === 0 && began !== 0 && seen !== null) {
              observer.disconnect();
              resolve({ targets: (window as unknown as { __ndTargets: string[] }).__ndTargets, lastedMs: performance.now() - began, ...seen });
            }
          });
          observer.observe(p, { attributes: true, subtree: true, attributeFilter: ["data-fee-stamp"] });
        }),
    );
    await control(page, "At deadline").click();
    const stamp = await watched;
    expect(stamp.targets).toEqual(["room-rates"]);
    expect(stamp.boxes).toEqual(rest);
    expect(stamp.footOpacity).toBe("1");
    // Both effects run and end well inside a second; the attribute that starts them is removed by a one-second timer.
    expect(stamp.effectMs.length).toBeGreaterThanOrEqual(2);
    for (const ms of stamp.effectMs) expect(ms).toBeLessThanOrEqual(1000);
    expect(stamp.lastedMs).toBeGreaterThan(0);
    const running = await panel.locator('[data-slot="room-rates"]').evaluate((el) => el.getAnimations({ subtree: false }).filter((a) => a.playState === "running").length);
    expect(running).toBe(0);
    expect(await boxes()).toEqual(rest);
  });

  test("runs no animation at Lights On", async ({ page }) => {
    const offer = await roomWithKey(page, "lights-on");
    const rise = firstRise(offer, CONTROLLED);
    await expect(clock(page).locator('[data-slot="clock-face"], [data-slot="fee-ledger"]')).toHaveCount(0);
    await control(page, "At deadline").click();
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await page.waitForTimeout(300);
    const animations = await page.getByRole("tabpanel").locator('[data-slot="room-rates"]').evaluate((el) =>
      el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
    );
    expect(animations).toBe(0);
    await expect(page.locator("[data-fee-stamp]")).toHaveCount(0);
  });

  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`has no serious or critical axe violations at ${level}`, async ({ page }) => {
      await roomWithKey(page, level);
      await control(page, "At deadline").click();
      expect(await axe(page)).toEqual([]);
    });
  }
});

test.describe("the fee clock on a phone", () => {
  test.use({ hasTouch: true });

  test("works at 320 px by touch, with every control at least 24 by 24 px", async ({ page }, testInfo) => {
    const offer = await roomWithKey(page, "witching-hour", "narrow");
    await page.setViewportSize({ width: 320, height: 720 });
    const rise = firstRise(offer, CONTROLLED);
    await clock(page).scrollIntoViewIfNeeded();
    await shot(page, testInfo, "room-door-phone-before");
    for (const name of ["Before deadline", "At deadline"]) {
      const box = await control(page, name).boundingBox();
      expect(box, name).not.toBeNull();
      expect(box!.width, name).toBeGreaterThanOrEqual(24);
      expect(box!.height, name).toBeGreaterThanOrEqual(24);
    }
    await control(page, "At deadline").tap();
    await expect(readout(page, "fee")).toHaveText(whole(rise.after));
    await page.waitForTimeout(1100);
    await shot(page, testInfo, "room-door-phone-after");
    await control(page, "Before deadline").tap();
    await expect(readout(page, "fee")).toHaveText(whole(rise.before));
  });
});

test.describe("the gallery's sample room rate", () => {
  for (const level of ["witching-hour", "lights-on"] as const) {
    test(`opens on its link at 17:59 with USD 0 and walks the sample at ${level}`, async ({ page }) => {
      await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
      await page.goto("/gallery#last-free-minute");
      const section = page.getByRole("region", { name: "Sample room rate" });
      await expect(section).toBeVisible();
      await expect(section).toBeInViewport();
      const part = (name: string) => section.locator(`[data-part="${name}"]`);
      const press = (name: string) => section.getByRole("button", { name, exact: true }).click();
      await expect(part("time")).toHaveText("8 Dec 2026, 17:59 UTC");
      await expect(part("fee")).toHaveText("USD\u00a00");
      await press("At deadline");
      await expect(part("time")).toHaveText("8 Dec 2026, 18:00 UTC");
      await expect(part("fee")).toHaveText("USD\u00a0162");
      if (level === "witching-hour") await expect(section.locator('[data-part="ink"][data-mode="stamp"]')).toBeAttached();
      await press("Next deadline");
      await press("Before deadline");
      await expect(part("time")).toHaveText("9 Dec 2026, 17:59 UTC");
      await expect(part("fee")).toHaveText("USD\u00a0162");
      await press("At deadline");
      await expect(part("time")).toHaveText("9 Dec 2026, 18:00 UTC");
      await expect(part("fee")).toHaveText("USD\u00a0486");
      await expect(section.getByRole("button", { name: "Next deadline", exact: true })).toHaveAttribute("aria-disabled", "true");
      await press("At deadline");
      await expect(part("time")).toHaveText("9 Dec 2026, 18:00 UTC");
      await press("Previous deadline");
      await press("Before deadline");
      await expect(part("time")).toHaveText("8 Dec 2026, 17:59 UTC");
      await expect(part("fee")).toHaveText("USD\u00a00");
      const results = await new AxeBuilder({ page }).include('[aria-label="Sample room rate"]').analyze();
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    });
  }
});
