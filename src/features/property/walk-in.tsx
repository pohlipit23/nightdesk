// The Walk_In and Walk_Out (R05.9). The hall has unmounted by the time the room door renders, so the walk
// draws its own copy of the door over the page: the view turns to face the door, then the door swings in
// and the view pushes through while the page grows into place. Transforms and opacity only, on the Web
// Animations API, timed from `--nd-dur-walk`; a cap timer ends it at 1.6 s whatever happens. The page
// under the overlay renders from the first frame and is `inert` until the walk ends; then the `h1` takes
// focus. Mounted only per `shouldWalkIn` (walk-timing.ts); reduced motion and Lights On are cuts.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigationType } from "react-router";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { useFrightView } from "../../theme/fright";
import type { WalkInProps } from "./types";
import { markWalked, readCustomProperty, readDurationMs, shouldWalkIn, WALK_IN_MAX_MS, walkPhases } from "./walk-timing";
import "./walk.css";

/** The room door the walk belongs to: the closest `[data-slot="room-door"]`, else the anchor's parent. */
function pageOf(anchor: HTMLElement | null): HTMLElement | null {
  if (anchor === null) return null;
  return anchor.closest<HTMLElement>('[data-slot="room-door"]') ?? anchor.parentElement;
}

function travel(): number {
  const n = Number.parseFloat(readCustomProperty("--nd-motion-travel"));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 1) : 0;
}

const canAnimate = (el: Element | null): el is Element => el !== null && typeof el.animate === "function";

/** The page's start scale while it grows in, and its end scale while it shrinks away. */
const pageScale = (t: number) => `scale(${1 - 0.3 * t})`;

export function WalkIn({ hotelName, doorIndex, onDone }: WalkInProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const wall = useRef<HTMLDivElement>(null);
  const door = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"turn" | "push">("turn");
  const [ended, setEnded] = useState(false);
  const side = doorSideOf(doorIndex);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const page = pageOf(anchor.current);
    const running: Animation[] = [];
    let finished = false;
    if (page) {
      page.inert = true;
      page.setAttribute("data-walk", "in");
    }
    const release = () => {
      if (page) {
        page.inert = false;
        page.setAttribute("data-walk", "idle");
      }
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(cap);
      // Hide the overlay before its animations are cancelled, so it never flashes back for a frame.
      overlay.current?.style.setProperty("opacity", "0");
      for (const a of running) a.cancel();
      release();
      setEnded(true);
      page?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
      done.current();
    };
    const cap = window.setTimeout(finish, WALK_IN_MAX_MS);
    const { turnMs, pushMs } = walkPhases(readDurationMs("--nd-dur-walk"));
    const t = travel();
    const s = side === "left" ? -1 : 1;
    // The door hangs on the side it was seen from and swings away from the guest.
    const h = side === "left" ? 1 : -1;

    const push = () => {
      if (finished) return;
      setPhase("push");
      if (pushMs <= 0 || !canAnimate(overlay.current)) {
        finish();
        return;
      }
      const ease = readCustomProperty("--nd-ease-swing") || "ease-out";
      const timing: KeyframeAnimationOptions = { duration: pushMs, easing: ease, fill: "forwards" };
      if (canAnimate(door.current)) {
        running.push(door.current.animate([{ transform: `rotateY(${18 * h}deg)` }, { transform: `rotateY(${100 * t * h}deg)` }], timing));
      }
      if (canAnimate(wall.current)) {
        running.push(wall.current.animate([{ transform: "scale(1)" }, { transform: `scale(${1 + 1.4 * t})` }], timing));
      }
      const fade = overlay.current.animate([{ opacity: 1 }, { opacity: 0 }], timing);
      running.push(fade);
      if (canAnimate(page)) {
        running.push(
          page.animate(
            [
              { transform: pageScale(t), opacity: 0 },
              { transform: "none", opacity: 1 },
            ],
            { duration: pushMs, easing: ease, fill: "backwards" },
          ),
        );
      }
      fade.finished.then(finish, () => undefined);
    };

    if (turnMs <= 0 || !canAnimate(wall.current)) {
      finish();
    } else {
      const turn = wall.current.animate([{ transform: `rotateY(${90 * t * s}deg)` }, { transform: "rotateY(0deg)" }], {
        duration: turnMs,
        easing: readCustomProperty("--nd-ease-walk") || "ease-in-out",
        fill: "backwards",
      });
      running.push(turn);
      turn.finished.then(push, () => undefined);
    }
    return () => {
      // An unmount mid-walk (or StrictMode's second run) stops the walk without reporting it done.
      finished = true;
      window.clearTimeout(cap);
      for (const a of running) a.cancel();
      release();
    };
  }, [side]);

  const scene =
    ended || typeof document === "undefined"
      ? null
      : createPortal(
          <div ref={overlay} data-slot="walk-in" data-phase={phase} data-side={side} aria-hidden="true">
            <div ref={wall} data-part="wall">
              <div data-part="frame">
                <div data-part="spill" />
                <div ref={door} data-part="door">
                  <span data-part="sign">{hotelName}</span>
                  <span data-part="knob" />
                </div>
              </div>
            </div>
          </div>,
          document.body,
        );
  return (
    <>
      <span ref={anchor} data-part="walk-anchor" hidden />
      {scene}
    </>
  );
}

/**
 * Whether this page load walks in, decided once per mount, and the callback that ends it. A PUSH from the
 * hall with full motion walks; everything else is a cut (R05.9.4, R05.9.5).
 */
export function useWalkInGate(navState: unknown): { walking: boolean; finish: () => void } {
  const navigationType = useNavigationType();
  const location = useLocation();
  const { motion } = useFrightView();
  const [walking, setWalking] = useState(() => shouldWalkIn({ navigationType, navState, locationKey: location.key, motion }));
  const key = location.key;
  const finish = useCallback(() => {
    markWalked(key);
    setWalking(false);
  }, [key]);
  return { walking, finish };
}

/**
 * The Walk_Out (R05.9.3): the push reversed (the page shrinks and fades over the push duration), then `go`
 * (the page passes `() => navigate(-1)`). A zero duration, reduced motion or Lights On go at once. Returns
 * the Promise for the Button's `onClick`.
 */
export function walkOut(page: HTMLElement | null, go: () => void): Promise<void> {
  const { pushMs } = walkPhases(readDurationMs("--nd-dur-walk"));
  if (pushMs <= 0 || !canAnimate(page)) {
    go();
    return Promise.resolve();
  }
  page.inert = true;
  page.setAttribute("data-walk", "out");
  const t = travel();
  return new Promise<void>((resolve) => {
    let gone = false;
    const leave = () => {
      if (gone) return;
      gone = true;
      window.clearTimeout(cap);
      go();
      resolve();
    };
    const cap = window.setTimeout(leave, WALK_IN_MAX_MS);
    const out = page.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: pageScale(t), opacity: 0 },
      ],
      { duration: pushMs, easing: readCustomProperty("--nd-ease-swing") || "ease-in", fill: "forwards" },
    );
    out.finished.then(leave, leave);
  });
}

export default WalkIn;
