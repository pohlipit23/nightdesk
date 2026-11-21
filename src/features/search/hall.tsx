// The hall at /results (mock `.lh`): a first-person CSS 3D corridor with one door per hotel. It is a picture
// of the same results as the list: the scene is aria-hidden with no focusable descendant (only itself at
// tabIndex -1, so a click can give it focus for the arrow keys), and the bar of Buttons under it is the
// operable path. Every way of opening a door calls `onOpen`; ResultsPage routes it to the one open function.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { profileOf, useFrightView } from "../../theme/fright";
import { nextDoor, previousDoor, segmentDarkness, toDoors, visibleDoors } from "./doors";
import HallControls from "./hall-controls";
import HallDoor from "./hall-door";
import { hallStyle } from "./hall-geometry";

/** The idle wait before each creep, as a share of the ambient cycle (4.5 s of the token's 6 s). */
const CREEP_IDLE_SHARE = 0.75;
import { HallScenery, useCreep } from "./hall-scenery";
import { figureDepth, hallLayout, sceneryFor, witchingHeadStart } from "./scenery-plan";
import type { HallProps } from "./types";
import "./hall.css";

interface Handlers {
  /** Walks one door on (+1) or back (-1); true when the current door changed or more doors were asked for. */
  arrow(direction: 1 | -1): boolean;
  /** A click in the view, on a door leaf (its index) or elsewhere (null). */
  clickAt(index: number | null): void;
  frozen: boolean;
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
  searchKey,
  nights,
  canShowMore,
  onShowMore,
  onWalkTo,
  onOpen,
}: HallProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const view = useFrightView();
  // The creep runs only where the scenery changes (Witching Hour) with full motion; that level's motion
  // profile gives its timing. Everywhere else it is off, so no other level's profile is needed.
  const profile = profileOf("witching-hour", view.motion === "reduced");

  const doors = toDoors(hotels, lit);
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
    handlers.current = { arrow, clickAt, frozen };
  });

  // Native listeners: the view is aria-hidden and only a pointer target; its keyboard path is the bar and
  // the arrow keys on the hall root, so it takes no React interaction props.
  useEffect(() => {
    const root = rootRef.current;
    const scene = viewRef.current;
    if (!root || !scene) return;
    let frame = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      const target = event.target instanceof Element ? event.target : null;
      // The scene and the three walking Buttons only (R04.11.7); "Show more hotels" keeps its own keys.
      const walking = target?.closest('[data-part="step-back"], [data-part="open"], [data-part="walk-on"]');
      if (!target || !(target === scene || walking)) return;
      if (handlers.current?.arrow(event.key === "ArrowUp" ? 1 : -1)) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      const leaf = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-door-index]") : null;
      const index = leaf ? Number(leaf.dataset.doorIndex) : null;
      handlers.current?.clickAt(index !== null && Number.isInteger(index) ? index : null);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (frame || event.pointerType === "touch" || handlers.current?.frozen) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (handlers.current?.frozen) return;
        const box = root.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return;
        // -0.5 to 0.5 across the hall, as the mock; CSS scales by the tilt degrees and --nd-motion-travel.
        const tilt = (n: number) => Math.min(0.5, Math.max(-0.5, n)).toFixed(3);
        root.style.setProperty("--hall-tilt-x", tilt((event.clientX - box.left) / box.width - 0.5));
        root.style.setProperty("--hall-tilt-y", tilt((event.clientY - box.top) / box.height - 0.5));
      });
    };
    root.addEventListener("keydown", onKeyDown);
    scene.addEventListener("click", onClick);
    root.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      root.removeEventListener("keydown", onKeyDown);
      scene.removeEventListener("click", onClick);
      root.removeEventListener("pointermove", onPointerMove);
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

  // At Witching Hour the figure starts CREEP_HEAD_START steps nearer than with no creep, with the fog closed in
  // behind it, also under reduced motion (a placement, not a movement). Only the creep itself moves.
  // Capped per hall so a short one still leaves the figure room to creep (witchingHeadStart).
  const headStart = view.scenery === "changing" ? witchingHeadStart({ doorCount: doors.length, current: at }) : 0;
  const figureAt = (steps: number) => figureDepth({ doorCount: doors.length, current: at, creep: headStart + steps });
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
  // With no head start the hall is the no-creep hall, whatever this search crept.
  const layout = hallLayout({ doorCount: doors.length, current: at, creep: headStart === 0 ? 0 : headStart + creep });

  // A jump of more than one door is a cut: the drawn window moves at once, so a walk past doors that are
  // no longer drawn would show gaps in the corridor.
  // A step taken while the last one is still under way is a cut too: the segment the eye is still in may
  // already be gone. The cut lasts until the walk would have ended, then later changes animate again.
  // A change of scenery (the view going between none and changing while the hall stays mounted) is a cut too: the figure and the fog take
  // their new places together, so the fog never stands in front of the figure on the way.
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
      style={hallStyle()}
      data-list-focus={listFocused ? "" : undefined}
      data-cut={cut || walk.cut || doors.length === 0 ? "" : undefined}
      data-arriving={status === "searching" ? "" : undefined}
      data-creeping={dip ? "" : undefined}

      data-opened={frozen ? "" : undefined}
    >
      <div ref={viewRef} data-part="view" aria-hidden="true" tabIndex={-1}>
        <div data-part="eye">
          <div data-part="track" style={{ "--current": at } as CSSProperties}>
            <HallScenery doorCount={doors.length} at={at} nights={nights} searchKey={searchKey} layout={layout}>
              {visibleDoors(doors, at, layout.ahead).map((door) => (
                <HallDoor
                  key={door.hotel.id}
                  door={door}
                  current={door.index === at}
                  dark={segmentDarkness(door.index, at, door.lampLit)}
                  scenery={sceneryFor(door.index, doors.length, nights)}
                  nights={nights}
                  opening={opened === door.index}
                />
              ))}
            </HallScenery>
          </div>
        </div>
      </div>
      <div data-part="vignette" aria-hidden="true" />
      <div data-part="dip" aria-hidden="true" data-dip={dip ? "" : undefined} />
      <HallControls
        // Remounted per search, so no Button stays pending on an earlier search's page request.
        key={searchKey}
        statusLine={statusLine}
        doorCount={doors.length}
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
