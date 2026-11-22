import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS, motionByLevel } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";

const FLAGS: Record<FrightLevel, { presentation: string; scenery: string; motion: string }> = {
  "lights-on": { presentation: "plain", scenery: "none", motion: "reduced" },
  "witching-hour": { presentation: "full", scenery: "changing", motion: "full" },
};

const RAKED_TEXT: Record<string, string> = {
  "A word": "Lisbon",
  "A date": "12 DEC",
  "A total": "412",
  "A chosen mark": "412",
  "A struck mark": "412",
  "An accent": "São",
  "An unsupported character": "A~B",
  "Nothing drawable": "日本",
  "Partly drawable": "€412",
  "Over 12 characters": "Villa Santa Maria",
  "Tally of 1": "1",
  "Tally of 2": "2",
  "Tally of 5": "5",
  "Tally of 20": "20",
  "Tally of 21": "21",
};

async function openGallery(page: Page, level: FrightLevel) {
  await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
  await page.goto("/gallery");
  await expect(page.getByRole("heading", { level: 1, name: "Gallery" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-fright", level);
}

const header = (page: Page) => page.getByRole("banner");

const toMs = (value: string): number => {
  const v = value.trim();
  return v.endsWith("ms") ? Number.parseFloat(v) : Number.parseFloat(v) * 1000;
};

for (const level of FRIGHT_LEVELS) {
  test.describe(`gallery at ${level}`, () => {
    test("has no serious or critical axe violations", async ({ page }) => {
      await openGallery(page, level);
      // The email preview is a sandboxed frame with scripts off: axe cannot reach into it, and would wait for it.
      const results = await new AxeBuilder({ page }).exclude("iframe[title='Confirmation email preview']").analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join("; ")})`)).toEqual([]);
    });

    test("shows the three flags for this level", async ({ page }) => {
      await openGallery(page, level);
      const flags = page.getByTestId("flags");
      for (const [name, value] of Object.entries(FLAGS[level])) {
        await expect(flags.locator(`[data-flag="${name}"]`)).toHaveText(value);
      }
    });

    test("gives every raked value an equal text twin", async ({ page }) => {
      await openGallery(page, level);
      const items = page.locator('[data-slot="gallery-wood"] > li');
      expect(await items.count()).toBe(Object.keys(RAKED_TEXT).length);
      for (const item of await items.all()) {
        const caption = (await item.locator('[data-slot="gallery-caption"]').textContent()) ?? "";
        const expected = RAKED_TEXT[caption];
        expect(expected, caption).toBeDefined();
        const raked = item.locator('[data-slot="raked"]');
        expect((await raked.textContent()) ?? "").toBe(expected);
        const mode = await raked.getAttribute("data-mode");
        if (mode === "drawn") {
          expect(await raked.locator("svg").getAttribute("aria-hidden")).toBe("true");
          expect(await raked.locator('[data-slot="raked-value"]').textContent()).toBe(expected);
        }
        if (FLAGS[level].presentation === "plain") expect(mode).toBe("type");
      }
    });

    test("shows the combobox and date picker open, and the alert dialog open from the URL with no axe violations", async ({ page }) => {
      await openGallery(page, level);
      await expect(page.locator('[data-slot="combobox-content"]:visible')).toHaveCount(1);
      await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
      await page.goto("/gallery?open=date-picker");
      await expect(page.locator('[data-slot="date-picker-content"]:visible')).toHaveCount(1);
      await page.goto("/gallery?open=alert-dialog");
      const alert = page.getByRole("alertdialog", { name: "Cancel this booking?" });
      await expect(alert).toBeVisible();
      const results = await new AxeBuilder({ page }).exclude("iframe[title='Confirmation email preview']").analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join("; ")})`)).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(alert).toBeHidden();
    });

    test("gives tabs, carousel indicators and toast actions a 44 by 44 target", async ({ page }) => {
      await openGallery(page, level);
      await page.getByRole("button", { name: "Show notice" }).click();
      const targets = [
        page.locator('[data-slot="tabs-tab"]').first(),
        page.locator('[data-slot="carousel-indicator"]').first(),
        page.locator('[data-slot="toast-action"]').first(),
      ];
      for (const target of targets) {
        await expect(target).toBeVisible();
        const box = await target.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    });

    test("fades the dialog backdrop over the walk duration", async ({ page }) => {
      await openGallery(page, level);
      const backdrop = page.locator('[data-slot="dialog-backdrop"]').first();
      const [duration, walk] = await backdrop.evaluate((el) => [
        getComputedStyle(el).transitionDuration,
        getComputedStyle(document.documentElement).getPropertyValue("--nd-dur-walk"),
      ]);
      expect(toMs(duration)).toBe(toMs(walk));
    });

    test("draws the glyph of a raked mark at the stated height", async ({ page }) => {
      await openGallery(page, level);
      const drawn = page.locator('[data-slot="gallery-wood"] [data-slot="raked"][data-mode="drawn"]');
      if (FLAGS[level].presentation === "plain") {
        expect(await drawn.count()).toBe(0);
        return;
      }
      const first = drawn.first();
      const height = await first.evaluate((el) => el.getBoundingClientRect().height);
      expect(height).toBeCloseTo(56, 0);
      const svgHeight = await first.locator("svg").evaluate((el) => el.getBoundingClientRect().height);
      expect(svgHeight).toBeGreaterThan(height);
    });

    test("styles the select popup instead of the browser default", async ({ page }) => {
      await openGallery(page, level);
      const content = page.locator('[data-slot="select-content"]').first();
      await expect(content).toBeVisible();
      const style = await content.evaluate((el) => {
        const s = getComputedStyle(el);
        return { background: s.backgroundColor, color: s.color, padding: s.paddingTop, shadow: s.boxShadow };
      });
      const raised = await page.evaluate(() => {
        const probe = document.createElement("div");
        probe.style.color = "var(--nd-ground-raised)";
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      });
      expect(style.background).toBe(raised);
      expect(style.padding).not.toBe("0px");
      expect(style.shadow).not.toBe("none");
    });

    for (const reduced of [false, true]) {
      // Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored, so the tokens are the level's own either way.
      test(`resolves the motion tokens${reduced ? ", the same with the OS asking for reduced motion" : ""}`, async ({ page }) => {
        if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
        await openGallery(page, level);
        const read = await page.evaluate(() => {
          const s = getComputedStyle(document.documentElement);
          const get = (name: string) => s.getPropertyValue(name).trim();
          return {
            dur2: get("--nd-dur-2"),
            dur3: get("--nd-dur-3"),
            walk: get("--nd-dur-walk"),
            ambient: get("--nd-ambient-state"),
            travel: get("--nd-motion-travel"),
            grade: get("--nd-photo-grade"),
          };
        });
        const profile = motionByLevel[level];
        expect(toMs(read.dur2)).toBe(profile.durMs.dur2);
        expect(toMs(read.dur3)).toBe(profile.durMs.dur3);
        expect(toMs(read.walk)).toBe(profile.durMs.walk);
        expect(read.ambient).toBe(profile.ambientState);
        expect(Number(read.travel)).toBe(profile.travel);
        const plainNumbers = (value: string) => value.replace(/(?<![\d.])0\./g, ".");
        expect(plainNumbers(read.grade)).toBe(plainNumbers(motionByLevel[level].photoGrade));
      });
    }
  });
}

// Amended 2026-11-22 (owner ruling): Lights On, not the OS reduced-motion setting, is what stops the motion.
test("runs no ambient or stroke animation at Lights On", async ({ page }) => {
  await openGallery(page, "lights-on");
  await expect(page.locator('[data-slot="raked"]').first()).toBeVisible();
  expect(await page.locator("[data-arrive], [data-run]").count()).toBe(0);
  const running = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running" && a instanceof CSSAnimation)
      .map((a) => (a as CSSAnimation).animationName),
  );
  expect(running).toEqual([]);
});

for (const reduced of [false, true]) {
  test(`animates the strokes at Witching Hour${reduced ? ", even with the OS asking for reduced motion" : ""}`, async ({ page }) => {
    if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
    await openGallery(page, "witching-hour");
    await expect(page.locator('[data-slot="raked"][data-arrive]').first()).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-motion", /.*/);
  });
}

test("shows no trails until the scenery changes", async ({ page }) => {
  await openGallery(page, "lights-on");
  expect(await page.locator('[data-part="runnel"]').count()).toBe(0);
  await openGallery(page, "witching-hour");
  expect(await page.locator('[data-part="runnel"]').count()).toBeGreaterThan(0);
});

test("reaches and operates every control by keyboard, with the focus ring and halo visible", async ({ page }) => {
  await openGallery(page, "witching-hour");
  await page.locator("body").click({ position: { x: 0, y: 0 } });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  const seen = new Set<string>();
  const problems: string[] = [];
  for (let i = 0; i < 160; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const probe = document.createElement("div");
      probe.style.color = "var(--nd-ecto)";
      document.body.append(probe);
      const ecto = getComputedStyle(probe).color;
      probe.style.color = "var(--nd-ground)";
      const ground = getComputedStyle(probe).color;
      probe.remove();
      return {
        name: el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName,
        slot: el.getAttribute("data-slot") ?? el.tagName.toLowerCase(),
        outlineStyle: s.outlineStyle,
        outlineColor: s.outlineColor,
        outlineWidth: s.outlineWidth,
        shadow: s.boxShadow,
        ecto,
        ground,
      };
    });
    if (!info) continue;
    const key = `${info.slot}:${info.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (info.outlineStyle !== "solid" || info.outlineColor !== info.ecto || info.outlineWidth !== "2px") {
      problems.push(`${key} outline ${info.outlineStyle} ${info.outlineColor} ${info.outlineWidth}`);
    }
    if (!info.shadow.includes(info.ground)) problems.push(`${key} has no focus halo: ${info.shadow}`);
    // The open inline dialog keeps Tab inside, so a keyboard guest leaves it through its close control.
    if (info.slot === "dialog-close") await page.keyboard.press("Enter");
  }
  expect(problems).toEqual([]);

  const slots = new Set([...seen].map((k) => k.split(":")[0]));
  for (const slot of [
    "brand-lamp",
    "toggle",
    "button",
    "input",
    "number-input-control",
    "select-trigger",
    "listbox-item",
    "combobox-input",
    "date-picker-input",
    "tabs-tab",
    "carousel-next",
  ]) {
    expect(slots.has(slot), `${slot} was not reached by Tab`).toBe(true);
  }
});

test("operates the lamp and a button from the keyboard", async ({ page }) => {
  await openGallery(page, "witching-hour");
  const lamp = header(page).locator('[data-slot="brand-lamp"]');
  // The name says the next action, so the lamp has no pressed state; the dot's lit state is data-on.
  await expect(lamp).not.toHaveAttribute("aria-pressed");
  await expect(lamp).not.toHaveAttribute("data-on");
  await lamp.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-fright", "lights-on");
  await expect(header(page).getByRole("button", { name: "Lights off, the hall" })).toHaveAttribute("data-on", "");
  await expect(lamp).not.toHaveAttribute("aria-pressed");
  await expect(page.getByTestId("flags").locator('[data-flag="scenery"]')).toHaveText("none");
  // The same button keeps the focus and takes Space as well: back to Witching Hour.
  await expect(lamp).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-fright", "witching-hour");
  await expect(page.getByTestId("flags").locator('[data-flag="scenery"]')).toHaveText("changing");

  const advance = page.getByRole("button", { name: "Advance progress" });
  await advance.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("progressbar", { name: "Search progress" })).toHaveAttribute("aria-valuenow", "60");
});

test("keeps the stored sound choice through Lights On", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("nd-sound", "on"));
  await openGallery(page, "witching-hour");
  const sound = header(page).getByRole("button", { name: "Sound" });
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await header(page).getByRole("button", { name: "Lights on, plain list, no motion" }).click();
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await expect(sound).toHaveAttribute("aria-disabled", "true");
  expect(await page.evaluate(() => window.localStorage.getItem("nd-sound"))).toBe("on");
  await header(page).getByRole("button", { name: "Lights off, the hall" }).click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
});
test("is marked noindex", async ({ page }) => {
  await openGallery(page, "witching-hour");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
});

// The Deed of stay and its email, from the booked demo's invented data (UI redesign R07.10.7). The email is a
// sandboxed srcdoc frame: it must render under the page's CSP (public/_headers) and run nothing.
for (const level of FRIGHT_LEVELS) {
  test.describe(`gallery deed and email at ${level}`, () => {
    test("shows the deed and the email", async ({ page }) => {
      await openGallery(page, level);
      const deed = page.locator('[data-slot="deed"]');
      await deed.scrollIntoViewIfNeeded();
      await expect(deed).toBeVisible();
      await expect(deed.getByRole("heading", { name: "Deed of stay Booking confirmation" })).toBeVisible();
      await expect(deed.getByText("The Hollow Lantern")).toBeVisible();
      await expect(deed.getByText("Countersigned by the night desk")).toBeVisible();
      const frame = page.locator('iframe[title="Confirmation email preview"]');
      await expect(frame).toHaveAttribute("sandbox", "");
      const inside = page.frameLocator('iframe[title="Confirmation email preview"]');
      await expect(inside.getByText("Deed of stay", { exact: true })).toBeVisible();
      await expect(inside.getByText("The Hollow Lantern").first()).toBeVisible();
      await expect(inside.getByText("ND-DEMO-0001")).toBeVisible();
      // The preview shows the booking link as text, so a keyboard press in the frame cannot navigate it away.
      await expect(inside.getByText("Open your booking")).toBeVisible();
    });

    test("draws no blood on the facts, and none at all at Lights On", async ({ page }) => {
      await openGallery(page, level);
      const deed = page.locator('[data-slot="deed"]');
      await deed.scrollIntoViewIfNeeded();
      await expect(deed.locator('[data-part="facts"] canvas, [data-part="facts"] [data-slot="blood-echo"]')).toHaveCount(0);
      if (level === "lights-on") await expect(deed.locator('canvas, [data-slot="desk-mark"]')).toHaveCount(0);
      else await expect(deed.locator('[data-slot="desk-mark"]')).toHaveCount(1);
    });

    test("the email preview is reachable by keyboard and shows a focus ring (ocr: it was tabindex -1)", async ({ page }) => {
      await openGallery(page, level);
      await page.locator("body").click({ position: { x: 0, y: 0 } });
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      let reached = false;
      for (let i = 0; i < 200 && !reached; i++) {
        await page.keyboard.press("Tab");
        // The open inline dialog keeps Tab inside, so a keyboard guest leaves it through its close control.
        if (await page.evaluate(() => document.activeElement?.getAttribute("data-slot") === "dialog-close")) await page.keyboard.press("Enter");
        reached = await page.evaluate(() => document.activeElement?.getAttribute("title") === "Confirmation email preview");
      }
      expect(reached, "the email frame was not reached by Tab").toBe(true);
      const ring = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement as HTMLElement);
        return { style: s.outlineStyle, width: s.outlineWidth };
      });
      expect(ring).toEqual({ style: "solid", width: "2px" });
    });

    test("lists the page-turn and signing cues with their plain meanings", async ({ page }) => {
      await openGallery(page, level);
      await expect(page.getByRole("button", { name: "Play: Page turn" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Play: Signed" })).toBeVisible();
    });
  });
}
