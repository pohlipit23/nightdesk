// The Walk_In and Walk_Out (R05.9). The hall has unmounted by the time the room door renders, so the walk
// draws its own copy of the door over the page: the view turns to face the door, then the door swings in
// and the view pushes through while the page grows into place. Transforms and opacity only, on the Web
// Animations API, timed from `--nd-dur-walk`; a cap timer ends it at 1.6 s whatever happens. The page
// under the overlay renders from the first frame and is `inert` until the walk ends; then the `h1` takes
// focus. Mounted only per `shouldWalkIn` (walk-timing.ts); reduced motion and Lights On are cuts.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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

/** A frame of slack so the push ends before the cap timer, not on it. */
const FRAME_MS = 20;

/**
 * Pivots the page round the point 40% down the viewport (where the door stood), in the page's own
 * coordinates, so a long page grows out of the door and not out of its own middle.
 */
function pivotOnViewport(page: HTMLElement): void {
  if (typeof page.getBoundingClientRect !== "function" || typeof window === "undefined") return;
  const top = page.getBoundingClientRect().top;
  page.style.transformOrigin = `50% ${Math.round(window.innerHeight * 0.4 - top)}px`;
}

export function WalkIn({ hotelName, doorIndex, onDone }: WalkInProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const wall = useRef<HTMLDivElement>(null);
  const door = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"turn" | "push">("turn");
  const [ended, setEnded] = useState(false);
  const { motion } = useFrightView();
  const side = doorSideOf(doorIndex);
  const done = useRef(onDone);
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // A layout effect, so the page is inert and a cut is decided before the first paint.
  useLayoutEffect(() => {
    const page = pageOf(anchor.current);
    const running: Animation[] = [];
    let finished = false;
    let disposed = false;
    if (page) {
      page.inert = true;
      page.setAttribute("data-walk", "in");
      pivotOnViewport(page);
    }
    const release = () => {
      if (page) {
        page.inert = false;
        page.setAttribute("data-walk", "idle");
        page.style.transformOrigin = "";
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
    // A cut decided during setup reports done after the commit, and only if this setup still stands
    // (StrictMode replays effects once; the replaced setup must not report a second time).
    const cutSoon = () =>
      queueMicrotask(() => {
        if (!disposed) finish();
      });
    stop.current = finish;
    const cap = window.setTimeout(finish, WALK_IN_MAX_MS);
    const started = performance.now();
    const { turnMs, pushMs } = walkPhases(readDurationMs("--nd-dur-walk"));
    const t = travel();
    const s = side === "left" ? -1 : 1;
    // The door hangs on the side it was seen from and swings away from the guest.
    const h = side === "left" ? 1 : -1;

    const push = () => {
      if (finished) return;
      try {
        setPhase("push");
        // Never longer than what is left before the cap, so a late turn does not cut the push short.
        const duration = Math.min(pushMs, WALK_IN_MAX_MS - (performance.now() - started) - FRAME_MS);
        if (duration <= 0 || !canAnimate(overlay.current)) {
          finish();
          return;
        }
        const ease = readCustomProperty("--nd-ease-swing") || "ease-out";
        const timing: KeyframeAnimationOptions = { duration, easing: ease, fill: "forwards" };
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
              { duration, easing: ease, fill: "backwards" },
            ),
          );
        }
        fade.finished.then(finish, () => undefined);
      } catch {
        // An animation the browser refuses (a bad easing value, say) is a cut, not an error.
        finish();
      }
    };

    try {
      if (turnMs <= 0 || !canAnimate(wall.current)) {
        cutSoon();
      } else {
        const turn = wall.current.animate([{ transform: `rotateY(${90 * t * s}deg)` }, { transform: "rotateY(0deg)" }], {
          duration: turnMs,
          easing: readCustomProperty("--nd-ease-walk") || "ease-in-out",
          fill: "backwards",
        });
        running.push(turn);
        turn.finished.then(push, () => undefined);
      }
    } catch {
      cutSoon();
    }
    return () => {
      // An unmount mid-walk (or StrictMode's replay) stops the walk without reporting it done.
      disposed = true;
      finished = true;
      window.clearTimeout(cap);
      for (const a of running) a.cancel();
      release();
    };
  }, [side]);

  // The dial turned to Lights On, or reduced motion came on, mid-walk: cut to the page.
  useEffect(() => {
    if (motion === "reduced") stop.current();
  }, [motion]);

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
 * Whether this history entry walks in, and the callback that ends it. Decided once per entry: a PUSH from
 * the hall with full motion walks; everything else is a cut (R05.9.4, R05.9.5). If the route component is
 * reused for another entry, the decision is made again for that entry. The page keys `WalkIn` by
 * `location.key`, so a walk never carries over to another entry.
 */
export function useWalkInGate(navState: unknown): { walking: boolean; finish: () => void } {
  const navigationType = useNavigationType();
  const location = useLocation();
  const { motion } = useFrightView();
  const key = location.key;
  const decide = () => ({ key, walking: shouldWalkIn({ navigationType, navState, locationKey: key, motion }) });
  const [gate, setGate] = useState(decide);
  let current = gate;
  if (gate.key !== key) {
    current = decide();
    setGate(current);
  }
  const finish = useCallback(() => {
    markWalked(key);
    setGate((g) => (g.key === key ? { key, walking: false } : g));
  }, [key]);
  return { walking: current.walking, finish };
}

/**
 * The Walk_Out (R05.9.3): the push reversed (the page shrinks and fades over the push duration), then `go`
 * (the page passes `() => navigate(-1)`). A zero duration, reduced motion or Lights On go at once. If the
 * page leaves on its own first (browser back during the fade), `go` is not called. If the page is still
 * there a while after `go` (the navigation did not happen), it is restored. Returns the Promise for the
 * Button's `onClick`.
 */
export function walkOut(page: HTMLElement | null, go: () => void): Promise<void> {
  const { pushMs } = walkPhases(readDurationMs("--nd-dur-walk"));
  if (pushMs <= 0 || !canAnimate(page)) {
    go();
    return Promise.resolve();
  }
  page.inert = true;
  page.setAttribute("data-walk", "out");
  pivotOnViewport(page);
  const t = travel();
  return new Promise<void>((resolve) => {
    let out: Animation | null = null;
    let settled = false;
    const restore = () => {
      out?.cancel();
      page.inert = false;
      page.setAttribute("data-walk", "idle");
      page.style.transformOrigin = "";
    };
    const leave = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(cap);
      if (!page.isConnected) {
        // The guest already left (browser back): going back again would skip the hall.
        out?.cancel();
        resolve();
        return;
      }
      go();
      window.setTimeout(() => {
        if (page.isConnected) restore();
      }, WALK_IN_MAX_MS);
      resolve();
    };
    const cap = window.setTimeout(leave, WALK_IN_MAX_MS);
    try {
      out = page.animate(
        [
          { transform: "none", opacity: 1 },
          { transform: pageScale(t), opacity: 0 },
        ],
        { duration: pushMs, easing: readCustomProperty("--nd-ease-swing") || "ease-in", fill: "forwards" },
      );
      out.finished.then(leave, leave);
    } catch {
      leave();
    }
  });
}

export default WalkIn;
