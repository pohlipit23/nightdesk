// The Walk_In and Walk_Out (R05.9), as amended by the UI redesign (R07.5). The guest's hall plays the camera
// move itself: the Hall_Stage (features/search/hall-stage.tsx) keeps a frozen hall over the room for the length
// of the move, and this file holds the room's side of it (`CameraRise`, `useCameraGate`) and the way back
// (`walkOut`, which plays the move in reverse over the stage's hall).
// When there is no held hall (a PUSH from a hall that has already unmounted) the walk draws its own copy of
// the door over the page, as before, and `WalkIn` below stays as that fallback: the view turns to face the
// door, then the door swings in and the view pushes through while the page grows into place. Transforms and
// opacity only, on the Web Animations API, timed from `--nd-dur-walk`; a cap timer ends it at 1.6 s whatever
// happens. The page under the overlay renders from the first frame and is `inert` until the walk ends; then
// the `h1` takes focus. Mounted only per `shouldWalkIn` (walk-timing.ts); reduced motion and Lights On are cuts.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigationType } from "react-router";
import type { HallStageApi } from "../../app/hall-stage-context";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { useFrightView } from "../../theme/fright";
import { useRoomReady } from "./stage-signals";
import type { StageReverse } from "./stage-signals";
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
      window.clearTimeout(phaseTimer);
      // Hide the overlay before its animations are cancelled, so it never flashes back for a frame.
      overlay.current?.style.setProperty("opacity", "0");
      for (const a of running) a.cancel();
      release();
      setEnded(true);
      // Without preventScroll: the router keeps the hall's scroll offset, so the heading is brought into view.
      page?.querySelector<HTMLElement>("h1")?.focus();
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
    let phaseTimer = 0;
    const { turnMs, pushMs } = walkPhases(readDurationMs("--nd-dur-walk"));
    const t = travel();
    // The turn starts from the hall's own view of that wall: a left-wall door is drawn at rotateY(90deg) in
    // the hall (hall.css), a right-wall door at -90deg. The opposite sign swung the wall in from the wrong side.
    const s = side === "left" ? 1 : -1;
    // The door hangs on the side it was seen from and swings away from the guest.
    const h = side === "left" ? 1 : -1;

    try {
      if (turnMs <= 0 || pushMs <= 0 || !canAnimate(wall.current) || !canAnimate(overlay.current)) {
        cutSoon();
      } else {
        // Both phases go on the same timeline at once: the push is the turn's duration late, so it
        // keeps its full 0.6 of the walk and the whole walk ends on the 1.6 s cap, never after it.
        running.push(
          wall.current.animate([{ transform: `rotateY(${90 * t * s}deg)` }, { transform: "rotateY(0deg)" }], {
            duration: turnMs,
            easing: readCustomProperty("--nd-ease-walk") || "ease-in-out",
            fill: "backwards",
          }),
        );
        const ease = readCustomProperty("--nd-ease-swing") || "ease-out";
        // "forwards" only, so the waiting push never overrides the turn on the same element.
        const timing: KeyframeAnimationOptions = { duration: pushMs, delay: turnMs, easing: ease, fill: "forwards" };
        if (canAnimate(door.current)) {
          running.push(door.current.animate([{ transform: `rotateY(${18 * h}deg)` }, { transform: `rotateY(${100 * t * h}deg)` }], timing));
        }
        running.push(wall.current.animate([{ transform: "scale(1)" }, { transform: `scale(${1 + 1.4 * t})` }], timing));
        const fade = overlay.current.animate([{ opacity: 1 }, { opacity: 0 }], timing);
        running.push(fade);
        if (canAnimate(page)) {
          // "backwards" holds the page small and clear under the overlay until the push starts.
          running.push(
            page.animate(
              [
                { transform: pageScale(t), opacity: 0 },
                { transform: "none", opacity: 1 },
              ],
              { ...timing, fill: "backwards" },
            ),
          );
        }
        phaseTimer = window.setTimeout(() => setPhase("push"), turnMs);
        fade.finished.then(finish, () => undefined);
      }
    } catch {
      // An animation the browser refuses (a bad easing value, say) is a cut, not an error.
      for (const a of running) a.cancel();
      cutSoon();
    }
    return () => {
      // An unmount mid-walk (or StrictMode's replay) stops the walk without reporting it done.
      disposed = true;
      finished = true;
      window.clearTimeout(cap);
      window.clearTimeout(phaseTimer);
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
 * The room's side of the camera walk-in (R07.5.1, R07.5.4): the hall's frozen copy plays the move over the
 * page, and the page, which renders from its first frame, stays `inert` while that move runs, rises out of
 * the lamplight with the push, and gives the `h1` focus when the move ends (the stage's `moving` goes false)
 * or at the same cap. It draws nothing of its own. Mounted only where the stage plays the move
 * (`useCameraGate`); a PUSH with no held hall draws the `WalkIn` overlay instead.
 */
export function CameraRise({ moving, onDone }: { moving: boolean; onDone: () => void }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const done = useRef(onDone);
  const stop = useRef<() => void>(() => undefined);
  // The room is committed and inert, so the stage may start its move over it: its deadline and its copy begin here,
  // not when the stage itself commits, which on a cold load is before this page's code has arrived.
  const roomReady = useRoomReady();
  const ready = useRef(roomReady);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useLayoutEffect(() => {
    const page = pageOf(anchor.current);
    let running: Animation | null = null;
    let finished = false;
    let disposed = false;
    if (page) {
      page.inert = true;
      page.setAttribute("data-walk", "in");
      pivotOnViewport(page);
    }
    const release = () => {
      running?.cancel();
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
      release();
      // Without preventScroll: the router keeps the hall's scroll offset, so the heading is brought into view.
      page?.querySelector<HTMLElement>("h1")?.focus();
      done.current();
    };
    stop.current = finish;
    const cap = window.setTimeout(finish, WALK_IN_MAX_MS);
    ready.current();
    const { turnMs, pushMs } = walkPhases(readDurationMs("--nd-dur-walk"));
    try {
      if (canAnimate(page) && pushMs > 0) {
        // The page waits, small and clear, under the lamplight until the push starts, then rises out of it.
        running = page.animate(
          [
            { transform: pageScale(travel()), opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          { duration: pushMs, delay: turnMs, easing: readCustomProperty("--nd-ease-swing") || "ease-out", fill: "backwards" },
        );
      } else {
        queueMicrotask(() => {
          if (!disposed) finish();
        });
      }
    } catch {
      queueMicrotask(() => {
        if (!disposed) finish();
      });
    }
    return () => {
      // An unmount mid-move (or StrictMode's replay) leaves the page as it should be, without reporting done.
      disposed = true;
      finished = true;
      window.clearTimeout(cap);
      release();
    };
  }, []);

  // The stage's move is over: the page is the room, the focus is the heading.
  useEffect(() => {
    if (!moving) stop.current();
  }, [moving]);

  return <span ref={anchor} data-part="walk-anchor" hidden />;
}

/**
 * Whether this history entry plays the entry move, and the callback that ends it. Decided once per entry: a
 * PUSH from the hall with full motion walks; everything else is a cut (R05.9.4, R05.9.5). If the route
 * component is reused for another entry, the decision is made again for that entry. `byHall` says who plays
 * it: the stage's frozen hall when it holds one (`CameraRise` on the page), else the `WalkIn` overlay (a PUSH
 * from a hall that has already unmounted). The page keys both by `location.key`, so a walk never carries over
 * to another entry.
 */
export function useCameraGate(navState: unknown, hallPlays: boolean): { walking: boolean; byHall: boolean; finish: () => void } {
  const navigationType = useNavigationType();
  const location = useLocation();
  const { motion } = useFrightView();
  const key = location.key;
  const decide = () => {
    const walking = shouldWalkIn({ navigationType, navState, locationKey: key, motion });
    return { key, walking, byHall: walking && hallPlays };
  };
  const [gate, setGate] = useState(decide);
  let current = gate;
  if (gate.key !== key) {
    current = decide();
    setGate(current);
  }
  const finish = useCallback(() => {
    markWalked(key);
    setGate((g) => (g.key === key ? { ...g, walking: false } : g));
  }, [key]);
  return { walking: current.walking, byHall: current.byHall, finish };
}

/**
 * The Walk_Out (R05.9.3): the push reversed (the page shrinks and fades over the push duration), then `go`
 * (the page passes `() => navigate(-1)`). A zero duration, reduced motion or Lights On go at once. If the
 * page leaves on its own first (browser back during the fade), `go` is not called. If the page is still
 * there a while after `go` (the navigation did not happen), it is restored. Returns the Promise for the
 * Button's `onClick`.
 */
export function walkOut(
  page: HTMLElement | null,
  go: () => void | Promise<void>,
  stage?: Pick<HallStageApi, "reverse">,
): Promise<void> {
  const { pushMs } = walkPhases(readDurationMs("--nd-dur-walk"));
  // A cut: the step back at once, with nothing played.
  const cutBack = (): Promise<void> => {
    try {
      return Promise.resolve(go()).catch(() => undefined);
    } catch {
      return Promise.resolve();
    }
  };
  if (pushMs <= 0 || !canAnimate(page)) return cutBack();
  // With a held hall the move plays in reverse over the page (R07.5.5): the page shrinks into the light as
  // the hall's camera backs out, and the step back is taken when that ends. The page's own fade is the
  // reversed push (the first pushMs of the reversed move). Without a held hall the page's fade stands alone.
  // A stage that holds a hall whose place no longer fits the window (`cut`) has no move to play and no copy:
  // that is a cut too, not a hall that is absent, so the page does not play its own fade either.
  const camera: StageReverse | null = stage?.reverse() ?? null;
  if (camera?.cut === true) return cutBack();
  // Making the page inert drops focus from Back; it goes back there if the page stays.
  const from = document.activeElement instanceof HTMLElement && page.contains(document.activeElement) ? document.activeElement : null;
  page.inert = true;
  page.setAttribute("data-walk", "out");
  pivotOnViewport(page);
  const t = travel();
  return new Promise<void>((resolve) => {
    let out: Animation | null = null;
    let settled = false;
    const restore = () => {
      out?.cancel();
      camera?.cancel();
      page.inert = false;
      page.setAttribute("data-walk", "idle");
      page.style.transformOrigin = "";
      const focus = document.activeElement;
      if (from?.isConnected && (focus === null || focus === document.body)) from.focus({ preventScroll: true });
    };
    const leave = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(cap);
      if (!page.isConnected) {
        // The guest already left (browser back): going back again would skip the hall.
        out?.cancel();
        camera?.cancel();
        resolve();
        return;
      }
      try {
        // Tells the stage this is the room taking the step back (also at the cap), so it keeps its copy over the
        // restored hall for the paint beat; a route change without it is the guest leaving by browser history.
        camera?.handoff?.();
        // A data router's navigate can return a Promise; a rejected one restores the page too.
        Promise.resolve(go()).catch(restore);
      } catch {
        // The navigation failed outright: the guest stays on the page, as it was.
        restore();
        resolve();
        return;
      }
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
      // The step back waits for the camera too, when there is one: it ends at the same cap.
      const pageDone = out.finished.then(
        () => undefined,
        () => undefined,
      );
      // Motion cut to nothing during the move (the dial to Lights On, or reduced motion): the stage's copy ends
      // its move and settles `done`, but this animation would run on to its full length, the page inert and
      // shrinking. It is cancelled, which settles `pageDone`, and the step back is taken at once. The check is part
      // of the camera's own promise, so there is one chain to wait on and one rejection handler for it.
      const cameraDone = camera?.done.then(() => {
        if (t > 0 && travel() === 0) out?.cancel();
      });
      void Promise.all([pageDone, cameraDone]).then(leave, leave);
    } catch {
      leave();
    }
  });
}

export default WalkIn;
