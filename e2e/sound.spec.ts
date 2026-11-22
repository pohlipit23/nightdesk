import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// The Sound control in the header (fixture mode, a real Chromium AudioContext): one click flips it, and the
// control, the stored choice (nd-sound) and the engine's master gain agree, from each starting state, across a
// reload, and with storage blocked. Audio starts on the click's own gesture. At Lights On the control is
// silent and inert by design (R02.4.3) and the stored choice is left alone.

declare global {
  interface Window {
    __soundProbe: { masters: AudioParam[]; contexts: AudioContext[] };
  }
}

/** Records each AudioContext and its first gain node: the engine's master (created before the two buses). */
function spyOnAudio() {
  const probe = { masters: [] as AudioParam[], contexts: [] as AudioContext[] };
  window.__soundProbe = probe;
  const seen = new Set<BaseAudioContext>();
  const createGain = AudioContext.prototype.createGain;
  AudioContext.prototype.createGain = function (this: AudioContext) {
    const node = createGain.call(this);
    if (!seen.has(this)) {
      seen.add(this);
      probe.contexts.push(this);
      probe.masters.push(node.gain);
    }
    return node;
  };
}

async function open(page: Page, init: { level: string; sound?: string | null; blockStorage?: boolean }) {
  await page.addInitScript(spyOnAudio);
  await page.addInitScript(
    ({ level, sound, blockStorage }) => {
      if (blockStorage) {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("denied", "SecurityError");
          },
        });
        return;
      }
      // Seed once: a reload keeps what the page itself wrote afterwards.
      if (window.localStorage.getItem("nd-test-seeded")) return;
      window.localStorage.setItem("nd-test-seeded", "1");
      window.localStorage.setItem("nd-fright", level);
      if (sound) window.localStorage.setItem("nd-sound", sound);
    },
    { level: init.level, sound: init.sound ?? null, blockStorage: init.blockStorage ?? false },
  );
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("button", { name: "Sound" })).toBeVisible();
  // The page has mounted (its heading takes focus as it does), so nothing moves focus off Sound later.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const sound = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Sound" });
const stored = (page: Page) => page.evaluate(() => window.localStorage.getItem("nd-sound"));
const contextCount = (page: Page) => page.evaluate(() => window.__soundProbe.contexts.length);
const contextState = (page: Page) => page.evaluate(() => window.__soundProbe.contexts[0]?.state ?? "none");
/** The engine's master gain as the browser holds it right now. */
const masterGain = (page: Page) => page.evaluate(() => window.__soundProbe.masters[0]?.value ?? -1);

/** Click Sound and expect the control, the stored choice and the master gain to agree on `on`. */
async function clickAndExpect(page: Page, on: boolean, store: boolean) {
  await sound(page).click();
  await expect(sound(page)).toHaveAttribute("aria-pressed", String(on));
  if (store) await expect.poll(() => stored(page)).toBe(on ? "on" : "off");
  await expect.poll(() => masterGain(page)).toBeCloseTo(on ? 0.5 : 0, 5);
}

test.describe("Sound control at Witching Hour", () => {
  for (const start of [
    { sound: null, on: true, label: "no stored choice" },
    { sound: "on", on: true, label: "stored on" },
    { sound: "off", on: false, label: "stored off" },
  ] as const) {
    test(`flips on, off and on again from ${start.label}`, async ({ page }) => {
      await open(page, { level: "witching-hour", sound: start.sound });
      await expect(sound(page)).toHaveAttribute("aria-pressed", String(start.on));
      // No audio before a gesture.
      expect(await contextCount(page)).toBe(0);

      // The first click is the gesture that starts audio, and it also takes effect.
      let on = !start.on;
      await clickAndExpect(page, on, true);
      expect(await contextCount(page)).toBe(1);
      expect(await contextState(page)).toBe("running");

      on = !on;
      await clickAndExpect(page, on, true);
      on = !on;
      await clickAndExpect(page, on, true);

      // The choice survives a reload: the control comes back as it was left.
      await page.reload();
      await expect(sound(page)).toHaveAttribute("aria-pressed", String(on));
      expect(await stored(page)).toBe(on ? "on" : "off");
    });
  }

  test("flips from the keyboard", async ({ page }) => {
    await open(page, { level: "witching-hour", sound: "off" });
    await sound(page).focus();
    await expect(sound(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(sound(page)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => masterGain(page)).toBeCloseTo(0.5, 5);
    await page.keyboard.press("Space");
    await expect(sound(page)).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => masterGain(page)).toBeCloseTo(0, 5);
  });

  test("still flips, for the visit, with storage blocked", async ({ page }) => {
    await open(page, { level: "witching-hour", blockStorage: true });
    await expect(sound(page)).toHaveAttribute("aria-pressed", "true");
    await clickAndExpect(page, false, false);
    await clickAndExpect(page, true, false);
    await clickAndExpect(page, false, false);
  });
});

test.describe("Sound control at Lights On", () => {
  for (const choice of [null, "on", "off"] as const) {
    test(`is silent and inert with ${choice === null ? "no stored choice" : `stored ${choice}`}`, async ({ page }) => {
      await open(page, { level: "lights-on", sound: choice });
      await expect(sound(page)).toHaveAttribute("aria-pressed", "false");
      await expect(sound(page)).toHaveAttribute("aria-disabled", "true");
      // Forced: Playwright will not click a control that is aria-disabled, and the click is what is under test.
      await sound(page).click({ force: true });
      await expect(sound(page)).toHaveAttribute("aria-pressed", "false");
      expect(await stored(page)).toBe(choice);
      await expect.poll(() => masterGain(page)).toBeCloseTo(0, 5);
    });
  }
});
