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
import type { Blood, BloodConfig, BloodFrame, Source } from "./blood-engine";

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

function boxOf(canvas: HTMLCanvasElement): Box {
  return { width: Math.max(1, canvas.clientWidth || canvas.width), height: Math.max(1, canvas.clientHeight || canvas.height) };
}

/** Sizes the canvas bitmap to its box at the capped pixel ratio, and returns the box in canvas units. */
function fit(canvas: HTMLCanvasElement, pen: CanvasRenderingContext2D, ratio: number): Box {
  const box = boxOf(canvas);
  canvas.width = Math.max(1, Math.round(box.width * ratio));
  canvas.height = Math.max(1, Math.round(box.height * ratio));
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  return box;
}

export function useBlood(canvasRef: RefObject<HTMLCanvasElement | null>, options: UseBloodOptions): void {
  const { presentation, motion } = useFrightView();
  const { seed, env, maxDpr = MAX_DPR, sources } = options;
  const latest = useRef(options);
  const engine = useRef<Blood | null>(null);
  const wake = useRef<(() => void) | null>(null);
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
    const box = fit(canvas, pen, ratio);
    // The engine reads width and height from this object on every step, so a resize can update it in place.
    const config: BloodConfig = { ...DEFAULT_CONFIG, ...latest.current.config, width: box.width, height: box.height };
    const colours: BloodColours = readColours(canvas);
    const blood = createBlood(config, latest.current.sources, mulberry32(seed));
    engine.current = blood;
    const paint = (frame: BloodFrame) => drawFrame(pen as Pen, frame, colours, config);

    if (motion === "reduced") {
      paint(settle(blood));
      latest.current.onSettled?.();
      return () => {
        engine.current = null;
      };
    }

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
    wake.current = () => {
      if (done) start();
    };
    host.doc.addEventListener("visibilitychange", onVisibility);
    start();

    const watch =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            const next = fit(canvas, pen, ratio);
            config.width = next.width;
            config.height = next.height;
          });
    watch?.observe(canvas);

    return () => {
      stop();
      watch?.disconnect();
      host.doc.removeEventListener("visibilitychange", onVisibility);
      wake.current = null;
      engine.current = null;
    };
    // The canvas, the level of motion, the seed and the config start a fresh engine; sources change in place below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasRef, presentation, motion, seed, configKey, env, maxDpr]);

  useEffect(() => {
    engine.current?.setSources(sources);
    wake.current?.();
  }, [sources]);
}
