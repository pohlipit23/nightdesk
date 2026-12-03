// The room door at /hotel/:id (spec property-and-key-rack): the assembly of the lanes. It reads the route,
// the search keys and the navigation state through src/lib/handoff/, runs the content, image and offer
// requests, keeps the guest's choices in the page reducer, and lays the house and its rooms out on the
// door as the approved mock does (door.css). The offer logic, the ports and the stores are bound here and
// nowhere else, so every part below stays testable with stubs.
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { WHOLE } from "../../../shared/money";
import type { Money } from "../../../shared/money";
import { breakDown } from "../../../shared/price-breakdown";
import { toTimeline, windowFaultNote } from "../../../shared/cancellation-timeline";
import { SEARCH_LIFETIME_MS } from "../../../shared/search-lifetime";
import { classifyApiError, normalizeRetryAfter } from "../../app/api-error-kind";
import type { ApiErrorKind } from "../../app/api-error-kind";
import { ApiErrorState } from "../../app/api-error-state";
import { useHallStage } from "../../app/hall-stage-context";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { usePageTurn } from "../../components/blood/page-turn";
import { Button } from "../../components/button";
import ClosetBreakdown from "../../components/closet-breakdown";
import CostumeHeading from "../../components/costume-heading";
import CurseClause from "../../components/curse-clause";
import FeeClock from "../../components/fee-clock/fee-clock";
import { fetchPlaces } from "../../lib/api/places";
import { fetchSearchPage } from "../../lib/api/search";
import { createStay } from "../../lib/api/stays";
import { readHotelNavState, resultsHref } from "../../lib/handoff/hotel-nav-state";
import { stayPagePath } from "../../lib/stay/route-for-state";
import { decodeSearch } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { useSound } from "../../sound/use-sound";
import { mark } from "../../theme/tokens";
import CheckRatesForm, { localTodayIso } from "./check-rates-form";
import { actionsCopy, headerCopy, notices, tabsCopy, tooManyStaysWait } from "./copy";
import type { NoticeText } from "./copy";
import HouseGallery from "./house-gallery";
import HousePanel from "./house-panel";
import LateStatus from "./late-status";
import { isExpired, loadStartOf, msUntilExpiry } from "./offer-expiry";
import { toOfferView } from "./offer-view";
import { initialPageState, pageReducer, photoPageOf } from "./page-state";
import PhotoDialog from "./photo-dialog";
import PhotoViewer, { photoFromImage, photoFromUrl } from "./photo-viewer";
import PropertyHeader from "./property-header";
import { runPropertySearch } from "./property-search";
import { reserve } from "./reserve";
import ReserveBar from "./reserve-bar";
import { groupOffers, revealBatches } from "./room-groups";
import RoomList from "./room-list";
import RoomRates from "./room-rates";
import RoomsWait from "./rooms-wait";
import RoomTabs from "./room-tabs";
import { contextHref, nightsOf, prefillOf, readSearchContext } from "./search-context";
import type { CheckRatesValues, Clock, CreateStay, DeriveOffers, OfferView, Photo, PropertyApi, RoomGroup, RunPropertySearch, SearchContext, SearchPort } from "./types";
import { defaultPropertyApi, usePropertyData } from "./use-property-data";
import { useOffers } from "./use-offers";
import WalkIn, { CameraRise, useCameraGate, walkOut } from "./walk-in";
import WallMarks from "./wall-marks";
import "./door.css";
import "./overview.css";

/** Everything the page talks to. The defaults are the real clients; tests pass stubs. */
export interface DoorPorts {
  api: PropertyApi;
  createStay: CreateStay;
  search: SearchPort;
  runSearch: RunPropertySearch;
  clock: Clock;
}

// The offer logic of lane A, bound once so the hooks see stable functions.
// An offer id the partner sends twice is one key: its first occurrence, as `groupOffers` keeps it, so the
// rack, the selection and the notices all see the same keys.
const derive: DeriveOffers = (rooms, nowMs, expired) => {
  const seen = new Set<string>();
  const offers = rooms.offers.filter((offer) => {
    if (seen.has(offer.id)) return false;
    seen.add(offer.id);
    return true;
  });
  const views = offers.map((offer) => toOfferView(offer, nowMs, expired, rooms.boardLabels));
  return { views, groups: groupOffers(views) };
};
const expiredBy = (nowMs: number, startedAtMs: number, saw410: boolean) => isExpired(nowMs, startedAtMs, saw410, SEARCH_LIFETIME_MS);
const msLeftBy = (nowMs: number, startedAtMs: number) => msUntilExpiry(nowMs, startedAtMs, SEARCH_LIFETIME_MS);

export const defaultDoorPorts: DoorPorts = {
  api: defaultPropertyApi,
  createStay: (input) => createStay(input),
  search: {
    search: (request, signal) => fetchSearchPage(request, signal),
    places: async (q, signal) => ({ places: await fetchPlaces(q, signal) }),
  },
  runSearch: runPropertySearch,
  clock: { now: () => Date.now() },
};

// Below 1024 px the rates column is too narrow for an 80 px mark beside the words (768 px: about 330 px),
// so the smaller mark is used there too; the design table names 768 px, the mock shrinks its marks the same way.
const NARROW = "(width < 64rem)";
const subscribeNarrow = (notify: () => void) => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const list = window.matchMedia(NARROW);
  list.addEventListener("change", notify);
  return () => list.removeEventListener("change", notify);
};
const readNarrow = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW).matches;

/** The RakedText height of a key: `--nd-mark-3` from 1024 px, `--nd-mark-2` below. */
function useMarkHeight(): number {
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
  return Number.parseFloat(mark[narrow ? "--nd-mark-2" : "--nd-mark-3"]);
}

const clockTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The lowest Selectable total of the page, or null. All offers of one rooms response share a currency. */
function lowestTotal(groups: readonly RoomGroup[]): Money | null {
  let low: Money | null = null;
  for (const group of groups) {
    if (group.fromTotal !== null && (low === null || group.fromTotal.amount < low.amount)) low = group.fromTotal;
  }
  return low;
}

/** True for a failure the shared session state answers (a session that could not be made or renewed). */
function isSessionCause(cause: unknown): boolean {
  if (cause === null || cause === undefined) return false;
  const kind = classifyApiError(cause).kind;
  return kind === "turnstile" || kind === "cold_key";
}

const guestsOf = (rooms: SearchState["rooms"]): number => rooms.reduce((n, room) => n + room.adults + room.children.length, 0);

/** A notice with its costume line (when it has one) and its plain meaning, and its way out. */
function Notice({ kind, text, children }: { kind: string; text: NoticeText; children?: ReactNode }) {
  return (
    <section data-slot="door-notice" data-kind={kind}>
      {text.costume !== null ? <CostumeHeading level={2} costume={text.costume} plain={text.plain} /> : <p>{text.plain}</p>}
      {children ? <div data-part="actions">{children}</div> : null}
    </section>
  );
}


/**
 * What a reserve press left on the door besides the reducer's notice: a wait to show. A rate limit carries
 * its own number, so a second 429 starts a fresh countdown; a session wait keeps its place (and its count of
 * Turnstile failures) across retries.
 */
type SessionKind = Exclude<ApiErrorKind, { kind: "other" | "rate_limited" }>;
type Hold =
  | { kind: "too_many"; until: string | null }
  | { kind: "limited"; retryAfter: number; n: number; offerId: string }
  | { kind: "session"; session: SessionKind; offerId: string };
let limitedCount = 0;

/**
 * The context a search on this page found, for the history entry it replaced (its `searchId` never travels
 * in the URL). The entry carries the token, so another entry for the same hotel and query never reuses it.
 */
interface Found {
  ctx: SearchContext;
  token: string;
}

/** A token unique across page loads, so entries on both sides of a reload never share one. */
function newDoorToken(): string {
  const random = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  return `door-search-${random ? random() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
}

/**
 * The history entry each door-search token replaced. The replace is the same visit to the door, so the
 * door stays mounted through it; any other entry is another visit and mounts a fresh door.
 */
const replacedEntries = new Map<string, string>();

/** The token a replaced history entry carries; null for any other entry. */
function foundTokenOf(state: unknown): string | null {
  try {
    if (typeof state !== "object" || state === null) return null;
    const token = (state as { doorSearch?: unknown }).doorSearch;
    return typeof token === "string" ? token : null;
  } catch {
    return null;
  }
}

/**
 * One visit to the door: `entry` names the history entry it was mounted for (`DoorRoute` remounts the door
 * for every other entry), so nothing the guest did on one entry carries over to another.
 */
export function RoomDoor({ ports, entry }: { ports: DoorPorts; entry?: string }) {
  const { id: rawId } = useParams();
  const propertyId = rawId ?? "";
  const location = useLocation();
  const navigate = useNavigate();
  const { turn } = usePageTurn();
  const { play } = useSound();
  const [entryId] = useState(() => entry ?? location.key);
  const today = localTodayIso();
  const nav = useMemo(() => readHotelNavState(location.state), [location.state]);
  const routeContext = useMemo(
    () => readSearchContext(new URLSearchParams(location.search), location.state, today),
    [location.search, location.state, today],
  );
  const prefill = useMemo(() => prefillOf(new URLSearchParams(location.search), today), [location.search, today]);
  const decoded = useMemo(() => {
    const result = decodeSearch(new URLSearchParams(location.search), today);
    return result.ok ? result.state : null;
  }, [location.search, today]);

  // A search this page ran: the context it found, handed back to the offers hook as the very same object,
  // so the hook sees one context and sends one rooms request for it.
  const [found, setFound] = useState<Found | null>(null);
  const foundNow = found !== null && foundTokenOf(location.state) === found.token ? found.ctx : null;
  const context = foundNow ?? routeContext;
  // What the guest last asked Check rates for, so Change dates after an empty search starts from it. A
  // search that finds the hotel retires it: from then on the context it found is the starting point.
  const [draft, setDraft] = useState<Partial<SearchState> | null>(null);

  const onContext = useCallback(
    (ctx: SearchContext) => {
      const token = newDoorToken();
      replacedEntries.set(token, entryId);
      setFound({ ctx, token });
      setDraft(null);
      // With a HotelNavState the search replaces its searchId and start; without one they stay in memory,
      // so "Back to the hall" never treats the page as reached from the hall (R05.7.3, R05.8.2).
      const state = nav === null ? { doorSearch: token } : { ...nav, searchId: ctx.searchId, searchStartedAt: ctx.startedAt, doorSearch: token };
      void navigate(contextHref(propertyId, ctx.state), { replace: true, state });
    },
    [navigate, nav, propertyId, entryId],
  );

  const data = usePropertyData(propertyId, { api: ports.api });
  const offers = useOffers(propertyId, context, {
    derive,
    isExpired: expiredBy,
    msUntilExpiry: msLeftBy,
    loadStartOf,
    api: ports.api,
    clock: ports.clock,
    search: ports.search,
    runSearch: ports.runSearch,
    onContext,
  });
  const [page, dispatch] = useReducer(pageReducer, undefined, initialPageState);
  const [hold, setHold] = useState<Hold | null>(null);
  const [changingDates, setChangingDates] = useState(false);
  const [dialog, setDialog] = useState<{ photo: Photo | null; opener: HTMLElement | null }>({ photo: null, opener: null });
  const [failedRoomPhotos, setFailedRoomPhotos] = useState<ReadonlySet<string>>(() => new Set());
  const markHeight = useMarkHeight();
  const article = useRef<HTMLElement>(null);
  const reserving = useRef(false);
  const [pending, setPending] = useState(false);
  // Presses of "Take this key", which accept the selected key's cancellation terms: the fee clock strikes on each.
  const [accepted, setAccepted] = useState(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // The control that takes focus after the guest's own press replaced the one they pressed: a notice's
  // action (design Error Handling) or the Check rates form opened by Change dates.
  const focusNext = useRef<string | null>(null);
  // A render with nothing else to change, so the focus above is applied.
  const [, setRenders] = useState(0);
  // Check rates was pressed but the hotel's details came without a name to search by.
  const [nameless, setNameless] = useState(false);

  const content = data.content.data;
  const contentFailed = data.content.status === "failed";
  // A blank name (the Worker sends "" when the partner has none) names nothing: the hall's name stands.
  const contentName = content !== null && content.name.trim() !== "" ? content.name : null;
  const navName = nav !== null && nav.hotelName.trim() !== "" ? nav.hotelName : null;
  const hotelName = contentName ?? navName ?? "";
  let name: string = headerCopy.routeFallback;
  if (hotelName !== "") name = hotelName;
  else if (contentFailed || content !== null) name = headerCopy.nameUnavailable;

  // Announced once, with the name known on arrival; the title follows the content without moving focus.
  const [announced] = useState(name);
  useRouteAnnouncer(announced);
  useEffect(() => {
    document.title = `${name} - Night Desk`;
  }, [name]);

  // The camera walk-in: the hall stage above plays the move over this page when it holds the hall; this page
  // renders from its first frame, inert until the move ends (R07.5.1). Otherwise the overlay is the fallback.
  const stage = useHallStage();
  const walk = useCameraGate(location.state, stage.moving);

  // The pinned reserve bar's real height, for the page's scroll padding (door.css): a key or a control
  // reached by Tab is scrolled clear of the bar however far its words wrap or the text is zoomed.
  useEffect(() => {
    const root = article.current;
    const html = document.documentElement;
    if (root === null || typeof ResizeObserver === "undefined") return;
    const feet = root.querySelectorAll<HTMLElement>('[data-slot="door-panel"][data-kind="room"] > [data-area="foot"]');
    const measure = () => {
      let height = 0;
      for (const foot of feet) height = Math.max(height, foot.getBoundingClientRect().height);
      if (height > 0) html.style.setProperty("--door-foot-block", `${Math.ceil(height)}px`);
      else html.style.removeProperty("--door-foot-block");
    };
    const observer = new ResizeObserver(measure);
    for (const foot of feet) observer.observe(foot);
    measure();
    return () => observer.disconnect();
  });
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty("--door-foot-block");
    },
    [],
  );

  // The offers arrived, or were re-derived (expiry): the reducer drops a key that can no longer be taken. The
  // plate on show stays: the door opens on the house overview, where the rooms settle in beside the photographs,
  // and no plate is ever opened for the guest (amended 2026-11-22, hotel overview: it was the first bookable
  // plate, which moved the page away from the overview the moment the offers arrived). Applied while rendering
  // (React's pattern for state that follows a prop), so no frame shows the wrong plate.
  const [seenViews, setSeenViews] = useState<OfferView[] | null>(null);
  if ((offers.status === "ready" || offers.status === "expired") && offers.views !== seenViews) {
    setSeenViews(offers.views);
    dispatch({
      type: "offers_loaded",
      initialTab: page.tab,
      selectableIds: new Set(offers.views.filter((v) => v.selectable).map((v) => v.offer.id)),
    });
  }

  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    article.current?.querySelector<HTMLElement>(target)?.focus();
  });

  // Search again from an expired door: the struck plates, and the photograph on show, stay up while the
  // refresh runs (R05.7.5). None of their keys can be taken, and the reserve bar waits for the new offers.
  const [expiredGroups, setExpiredGroups] = useState<RoomGroup[] | null>(null);
  const refreshStatus = offers.status === "searching" || offers.status === "loading";
  if (offers.status === "expired" && offers.groups !== expiredGroups) setExpiredGroups(offers.groups);
  else if (offers.status !== "expired" && !refreshStatus && expiredGroups !== null) setExpiredGroups(null);
  const refreshing = refreshStatus && expiredGroups !== null;
  const groupsNow = refreshing && expiredGroups !== null ? expiredGroups : offers.groups;

  const selected = page.selectedOfferId === null ? null : (offers.views.find((v) => v.offer.id === page.selectedOfferId) ?? null);
  // A reserve wait belongs to the key it was for, and lasts only while that key is in hand and can still be
  // sent: expiry or a new search retires it (the guest is left with Search again, R05.7.3), and so does
  // taking another key, which then needs its own press of Take this key.
  const reserveHold =
    (hold?.kind === "limited" || hold?.kind === "session") &&
    selected?.selectable === true &&
    selected.offer.id === hold.offerId &&
    offers.status === "ready"
      ? hold
      : null;
  const selectedRef = useRef(page.selectedOfferId);
  useLayoutEffect(() => {
    selectedRef.current = page.selectedOfferId;
  }, [page.selectedOfferId]);
  const nights = context ? nightsOf(context.state) : 0;
  const guests = context ? guestsOf(context.state.rooms) : 0;
  const lowest = lowestTotal(offers.groups);
  const backState = context?.state ?? decoded;
  const backHref = backState === null ? "/" : resultsHref(backState);

  // Set from the press of Back to the hall: a stay that answers during the walk-out does not pull the guest
  // on to the ledger. Cleared if the page is still here once the walk-out is over (the step back failed).
  const leaving = useRef(false);
  const onBack = async (): Promise<void> => {
    leaving.current = true;
    try {
      if (nav !== null) await walkOut(article.current, () => navigate(-1), stage);
      else await navigate(backHref);
    } finally {
      if (mounted.current) leaving.current = false;
    }
  };

  const onReserve = async (): Promise<void> => {
    // One stay request at a time for the whole door: every room panel has its own bar and Button.
    if (selected === null || context === null || reserving.current) return;
    const offerId = selected.offer.id;
    setAccepted((n) => n + 1);
    dispatch({ type: "notice", notice: null });
    // A wait whose Try again sent this press stays up (and keeps its focus and its count) until the answer.
    setHold((h) => (h?.kind === "too_many" ? null : h));
    reserving.current = true;
    setPending(true);
    let thrown: unknown = null;
    const port: CreateStay = (input) =>
      ports.createStay(input).catch((error: unknown) => {
        thrown = error;
        throw error;
      });
    let outcome: Awaited<ReturnType<typeof reserve>>;
    try {
      outcome = await reserve(selected, context, propertyId, port);
    } finally {
      reserving.current = false;
      if (mounted.current) setPending(false);
    }
    // The guest has left the door (another entry is another door) while the request ran: nothing to apply.
    // A search on this door that replaced the entry is the same visit, so a stay it made still opens.
    if (!mounted.current || leaving.current) return;
    switch (outcome.kind) {
      case "created":
        await turn(() => navigate(stayPagePath("ledger", outcome.stayId)));
        return;
      case "taken":
        setHold(null);
        // Only the key that was sent is cleared; a key the guest took since then stays in hand.
        if (selectedRef.current === offerId) dispatch({ type: "clear_selection" });
        dispatch({ type: "notice", notice: "taken" });
        await offers.reload();
        return;
      case "expired":
        // Also the answer when the stay's dates, party or currency differ from the signed search.
        setHold(null);
        focusNext.current = '[data-slot="door-notices"] [data-part="search-again"]';
        offers.expireNow();
        return;
      case "limited":
        limitedCount += 1;
        focusNext.current = '[data-part="reserve-wait"] [data-slot="button"]';
        setHold({ kind: "limited", retryAfter: outcome.retryAfter, n: limitedCount, offerId });
        return;
      case "too_many":
        setHold({ kind: "too_many", until: outcome.retryAfter > 0 ? clockTime.format(new Date(ports.clock.now() + outcome.retryAfter * 1000)) : null });
        return;
      case "failed": {
        // A session that could not be made or renewed takes the whole page (design Error Handling); its
        // Try again sends the stay again for the key still in hand.
        const kind = thrown === null ? null : classifyApiError(thrown);
        if (kind !== null && (kind.kind === "turnstile" || kind.kind === "cold_key")) {
          focusNext.current = '[data-slot="door-wall"][data-kind="session"] [data-slot="button"]';
          setHold((h) => (h?.kind === "session" && h.session.kind === kind.kind && h.offerId === offerId ? h : { kind: "session", session: kind, offerId }));
          return;
        }
        setHold(null);
        dispatch({ type: "notice", notice: "reserve_failed" });
        return;
      }
    }
  };

  // The destination stopgap searches by the hotel's name (OQ1), so a search waits for the content to settle.
  const nameRef = useRef(hotelName);
  const settledRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const contentSettled = data.content.status !== "loading";
  useLayoutEffect(() => {
    nameRef.current = hotelName;
    if (contentSettled && settledRef.current !== null) {
      settledRef.current.resolve();
      settledRef.current = null;
    }
  }, [hotelName, contentSettled]);
  const nameSettled = (): Promise<void> => {
    if (contentSettled) return Promise.resolve();
    if (settledRef.current === null) {
      let resolve!: () => void;
      const promise = new Promise<void>((r) => {
        resolve = r;
      });
      settledRef.current = { promise, resolve };
    }
    return settledRef.current.promise;
  };

  const searchAgain = async (state?: Partial<SearchState>): Promise<void> => {
    dispatch({ type: "notice", notice: null });
    setHold(null);
    await nameSettled();
    if (!mounted.current) return;
    const name = nameRef.current;
    if (name.trim() === "") {
      // Nothing names the hotel: a search by name would find nothing. The form stays as it is. While the
      // details failed or wait on a countdown, focus goes to their own Try again; details that came without
      // a name say the rates cannot be checked here (R05.8.4).
      if (data.content.status === "ready") {
        setNameless(true);
      } else {
        focusNext.current = '[data-slot="door-notices"] :is([data-part="retry"], [data-slot="api-error"] [data-slot="button"])';
        setRenders((n) => n + 1);
      }
      return;
    }
    await offers.searchAgain(state === undefined ? { hotelName: name } : { hotelName: name, state });
  };

  // Where Check rates starts: what the guest last asked for on this visit, else the search in force, else
  // the keys in the URL.
  const checkRatesStart: Partial<SearchState> = draft ?? (offers.status === "no_context" ? prefill : (context?.state ?? prefill));

  const onCheckRates = async (values: CheckRatesValues): Promise<void> => {
    const state = { ...checkRatesStart, ...values };
    setDraft(state);
    setChangingDates(false);
    await searchAgain(state);
  };

  const openFullSize = (photo: Photo, opener: HTMLElement) => setDialog({ photo, opener });

  // Photographs: the hotel's pages, and each room group's own images.
  const housePhotos = useMemo(
    () => data.images.list.map(photoFromImage).filter((p): p is Photo => p !== null),
    [data.images.list],
  );
  const roomPhotos = (group: RoomGroup): Photo[] => group.images.filter((url) => !failedRoomPhotos.has(url)).map(photoFromUrl);
  const markRoomPhotoFailed = (id: string) =>
    setFailedRoomPhotos((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });

  const imagesKind: ApiErrorKind | null =
    data.images.error?.code === "rate_limited" ? { kind: "rate_limited", retryAfter: normalizeRetryAfter(data.images.error.retryAfter) } : null;

  // Any other failed page keeps the loaded photographs and offers its own retry; the shared states above
  // (rate limit, session) are shown by the page.
  const failedCode = data.images.error?.code;
  const imagesMoreFailed = failedCode !== undefined && failedCode !== "rate_limited" && failedCode !== "session_rejected" && failedCode !== "session_required";
  const houseView = (
    <section data-area="view" aria-label="Photographs">
      {imagesKind !== null && imagesKind.kind === "rate_limited" ? (
        <ApiErrorState kind={imagesKind} onRetry={() => data.images.retry()} />
      ) : (
        <HouseGallery
          name={hotelName === "" ? name : hotelName}
          photos={housePhotos}
          page={photoPageOf(page, "house")}
          onPage={(n) => dispatch({ type: "photo", gallery: "house", page: n })}
          hasMore={data.images.hasMore}
          onNeedMore={data.images.loadNext}
          onFailed={data.images.markFailed}
          moreFailed={imagesMoreFailed}
          onRetryMore={data.images.retry}
          // A tile opens the dialog on its photograph, and the viewer under the mosaic stays on it for later.
          onFullSize={(photo, opener) => {
            const at = housePhotos.findIndex((p) => p.id === photo.id);
            if (at !== -1) dispatch({ type: "photo", gallery: "house", page: at + 1 });
            openFullSize(photo, opener);
          }}
          open={page.housePhotosOpen}
          onOpenChange={(open) => dispatch({ type: "house_photos", open })}
        />
      )}
    </section>
  );

  // The house overview (amended 2026-11-22, hotel overview): the rooms and their rates beside the photographs,
  // the hotel's text in its box under both. The photographs come first in the DOM, as on screen at every width
  // (amended 2026-11-22, owner: on a phone the photographs, then the rooms, then the text; on a wide door the
  // photographs on the left). While the offers load, the wait stands in the rooms' place, in the same column, so
  // the rooms settle into it without moving the photographs or the text, and the door stays on the overview (no
  // plate is opened for the guest).
  const housePanel = (instead: ReactNode = null, outcome: ReactNode = null, rooms: ReactNode = null) => (
    <div data-slot="door-panel" data-kind="house">
      <WallMarks />
      {houseView}
      <div data-area="offers">
        <div data-slot="door-instead">
          <LateStatus data-part="outcome">{outcome}</LateStatus>
          {instead}
        </div>
        {rooms}
      </div>
      <div data-area="text">
        <HousePanel content={content} failed={false} onRetry={data.content.retry} />
      </div>
    </div>
  );

  // Check-in as the start of its date in UTC: the end of a fee that runs "until check-in", for the fee clock.
  const checkInParsed = context?.state.checkIn !== undefined ? Date.parse(`${context.state.checkIn}T00:00:00Z`) : Number.NaN;
  const checkInMs = Number.isNaN(checkInParsed) ? null : checkInParsed;
  const roomPanel = (group: RoomGroup) => {
    const photos = roomPhotos(group);
    const inGroup = selected !== null && group.offers.some((v) => v.offer.id === selected.offer.id);
    // The selected key's terms stand in their own area of the panel (amended 2026-12-03, owner): beside the
    // keys on a wide door, between the keys and the reserve bar on a phone.
    const terms =
      inGroup && selected !== null ? (
        <section data-area="terms" data-slot="offer-terms">
          <CurseClause steps={toTimeline(selected.offer, WHOLE)} note={windowFaultNote(selected.offer)} headingLevel={3} />
          <FeeClock
            key={selected.offer.id}
            offer={selected.offer}
            nowMs={ports.clock.now()}
            checkInMs={checkInMs}
            headingLevel={3}
            accepted={accepted}
          />
          <ClosetBreakdown
            whole
            breakdown={breakDown(selected.offer, content, nights)}
            open={page.closetOpen}
            onOpenChange={(open) => dispatch({ type: "closet", open })}
          />
        </section>
      ) : null;
    return (
      <div data-slot="door-panel" data-kind="room" data-view={photos.length > 0 ? "photos" : "none"}>
        {/* First in the DOM too, so the tab order follows the page: on a phone the photographs lead (owner, 2026-11-24). */}
        {photos.length > 0 && (
          <section data-area="view" aria-label="Photographs">
            <PhotoViewer
              galleryKey={group.key}
              name={group.name}
              photos={photos}
              page={photoPageOf(page, group.key)}
              onPage={(n) => dispatch({ type: "photo", gallery: group.key, page: n })}
              hasMore={false}
              onNeedMore={() => undefined}
              onFailed={markRoomPhotoFailed}
              onFullSize={openFullSize}
            />
          </section>
        )}
        <RoomRates
          group={group}
          selectedOfferId={page.selectedOfferId}
          expanded={page.expandedGroups.has(group.key)}
          onSelect={(offerId) => dispatch({ type: "select", offerId })}
          onShowMore={() => dispatch({ type: "show_more_rates", group: group.key })}
          markHeight={markHeight}
        />
        {terms}
        <div data-area="foot">
          <ReserveBar
            selected={selected}
            breakdown={selected !== null ? breakDown(selected.offer, content, nights) : null}
            fromTotal={lowest}
            groupName={selected?.groupName ?? null}
            nights={nights}
            guests={guests}
            disabled={offers.status !== "ready" || context === null || pending || reserveHold !== null}
            onReserve={onReserve}
          />
        </div>
      </div>
    );
  };

  // A session that cannot be made, or Turnstile refusing, on any request: the whole page waits on the shared
  // state. It stays up while its retry runs, so the state keeps its count of failed tries.
  const imagesCode = data.images.error?.code;
  const imagesSession: SessionKind | null =
    imagesCode === "session_rejected" ? { kind: "turnstile" } : imagesCode === "session_required" ? { kind: "cold_key" } : null;
  const sessionNow =
    [data.content.cause, offers.cause]
      .map((cause) => (cause === null ? null : classifyApiError(cause)))
      .find((k): k is SessionKind => k !== null && (k.kind === "turnstile" || k.kind === "cold_key")) ?? imagesSession;
  const [sessionKind, setSessionKind] = useState<SessionKind | null>(null);
  const settling =
    data.content.status === "loading" || offers.status === "loading" || offers.status === "searching" || data.images.loadingNext;
  if (sessionNow !== null && sessionNow.kind !== sessionKind?.kind) setSessionKind(sessionNow);
  else if (sessionNow === null && sessionKind !== null && !settling) setSessionKind(null);
  // Only the requests the session stopped are sent again; a section that loaded keeps what it has.
  const retrySession = () => {
    const again: Promise<void>[] = [];
    if (imagesSession !== null) data.images.retry();
    if (isSessionCause(data.content.cause)) again.push(data.content.retry());
    if (isSessionCause(offers.cause)) again.push(offers.reload());
    return Promise.all(again).then(() => undefined);
  };

  // The notices above the plates (design Error Handling). They sit in one polite live region that is always
  // there, so each is announced when it appears; the shared waits carry live regions of their own.
  const shown: ReactNode[] = [];
  const waits: ReactNode[] = [];
  // While the whole page waits on a session, no section offers a retry of its own past the shared state
  // (which keeps the Turnstile count, and asks for a reload when the key has gone cold).
  const wholePageWait = data.content.status !== "not_found" && (sessionKind !== null || reserveHold?.kind === "session");
  if (contentFailed) {
    shown.push(
      <Notice key="content" kind="content-failed" text={notices.contentFailed}>
        <Button data-part="retry" onClick={() => data.content.retry()}>
          {actionsCopy.tryAgain}
        </Button>
      </Notice>,
    );
  }
  if (data.content.status === "limited") {
    const kind = classifyApiError(data.content.cause);
    if (kind.kind === "rate_limited") waits.push(<ApiErrorState key="content-limited" kind={kind} onRetry={() => data.content.retry()} />);
  }
  if (offers.status === "expired") {
    // Held while a stay request runs: its answer decides whether the guest leaves for the ledger.
    shown.push(
      <Notice key="expired" kind="expired" text={notices.expired}>
        <Button data-part="search-again" disabled={pending} focusableWhenDisabled onClick={() => searchAgain()}>
          {actionsCopy.searchAgain}
        </Button>
      </Notice>,
    );
  }
  if (page.notice === "taken") {
    shown.push(<Notice key="taken" kind="taken" text={notices.taken} />);
  }
  if (page.notice === "reserve_failed") {
    shown.push(<Notice key="failed" kind="reserve-failed" text={notices.reserveFailed} />);
  }
  if (hold?.kind === "too_many") {
    const text: NoticeText = { costume: notices.tooManyStays.costume, plain: hold.until === null ? notices.tooManyStays.plain : tooManyStaysWait(hold.until) };
    shown.push(<Notice key="too-many" kind="too-many-stays" text={text} />);
  }
  if (reserveHold?.kind === "limited") {
    // The wait's own Try again sends the stay again for the key still in hand (R05.6.5).
    waits.push(
      <div key={`reserve-wait-${reserveHold.n}`} data-part="reserve-wait">
        <ApiErrorState kind={{ kind: "rate_limited", retryAfter: reserveHold.retryAfter }} onRetry={() => onReserve()} />
      </div>,
    );
  }
  const noneSelectable = offers.status === "ready" && offers.views.length > 0 && offers.views.every((v) => !v.selectable);
  if (noneSelectable) {
    shown.push(
      <Notice key="none" kind="none-selectable" text={notices.noneSelectable}>
        <Link data-part="link" to={backHref}>
          {actionsCopy.backToResults}
        </Link>
      </Notice>,
    );
  }

  // What stands in place of the plates when there are no plates to show: a form or a wait (`instead`), or an
  // outcome the live region below announces (`outcome`), since Check rates leaves the guest waiting for it.
  let instead: ReactNode = null;
  let outcome: ReactNode = null;
  const offersKind = offers.cause === null ? null : classifyApiError(offers.cause);
  if (offers.status === "no_context" || (offers.status === "empty" && changingDates)) {
    instead = (
      <div data-slot="door-check">
        <CheckRatesForm initial={checkRatesStart} onSubmit={onCheckRates} today={today} />
      </div>
    );
  } else if (offers.status === "empty") {
    outcome = (
      <Notice kind="empty" text={notices.empty}>
        <Button
          data-part="change-dates"
          onClick={() => {
            // The button goes with the notice: focus moves on to the form's first date field.
            focusNext.current = '[data-slot="check-rates"] input';
            setChangingDates(true);
          }}
        >
          {actionsCopy.changeDates}
        </Button>
      </Notice>
    );
  } else if (offers.status === "limited" && offersKind?.kind === "rate_limited") {
    instead = <ApiErrorState kind={offersKind} onRetry={() => offers.reload()} />;
  } else if (offers.status === "failed" || offers.status === "limited") {
    outcome = (
      <Notice kind="offers-failed" text={notices.offersFailed}>
        <Button data-part="retry" onClick={() => offers.reload()}>
          {actionsCopy.tryAgain}
        </Button>
      </Notice>
    );
  }
  if (offers.status === "unsearchable" || (offers.status === "no_context" && nameless)) {
    outcome = (
      <Notice kind="unsearchable" text={notices.unsearchable}>
        <Link data-part="link" to="/">
          {actionsCopy.frontDesk}
        </Link>
      </Notice>
    );
  }

  const batches = revealBatches(groupsNow);
  // Expiry can reorder the plates; the plate on show stays revealed, so its struck keys stay in view. As
  // many runs are shown as it takes to reach it, so the plates on show are always whole runs from the first
  // and "Show more rooms" only ever adds plates after them.
  const tabBatch = batches.findIndex((batch) => batch.some((g) => g.key === page.tab));
  const shownBatches = Math.max(page.revealedBatches, tabBatch + 1);
  const visibleGroups = batches.slice(0, shownBatches).flat();
  const showMoreRooms = () => {
    for (let n = page.revealedBatches; n <= shownBatches; n += 1) dispatch({ type: "show_more_rooms" });
  };
  const showTabs = (offers.status === "ready" || offers.status === "expired" || refreshing) && groupsNow.length > 0;
  // The first offers (or a search by name) on their way: the wait in the rooms' place. The door is already the
  // tabbed door with its house plate, so the rooms' plates and list arrive without the page being rebuilt.
  const waiting = refreshStatus && !refreshing;
  // A wait keeps the door it started on: one the guest started with Check rates stays on the plain door through
  // the search by name and the rooms request after it, so the photographs and the details stay mounted, and its
  // live region announces how the search ended (the outcome below); the first offers from the hall wait on the
  // tabbed door.
  const [lastTabbed, setLastTabbed] = useState<boolean | null>(null);
  const tabbed = showTabs || (waiting && (lastTabbed ?? true));
  const onDoorLayout = data.content.status !== "not_found" && sessionKind === null && reserveHold?.kind !== "session";
  if (onDoorLayout && tabbed !== lastTabbed) setLastTabbed(tabbed);
  // The wait names the search on its way: the one the guest just asked Check rates for, else the one in force.
  const waitFor = draft ?? context?.state ?? null;
  const waitNights = waitFor?.checkIn !== undefined && waitFor.checkOut !== undefined ? nightsOf({ checkIn: waitFor.checkIn, checkOut: waitFor.checkOut }) : 0;
  const waitGuests = waitFor?.rooms !== undefined ? guestsOf(waitFor.rooms) : 0;

  const openRoom = (groupKey: string, offerId: string | null) => {
    dispatch({ type: "tab", tab: groupKey });
    if (offerId !== null && offerId !== page.selectedOfferId) {
      // A new key in hand jingles once, as it does on the room's plate (R05.3.5).
      dispatch({ type: "select", offerId });
      play("key-jingle");
    }
    // The overview's button goes with the overview: focus follows the guest to the room's plate, or to the key
    // they took in it.
    focusNext.current =
      offerId === null
        ? '[data-slot="room-plates"] [role="tab"][aria-selected="true"]'
        : '[data-part="door-panel"]:not([hidden]) [data-part="key"][aria-selected="true"]';
  };
  let roomsColumn: ReactNode = null;
  if (waiting) {
    roomsColumn = <RoomsWait nights={waitNights} guests={waitGuests} />;
  } else if (showTabs) {
    // The room the overview must not fold away: the one whose key is in hand, else the one whose plate is open.
    const keepShown =
      (selected === null ? undefined : visibleGroups.find((g) => g.offers.some((v) => v.offer.id === selected.offer.id))?.key) ??
      (page.tab === tabsCopy.houseValue ? null : page.tab);
    roomsColumn = (
      <RoomList
        groups={visibleGroups}
        lowest={lowest}
        keepShown={keepShown}
        onOpenRoom={(groupKey) => openRoom(groupKey, null)}
        onTakeRate={(groupKey, offerId) => openRoom(groupKey, offerId)}
      />
    );
  }

  let body: ReactNode;
  if (data.content.status === "not_found") {
    body = (
      <div data-slot="door-wall" data-kind="gone">
        <Notice kind="not-found" text={notices.notFound}>
          <Link data-part="link" to={backHref}>
            {actionsCopy.backToResults}
          </Link>
        </Notice>
      </div>
    );
  } else if (sessionKind !== null) {
    body = (
      <div data-slot="door-wall" data-kind="session">
        <ApiErrorState kind={sessionKind} onRetry={retrySession} />
      </div>
    );
  } else if (reserveHold?.kind === "session") {
    // The stay could not get a session: the whole page waits, and its Try again sends the stay again for
    // the key still in hand (the selection lives in the page state, so it survives the wait).
    body = (
      <div data-slot="door-wall" data-kind="session">
        <ApiErrorState kind={reserveHold.session} onRetry={() => onReserve()} />
      </div>
    );
  } else if (tabbed) {
    body = (
      <div data-slot="door-wall">
        <RoomTabs
          groups={showTabs ? groupsNow : []}
          visibleGroups={showTabs ? visibleGroups : []}
          tab={page.tab}
          onTab={(tab) => dispatch({ type: "tab", tab })}
          hasMoreRooms={showTabs && shownBatches < batches.length}
          onShowMoreRooms={showMoreRooms}
          house={housePanel(null, null, roomsColumn)}
          panel={roomPanel}
        />
      </div>
    );
  } else {
    body = (
      <div data-slot="door-wall" data-kind="house-only">
        {housePanel(instead, outcome, roomsColumn)}
      </div>
    );
  }

  return (
    <article ref={article} data-slot="room-door" data-walk="idle">
      <PropertyHeader name={name} content={content} onBack={onBack} />
      <div data-slot="door-notices">
        <LateStatus data-part="live">
          {offers.liveText !== "" && <p data-part="checking">{offers.liveText}</p>}
          {wholePageWait ? null : shown}
        </LateStatus>
        {wholePageWait ? null : waits}
      </div>
      {body}
      <PhotoDialog photo={dialog.photo} opener={dialog.opener} onClose={() => setDialog((d) => ({ ...d, photo: null }))} />
      {walk.walking && nav !== null && walk.byHall && <CameraRise key={location.key} moving={stage.moving} onDone={walk.finish} />}
      {walk.walking && nav !== null && !walk.byHall && (
        <WalkIn key={location.key} hotelName={nav.hotelName} doorIndex={nav.doorIndex} onDone={walk.finish} />
      )}
    </article>
  );
}

/**
 * The door for the history entry the guest is on. Another hotel, or another entry for the same hotel, is
 * another door: nothing the guest chose on one carries over. The entry a door search replaced (its token in
 * `replacedEntries`) is the same visit, so that door stays mounted.
 */
export function DoorRoute({ ports }: { ports: DoorPorts }) {
  const location = useLocation();
  const token = foundTokenOf(location.state);
  const entry = (token === null ? undefined : replacedEntries.get(token)) ?? location.key;
  return <RoomDoor key={entry} entry={entry} ports={ports} />;
}

export default function PropertyPage() {
  return <DoorRoute ports={defaultDoorPorts} />;
}
