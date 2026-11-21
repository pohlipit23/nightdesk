// The blood's frame loop (R07.6.4, R07.6.5): one loop per canvas, run only while the Motion_Flag is full and the
// document is visible, stopped when the blood has settled and on unmount. At reduced motion the engine is run to
// its dry state at once and that one frame is drawn. This folder is the only place in src/ allowed to use
// requestAnimationFrame for a canvas (canvas-guard.test.ts).

import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { useFrightView } from "../../theme/fright";
import { drawFrame, readColours } from "./blood-draw";
import type { BloodColours, Pen } from "./blood-draw";
import { createBlood, mulberry32, settle } from "./blood-engine";
import type { BloodConfig, BloodFrame, Source } from "./blood-engine";

export interface BloodEnv {
  raf(callback: (timeMs: number) => void): number;
  caf(handle: number): void;
  doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  /** The device pixel ratio. */
  dpr(): number;
}

export const MAX_DPR = 2;

export const DEFAULT_CONFIG: Omit<BloodConfig, "width" | "height"> = {
  maxBeads: 24,
  gravity: 140,
  stick: 700,
  merge: 0.8,
  spread: 1.1,
  drain: 5000,
};

export interface UseBloodOptions {
  sources: readonly Source[];
  seed: number;
  config?: Partial<Omit<BloodConfig, "width" | "height">>;
  /** Called once the blood has settled (or was drawn settled at reduced motion). */
  onSettled?: () => void;
  /** Test seam: the frame source, the document and the pixel ratio. */
  env?: BloodEnv;
  /** Cap on the pixel ratio for a large surface. */
  maxDpr?: number;
  /**
   * The sources are placed relative to the layout, so they move on a resize while their keys stay the same. A frame
   * that has settled (or the still frame at reduced motion) is then drawn again from the current sources when the box
   * changes size or a source moves, instead of keeping its marks at the old place. Leave it off for sources in fixed
   * CSS pixels: the settled frame is then only repainted, as it was.
   */
  followLayout?: boolean;
}

function browserEnv(): BloodEnv {
  return {
    raf: (cb) => window.requestAnimationFrame(cb),
    caf: (h) => window.cancelAnimationFrame(h),
    doc: document,
    dpr: () => window.devicePixelRatio || 1,
  };
}

interface Box {
  width: number;
  height: number;
}

/** The size of a canvas that has no layout box to measure yet (the HTML canvas default). */
const FALLBACK_BOX: Box = { width: 300, height: 150 };

/**
 * The canvas's box in CSS pixels. A box with no size (hidden, or no layout as in jsdom) is not measurable and gives
 * null, so the bitmap, already scaled by the pixel ratio, is never read back as CSS pixels.
 */
function measure(canvas: HTMLCanvasElement): Box | null {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  return width > 0 && height > 0 ? { width, height } : null;
}

interface Fitted {
  box: Box;
  /** The bitmap changed size, so it was cleared and must be drawn again. */
  resized: boolean;
}

/**
 * Sizes the canvas bitmap to a measured box at the capped pixel ratio, and returns the box in canvas units. The bitmap
 * is only assigned when its size changes, since assigning it clears the canvas.
 */
function fit(canvas: HTMLCanvasElement, pen: CanvasRenderingContext2D, ratio: number, box: Box): Fitted {
  const width = Math.max(1, Math.round(box.width * ratio));
  const height = Math.max(1, Math.round(box.height * ratio));
  const resized = canvas.width !== width || canvas.height !== height;
  if (resized) {
    canvas.width = width;
    canvas.height = height;
  }
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { box, resized };
}

export function useBlood(canvasRef: RefObject<HTMLCanvasElement | null>, options: UseBloodOptions): void {
  const { presentation, motion } = useFrightView();
  const { seed, env, maxDpr = MAX_DPR, sources } = options;
  const latest = useRef(options);
  /** The sources the running engine was built from, so the first run of the sources effect finds nothing to do. */
  const applied = useRef<readonly Source[] | null>(null);
  /** How the running engine takes new sources: set by the effect that builds it. */
  const update = useRef<((next: readonly Source[]) => void) | null>(null);
  const configKey = JSON.stringify(options.config ?? {});

  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || presentation === "plain") return;
    const pen = canvas.getContext("2d");
    if (pen === null) return;
    const host = env ?? browserEnv();
    const ratio = Math.min(host.dpr(), maxDpr);
    // A canvas with no layout box yet (the HTML default size) starts from the fallback; later boxes must be measured.
    let box = fit(canvas, pen, ratio, measure(canvas) ?? FALLBACK_BOX).box;
    // The engine reads width and height from this object on every step, so a resize can update it in place.
    const config: BloodConfig = { ...DEFAULT_CONFIG, ...latest.current.config, width: box.width, height: box.height };
    const colours: BloodColours = readColours(canvas);
    const reduced = motion === "reduced";
    let current = latest.current.sources;
    let blood = createBlood(config, current, mulberry32(seed));
    applied.current = latest.current.sources;
    // The last frame drawn: resizing the bitmap clears it, and a settled canvas has no next frame to draw it again.
    let shown: BloodFrame | null = null;
    const paint = (frame: BloodFrame) => {
      shown = frame;
      drawFrame(pen as Pen, frame, colours, config);
    };

    let handle: number | null = null;
    let last: number | null = null;
    let done = false;
    const tick = (now: number) => {
      handle = null;
      const dt = last === null ? 0 : now - last;
      last = now;
      const frame = blood.step(dt);
      paint(frame);
      if (frame.settled) {
        done = true;
        latest.current.onSettled?.();
        return;
      }
      handle = host.raf(tick);
    };
    const start = () => {
      if (handle !== null || host.doc.visibilityState !== "visible") return;
      done = false;
      last = null;
      handle = host.raf(tick);
    };
    const stop = () => {
      if (handle !== null) host.caf(handle);
      handle = null;
    };
    const onVisibility = () => {
      if (host.doc.visibilityState === "visible") {
        if (!done) start();
      } else stop();
    };

    // At reduced motion the engine is run to its dry state at once and that one frame is drawn. A source that never
    // gives all it has cannot settle: the decoration is left out then, never drawn wet and never reported settled.
    const paintStill = (): boolean => {
      const frame = settle(blood);
      if (frame.settled) {
        paint(frame);
        return true;
      }
      shown = null;
      pen.clearRect(0, 0, config.width, config.height);
      return false;
    };
    // Measures the box now and sizes the bitmap to it, so a settle never runs against bounds the observer has not
    // delivered yet. Null when the box cannot be measured (the old one stands).
    const refit = (): { moved: boolean; resized: boolean } | null => {
      const measured = measure(canvas);
      if (measured === null) return null;
      const moved = measured.width !== box.width || measured.height !== box.height;
      const next = fit(canvas, pen, ratio, measured);
      box = next.box;
      config.width = box.width;
      config.height = box.height;
      return { moved, resized: next.resized };
    };
    // The frame drawn again from the sources as they are now, a fresh engine run to its dry state. Nothing is reported:
    // the blood had already settled. A source that cannot settle in one go is run live from the start at full motion.
    const redraw = () => {
      blood = createBlood(config, current, mulberry32(seed));
      if (paintStill() || reduced) return;
      blood = createBlood(config, current, mulberry32(seed));
      done = false;
      start();
    };
    // A source that kept its key but moved: only a layout-relative caller (followLayout) has these.
    const sourcesMoved = (next: readonly Source[]): boolean =>
      next.length !== current.length || next.some((s, i) => s.key !== current[i]?.key || s.x !== current[i]?.x || s.y !== current[i]?.y);

    if (reduced) {
      if (paintStill()) latest.current.onSettled?.();
      update.current = (next) => {
        refit();
        current = next;
        blood = createBlood(config, next, mulberry32(seed));
        if (paintStill()) latest.current.onSettled?.();
      };
    } else {
      update.current = (next) => {
        const rebuild = latest.current.followLayout === true && done && sourcesMoved(next);
        current = next;
        if (rebuild) {
          // The settled marks stand at the old places: draw them again, dry, from the sources as they are now.
          refit();
          redraw();
          return;
        }
        blood.setSources(next);
        // Pending again before the visibility-gated start, so a hidden tab restarts when it shows.
        if (!done) return;
        done = false;
        start();
      };
      host.doc.addEventListener("visibilitychange", onVisibility);
      start();
    }

    const watch =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            const next = refit();
            if (next === null) return;
            // A layout-relative source has moved with the box: the settled marks are drawn from where it is now.
            if (latest.current.followLayout === true && next.moved && (reduced || done)) {
              redraw();
              return;
            }
            if (next.resized && shown !== null) drawFrame(pen as Pen, shown, colours, config);
          });
    watch?.observe(canvas);

    return () => {
      stop();
      watch?.disconnect();
      host.doc.removeEventListener("visibilitychange", onVisibility);
      update.current = null;
    };
    // The canvas, the level of motion, the seed and the config start a fresh engine; sources change in place below.
  }, [canvasRef, presentation, motion, seed, configKey, env, maxDpr]);

  useEffect(() => {
    if (applied.current === sources) return;
    applied.current = sources;
    update.current?.(sources);
  }, [sources]);
}