// The Hall_Stage (R07.5.1): the pathless layout route around /results and /hotel/:id. It renders the page the
// route chose and, for the length of a camera move only, a frozen copy of the hall the guest opened a door of.
// `ResultsPage` unmounts the moment the URL changes, so the copy is built from the held run (`hold` stored it
// before the navigation) and not from a live results scene (R07.5.9). The move forward starts on the PUSH
// into a room (`shouldWalkIn`: full motion, a first visit to that entry, a valid navigation state) and ends at
// the cap or when its last animation does; the move back starts when the room asks for it (Back to the hall)
// and the stage holds the copy until the hall is on screen again. With no held hall (a reload, a shared link)
// or on browser history the stage draws nothing and the room shows at once (R07.5.6).
//
// One lifecycle per move. The stage owns the forward move's deadline: it starts when the room commits, as the
// room's own cap does, whether or not the copy's code has loaded yet, so a slow chunk can never put the copy
// over a room that is already live. A copy that fails to load ends its move (the room and its heading stay).
// A move back that the guest cuts short with browser history is cut, not finished over the restored hall.
import { Component, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Outlet, matchPath, useLocation, useNavigationType } from "react-router";
import { HallStageContext } from "../../app/hall-stage-context";
import type { HallReverse, HallStageApi } from "../../app/hall-stage-context";
import { RouteLoading } from "../../app/route-loading";
import { readHotelNavState } from "../../lib/handoff/hotel-nav-state";
import { useFrightView } from "../../theme/fright";
import { markWalked, shouldWalkIn, WALK_IN_MAX_MS } from "../property/walk-timing";
import { hallBoxFits, peekHallBox } from "./hall-box";
import { findHeldRun, heldRuns } from "./held-run";
import { stayNights } from "./stay-nights";
import type { HeldRun } from "./types";

// The copy is code the room page does not need on a direct load: it loads the first time a move plays, by
// which time the hall's own code is in the page.
const HeldHallPreview = lazy(() => import("./held-hall-preview"));

/** How long the frozen hall stays over the restored hall, so the real one has painted under it. */
const HALL_PAINT_MS = 100;

/** A timer may fire a few ms before the clock says its time: a move this close to its cap has run its course. */
const CAP_SLACK_MS = 50;

/** The room's route, matched as the router matches it (not case-sensitive); `id` is the hotel's id. */
const ROOM_ROUTE = { path: "/hotel/:id", end: true } as const;

/** The hotel id of a room's URL, or null when the URL is not a room's. */
function roomIdOf(pathname: string): string | null {
  return matchPath(ROOM_ROUTE, pathname)?.params.id ?? null;
}

interface Move {
  /** The history entry of the room the move belongs to, or the hall's key for a move back. */
  id: string;
  held: HeldRun;
  propertyId: string;
  nights: number;
}

/** A move back: `settle` ends it (also when it is discarded), `ended` says whether it has been ended. */
interface Back extends Move {
  settle(): void;
  ended(): boolean;
  /** When it began (ms, `Date.now`). */
  startedAt: number;
}

/** The nights of the stay in a room's URL (`in` and `out` carry the search's dates), or 0. */
function nightsOf(search: string): number {
  const params = new URLSearchParams(search);
  return stayNights({ checkIn: params.get("in") ?? "", checkOut: params.get("out") ?? "" });
}

/**
 * The held run for the room's hotel, or null: no state, nothing held for that search, or not the door that was
 * opened. It looks the room's own search up (property, door, search id and start) rather than taking the newest
 * run held, and it changes nothing in the store, so a render that asks cannot consume an expiry.
 */
function heldFor(navState: unknown, propertyId: string, now: number): HeldRun | null {
  const nav = readHotelNavState(navState);
  if (nav === null) return null;
  return findHeldRun(heldRuns, now, {
    propertyId,
    hotelName: nav.hotelName,
    doorIndex: nav.doorIndex,
    searchId: nav.searchId,
    startedAt: nav.searchStartedAt,
  });
}

/** Catches a copy that fails to load (a lazy chunk the network dropped): the move ends and the page is left alone. */
class MoveBoundary extends Component<{ onFail(): void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onFail();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function HallStage() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const { motion } = useFrightView();
  const roomId = roomIdOf(location.pathname);
  const inRoom = roomId !== null;

  // The move into a room, decided once per history entry, as the room page decides its own (walk-in.tsx).
  const decide = (): Move | null => {
    if (roomId === null) return null;
    if (!shouldWalkIn({ navigationType, navState: location.state, locationKey: location.key, motion })) return null;
    const held = heldFor(location.state, roomId, Date.now());
    return held === null ? null : { id: location.key, held, propertyId: roomId, nights: nightsOf(location.search) };
  };
  const [gate, setGate] = useState(() => ({ key: location.key, move: decide() }));
  let forward = gate.move;
  if (gate.key !== location.key) {
    forward = decide();
    setGate({ key: location.key, move: forward });
  }
  const endForward = useCallback(() => {
    markWalked(location.key);
    setGate((g) => (g.key === location.key ? { key: g.key, move: null } : g));
  }, [location.key]);
  // The deadline of the move in (R07.5.4), started with the room's commit and not with the copy's mount: the
  // room's own cap starts then, so the copy never outlives the room's inert state, loaded late or not.
  const forwardId = forward === null ? null : forward.id;
  useLayoutEffect(() => {
    if (forwardId === null) return;
    const id = window.setTimeout(endForward, WALK_IN_MAX_MS);
    return () => window.clearTimeout(id);
  }, [forwardId, endForward]);

  // The move back, asked for by the room. It outlives the room: the copy stays until the hall is drawn again.
  const [back, setBack] = useState<Back | null>(null);
  const backRef = useRef(back);
  useEffect(() => {
    backRef.current = back;
  }, [back]);
  const reverse = useCallback((): HallReverse | null => {
    if (motion === "reduced" || backRef.current !== null || roomId === null) return null;
    const held = heldFor(location.state, roomId, Date.now());
    if (held === null) return null;
    // The place the hall stood in was measured in the window as it was: if the window has changed since, the
    // restored hall will not be there, so there is no move to play back (a cut).
    const box = peekHallBox({ key: held.key, propertyId: roomId });
    if (box !== null && !hallBoxFits(box)) return null;
    let resolve: () => void = () => undefined;
    const done = new Promise<void>((settled) => {
      resolve = settled;
    });
    let ended = false;
    const move: Back = {
      id: `back:${location.key}`,
      held,
      propertyId: roomId,
      nights: nightsOf(location.search),
      startedAt: Date.now(),
      settle: () => {
        ended = true;
        resolve();
      },
      ended: () => ended,
    };
    backRef.current = move;
    setBack(move);
    return {
      done,
      cancel: () => {
        move.settle();
        setBack((b) => (b === move ? null : b));
      },
    };
  }, [motion, roomId, location.key, location.state, location.search]);

  // A move back belongs to the room it started from. If the guest has gone in again before it was cleared (a new
  // room entry), it is over: the new entry plays its own move.
  if (back !== null && inRoom && back.id !== `back:${location.key}`) setBack(null);
  // Whatever takes a move back off the stage settles it (a committed cleanup, so also when the stage unmounts):
  // the room waiting on `done` is never left waiting on a move that no longer exists.
  useEffect(() => {
    if (back === null) return;
    return () => back.settle();
  }, [back]);
  // The route left the room, so the hall is back in the page. If the move had run its course (the room asked for
  // the step back once it ended, or its cap came), the copy goes after the hall has painted. If it had not, the
  // guest left by browser history, partway: the copy is cut at once and does not play over the restored hall.
  useEffect(() => {
    if (back === null || inRoom) return;
    const course = back.ended() || Date.now() - back.startedAt >= WALK_IN_MAX_MS - CAP_SLACK_MS;
    // A few frames' worth of time, by timer: this file keeps clear of requestAnimationFrame (canvas-guard).
    const id = window.setTimeout(() => setBack((b) => (b === back ? null : b)), course ? HALL_PAINT_MS : 0);
    return () => window.clearTimeout(id);
  }, [back, inRoom]);
  // A move back that never reaches the hall is not left over the page.
  useEffect(() => {
    if (back === null) return;
    const id = window.setTimeout(() => setBack((b) => (b === back ? null : b)), WALK_IN_MAX_MS * 2);
    return () => window.clearTimeout(id);
  }, [back]);

  const api = useMemo<HallStageApi>(() => ({ moving: forward !== null, reverse }), [forward, reverse]);
  // The setBack above takes effect on the render it asks for; this render must not draw the copy it just ended.
  const live = back !== null && !(inRoom && back.id !== `back:${location.key}`) ? back : null;
  const active = live ?? forward;
  const direction = live !== null ? "out" : "in";
  const failMove = () => {
    if (live === null) {
      endForward();
      return;
    }
    live.settle();
    setBack((b) => (b === live ? null : b));
  };

  return (
    <HallStageContext.Provider value={api}>
      <Suspense fallback={<RouteLoading />}>
        <Outlet />
      </Suspense>
      {active !== null && (
        <MoveBoundary key={active.id} onFail={failMove}>
          <Suspense fallback={null}>
            <HeldHallPreview
              held={active.held}
              propertyId={active.propertyId}
              nights={active.nights}
              direction={direction}
              onDone={live !== null ? live.settle : endForward}
            />
          </Suspense>
        </MoveBoundary>
      )}
    </HallStageContext.Provider>
  );
}
