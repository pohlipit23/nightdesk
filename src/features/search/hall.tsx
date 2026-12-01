// The hall at /results (mock `.lh`): a first-person CSS 3D corridor with one door per hotel. It is a picture
// of the same results as the list: the scene is aria-hidden with no focusable descendant (only itself at
// tabIndex -1, so a click can give it focus for the arrow keys), and the bar of Buttons under it is the
// operable path. Every way of opening a door calls `onOpen`; ResultsPage routes it to the one open function.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { profileOf, useFrightView } from "../../theme/fright";
import { swipeStep } from "./hall-swipe";
import { tiltFor, type TiltBox } from "./hall-tilt";
import { nextDoor, previousDoor, segmentDarkness, toDoors, visibleSlots, waitingDarkness } from "./doors";
import HallControls from "./hall-controls";
import HallDoor from "./hall-door";
import { HallCameraContext, HallFrozenLayoutContext } from "./hall-camera";
import { cameraStyle, hallStyle } from "./hall-geometry";
import WaitingDoors, { WAITING_DOORS, waitingSlots } from "./waiting-doors";

/** The idle wait before each creep, as a share of the ambient cycle (4.5 s of the token's 6 s). */
const CREEP_IDLE_SHARE = 0.75;
/** Window (ms) after a touch swipe during which any trailing synthetic click is ignored. */
const SWIPE_CLICK_GUARD_MS = 400;
import { HallScenery, useCreep } from "./hall-scenery";
import { figureDepth, hallLayout, sceneryFor, witchingHeadStart } from "./scenery-plan";
import type { DoorSlot, HallProps } from "./types";
import "./hall.css";

interface Handlers {
  /** Walks one door on (+1) or back (-1); true when the current door changed or more doors were asked for. */
  arrow(direction: 1 | -1): boolean;
  /** A click in the view, on a door leaf (its index) or elsewhere (null). */
  clickAt(index: number | null): void;
  frozen: boolean;
  /** False at Lights On: no tilt is written. */
  tilts: boolean;
}

export function Hall({
  hotels,
  lit,
  current,
  status,
  statusLine,
  listFocused,
  opened,
  cut,
  progress,
  searchKey,
  nights,
  canShowMore,
  filtered = false,
  onShowMore,
  onWalkTo,
  onOpen,
}: HallProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const view = useFrightView();
  // Set only by the Hall_Stage's frozen copy: it is the camera move's direction while a door is open.
  const camera = useContext(HallCameraContext);
  // Also only the copy's, and only on the way in: the corridor the live hall had when the door was opened.
  const frozenLayout = useContext(HallFrozenLayoutContext);
  // The creep runs only where the scenery changes (Witching Hour) with full motion; that level's motion
  // profile gives its timing. The motion-free profile is Lights On's (the OS reduced-motion setting is ignored).
  const profile = profileOf(view.motion === "reduced" ? "lights-on" : "witching-hour");

  const doors = toDoors(hotels, lit);
  // The hall waits while the search runs with fewer than six hotels: the slots without a hotel are drawn as
  // Waiting_Doors in the places their hotels will take (R07.4.1, R07.4.5). Only the real doors can be walked to.
  const waiting = (frozenLayout === null ? status === "searching" : frozenLayout.waiting) && doors.length < WAITING_DOORS;
  const slots: readonly DoorSlot[] = waiting ? [...doors, ...waitingSlots(doors.length)] : doors;
  const hasCurrent = current !== null && current >= 0 && current < doors.length;
  // With no doors yet the eye stands in the mouth of the hall (R04.11.14).
  const at = hasCurrent ? current : -1;
  const frozen = opened !== null;

  const walkTo = (index: number | null): boolean => {
    if (frozen || index === null || index === at || index < 0 || index >= doors.length) return false;
    onWalkTo(index);
    return true;
  };
  const step = (direction: 1 | -1) => walkTo(direction === 1 ? nextDoor(doors, at) : previousDoor(doors, at));
  const open = () => {
    if (!frozen && hasCurrent) onOpen(at);
  };
  // Both ways of asking for more doors share one guard: nothing after a door is opened, and one request at
  // a time, so "Show more hotels" and "Walk on" never start a second page while the first is loading.
  // The guard belongs to one search: a page still loading for an earlier search never blocks this one.
  const moreInFlight = useRef<{ key: string; request: Promise<void> } | null>(null);
  const showMore = (): Promise<void> => {
    if (frozen || !canShowMore) return Promise.resolve();
    if (moreInFlight.current?.key === searchKey) return moreInFlight.current.request;
    const request = Promise.resolve(onShowMore()).finally(() => {
      if (moreInFlight.current?.request === request) moreInFlight.current = null;
    });
    moreInFlight.current = { key: searchKey, request };
    return request;
  };
  const walkOn = (): void | Promise<void> => {
    if (frozen) return;
    if (step(1)) return;
    // At the last door with more to show, Walk on brings the next doors in (R04.11.5, R04.11.12).
    if (hasCurrent && at === doors.length - 1 && canShowMore) return showMore();
  };
  // A new search never waits on a page of an earlier one, even when its key comes back.
  useEffect(() => {
    moreInFlight.current = null;
  }, [searchKey]);

  // Arrow Up does what Walk on does, including bringing more doors in at the last door.
  const arrow = (direction: 1 | -1): boolean => {
    if (step(direction)) return true;
    if (direction === 1 && !frozen && hasCurrent && at === doors.length - 1 && canShowMore) {
      // A failed page shows in the results page's own error line; the key press needs no answer. The
      // current door does not move, so the key keeps its default action.
      showMore().catch(() => {});
    }
    return false;
  };
  const clickAt = (index: number | null) => {
    if (frozen) return;
    if (index === null) step(1);
    else if (index === at) open();
    else walkTo(index);
  };

  const handlers = useRef<Handlers | null>(null);
  useLayoutEffect(() => {
    handlers.current = { arrow, clickAt, frozen, tilts: profile.travel > 0 };
  });

  // Native listeners: the view is aria-hidden and only a pointer target; its keyboard path is the bar and
  // the arrow keys on the hall root, so it takes no React interaction props.
  useEffect(() => {
    const root = rootRef.current;
    const scene = viewRef.current;
    if (!root || !scene) return;
    let frame = 0;
    let touchStart: { id: number; x: number; y: number } | null = null;
    let lastSwipeAt = -Infinity;
    const isWaitingLeaf = (target: EventTarget | null) =>
      target instanceof Element && target.closest('[data-part="segment"][data-waiting] [data-part="leaf"]') !== null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      const target = event.target instanceof Element ? event.target : null;
      // The scene and the three walking Buttons only (R04.11.7); "Show more hotels" keeps its own keys.
      const walking = target?.closest('[data-part="step-back"], [data-part="open"], [data-part="walk-on"]');
      if (!target || !(target === scene || walking)) return;
      if (handlers.current?.arrow(event.key === "ArrowUp" ? 1 : -1)) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      if (Date.now() - lastSwipeAt < SWIPE_CLICK_GUARD_MS) return;
      const target = event.target instanceof Element ? event.target : null;
      // A waiting door's leaf (and what is on it) has no hotel to walk to or open, and a press on it is no press on
      // the hall behind it either. The rest of its segment (floor, ceiling, walls) is corridor like any other: a
      // press there still walks on to the next real hotel (R04.11.5).
      if (isWaitingLeaf(target)) return;
      const leaf = target ? target.closest<HTMLElement>("[data-door-index]") : null;
      const index = leaf ? Number(leaf.dataset.doorIndex) : null;
      handlers.current?.clickAt(index !== null && Number.isInteger(index) ? index : null);
    };
    const onTouchStart = (event: TouchEvent) => {
      if (handlers.current?.frozen || event.touches.length !== 1 || isWaitingLeaf(event.target)) {
        touchStart = null;
        return;
      }
      const touch = event.touches[0];
      touchStart = touch ? { id: touch.identifier, x: touch.clientX, y: touch.clientY } : null;
    };
    const onTouchCancel = () => {
      touchStart = null;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const start = touchStart;
      touchStart = null;
      if (!start || handlers.current?.frozen || isWaitingLeaf(event.target)) return;
      let touch: Touch | undefined;
      for (let i = 0; i < event.changedTouches.length; i++) {
        const candidate = event.changedTouches[i];
        if (candidate && candidate.identifier === start.id) {
          touch = candidate;
          break;
        }
      }
      touch ??= event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const step = swipeStep(dx, dy);
      if (step === null) return;
      lastSwipeAt = Date.now();
      handlers.current?.arrow(step);
    };
    // The hall's box is kept from the observer (size) and from scroll and resize (position), so the pointer frame never
    // forces a layout read. The tilt is written on the eye, the only reader, so the rest of the 3D subtree is not restyled.
    let box: TiltBox = { left: 0, top: 0, width: 0, height: 0 };
    const measureBox = () => {
      const r = root.getBoundingClientRect();
      box = { left: r.left, top: r.top, width: r.width, height: r.height };
    };
    measureBox();
    const sizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureBox);
    sizeObserver?.observe(root);
    window.addEventListener("scroll", measureBox, { passive: true });
    window.addEventListener("resize", measureBox);
    const onPointerMove = (event: PointerEvent) => {
      if (frame || event.pointerType === "touch" || handlers.current?.frozen || !handlers.current?.tilts) return;
      const pointer = { x: event.clientX, y: event.clientY };
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (handlers.current?.frozen || !handlers.current?.tilts) return;
        const value = tiltFor(pointer, box);
        const eye = scene.querySelector<HTMLElement>('[data-part="eye"]');
        if (!value || !eye) return;
        eye.style.setProperty("--hall-tilt-x", value.x);
        eye.style.setProperty("--hall-tilt-y", value.y);
      });
    };    root.addEventListener("keydown", onKeyDown);
    scene.addEventListener("click", onClick);
    scene.addEventListener("touchstart", onTouchStart, { passive: true });
    scene.addEventListener("touchend", onTouchEnd, { passive: true });
    scene.addEventListener("touchcancel", onTouchCancel, { passive: true });
    root.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      root.removeEventListener("keydown", onKeyDown);
      scene.removeEventListener("click", onClick);
      scene.removeEventListener("touchstart", onTouchStart);
      scene.removeEventListener("touchend", onTouchEnd);
      scene.removeEventListener("touchcancel", onTouchCancel);
      root.removeEventListener("pointermove", onPointerMove);
      sizeObserver?.disconnect();
      window.removeEventListener("scroll", measureBox);
      window.removeEventListener("resize", measureBox);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  // How far down the page the hall starts (the app header and anything above it), so the hall fills the
  // screen under it and the bar of Buttons is never below the fold (HALL_BLOCK in hall-geometry.ts).
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const top = `${Math.max(0, Math.round(root.getBoundingClientRect().top + window.scrollY))}px`;
      if (root.style.getPropertyValue("--hall-top") !== top) root.style.setProperty("--hall-top", top);
    };
    // The observer watches the body (the header above the hall can change height without a window resize,
    // as a font swap rewraps it). The hall's own height is part of the body's, so the change is made in
    // the next frame, never inside the observer's delivery; the top does not depend on the hall's height,
    // so it settles after one pass.
    let frame = 0;
    const later = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    window.addEventListener("resize", later);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    observer?.observe(document.body);
    return () => {
      window.removeEventListener("resize", later);
      observer?.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  // At Witching Hour the figure starts up to CREEP_HEAD_START steps nearer than with no creep, with the fog closed in
  // behind it, also under reduced motion (a placement, not a movement). Only the creep itself moves.
  // Capped per hall so a short one still leaves the figure room to creep (witchingHeadStart).
  // While the search runs the figure stays at its far place, so the doors the hotels answer from are all drawn
  // (the creep and its head start begin when the run is complete, R07.4.6).
  // The hall's depth is its slots: the six doors of a waiting hall stand where the hotels' doors will.
  const slotCount = slots.length;
  const headStart =
    view.scenery === "changing" && status !== "searching" ? witchingHeadStart({ doorCount: slotCount, current: at }) : 0;
  const figureAt = (steps: number) => figureDepth({ doorCount: slotCount, current: at, creep: headStart + steps });
  const { creep, dip } = useCreep({
    enabled: view.scenery === "changing" && profile.travel > 0 && status === "complete" && !frozen && doors.length > 0,
    // Amended 2026-11-21 (owner UAT): 4.5 s of idleness at the token's 6 s, down from 9 s, so it is seen.
    intervalMs: profile.durMs.ambient * CREEP_IDLE_SHARE,
    walkMs: profile.durMs.walk,
    searchKey,
    at,
    rootRef,
    nearerFrom: (steps) => figureAt(steps + 1) < figureAt(steps),
  });
  // With no head start the hall is the no-creep hall, whatever this search crept. The frozen copy lays out what
  // the live hall had when its door was opened, not what a stopped search with a fresh creep would give.
  const liveCreep = headStart === 0 ? 0 : headStart + creep;
  const layoutCreep = frozenLayout?.creep ?? liveCreep;
  const layout = hallLayout({ doorCount: slotCount, current: at, creep: layoutCreep });

  // A jump of more than one door is a cut: the drawn window moves at once, so a walk past doors that are
  // no longer drawn would show gaps in the corridor.
  // A step taken while the last one is still under way is a cut too: the segment the eye is still in may
  // already be gone. The cut lasts until the walk would have ended, then later changes animate again.
  // A change of scenery (between the door-only view and the view with scenery, while the hall stays mounted) is a cut too: the swap is immediate,
  // so the figure and the fog never move through a half-dressed hall.
  const [walk, setWalk] = useState({ at, scenery: view.scenery, cut: false, moving: false });
  if (walk.at !== at || walk.scenery !== view.scenery) {
    const jump = walk.at >= 0 && at >= 0 && Math.abs(at - walk.at) > 1;
    setWalk({ at, scenery: view.scenery, cut: jump || walk.moving || walk.scenery !== view.scenery, moving: true });
  }
  const walkMs = profile.durMs.walk;
  useEffect(() => {
    if (!walk.moving) return;
    const id = window.setTimeout(() => setWalk((w) => ({ ...w, cut: false, moving: false })), walkMs);
    return () => window.clearTimeout(id);
  }, [walk.moving, walk.at, walk.scenery, walkMs]);

  return (
    <div
      ref={rootRef}
      data-slot="hall"
      style={frozen ? { ...hallStyle(), ...cameraStyle(doorSideOf(opened)) } : hallStyle()}
      data-list-focus={listFocused ? "" : undefined}
      data-cut={cut || walk.cut || doors.length === 0 ? "" : undefined}
      data-arriving={status === "searching" ? "" : undefined}
      data-creeping={dip ? "" : undefined}
      data-waiting={waiting ? "" : undefined}
      data-layout-creep={layoutCreep}
      data-opened={frozen ? "" : undefined}
      data-camera={frozen && camera !== null ? camera : undefined}
    >
      <div ref={viewRef} data-part="view" aria-hidden="true" tabIndex={-1}>
        <div data-part="eye">
          <div data-part="track" style={{ "--current": at } as CSSProperties}>
            <HallScenery doorCount={slotCount} at={at} nights={nights} searchKey={searchKey} layout={layout}>
              {visibleSlots(slots, at, layout.ahead).map((door) => (
                <HallDoor
                  // The slot's index, not its hotel: a hotel landing hands the waiting door over in place (R07.4.5).
                  key={door.index}
                  door={door}
                  current={door.index === at}
                  dark={door.hotel === null ? waitingDarkness(door.index, at) : segmentDarkness(door.index, at, door.lampLit)}
                  scenery={sceneryFor(door.index, slotCount, nights)}
                  nights={nights}
                  opening={opened === door.index}
                />
              ))}
              {waiting && camera === null && <WaitingDoors answered={doors.length} progress={progress} motion={view.motion} />}
            </HallScenery>
          </div>
        </div>
      </div>
      <div data-part="vignette" aria-hidden="true" />
      <div data-part="dip" aria-hidden="true" data-dip={dip ? "" : undefined} />
      {frozen && <div data-part="fill" aria-hidden="true" />}
      <HallControls
        // Remounted per search, so no Button stays pending on an earlier search's page request.
        key={searchKey}
        statusLine={statusLine}
        doorCount={doors.length}
        status={status}
        filtered={filtered}
        current={hasCurrent ? at : null}
        canShowMore={canShowMore}
        onStepBack={() => step(-1)}
        onWalkOn={walkOn}
        onOpen={open}
        onShowMore={showMore}
        // The 2.5.3 check of the design's open question fails without them (axe label-content-name-mismatch),
        // so the bar carries the small plain lines, as the mock's buttons on the search door do.
        plainLines
      />
    </div>
  );
}

export default Hall;


