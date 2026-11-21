// The Hall_Stage (R07.5.1): the pathless layout route around /results and /hotel/:id. It renders the page the
// route chose and, for the length of a camera move only, a frozen copy of the hall the guest opened a door of.
// `ResultsPage` unmounts the moment the URL changes, so the copy is built from the held run (`hold` stored it
// before the navigation) and not from a live results scene (R07.5.9). The move forward starts on the PUSH
// into a room (`shouldWalkIn`: full motion, a first visit to that entry, a valid navigation state) and ends at
// the cap or when its last animation does; the move back starts when the room asks for it (Back to the hall)
// and the stage holds the copy until the hall is on screen again. With no held hall (a reload, a shared link)
// or on browser history the stage draws nothing and the room shows at once (R07.5.6).
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Outlet, useLocation, useNavigationType } from "react-router";
import { HallStageContext } from "../../app/hall-stage-context";
import type { HallReverse, HallStageApi } from "../../app/hall-stage-context";
import { RouteLoading } from "../../app/route-loading";
import { readHotelNavState } from "../../lib/handoff/hotel-nav-state";
import { useFrightView } from "../../theme/fright";
import { markWalked, shouldWalkIn, WALK_IN_MAX_MS } from "../property/walk-timing";
import { heldRuns, latestHeldRun } from "./held-run";
import { stayNights } from "./stay-nights";
import type { HeldRun } from "./types";

// The copy is code the room page does not need on a direct load: it loads the first time a move plays, by
// which time the hall's own code is in the page.
const HeldHallPreview = lazy(() => import("./held-hall-preview"));

/** How long the frozen hall stays over the restored hall, so the real one has painted under it. */
const HALL_PAINT_MS = 100;

interface Move {
  /** The history entry of the room the move belongs to, or the hall's key for a move back. */
  id: string;
  held: HeldRun;
  nights: number;
}

/** The nights of the stay in a room's URL (`in` and `out` carry the search's dates), or 0. */
function nightsOf(search: string): number {
  const params = new URLSearchParams(search);
  return stayNights({ checkIn: params.get("in") ?? "", checkOut: params.get("out") ?? "" });
}

/** The held run for the hotel that `navState` names, or null: absent, expired, or not the door that was opened. */
function heldFor(navState: unknown, now: number): HeldRun | null {
  const nav = readHotelNavState(navState);
  if (nav === null) return null;
  const taken = latestHeldRun(heldRuns, now);
  if (taken.kind !== "fresh") return null;
  const { held } = taken;
  if (held.currentDoor !== nav.doorIndex || held.run.hotels[nav.doorIndex]?.name !== nav.hotelName) return null;
  return held;
}

export default function HallStage() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const { motion } = useFrightView();
  const inRoom = location.pathname.startsWith("/hotel/");

  // The move into a room, decided once per history entry, as the room page decides its own (walk-in.tsx).
  const decide = (): Move | null => {
    if (!inRoom) return null;
    if (!shouldWalkIn({ navigationType, navState: location.state, locationKey: location.key, motion })) return null;
    const held = heldFor(location.state, Date.now());
    return held === null ? null : { id: location.key, held, nights: nightsOf(location.search) };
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

  // The move back, asked for by the room. It outlives the room: the copy stays until the hall is drawn again.
  const [back, setBack] = useState<(Move & { settle(): void }) | null>(null);
  const backRef = useRef(back);
  useEffect(() => {
    backRef.current = back;
  }, [back]);
  const reverse = useCallback((): HallReverse | null => {
    if (motion === "reduced" || backRef.current !== null) return null;
    const held = heldFor(location.state, Date.now());
    if (held === null) return null;
    let settle: () => void = () => undefined;
    const done = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const move = { id: `back:${location.key}`, held, nights: nightsOf(location.search), settle };
    backRef.current = move;
    setBack(move);
    return {
      done,
      cancel: () => {
        settle();
        setBack((b) => (b === move ? null : b));
      },
    };
  }, [motion, location.key, location.state, location.search]);

  // A move back belongs to the room it started from. If the guest has gone in again before it was cleared (a new
  // room entry), it is over: the new entry plays its own move.
  if (back !== null && inRoom && back.id !== `back:${location.key}`) setBack(null);
  // Once the hall is back in the page (the route left the room), the copy goes after the hall has painted.
  useEffect(() => {
    if (back === null || inRoom) return;
    // A few frames' worth of time, by timer: this file keeps clear of requestAnimationFrame (canvas-guard).
    const id = window.setTimeout(() => setBack(null), HALL_PAINT_MS);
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

  return (
    <HallStageContext.Provider value={api}>
      <Suspense fallback={<RouteLoading />}>
        <Outlet />
      </Suspense>
      {active !== null && (
        <Suspense fallback={null}>
          <HeldHallPreview
            key={active.id}
            held={active.held}
            nights={active.nights}
            direction={direction}
            onDone={live !== null ? live.settle : endForward}
          />
        </Suspense>
      )}
    </HallStageContext.Provider>
  );
}
