// The Hall_Stage (R07.5.1): the pathless layout route around /results and /hotel/:id. It renders the page the
// route chose and, for the length of a camera move only, a frozen copy of the hall the guest opened a door of.
// `ResultsPage` unmounts the moment the URL changes, so the copy is built from the held run (`hold` stored it
// before the navigation) and not from a live results scene (R07.5.9). The move forward starts on the PUSH
// into a room (`shouldWalkIn`: full motion, a first visit to that entry, a valid navigation state) and ends at
// the cap or when its last animation does; the move back starts when the room asks for it (Back to the hall)
// and the stage holds the copy until the hall is on screen again. With no held hall (a reload, a shared link)
// or on browser history the stage draws nothing and the room shows at once (R07.5.6).
//
// One lifecycle per move. The forward move starts when the ROOM says it is ready (`RoomReadyContext`: the room
// page has committed, its code loaded), not when the stage commits: the stage owns the deadline from that moment,
// as the room's own cap starts then, so the copy never finishes over a loading screen and marks the entry
// walked before the room's rise exists. A copy whose code is not here when the move would start is a cut: the
// room shows at once rather than waiting, dark and inert, for a copy that would then start on a different clock.
// A copy that fails to render ends its move (the room and its heading stay).
// A move back is the room's too: it asks for it, tells the stage when it takes the step back (`handoff`, also
// at its cap) and the stage keeps the copy over the restored hall only when the move ran to its end and was
// handed off. A copy the guest cut short with browser history, one still suspended at the cap, or one whose
// remembered place no longer fits the window is never drawn over the restored hall.
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Outlet, matchRoutes, useLocation, useNavigationType } from "react-router";
import { HallStageContext } from "../../app/hall-stage-context";
import type { HallReverse, HallStageApi } from "../../app/hall-stage-context";
import { RouteLoading } from "../../app/route-loading";
import { readHotelNavState } from "../../lib/handoff/hotel-nav-state";
import { useFrightView } from "../../theme/fright";
import { askedLook, rememberLook } from "../property/look";
import { RoomReadyContext } from "../property/stage-signals";
import type { ReverseSignals } from "../property/stage-signals";
import { markWalked, shouldWalkIn, WALK_IN_MAX_MS } from "../property/walk-timing";
import { hallBoxFits, peekHallBox } from "./hall-box";
import { findHeldRun, heldRuns } from "./held-run";
import { stayNights } from "./stay-nights";
import type { HeldRun } from "./types";

// The copy is code the room page does not need on a direct load. It is fetched while the hall is on screen at full
// motion (below), so the move can start the moment the room is ready. Fetched on demand only, a first walk-in waited
// on the room's code and then on the copy's in turn: the hall went, the screen stayed dark for about 400 ms and the
// copy came in with the start of its move already gone (owner report, 2026-11-22).
// The copy is drawn only once its code is here, and never through `lazy`: a lazy component suspends on its first
// render even when its code is already here (React then holds it back for its fallback throttle, about 300 ms), a
// copy still loading leaves the screen dark behind an empty fallback, and React keeps a rejected lazy loader for
// good, so one failed fetch would fail every later move. A move whose copy is not here yet is a cut instead.
const importHeldHall = () => import("./held-hall-preview");
type HeldHallModule = Awaited<ReturnType<typeof importHeldHall>>;
let heldHallChunk: Promise<HeldHallModule> | null = null;
let heldHallLoaded: HeldHallModule["default"] | null = null;
/** The copy's code, fetched once. A failed fetch is forgotten, so a later move can try again. */
export function loadHeldHall(): Promise<HeldHallModule> {
  heldHallChunk ??= importHeldHall().then(
    (module) => {
      heldHallLoaded = module.default;
      return module;
    },
    (error: unknown) => {
      heldHallChunk = null;
      throw error;
    },
  );
  return heldHallChunk;
}
/** Commits with the page inside the stage's Suspense boundary: it runs its effect only once that page is on screen. */
function Committed({ onCommit }: { onCommit(): void }) {
  useEffect(() => {
    onCommit();
  }, [onCommit]);
  return null;
}

/** How long the frozen hall stays over the restored hall, so the real one has painted under it. */
const HALL_PAINT_MS = 100;

/** How long the hall is on screen before the code of the way in is fetched, so the hall's own first paint comes first. */
export const PRELOAD_AFTER_MS = 600;

/** The room's route, matched as the router matches it: not case-sensitive, and `id` decoded as `useParams` gives it. */
const ROOM_ROUTES = [{ path: "/hotel/:id" }];

/** The hotel id of a room's URL (decoded, so `hotel%20west` is `hotel west`), or null when the URL is not a room's. */
function roomIdOf(pathname: string): string | null {
  return matchRoutes(ROOM_ROUTES, pathname)?.[0]?.params.id ?? null;
}

interface Move {
  /** The history entry of the room the move belongs to, or the hall's key for a move back. */
  id: string;
  held: HeldRun;
  propertyId: string;
  nights: number;
}

/** A move back: `settle` ends it (also when it is discarded), `holdsOver` says it ran to its end and was handed off. */
interface Back extends Move {
  settle(): void;
  /** The room is taking the step back now. */
  handoff(): void;
  /** The copy ended its move itself and the room handed off: only then does it stay over the restored hall. */
  holdsOver(): boolean;
}

/** The move back when the hall's remembered place is stale: nothing to play, so the room cuts. */
const CUT: HallReverse & ReverseSignals = { done: Promise.resolve(), cancel: () => undefined, handoff: () => undefined, cut: true };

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

export interface HallStageProps {
  /** Fetches the room page's code (the router's lazy import), while the hall is on screen. */
  preloadRoom?: () => Promise<unknown>;
}

export default function HallStage({ preloadRoom }: HallStageProps = {}) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const { motion } = useFrightView();
  const roomId = roomIdOf(location.pathname);
  const inRoom = roomId !== null;

  // The history entry whose page has committed inside the stage's Suspense boundary (`Committed` below). On a cold
  // load the results page's own code may still be coming; the hall is on screen only once it has committed.
  const [shownKey, setShownKey] = useState<string | null>(null);
  const pageCommitted = useCallback(() => setShownKey(location.key), [location.key]);
  const hallShown = !inRoom && shownKey === location.key;

  // While the hall is on screen, the code a door leads to is fetched ahead: the room page, and at full motion the
  // copy that plays the move. The delay counts from the hall's commit, so the fetches never compete with the code
  // and styles of its first paint. Nothing waits on it; a fetch that fails here is tried again when it is needed.
  useEffect(() => {
    if (!hallShown) return;
    const id = window.setTimeout(() => {
      preloadRoom?.().catch(() => undefined);
      if (motion === "full") loadHeldHall().catch(() => undefined);
    }, PRELOAD_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [hallShown, motion, preloadRoom]);

  // A look for the hotel overview asked for in the hall's address (the gallery's links, or the same link pasted into
  // a new tab) is kept for the session, so the door opened from this hall shows it (look.ts).
  const hallLook = inRoom ? null : askedLook(location.search);
  useEffect(() => {
    if (hallLook !== null) rememberLook(hallLook);
  }, [hallLook]);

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
  // The room says it is ready (it has committed under this stage): the entry whose move may now play.
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const roomReady = useCallback(() => setReadyKey(location.key), [location.key]);
  // The deadline of the move in (R07.5.4) and the copy both start with the room's readiness, not the stage's own
  // commit: on a cold load the room's code may still be coming (RouteLoading shows), and a move finished then
  // would mark the entry walked before the room's rise has mounted.
  let forwardPlays = forward !== null && readyKey === forward.id;
  // A copy whose code is not here when the room is ready is not waited for: the move is a cut, decided in this very
  // render (before anything is committed), so the room never sits dark and inert behind a copy still loading. The
  // entry is marked walked and the copy's code fetched for the next move once this commits.
  const [cutKey, setCutKey] = useState<string | null>(null);
  if (forwardPlays && heldHallLoaded === null) {
    forward = null;
    forwardPlays = false;
    setGate({ key: location.key, move: null });
    setCutKey(location.key);
  }
  useEffect(() => {
    if (cutKey === null) return;
    markWalked(cutKey);
    loadHeldHall().catch(() => undefined);
  }, [cutKey]);
  useLayoutEffect(() => {
    if (!forwardPlays) return;
    const id = window.setTimeout(endForward, WALK_IN_MAX_MS);
    return () => window.clearTimeout(id);
  }, [forwardPlays, endForward]);

  // The move back, asked for by the room. It outlives the room: the copy stays until the hall is drawn again.
  const [back, setBack] = useState<Back | null>(null);
  const backRef = useRef(back);
  useEffect(() => {
    backRef.current = back;
  }, [back]);
  const reverse = useCallback((): (HallReverse & ReverseSignals) | null => {
    if (motion === "reduced" || backRef.current !== null || roomId === null) return null;
    const held = heldFor(location.state, roomId, Date.now());
    if (held === null) return null;
    // The place the hall stood in was measured in the window as it was: if the window has changed since, the
    // restored hall will not be there, so there is no move to play back. That is a cut the room is told of, not
    // an absent hall: the room goes back at once, without the fade it plays on its own when there is no hall.
    const box = peekHallBox({ key: held.key, propertyId: roomId });
    if (box !== null && !hallBoxFits(box)) return CUT;
    // The copy's code is not here (it failed, or is still coming): a cut too, rather than a dark wait for it.
    if (heldHallLoaded === null) {
      loadHeldHall().catch(() => undefined);
      return CUT;
    }
    let resolve: () => void = () => undefined;
    const done = new Promise<void>((settled) => {
      resolve = settled;
    });
    let ended = false;
    let handed = false;
    const move: Back = {
      id: `back:${location.key}`,
      held,
      propertyId: roomId,
      nights: nightsOf(location.search),
      settle: () => {
        ended = true;
        resolve();
      },
      handoff: () => {
        handed = true;
      },
      holdsOver: () => ended && handed,
    };
    backRef.current = move;
    setBack(move);
    return {
      done,
      cancel: () => {
        move.settle();
        setBack((b) => (b === move ? null : b));
      },
      handoff: move.handoff,
      cut: false,
    };
  }, [motion, roomId, location.key, location.state, location.search]);

  // A move back belongs to the room it started from. If the guest has gone in again before it was cleared (a new
  // room entry), it is over: the new entry plays its own move.
  const backStale = back !== null && inRoom && back.id !== `back:${location.key}`;
  if (backStale) setBack(null);
  // Whatever takes a move back off the stage settles it (a committed cleanup, so also when the stage unmounts):
  // the room waiting on `done` is never left waiting on a move that no longer exists.
  useEffect(() => {
    if (back === null) return;
    return () => back.settle();
  }, [back]);
  // The route left the room, so the hall is back in the page. If the room handed the step back off after the copy
  // had run its move to the end, the copy goes after the hall has painted. Anything else is cut at once and is not
  // drawn at all (`live` below): the guest left by browser history partway, or the room's cap came while the copy
  // was still running or still suspended, and a copy that starts or goes on playing now would play over the hall.
  useEffect(() => {
    if (back === null || inRoom) return;
    // A few frames' worth of time, by timer: this file keeps clear of requestAnimationFrame (canvas-guard).
    const id = window.setTimeout(() => setBack((b) => (b === back ? null : b)), back.holdsOver() ? HALL_PAINT_MS : 0);
    return () => window.clearTimeout(id);
  }, [back, inRoom]);
  // A move back that never reaches the hall is not left over the page.
  useEffect(() => {
    if (back === null) return;
    const id = window.setTimeout(() => setBack((b) => (b === back ? null : b)), WALK_IN_MAX_MS * 2);
    return () => window.clearTimeout(id);
  }, [back]);

  const api = useMemo<HallStageApi>(() => ({ moving: forward !== null, reverse }), [forward, reverse]);
  // The setBack above takes effect on the render it asks for; this render must not draw the copy it just ended,
  // nor, once the route has left the room, a copy that was not handed off after running its move.
  const live = back !== null && !backStale && (inRoom || back.holdsOver()) ? back : null;
  const active = live ?? (forwardPlays ? forward : null);
  const direction = live !== null ? "out" : "in";
  // A move only starts with the copy's code here (above), so this is the loaded component or, for the one commit
  // before a cut takes effect, nothing.
  const HeldHallPreview = active === null ? null : heldHallLoaded;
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
      <RoomReadyContext.Provider value={roomReady}>
        <Suspense fallback={<RouteLoading />}>
          <Outlet />
          <Committed onCommit={pageCommitted} />
        </Suspense>
      </RoomReadyContext.Provider>
      {active !== null && HeldHallPreview !== null && (
        <MoveBoundary key={active.id} onFail={failMove}>
          <HeldHallPreview
            held={active.held}
            propertyId={active.propertyId}
            nights={active.nights}
            direction={direction}
            onDone={live !== null ? live.settle : endForward}
          />
        </MoveBoundary>
      )}
    </HallStageContext.Provider>
  );
}
