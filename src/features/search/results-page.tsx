// /results: the hall, or the flat list at Lights On. Owns the decoded search, the engine, the current door,
// the in-place search door, the opened door and the one live region. This is the only place that reads
// the presentation flag to choose the hall or the visible list (R04.13.4).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import { useLocation, useNavigate } from "react-router";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { createListboxController } from "../../components/listbox";
import { resultsHref } from "../../lib/handoff/hotel-nav-state";
import { decodeSearch, encodeSearchParts, searchKey } from "../../lib/handoff/search-url";
import type { SearchParam, SearchState } from "../../lib/handoff/search-url";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import { BrassPlate } from "./brass-plate";
import { countText, resultsCopy, waitingStatus } from "./copy";
import { HotelList } from "./hotel-list";
import { statusLine } from "./hotel-text";
import "./results.css";
import { Hall as HallView } from "./hall";
import { createTapPacer } from "./arrival-taps";
import { rememberHallBox } from "./hall-box";
import { SearchDoor } from "./search-door";
import { expectOutcome } from "./search-outcome";
import { SearchNotices } from "./search-notices";
import { SearchProgress } from "./search-progress";
import { completionEffects, initialRun } from "./search-run";
import { stayNights } from "./stay-nights";
import type { HallProps, SearchDoorProps, SearchOutcome } from "./types";
import { useHotelSearch } from "./use-hotel-search";
import type { HotelSearchDeps } from "./use-hotel-search";
import { useLiveRegion } from "./use-live-region";
import { useOpenDoor } from "./use-open-door";

// Integration (task 5.1): the search door (lane A) in place and the hall (lane C).
type InPlaceDoorProps = Extract<SearchDoorProps, { mode: "in-place" }>;
const Hall: ComponentType<HallProps> = HallView;
const InPlaceDoor: ComponentType<InPlaceDoorProps> = SearchDoor;

const IDLE_RUN = initialRun();

/**
 * How long after a search starts with no hotel yet the count of zero is said. The start of the search is said
 * first ("Searching for hotels"); the polite region holds one message, so the count follows once that has been
 * heard, and not at all if a hotel answers before then (its own count is said instead).
 */
export const WAITING_ZERO_MS = 1500;

/** The guest's local calendar date, as ISO. */
export function localTodayIso(now: number = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export { stayNights };

const FIELD_PARAMS: Readonly<Record<string, SearchParam[]>> = {
  location: ["loc"],
  checkIn: ["in"],
  checkOut: ["out"],
  rooms: ["rooms"],
  sort: ["sort"],
  currency: ["cur"],
};

/** The search parameters an `invalid_request` message names ("Invalid field: rooms.0.adults"); [] if none. */
export function invalidParamsOf(message: string): SearchParam[] {
  const m = /^(?:Invalid|Unknown) field: ([A-Za-z]+)/.exec(message);
  const field = m?.[1];
  if (field === undefined) return [];
  // Stars is the only filter a search carries (R04.8.2), so any filter field names it.
  if (field === "filter") return ["stars"];
  return Object.hasOwn(FIELD_PARAMS, field) ? [...(FIELD_PARAMS[field] as SearchParam[])] : [];
}

/** The state without the values of the invalid parameters, to prefill `/` after a redirect. */
function withoutParams(state: SearchState, invalid: readonly SearchParam[]): Partial<SearchState> {
  const out: Partial<SearchState> = { ...state };
  const has = (p: SearchParam) => invalid.includes(p);
  if (has("loc") || has("lt") || has("ln")) delete out.location;
  if (has("in")) delete out.checkIn;
  if (has("out")) delete out.checkOut;
  if (has("rooms")) delete out.rooms;
  if (has("sort")) delete out.sort;
  if (has("cur")) delete out.currency;
  if (has("stars")) delete out.filter;
  return out;
}

function searchDoorHref(partial: Partial<SearchState>): string {
  const query = encodeSearchParts(partial).toString();
  return query === "" ? "/" : `/?${query}`;
}

export interface ResultsPageProps {
  /** Injected engine deps (tests). Production uses the real clock, timers and API. */
  deps?: Partial<HotelSearchDeps>;
}

export default function ResultsPage({ deps }: ResultsPageProps = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  // Each new query is checked against the local date of that moment, so a page left open past midnight
  // does not accept yesterday's check-in.
  const decoded = useMemo(() => decodeSearch(new URLSearchParams(location.search), localTodayIso()), [location.search]);

  useEffect(() => {
    if (decoded.ok) return;
    navigate(searchDoorHref(decoded.partial), { replace: true, state: { invalid: decoded.invalid } });
  }, [decoded, navigate]);

  if (!decoded.ok) return null;
  return <ResultsScene state={decoded.state} {...(deps ? { deps } : {})} />;
}

function ResultsScene({ state, deps }: { state: SearchState; deps?: Partial<HotelSearchDeps> }) {
  useRouteAnnouncer(resultsCopy.routeName);
  const navigate = useNavigate();
  // The key a sort, filter or Knock change navigates to: it searches afresh instead of restoring a held
  // run (R04.8.3). Going back to the hall leaves it unset, so a held run is restored (R04.12.4).
  const restartKey = useRef<string | null>(null);
  const restartFor = useCallback((key: string) => {
    const restart = restartKey.current === key;
    restartKey.current = null;
    return restart;
  }, []);
  const search = useHotelSearch(state, deps, restartFor);
  // Until the engine has begun the new key, the old snapshot is not this search: show it as idle.
  const stale = search.key !== searchKey(state);
  const run = stale ? IDLE_RUN : search.run;
  const shown = search.shown;
  const presentation = useFrightView().presentation === "plain" ? "list" : "hall";
  const [controller] = useState(() => createListboxController());
  const { message: liveMessage, announce } = useLiveRegion();
  const { play, setAmbient, pressed, status: soundStatus } = useSound();
  // The ambient bed belongs to the hall (`ambient-hall`): on while the hall is shown, off when the plain list
  // replaces it or the page is left. The engine still keeps it silent while muted, hidden or at Lights On.
  // Nothing turned it on before, so the hall had no sound at all (owner UAT 2).
  useEffect(() => {
    setAmbient(presentation === "hall");
    return () => setAmbient(false);
  }, [presentation, setAmbient]);
  const heading = useRef<HTMLHeadingElement>(null);
  const plate = useRef<HTMLButtonElement>(null);
  const [listFocused, setListFocused] = useState(false);
  const [doorShown, setDoorShown] = useState<false | { focus: "heading" | "stay-dates" }>(false);
  // Where focus goes after the next render: the h1 for a new search, the plate when the door closes.
  const focusNext = useRef<"heading" | "plate" | null>(null);

  const hotels = useMemo(() => run.hotels.slice(0, shown), [run.hotels, shown]);
  const filtered = state.filter !== undefined;
  const complete = run.status === "complete" || run.status === "empty";
  const count = countText(run.hotels.length, complete, filtered);
  // Network paging waits until the search has finished well; revealing what already arrived does not.
  const canShowMore = shown < run.hotels.length || (run.hasMore && (run.status === "complete" || run.status === "empty"));
  const door = useOpenDoor({ state, search, hotels });
  // Every way of opening a door (the list, the bar, a click on the hall) goes through here: the hall's place on
  // screen is remembered first, because the route changes under the hall and the Hall_Stage's frozen copy
  // plays the camera walk-in from that same place (R07.5.3). `useOpenDoor` itself is unchanged (R07.5.2).
  const { open: openDoorNow } = door;
  const heldKey = search.key;
  const openDoor = useCallback(
    (index: number) => {
      // Remembered for the room this door leads to: the stage plays the move for that search and hotel only.
      const hotel = hotels[index];
      rememberHallBox(document.querySelector('[data-slot="hall"]'), hotel === undefined ? undefined : { key: heldKey, propertyId: hotel.id });
      openDoorNow(index);
    },
    [openDoorNow, hotels, heldKey],
  );

  // The current door: none without doors, the first door on arrival (R04.11.3), unchanged when more
  // arrive, the held door on restore, and the guest's choice within this run of this activation.
  const runToken = `${search.activation}:${run.startedAt ?? ""}`;
  const [choice, setChoice] = useState<{ token: string; index: number } | null>(null);
  const chosen = choice !== null && choice.token === runToken ? choice.index : null;
  const heldDoor = search.restored === "fresh" ? (search.restoredDoor ?? 0) : 0;
  const preferred = chosen ?? heldDoor;
  const current = hotels.length === 0 ? null : Math.min(hotels.length - 1, Math.max(0, preferred));

  // Announcements, the knock and the h1 focus, once per change of the run (R04.5.3, R04.5.6, R04.11.17).
  const prevRun = useRef(run);
  const doorShownRef = useRef(doorShown);
  useEffect(() => {
    doorShownRef.current = doorShown;
  }, [doorShown]);
  useEffect(() => {
    const prev = prevRun.current;
    prevRun.current = run;
    if (prev === run) return;
    if (run.status === "searching" && (prev.status !== "searching" || prev.startedAt !== run.startedAt)) {
      announce(resultsCopy.searching);
      if (doorShownRef.current === false) heading.current?.focus();
    }
    const fx = completionEffects(prev, run, doorShownRef.current !== false);
    if (fx.cue !== null) play(fx.cue);
    if (fx.announcement !== null) announce(fx.announcement);
  }, [run, announce, play]);

  // The waiting hall (R07.4.4, R07.4.7): while the search runs and the hall is shown, the number of hotels that
  // have answered is said when it changes (and the zero at the start, once, after the start of the search has
  // been heard), and each hotel that answers taps its door once, paced at the engine's 300 ms gap. The taps
  // belong to the arrivals of the search that is running, through the update that ends it (polling can bring the
  // last hotels and the end in one update); a restored run, and the hotels Show more brings after the end, are
  // not arrivals. The completion knock is separate (completionEffects). The engine keeps the tap silent at
  // Lights On, muted or hidden. The six doors of the hall are scenery: any arrival taps, not the first six only.
  // The engine only checks mute when a queued tap is played, so the queue is the page's to keep: an arrival is
  // queued only while the hall is shown and sound is audible (on, ready, not Lights On), and what is waiting is
  // dropped when either stops, so no tap of an old burst is heard after the guest has turned back. The pacer keeps
  // the gap of the last tap through a drop, as the engine's gate does.
  const answered = run.hotels.length;
  const waitToken = `${search.activation}:${run.startedAt ?? ""}`;
  const waited = useRef<{ token: string; answered: number; live: boolean }>({ token: "", answered: 0, live: false });
  const pacer = useMemo(() => createTapPacer({ tap: () => play("door-tap") }), [play]);
  const tapping = presentation === "hall" && pressed && soundStatus === "ready";
  useEffect(() => {
    if (!tapping) pacer.reset();
  }, [tapping, pacer]);
  useEffect(() => () => pacer.reset(), [pacer]);
  useEffect(() => {
    let w = waited.current;
    if (w.token !== waitToken) {
      pacer.reset();
      // Only a search seen running has arrivals; a restored or finished run is just what it is.
      w = { token: waitToken, answered: 0, live: run.status === "searching" };
      waited.current = w;
    }
    if (!w.live) return;
    const arrived = answered - w.answered;
    w.answered = answered;
    const searching = run.status === "searching";
    if (!searching) w.live = false;
    if (presentation !== "hall" || arrived <= 0) return;
    if (tapping) pacer.add(arrived);
    if (searching) announce(waitingStatus(answered));
  }, [presentation, tapping, run.status, waitToken, answered, announce, pacer]);
  // The zero count is said once per search: a change of presentation cancels an unsent one, and does not repeat
  // one already sent.
  const zeroSaid = useRef("");
  const zeroPending = presentation === "hall" && run.status === "searching" && answered === 0;
  useEffect(() => {
    if (!zeroPending || zeroSaid.current === waitToken) return;
    const id = window.setTimeout(() => {
      zeroSaid.current = waitToken;
      announce(waitingStatus(0));
    }, WAITING_ZERO_MS);
    return () => window.clearTimeout(id);
  }, [zeroPending, waitToken, announce]);

  // Restore: the held door's option takes the highlight and focus, with no walk replayed (R04.12.4).
  const restoredFor = useRef<number | null>(null);
  useEffect(() => {
    if (search.restored !== "fresh" || stale || current === null || restoredFor.current === search.activation) return;
    const hotel = hotels[current];
    if (!hotel) return;
    restoredFor.current = search.activation;
    controller.highlight(hotel.id);
    controller.focus();
  }, [search.restored, search.activation, stale, current, hotels, controller]);
  // The render that restores a held run shows the held door with a cut, until the guest first walks (R04.12.7).
  const cut = search.restored === "fresh" && chosen === null;

  // invalid_request: back to the door with the field marked (Requirement 9.6). A message that names no
  // field keeps the guest here with "The desk cannot read that" and Knock again.
  useEffect(() => {
    if (stale || run.status !== "error" || run.error?.code !== "invalid_request") return;
    const invalid = invalidParamsOf(run.error.message);
    if (invalid.length === 0) return;
    navigate(searchDoorHref(withoutParams(state, invalid)), { replace: true, state: { invalid } });
  }, [stale, run.status, run.error, state, navigate]);

  // While the door is shown, a count that changes as hotels arrive is announced once; the count at
  // opening is not (R04.10.5). The end of the search announces itself, so it is not repeated here.
  const countAtOpen = useRef<string | null>(null);
  useEffect(() => {
    if (doorShown === false) {
      countAtOpen.current = null;
      return;
    }
    if (countAtOpen.current === null) {
      countAtOpen.current = count;
      return;
    }
    if (countAtOpen.current === count) return;
    countAtOpen.current = count;
    if (run.status === "searching") announce(count);
  }, [doorShown, count, run.status, announce]);

  // A failed "Show more hotels" is said once per failure (Requirement 7.9).
  useEffect(() => {
    if (search.moreError) announce(resultsCopy.moreFailed);
  }, [search.moreError, announce]);

  useEffect(() => {
    const target = focusNext.current;
    if (target === null || doorShown !== false) return;
    focusNext.current = null;
    if (target === "plate") plate.current?.focus();
    else heading.current?.focus();
  });

  const walkTo = useCallback(
    (index: number) => {
      if (door.opened !== null || index === current || index < 0 || index >= hotels.length) return;
      const hotel = hotels[index];
      if (!hotel) return;
      setChoice({ token: runToken, index });
      controller.highlight(hotel.id);
      announce(statusLine(index, hotels.length, hotel));
    },
    [door.opened, current, hotels, runToken, controller, announce],
  );

  const onHighlight = useCallback(
    (index: number) => {
      // Once a door is open the hall is frozen, the list's arrows included (R04.12.3).
      if (door.opened === null && index !== current) setChoice({ token: runToken, index });
    },
    [door.opened, current, runToken],
  );

  const showDoor = useCallback((focus: "heading" | "stay-dates") => setDoorShown({ focus }), []);
  const walkTheHall = useCallback(() => {
    focusNext.current = "plate";
    setDoorShown(false);
  }, []);

  // Knock in place with a changed search. The door walks back by itself when nothing changed (owner ruling
  // 2026-11-22: one button in place), so the same key here is only a safety net and searches afresh.
  const knockAgain = useCallback(
    (next: SearchState): Promise<SearchOutcome> => {
      focusNext.current = "heading";
      setDoorShown(false);
      const key = searchKey(next);
      if (key === search.key) return search.restart();
      const outcome = expectOutcome(key);
      restartKey.current = key;
      navigate(resultsHref(next));
      return outcome;
    },
    [navigate, search],
  );

  const sortOrFilterChange = useCallback(
    (next: SearchState) => {
      restartKey.current = searchKey(next);
      navigate(resultsHref(next), { replace: true });
    },
    [navigate],
  );

  const clearFilters = useCallback(() => {
    const next: SearchState = { ...state };
    delete next.filter;
    restartKey.current = searchKey(next);
    navigate(resultsHref(next), { replace: true });
  }, [navigate, state]);

  const inHall = presentation === "hall";
  const currentHotel = current === null ? undefined : hotels[current];
  // Before the first door: searching while the search runs, else the count (an empty or failed search
  // has its notice; the bar does not go on saying it is searching).
  const idleStatus = run.status === "searching" || run.status === "idle" ? resultsCopy.searching : count;
  const doorStatus = currentHotel !== undefined && current !== null ? statusLine(current, hotels.length, currentHotel) : idleStatus;
  // While the search runs the line says how many hotels have answered (R07.4.4); after it, the door's own line.
  const hallStatus = run.status === "searching" ? waitingStatus(run.hotels.length) : doorStatus;

  return (
    <section data-slot="results" data-presentation={presentation} data-door-shown={doorShown === false ? undefined : ""}>
      <div data-part="stage" inert={doorShown !== false}>
        <h1 ref={heading} tabIndex={-1} data-slot="costume-heading" data-part="heading" className={inHall ? "sr-only" : undefined}>
          <span data-slot="costume-name">{resultsCopy.heading.costume}</span>{" "}
          <span data-slot="costume-plain">{resultsCopy.heading.plain}</span>
        </h1>
        <BrassPlate ref={plate} state={state} count={count} onOpen={() => showDoor("heading")} />
        <SearchProgress progress={run.progress} visual={inHall ? "lamps" : "bar"} />
        <SearchNotices
          run={run}
          restored={search.restored}
          filtered={filtered}
          moreError={inHall && search.moreError}
          onKnockAgain={search.restart}
          onAutoRetry={search.autoRetry}
          onChangeDates={() => showDoor("stay-dates")}
          onClearFilters={clearFilters}
        />
        <div
          data-part="list"
          onFocus={() => setListFocused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setListFocused(false);
          }}
        >
          <HotelList
            hotels={hotels}
            presentation={inHall ? "assistive" : "visible"}
            controller={controller}
            arriving={run.status === "searching"}
            canShowMore={canShowMore}
            onShowMore={search.showMore}
            moreError={search.moreError}
            onHighlight={onHighlight}
            onActivate={openDoor}
            at={run.startedAt}
          />
        </div>
        {inHall ? (
          <Hall
            hotels={hotels}
            lit={Math.min(run.lit, hotels.length)}
            current={current}
            status={run.status}
            statusLine={hallStatus}
            listFocused={listFocused}
            opened={door.opened}
            cut={cut}
            progress={run.progress}
            searchKey={search.key}
            nights={stayNights(state)}
            canShowMore={canShowMore}
            filtered={filtered}
            onShowMore={search.showMore}
            onWalkTo={walkTo}
            onOpen={openDoor}
          />
        ) : null}
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </p>
      {doorShown !== false ? (
        <InPlaceDoor
          mode="in-place"
          state={state}
          countText={count}
          focus={doorShown.focus}
          onKnockAgain={knockAgain}
          onSortOrFilterChange={sortOrFilterChange}
          onWalkTheHall={walkTheHall}
        />
      ) : null}
    </section>
  );
}
