import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// The hall's three motions as a guest sees them, fixture mode, Witching Hour, full motion (owner report, 2026-11-22:
// the light under the doors, the glide from door to door and the walk into the room were all "missing"):
// - the suite itself runs at full motion whatever the machine says (the owner's Windows has Animation effects off,
//   so every browser on it reports `prefers-reduced-motion: reduce`);
// - amended 2026-11-22 (owner ruling): the site ignores that setting too, so with `reduce` emulated Witching Hour still
//   draws the Walker and walks the track; Lights On, behind the lamp, is the documented way to stop the motion;
// - the waiting hall's Walker and strips are drawn while a search runs;
// - Walk on starts a real `transform` transition on the track, of one walk duration, read from the animation itself
//   (not from frames, which a busy machine may not paint);
// - the walk-in: the frozen hall takes over from the live one in the same frame (no dark gap), covers the window,
//   plays the camera, the yaw and the leaf's swing over about 1.6 s, and goes.

const WIDGET_STUB = `
window.turnstile = {
  render(_container, options) { setTimeout(() => options.callback("XXXX.DUMMY.TOKEN.XXXX"), 0); return "w"; },
  remove() {},
};
`;

function iso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const QUERY = new URLSearchParams({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" }).toString();
const LIVE_HALL = '[data-slot="results"] [data-slot="hall"]';
const COPY = '[data-slot="held-hall"]';

async function open(page: Page, init?: () => void) {
  const [a, b, c] = randomBytes(3);
  await page.setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) => route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }));
  await page.route("https://img.example.test/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript(() => window.localStorage.setItem("nd-fright", "witching-hour"));
  if (init) await page.addInitScript(init);
}

/** Runs in the page before the app: each animation frame, whether the live hall and the frozen copy are in the page. */
function watchHandover() {
  type Frame = { t: number; path: string; live: boolean; copy: boolean };
  const w = window as unknown as { __ndHandover: Frame[]; __ndCopy: Record<string, unknown> | null };
  w.__ndHandover = [];
  w.__ndCopy = null;
  const tick = () => {
    const copy = document.querySelector<HTMLElement>('[data-slot="held-hall"]');
    w.__ndHandover.push({ t: performance.now(), path: location.pathname, live: !!document.querySelector('[data-slot="results"] [data-slot="hall"]'), copy: !!copy });
    if (copy && w.__ndCopy === null) {
      // What the copy is the moment it appears: a layer over the whole window, opaque, and playing the move. The copy
      // is inert and takes no pointer, so a hit test passes through it: its layer and its box are read instead.
      const box = copy.getBoundingClientRect();
      const style = getComputedStyle(copy);
      const eye = copy.querySelector('[data-part="eye"]');
      const leaf = copy.querySelector('[data-part="leaf"][data-opening]');
      const named = (el: Element | null) =>
        el ? el.getAnimations().map((a) => ({ name: (a as CSSAnimation).animationName, duration: Number(a.effect?.getComputedTiming().duration ?? 0), state: a.playState })) : [];
      w.__ndCopy = {
        onTop:
          style.position === "fixed" &&
          Number(style.zIndex) > 0 &&
          box.left <= 0 && box.top <= 0 && box.right >= window.innerWidth && box.bottom >= window.innerHeight,
        opacity: Number(style.opacity),
        camera: copy.querySelector<HTMLElement>('[data-slot="hall"]')?.dataset.camera ?? null,
        eye: named(eye),
        leaf: named(leaf),
      };
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

test.describe("the hall's motion, as a guest sees it", () => {
  test.describe.configure({ timeout: 90_000 });
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the suite runs at full motion at the default level, whatever the machine's own setting", async ({ page }) => {
    await open(page);
    await page.goto(`/results?${QUERY}`);
    await expect(page.locator(LIVE_HALL)).toBeAttached({ timeout: 20_000 });
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(false);
    await expect(page.locator("html")).toHaveAttribute("data-fright", "witching-hour");
    await expect(page.locator("html")).not.toHaveAttribute("data-motion", /.*/);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--nd-dur-walk").trim())).toBe("1s");
  });

  // Amended 2026-11-22 (owner ruling: ignore the OS setting, always animate): each runs again with `reduce` emulated, and
  // Witching Hour still plays. Lights On, behind the lamp, is the documented way to stop the motion.
  for (const reduced of [false, true]) {
    const os = reduced ? ", with the OS asking for reduced motion" : "";
    test(`while the search runs, the waiting hall draws its six strips and a Walker that walks${os}`, async ({ page }) => {
      if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(/\/api\/search\/stream/, async (route) => {
        await gate;
        await route.continue().catch(() => undefined);
      });
      await page.goto(`/results?${QUERY}`);
      try {
        await expect(page.locator(`${LIVE_HALL}[data-waiting]`)).toBeAttached({ timeout: 20_000 });
        await expect(page.locator(`${LIVE_HALL} [data-part="strip"]`)).toHaveCount(6);
        await expect(page.locator(`${LIVE_HALL} [data-part="walker"]`)).toHaveCount(1);
        const running = await page.evaluate(() =>
          document
            .getAnimations()
            .filter((a) => a.playState === "running")
            .map((a) => (a as CSSAnimation).animationName),
        );
        expect(running, "the Walker paces and its feet step").toEqual(expect.arrayContaining(["hall-pace", "hall-step"]));
        for (const part of ["strip", "foot"]) {
          const boxes = await page.locator(`${LIVE_HALL} [data-part="${part}"]`).evaluateAll((els) =>
            els.map((el) => {
              const r = el.getBoundingClientRect();
              let o = 1;
              for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
              return { w: r.width, h: r.height, o };
            }),
          );
          for (const b of boxes) {
            expect(b.w * b.h, `a ${part} has an area on screen`).toBeGreaterThan(0);
            expect(b.o, `a ${part} is not faded out`).toBeGreaterThan(0.5);
          }
        }
      } finally {
        release();
      }
    });

    test(`Walk on runs the track's transform as a transition of one walk duration${os}`, async ({ page }) => {
      if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page);
      await page.goto(`/results?${QUERY}`);
      expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(reduced);
      await expect(page.locator("html")).not.toHaveAttribute("data-motion", /.*/);
      await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: /next hotel/i }).click();
      const transition = await page.evaluate(
        () =>
          new Promise<{ property: string; duration: number; state: string } | null>((resolve) => {
            const look = (tries: number) => {
              const track = document.querySelector('[data-slot="results"] [data-slot="hall"] [data-part="track"]');
              const t = track?.getAnimations().find((a) => (a as CSSTransition).transitionProperty === "transform") as CSSTransition | undefined;
              if (t) resolve({ property: t.transitionProperty, duration: Number(t.effect?.getComputedTiming().duration ?? 0), state: t.playState });
              else if (tries > 0) setTimeout(() => look(tries - 1), 10);
              else resolve(null);
            };
            look(30);
          }),
      );
      expect(transition, "a transform transition starts on the track within 300 ms of Walk on").not.toBeNull();
      expect(transition?.duration).toBe(1000);
      expect(transition?.state).toBe("running");
    });
  }

  test("the walk-in: the frozen hall takes over in the same frame, covers the window, plays the camera and the swing, then goes", async ({ page }) => {
    await open(page, watchHandover);
    await page.goto(`/results?${QUERY}`);
    await expect(page.locator('[data-slot="brass-plate"]')).toContainText("hotels found", { timeout: 20_000 });
    // The hall has been on screen a while, as a guest's would before choosing a door.
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      (window as unknown as { __ndHandover: unknown[] }).__ndHandover.length = 0;
    });
    await page.getByRole("button", { name: /next hotel/i }).click();
    await page.waitForTimeout(1300);
    await page.evaluate(() => {
      (window as unknown as { __ndHandover: unknown[] }).__ndHandover.length = 0;
    });
    await page.getByRole("button", { name: /view this hotel/i }).click();
    await page.waitForURL(/\/hotel\//);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ndCopy: unknown }).__ndCopy !== null), { timeout: 5000 }).toBe(true);
    await expect(page.locator(COPY)).toHaveCount(0, { timeout: 5000 });

    const frames = await page.evaluate(() => (window as unknown as { __ndHandover: Array<{ t: number; path: string; live: boolean; copy: boolean }> }).__ndHandover);
    const firstCopy = frames.findIndex((f) => f.copy);
    const lastCopy = frames.findLastIndex((f) => f.copy);
    const liveGone = frames.findIndex((f) => !f.live);
    expect(firstCopy, "the copy was drawn").toBeGreaterThanOrEqual(0);
    // No frame between the live hall leaving and the copy arriving shows neither: the hall never goes dark.
    const dark = frames.slice(liveGone, firstCopy).filter((f) => !f.live && !f.copy);
    expect(dark, "frames with neither the live hall nor its copy").toEqual([]);
    const shown = (frames[lastCopy]?.t ?? 0) - (frames[firstCopy]?.t ?? 0);
    // Frames are read by requestAnimationFrame, which a machine drawing the copy's first frame in software can starve
    // for a few hundred ms; the move's own length is read from its animations below.
    expect(shown, "the copy stays up for the move, not one frame").toBeGreaterThan(300);
    expect(shown, "and gone by the cap").toBeLessThan(2400);

    const copy = (await page.evaluate(() => (window as unknown as { __ndCopy: unknown }).__ndCopy)) as {
      onTop: boolean;
      opacity: number;
      camera: string | null;
      eye: Array<{ name: string; duration: number; state: string }>;
      leaf: Array<{ name: string; duration: number; state: string }>;
    };
    expect(copy.onTop, "the copy is a fixed layer over the whole window").toBe(true);
    expect(copy.opacity, "the copy is opaque when it appears").toBe(1);
    expect(copy.camera).toBe("in");
    expect(copy.eye).toEqual([expect.objectContaining({ name: "hall-camera", duration: 1600 })]);
    expect(copy.leaf).toEqual([expect.objectContaining({ name: expect.stringMatching(/^hall-swing-(left|right)$/), duration: 1600 })]);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused({ timeout: 5000 });
  });
});
