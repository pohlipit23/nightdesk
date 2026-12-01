import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// The waiting hall (spec ui-redesign W3, R07.4), fixture mode, Witching Hour, full motion: while the search runs the
// hall shows six shut doors with a strip of light under each, and the Walker, a pair of feet shadows, passes along
// them. A unit test can only see that the elements are in the DOM. The owner's report ("the light under the doors
// isn't happening") was a hall whose strips, spills and feet were all in the DOM, with boxes, opacity and
// animations that all read as present, and drawn so dimly on the dark leaf and carpet that a guest saw an empty
// corridor. So this file asks what a guest sees: a box on screen, inside the corridor, not covered by anything, and
// pixels that change when the strips and the feet are taken away.
//
// The search stream is held by the test (a gate on the request) so the waiting state lasts as long as the test needs.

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

const HALL = '[data-slot="hall"]';

/** The least mean difference (summed r, g, b) the nearest strip, and each foot, must make against what is beneath it. */
const STRIP_VISIBLE = 35;
const FOOT_VISIBLE = 18;

/** Opens /results at Witching Hour with the search stream held until `release()` is called. */
async function openWaiting(page: Page) {
  const [a, b, c] = randomBytes(3);
  await page.setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) => route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }));
  await page.route("https://img.example.test/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript(() => window.localStorage.setItem("nd-fright", "witching-hour"));
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/search\/stream/, async (route) => {
    await gate;
    await route.continue().catch(() => undefined);
  });
  await page.goto(`/results?${QUERY}`);
  await expect(page.locator(`${HALL}[data-waiting]`)).toBeAttached({ timeout: 20_000 });
  await expect(page.locator(`${HALL} [data-part="strip"]`)).toHaveCount(6);
  return { release };
}

interface Seen {
  box: { x: number; y: number; width: number; height: number };
  inHall: boolean;
  inViewport: boolean;
  /** The product of the opacities up the tree, 0 when the element or an ancestor is not displayed or is hidden. */
  opacity: number;
  /** elementFromPoint at the middle of the box is the element, something inside it, or inside its door's segment. */
  top: boolean;
}

/** What a guest could see of every element matching `selector` in the hall, in document order. */
function look(page: Page, selector: string): Promise<Seen[]> {
  return page.evaluate(
    ([sel, hallSel]) => {
      const hall = document.querySelector(hallSel as string) as HTMLElement;
      const hb = hall.getBoundingClientRect();
      return [...document.querySelectorAll(sel as string)].map((el) => {
        const r = el.getBoundingClientRect();
        let opacity = 1;
        for (let n: Element | null = el; n; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.display === "none" || cs.visibility === "hidden") opacity = 0;
          opacity *= Number(cs.opacity);
        }
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        const segment = el.closest('[data-part="segment"]');
        const top = !!hit && (el === hit || el.contains(hit) || (segment !== null && segment.contains(hit)));
        return {
          box: { x: r.x, y: r.y, width: r.width, height: r.height },
          inHall: r.left >= hb.left && r.right <= hb.right && r.top >= hb.top && r.bottom <= hb.bottom,
          inViewport: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
          opacity,
          top,
        };
      });
    },
    [selector, HALL] as const,
  );
}

/** Freezes every animation in the hall at its first frame, so two screenshots differ only by what a test hides. */
async function freeze(page: Page) {
  await page.evaluate(() => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = 0;
    }
  });
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
}

/** The mean absolute colour difference (summed over r, g and b) inside each box, between two PNGs. */
async function meanDiffs(page: Page, a: Buffer, b: Buffer, boxes: Array<{ x: number; y: number; width: number; height: number }>): Promise<number[]> {
  return page.evaluate(
    async ([pa, pb, rects]) => {
      const load = (b64: string) =>
        new Promise<ImageData>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
            ctx.drawImage(img, 0, 0);
            resolve(ctx.getImageData(0, 0, img.width, img.height));
          };
          img.src = `data:image/png;base64,${b64}`;
        });
      const [ia, ib] = await Promise.all([load(pa as string), load(pb as string)]);
      return (rects as Array<{ x: number; y: number; width: number; height: number }>).map((r) => {
        const x0 = Math.max(0, Math.floor(r.x));
        const x1 = Math.min(ia.width, Math.ceil(r.x + r.width));
        const y0 = Math.max(0, Math.floor(r.y));
        const y1 = Math.min(ia.height, Math.ceil(r.y + r.height));
        let sum = 0;
        let n = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const k = (y * ia.width + x) * 4;
            for (let c = 0; c < 3; c++) sum += Math.abs((ia.data[k + c] as number) - (ib.data[k + c] as number));
            n++;
          }
        }
        return n === 0 ? 0 : sum / n;
      });
    },
    [a.toString("base64"), b.toString("base64"), boxes] as const,
  );
}

test.describe("the waiting hall at Witching Hour (R07.4)", () => {
  test.describe.configure({ timeout: 90_000 });
  test.use({ viewport: { width: 1440, height: 900 } });

  test("six shut doors with light under them, on screen, in the corridor, in front of nothing", async ({ page }) => {
    const { release } = await openWaiting(page);
    try {
      await expect(page.locator(`${HALL} [data-part="segment"][data-waiting]`)).toHaveCount(6);
      const strips = await look(page, `${HALL} [data-part="strip"]`);
      expect(strips).toHaveLength(6);
      strips.forEach((s, i) => {
        expect(s.box.width, `strip ${i} has a width`).toBeGreaterThan(0);
        expect(s.box.height, `strip ${i} has a height`).toBeGreaterThan(0);
        expect(s.inViewport, `strip ${i} is inside the viewport`).toBe(true);
        expect(s.inHall, `strip ${i} is inside the corridor`).toBe(true);
        expect(s.opacity, `strip ${i} is not faded out`).toBeGreaterThan(0);
      });
      // The door leaves are the strips' own doors: shut, drawn, and not number plates or signs yet.
      const leaves = await look(page, `${HALL} [data-part="segment"][data-waiting] [data-part="leaf"]`);
      expect(leaves).toHaveLength(6);
      leaves.forEach((l, i) => {
        expect(l.box.height, `door ${i} has a height`).toBeGreaterThan(0);
        expect(l.opacity, `door ${i} is not faded out`).toBeGreaterThan(0);
      });
      // Not behind another element: a point in the middle of each strip that is wide enough to hit lands on the strip
      // or on its own door (the nearest strips are tens of pixels across; the farthest only a few).
      const hittable = strips.filter((s) => s.box.width >= 4 && s.box.height >= 4);
      expect(hittable.length, "at least the nearest strips are large enough to hit").toBeGreaterThanOrEqual(3);
      hittable.forEach((s) => expect(s.top, `a strip at ${Math.round(s.box.x)},${Math.round(s.box.y)} is covered`).toBe(true));
    } finally {
      release();
    }
  });

  test("the Walker is on screen, in the corridor, and walks", async ({ page }) => {
    const { release } = await openWaiting(page);
    try {
      const walker = page.locator(`${HALL} [data-part="walker"]`);
      await expect(walker).toHaveCount(1);
      const feet = await look(page, `${HALL} [data-part="foot"]`);
      expect(feet).toHaveLength(2);
      feet.forEach((f, i) => {
        expect(f.box.width, `foot ${i} has a width`).toBeGreaterThan(4);
        expect(f.box.height, `foot ${i} has a height`).toBeGreaterThan(4);
        expect(f.inViewport, `foot ${i} is inside the viewport`).toBe(true);
        expect(f.inHall, `foot ${i} is inside the corridor`).toBe(true);
        expect(f.opacity, `foot ${i} is not faded out`).toBeGreaterThan(0);
      });

      // It walks: the walker's transform (the pace along the hall) and a foot's (the step) both change with time.
      const sample = () =>
        page.evaluate(() => {
          const w = document.querySelector('[data-slot="hall"] [data-part="walker"]');
          const f = document.querySelector('[data-slot="hall"] [data-part="foot"]');
          return { walker: w ? getComputedStyle(w).transform : "", foot: f ? getComputedStyle(f).transform : "" };
        });
      const first = await sample();
      expect(first.walker).not.toBe("none");
      const seen = { walker: new Set([first.walker]), foot: new Set([first.foot]) };
      await expect
        .poll(
          async () => {
            const s = await sample();
            seen.walker.add(s.walker);
            seen.foot.add(s.foot);
            return seen.walker.size > 1 && seen.foot.size > 1;
          },
          { timeout: 8000, intervals: [250] },
        )
        .toBe(true);
      // The walk really moves the feet across the screen, not only through a matrix: the box moved.
      const before = feet[0]?.box;
      await expect
        .poll(async () => ((await look(page, `${HALL} [data-part="foot"]`))[0]?.box.x ?? 0) !== before?.x || ((await look(page, `${HALL} [data-part="foot"]`))[0]?.box.y ?? 0) !== before?.y, { timeout: 8000 })
        .toBe(true);
      // Moving by transform only: the walker animates nothing but its transform.
      const props = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => {
            const t = (a.effect as KeyframeEffect | null)?.target as HTMLElement | null;
            return !!t && ["walker", "foot"].includes(t.getAttribute("data-part") ?? "");
          })
          .flatMap((a) => ((a.effect as KeyframeEffect).getKeyframes() as Keyframe[]).flatMap((k) => Object.keys(k).filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p)))),
      );
      expect(props.length).toBeGreaterThan(0);
      expect(new Set(props)).toEqual(new Set(["transform"]));
    } finally {
      release();
    }
  });

  test("the strips and the feet change what is drawn: pixels differ when they are taken away", async ({ page }) => {
    const { release } = await openWaiting(page);
    try {
      await freeze(page);
      const strips = (await look(page, `${HALL} [data-part="strip"]`)).map((s) => s.box);
      const feet = (await look(page, `${HALL} [data-part="foot"]`)).map((s) => s.box);
      const shown = await page.screenshot();
      await page.addStyleTag({ content: `${HALL} [data-part="strip"] { visibility: hidden !important; }` });
      const noStrips = await page.screenshot();
      await page.addStyleTag({ content: `${HALL} [data-part="walker"] { visibility: hidden !important; }` });
      const noWalker = await page.screenshot();

      // The nearest strip, the one a guest looks at first, is a clear bar of light.
      const [near] = await meanDiffs(page, shown, noStrips, strips.slice(0, 1));
      console.log(`waiting hall: nearest strip mean diff ${near?.toFixed(1)}`);
      expect(near, "the nearest strip is clearly drawn").toBeGreaterThan(STRIP_VISIBLE);
      // Every strip is drawn, however far.
      const all = await meanDiffs(page, shown, noStrips, strips);
      all.forEach((d, i) => expect(d, `strip ${i} is drawn`).toBeGreaterThan(8));

      // The feet shadows are two dark shapes on the lit floor.
      const foot = await meanDiffs(page, noStrips, noWalker, feet);
      console.log(`waiting hall: feet mean diff ${foot.map((d) => d.toFixed(1)).join(", ")}`);
      foot.forEach((d, i) => expect(d, `foot ${i} is drawn`).toBeGreaterThan(FOOT_VISIBLE));
    } finally {
      release();
    }
  });

  // Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored. Witching Hour keeps its Walker; Lights
  // On, which has no hall at all, is what stops the motion.
  test("with the OS asking for reduced motion: the strips show and the Walker still walks", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { release } = await openWaiting(page);
    try {
      await expect(page.locator(`${HALL} [data-part="walker"]`)).toHaveCount(1);
      const running = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === "running")
          .map((a) => (a as CSSAnimation).animationName),
      );
      expect(running, "the Walker paces and its feet step").toEqual(expect.arrayContaining(["hall-pace", "hall-step"]));
      const strips = await look(page, `${HALL} [data-part="strip"]`);
      expect(strips).toHaveLength(6);
      strips.forEach((s, i) => {
        expect(s.box.width, `strip ${i} has a width`).toBeGreaterThan(0);
        expect(s.inViewport && s.inHall, `strip ${i} is on screen`).toBe(true);
        expect(s.opacity, `strip ${i} is not faded out`).toBeGreaterThan(0);
      });
      const shown = await page.screenshot();
      await page.addStyleTag({ content: `${HALL} [data-part="strip"] { visibility: hidden !important; }` });
      const noStrips = await page.screenshot();
      const [near] = await meanDiffs(page, shown, noStrips, strips.slice(0, 1).map((s) => s.box));
      expect(near, "the nearest strip is clearly drawn").toBeGreaterThan(STRIP_VISIBLE);
    } finally {
      release();
    }
  });

  // Amended 2026-12-01 (R04.11.4): no dead controls while the hotels answer. The three Buttons are there from the
  // first paint, disabled and focusable, with the reason "The hotels are still answering."; the first door enables
  // them in place, so focus on the bar stays where it was.
  test("the bar says the hotels are still answering, then the same Buttons open the first door", async ({ page }) => {
    const { release } = await openWaiting(page);
    const names = ["Step back, previous hotel", "Open the door, view this hotel", "Walk on, next hotel"];
    const openDoor = page.getByRole("button", { name: names[1] });
    try {
      for (const name of names) {
        const button = page.getByRole("button", { name, exact: true });
        await expect(button).toHaveAttribute("aria-disabled", "true");
        await expect(button).toHaveAccessibleDescription("The hotels are still answering.");
      }
      await expect(page.getByText("The hotels are still answering.")).toBeVisible();
      await expect(page.getByText("No doors yet.")).toHaveCount(0);
      await openDoor.focus();
      await page.evaluate(() => {
        (document.activeElement as HTMLElement & { __nd?: boolean }).__nd = true;
      });
    } finally {
      release();
    }
    await expect(openDoor).not.toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
    await expect(page.getByText("The hotels are still answering.")).toHaveCount(0);
    expect(await page.evaluate(() => (document.activeElement as HTMLElement & { __nd?: boolean }).__nd === true), "focus stayed on the same Button").toBe(true);
  });

  test("the hotels land: the same doors take their hotels with no cut, the strips warm and the Walker goes", async ({ page }) => {
    const { release } = await openWaiting(page);
    // Mark the live elements: a remount would lose the mark.
    await page.evaluate(() => {
      document.querySelectorAll('[data-slot="hall"] [data-part="segment"]').forEach((el, i) => {
        (el as HTMLElement & { __nd?: number }).__nd = i;
      });
    });
    expect(await page.locator(`${HALL} [data-part="strip"][data-warm]`).count()).toBe(0);
    release();
    await expect(page.locator(`${HALL} [data-part="segment"][data-door-index], ${HALL} [data-part="leaf"][data-door-index]`).first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator(`${HALL}[data-waiting]`)).toHaveCount(0, { timeout: 30_000 });
    const kept = await page.evaluate(() =>
      [...document.querySelectorAll('[data-slot="hall"] [data-part="segment"]')].map((el) => (el as HTMLElement & { __nd?: number }).__nd).filter((n) => n !== undefined),
    );
    expect(kept.length, "the waiting doors became the hotels' doors on the same elements").toBeGreaterThanOrEqual(6);
    expect(await page.locator(`${HALL} [data-part="walker"]`).count()).toBe(0);
    // Waited for, not read once: under a loaded full suite the last strips can warm a few frames after the Walker goes.
    await expect(page.locator(`${HALL} [data-part="strip"][data-warm]`)).toHaveCount(6);
    const strips = await look(page, `${HALL} [data-part="strip"]`);
    strips.forEach((s, i) => expect(s.opacity, `strip ${i} still shows after the handover`).toBeGreaterThan(0));
  });
});
