// /results: the hall, or the flat list at Lights On. Owns the decoded search, the engine, the current door,
// the in-place search door, the opened door and the one live region. This is the only place that reads
// the presentation flag to choose the hall or the visible list (R04.13.4).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import { useLocation, useNavigate } from "react-router";
import { parseIsoDate } from "../../../shared/search-request-rules";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { createListboxController } from "../../components/listbox";
import { resultsHref } from "../../lib/handoff/hotel-nav-state";
import { decodeSearch, encodeSearchParts, searchKey } from "../../lib/handoff/search-url";
import type { SearchParam, SearchState } from "../../lib/handoff/search-url";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import { BrassPlate } from "./brass-plate";
import { countText, resultsCopy } from "./copy";
import { HotelList } from "./hotel-list";
import { statusLine } from "./hotel-text";
import "./results.css";
import { Hall as HallView } from "./hall";
import { DoorPlaceholder } from "./results-slots";
import type { InPlaceDoorProps } from "./results-slots";
import { expectOutcome } from "./search-outcome";
import { SearchNotices } from "./search-notices";
import { SearchProgress } from "./search-progress";
import { completionEffects, initialRun } from "./search-run";
import type { HallProps, SearchOutcome } from "./types";
import { useHotelSearch } from "./use-hotel-search";
import type { HotelSearchDeps } from "./use-hotel-search";
import { useLiveRegion } from "./use-live-region";
import { useOpenDoor } from "./use-open-door";

// Integration (task 5.1): the hall (lane C) is wired. The search door (lane A) still uses the stand-in;
// wiring it is this one line plus its import:
//   const InPlaceDoor: ComponentType<InPlaceDoorProps> = SearchDoor;   (import { SearchDoor } from "./search-door")
// after which results-slots.tsx is deleted.
const Hall: ComponentType<HallProps> = HallView;
const InPlaceDoor: ComponentType<InPlaceDoorProps> = DoorPlaceholder;

const DAY_MS = 86_400_000;
const IDLE_RUN = initialRun();

/** The guest's local calendar date, as ISO. */
export function localTodayIso(now: number = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Nights of the stay as calendar days (UTC dates), for the hall's wall tallies. */
export function stayNights(state: Pick<SearchState, "checkIn" | "checkOut">): number {
  const a = parseIsoDate(state.checkIn);
  const b = parseIsoDate(state.checkOut);
  return a === undefined || b === undefined ? 0 : Math.round((b - a) / DAY_MS);
}

const FILTER_PARAMS: Readonly<Record<string, SearchParam>> = { priceMax: "pmax", stars: "stars", name: "name" };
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
  const m = /^(?:Invalid|Unknown) field: ([A-Za-z]+)(?:\.([A-Za-z]+))?/.exec(message);
  const field = m?.[1];
  if (field === undefined) return [];
  if (field === "filter") {
    const sub = m?.[2];
    const one = sub !== undefined && Object.hasOwn(FILTER_PARAMS, sub) ? FILTER_PARAMS[sub] : undefined;
    return one !== undefined ? [one] : ["pmax", "stars", "name"];
  }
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
  if (state.filter) {
    const filter = { ...state.filter };
    if (has("pmax")) delete filter.priceMax;
    if (has("stars")) delete filter.stars;
    if (has("name")) delete filter.name;
    if (Object.keys(filter).length > 0) out.filter = filter;
    else delete out.filter;
  }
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
  const { play } = useSound();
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
    const fx = completionEffects(prev, run);
    if (fx.cue !== null) play(fx.cue);
    if (fx.announcement !== null) announce(fx.announcement);
  }, [run, announce, play]);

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
  const hallStatus = currentHotel !== undefined && current !== null ? statusLine(current, hotels.length, currentHotel) : idleStatus;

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
            onActivate={door.open}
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
            searchKey={search.key}
            nights={stayNights(state)}
            canShowMore={canShowMore}
            onShowMore={search.showMore}
            onWalkTo={walkTo}
            onOpen={door.open}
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
