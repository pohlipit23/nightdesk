// The offers of the room door: one rooms request per load (R05.1.2), never polled and never cached, an
// expiry timer per load (R05.7.1), and the property search behind "Search again" and Check rates (R05.7.3,
// R05.8.2). The offer logic itself (`derive`, `isExpired`, `msUntilExpiry`) is injected: the page binds it
// to lane A's `toOfferView`, `groupOffers` and `offer-expiry.ts`.
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_CURRENCY } from "../../../shared/currency";
import type { ApiError } from "../../../shared/errors";
import type { RoomsResponse } from "../../../shared/schemas/offer";
import type { SearchState } from "../../lib/handoff/search-url";
import { checkingRooms } from "./copy";
import { claimPreloaded, roomsKey } from "./preload";
import type { Clock, DeriveOffers, OfferView, PropertyApi, RoomGroup, RunPropertySearch, SearchContext, SearchPort } from "./types";
import { apiErrorOf, defaultPropertyApi, useLoad, useVisit, useWaiters } from "./use-property-data";

export type OffersStatus =
  | "no_context"
  | "loading"
  | "ready"
  | "empty"
  | "expired"
  | "failed"
  | "limited"
  | "searching"
  | "unsearchable";

/**
 * What a property search runs with. `state` overrides the current context's search (the Check rates
 * values); without it the search repeats the same dates, party and currency (Search again).
 */
export interface SearchAgainInput {
  /** For the destination strategy's name filter and places lookup. */
  hotelName: string;
  state?: Partial<SearchState>;
}

export interface OffersState {
  status: OffersStatus;
  /** Keys and plates of a ready or expired load; empty otherwise. */
  views: OfferView[];
  groups: RoomGroup[];
  boardLabels: Record<string, string>;
  /** The API error of a failed or limited load or search; null otherwise or for a network failure. */
  error: ApiError | null;
  /**
   * What the failed load or search threw, unchanged, for `classifyApiError` (a Turnstile failure during
   * session renewal is a plain Error). Null unless it failed.
   */
  cause: unknown;
  /** The search the offers come from: the page's, or the one this hook's last search found. */
  context: SearchContext | null;
  /** "Checking the rooms" while loading or searching, else "" (R05.7.5, R05.11.3). */
  liveText: string;
  /** Loads the offers again (Try again, `offer_unavailable`); after a failed or limited search, repeats the search. */
  reload(): Promise<void>;
  /** Marks the offers Expired now, as on 410 `search_expired` from reserve. */
  expireNow(): void;
  /** Runs the property search, then loads its offers; resolves once they have settled. */
  searchAgain(input: SearchAgainInput): Promise<void>;
}

export interface OffersDeps {
  derive: DeriveOffers;
  isExpired: (nowMs: number, startedAtMs: number, saw410: boolean) => boolean;
  msUntilExpiry: (nowMs: number, startedAtMs: number) => number;
  /** The start one load is measured from (`loadStartOf`): a start in the future counts as now. */
  loadStartOf: (nowMs: number, startedAtMs: number) => number;
  api?: PropertyApi;
  clock?: Clock;
  search: SearchPort;
  runSearch: RunPropertySearch;
  /** The page replaces its HotelNavState, or keeps the context in memory; never in the URL (R05.7.3). */
  onContext(ctx: SearchContext): void;
}

const systemClock: Clock = { now: () => Date.now() };
// setTimeout runs a longer delay at once; no lifetime comes near it, but a bad clock must not expire offers early.
const MAX_TIMER_MS = 2_147_483_647;

type LoadOutcome = { kind: "rooms"; rooms: RoomsResponse } | { kind: "expired_at_start" };

interface Loaded {
  key: string;
  status: "ready" | "empty" | "expired" | "failed" | "limited";
  rooms: RoomsResponse | null;
  views: OfferView[];
  groups: RoomGroup[];
  error: ApiError | null;
  cause: unknown;
}

interface SearchPhase {
  scope: string;
  status: "searching" | "empty" | "unsearchable" | "failed" | "limited";
  error: ApiError | null;
  cause: unknown;
  /** What the search ran with, so Try again after a failed or limited search repeats it. */
  input: SearchAgainInput;
}

const contextKeyOf = (ctx: SearchContext): string => JSON.stringify([ctx.searchId, ctx.currency, ctx.startedAt]);

const NO_VIEWS: OfferView[] = [];
const NO_GROUPS: RoomGroup[] = [];
const NO_LABELS: Record<string, string> = {};

function failedLoad(key: string, status: Loaded["status"], error: ApiError | null, cause: unknown = null): Loaded {
  return { key, status, rooms: null, views: NO_VIEWS, groups: NO_GROUPS, error, cause };
}

export function useOffers(propertyId: string, context: SearchContext | null, deps: OffersDeps): OffersState {
  const { derive, isExpired, msUntilExpiry, loadStartOf, search, runSearch, onContext } = deps;
  const api = deps.api ?? defaultPropertyApi;
  const clock = deps.clock ?? systemClock;

  // The context in force: the page's, unless this hook's own search found a newer one over it. The
  // override retires as soon as the page passes that context back (onContext), or gives any other
  // property or context, so whatever the page gives later (a history step, say) is authoritative.
  const [own, setOwn] = useState<{ ctx: SearchContext; scope: string } | null>(null);
  const propKey = context ? contextKeyOf(context) : null;
  const scope = JSON.stringify([propertyId, propKey]);
  if (own !== null && (own.scope !== scope || propKey === contextKeyOf(own.ctx))) setOwn(null);
  const ownApplies = own !== null && own.scope === scope && propKey !== contextKeyOf(own.ctx);
  const ctx = own !== null && ownApplies ? own.ctx : context;
  const ctxKey = ctx ? contextKeyOf(ctx) : null;

  // A search phase belongs to the scope it started in; leaving that scope ends it.
  const [phase, setPhase] = useState<SearchPhase | null>(null);
  if (phase !== null && phase.scope !== scope) setPhase(null);
  const phaseNow = phase !== null && phase.scope === scope ? phase : null;

  // One load per (property, context, visit, attempt). A visit is one stretch of the same context, so a
  // context that goes away and comes back loads afresh; reload() is the next attempt.
  const base = JSON.stringify([propertyId, ctxKey]);
  const visit = useVisit(base);
  const visitBase = JSON.stringify([base, visit]);
  const [attempt, setAttempt] = useState({ visitBase, n: 0 });
  const n = attempt.visitBase === visitBase ? attempt.n : 0;
  const loadKey = ctx ? JSON.stringify([propertyId, ctxKey, visit, n]) : null;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const current = loaded !== null && loaded.key === loadKey ? loaded : null;
  const { waitFor, release } = useWaiters(loadKey, current !== null);

  // Contexts known dead: a 410 from rooms or reserve, or the lifetime timer. Keyed by the search, so no
  // reload of it can make its offers Selectable again; only a new search can.
  const deadContexts = useRef(new Set<string>());
  // The start time each context is measured from, fixed once on its first load (`loadStartOf`): a start in
  // the future (clock skew) counts as that first moment, and a reload later cannot move the expiry on.
  const starts = useRef(new Map<string, number>());
  const startOf = (c: SearchContext): number => {
    const key = contextKeyOf(c);
    let start = starts.current.get(key);
    if (start === undefined) {
      start = loadStartOf(clock.now(), c.startedAt);
      starts.current.set(key, start);
    }
    return start;
  };
  const searchControl = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  // The committed scope and load, for callbacks that outlive the render they came from (a reserve reply).
  const committedScope = useRef(scope);
  const active = useRef<{ loadKey: string; ctxKey: string } | null>(null);
  const committedVisitBase = useRef(visitBase);
  // Attempt numbers never repeat, so a reload is always a new load key, whichever render it came from.
  const attempts = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      searchControl.current?.abort();
    };
  }, []);

  // A search started for one property or context is abandoned the moment the page commits another.
  useLayoutEffect(() => {
    committedScope.current = scope;
    return () => searchControl.current?.abort();
  }, [scope]);

  useLayoutEffect(() => {
    active.current = loadKey !== null && ctxKey !== null ? { loadKey, ctxKey } : null;
    committedVisitBase.current = visitBase;
  }, [loadKey, ctxKey, visitBase]);

  const loadCtx = ctx;
  useLoad<LoadOutcome>(
    loadKey,
    (signal) => {
      if (loadCtx === null) return Promise.resolve({ kind: "expired_at_start" });
      const dead = deadContexts.current.has(contextKeyOf(loadCtx));
      // Offers past the lifetime are Expired without a request (R05.7.1).
      if (dead || isExpired(clock.now(), startOf(loadCtx), false)) return Promise.resolve({ kind: "expired_at_start" });
      const claimed = n === 0 ? claimPreloaded("rooms", roomsKey(loadCtx.searchId, propertyId, loadCtx.currency), signal) : null;
      const request = claimed ?? api.getRooms(loadCtx.searchId, propertyId, loadCtx.currency, signal);
      return request.then((rooms) => ({ kind: "rooms", rooms }));
    },
    (key, result) => {
      if (loadCtx === null) return;
      const deadKey = contextKeyOf(loadCtx);
      let next: Loaded;
      if (result.ok && result.value.kind === "rooms") {
        const { rooms } = result.value;
        const now = clock.now();
        const expired = isExpired(now, startOf(loadCtx), deadContexts.current.has(deadKey));
        const { views, groups } = derive(rooms, now, expired);
        let status: Loaded["status"] = rooms.offers.length === 0 ? "empty" : "ready";
        if (expired) status = "expired";
        next = { key, status, rooms, views, groups, error: null, cause: null };
      } else if (result.ok || deadContexts.current.has(deadKey)) {
        // Expired at start, or a failure that arrives after the search was already dead.
        next = failedLoad(key, "expired", null);
      } else {
        const error = apiErrorOf(result.error);
        if (error?.code === "search_expired") next = failedLoad(key, "expired", null);
        else if (error?.code === "rate_limited") next = failedLoad(key, "limited", error, result.error);
        else next = failedLoad(key, "failed", error, result.error);
      }
      if (next.status === "expired") deadContexts.current.add(deadKey);
      setLoaded(next);
      release(key);
    },
  );

  // Kills a search and expires the committed load when it belongs to that search, whichever attempt it is
  // by now (R05.7.2): ready offers are re-derived with every key not Selectable; a load still in flight,
  // or one that ended empty, failed or limited, becomes Expired at once so the guest gets Search again,
  // and a late answer cannot undo that (the settle checks `deadContexts`).
  const expireSearch = useCallback(
    (deadKey: string) => {
      deadContexts.current.add(deadKey);
      const now = active.current;
      if (now === null || now.ctxKey !== deadKey) return;
      const key = now.loadKey;
      const at = clock.now();
      setLoaded((prev) => {
        if (prev === null || prev.key !== key) return failedLoad(key, "expired", null);
        if (prev.status === "expired") return prev;
        if (prev.status !== "ready" || prev.rooms === null) return failedLoad(key, "expired", null);
        const { views, groups } = derive(prev.rooms, at, true);
        return { ...prev, status: "expired", views, groups };
      });
      release(key);
    },
    [clock, derive, release],
  );

  // One expiry timer per load, at the end of the Search_Lifetime, without a request (R05.7.1). When it
  // fires the clock is asked again (a clock set back keeps the offers), and the verdict is latched on the
  // search, so a load that settles after it is Expired too.
  const msLeft = useEffectEvent((c: SearchContext) => msUntilExpiry(clock.now(), startOf(c)));
  const overNow = useEffectEvent((c: SearchContext) => isExpired(clock.now(), startOf(c), false));
  const onLifetimeOver = useEffectEvent((deadKey: string) => expireSearch(deadKey));
  const timerCtx = useEffectEvent(() => ctx);
  useEffect(() => {
    const c = timerCtx();
    if (loadKey === null || ctxKey === null || c === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = (ms: number) => {
      timer = setTimeout(() => {
        if (overNow(c)) onLifetimeOver(ctxKey);
        // Not over yet by the clock (it moved back, or this is the exact boundary): wait for the rest.
        else arm(Math.max(1, msLeft(c)));
      }, Math.min(MAX_TIMER_MS, Math.max(0, ms)));
    };
    arm(msLeft(c));
    return () => clearTimeout(timer);
  }, [loadKey, ctxKey]);

  // A 410 from reserve kills the search it was made with.
  const expireNow = useCallback(() => {
    if (ctxKey !== null) expireSearch(ctxKey);
  }, [ctxKey, expireSearch]);

  const searchAgain = async (input: SearchAgainInput): Promise<void> => {
    searchControl.current?.abort();
    const controller = new AbortController();
    searchControl.current = controller;
    const startScope = scope;
    const merged: Partial<SearchState> = { ...(ctx?.state ?? {}), ...(input.state ?? {}) };
    const { checkIn, checkOut, rooms } = merged;
    if (checkIn === undefined || checkOut === undefined || rooms === undefined) {
      // The page only searches with dates and a party; without them there is nothing to search.
      setPhase({ scope: startScope, status: "failed", error: null, cause: null, input });
      return;
    }
    const currency = merged.currency ?? ctx?.currency ?? DEFAULT_CURRENCY;
    setPhase({ scope: startScope, status: "searching", error: null, cause: null, input });
    let result: Awaited<ReturnType<RunPropertySearch>>;
    try {
      result = await runSearch(
        {
          propertyId,
          hotelName: input.hotelName,
          location: merged.location ?? null,
          checkIn,
          checkOut,
          rooms,
          currency,
          signal: controller.signal,
        },
        search,
        clock,
      );
    } catch (error) {
      if (controller.signal.aborted || !mounted.current || committedScope.current !== startScope) return;
      const apiError = apiErrorOf(error);
      setPhase({ scope: startScope, status: apiError?.code === "rate_limited" ? "limited" : "failed", error: apiError, cause: error, input });
      return;
    }
    // Published only while the page is still where the search started.
    if (controller.signal.aborted || !mounted.current || committedScope.current !== startScope) return;
    if (result.kind !== "found") {
      // Completed without this property: the empty state of R05.3.6 (R05.7.4).
      setPhase({ scope: startScope, status: result.kind === "not_found" ? "empty" : "unsearchable", error: null, cause: null, input });
      return;
    }
    const state: SearchState = { ...merged, location: result.location, checkIn, checkOut, rooms };
    const next: SearchContext = { state, currency, searchId: result.searchId, startedAt: result.startedAt };
    setPhase(null);
    if (contextKeyOf(next) === ctxKey) {
      // The same search identity again: no new visit would start, so load it as a fresh attempt.
      onContext(next);
      return nextAttempt();
    }
    // The new context is a new visit (useVisit), on its first attempt.
    const settled = waitFor(JSON.stringify([propertyId, contextKeyOf(next), visit + 1, 0]));
    setOwn({ ctx: next, scope: startScope });
    onContext(next);
    await settled;
  };

  const nextAttempt = (): Promise<void> => {
    // A reload kept from a visit the page has left (a late reserve reply) settles at once.
    if (ctxKey === null || committedVisitBase.current !== visitBase) return Promise.resolve();
    attempts.current += 1;
    const next = attempts.current;
    const settled = waitFor(JSON.stringify([propertyId, ctxKey, visit, next]));
    setAttempt({ visitBase, n: next });
    return settled;
  };

  const reload = (): Promise<void> => {
    if (phaseNow !== null && (phaseNow.status === "failed" || phaseNow.status === "limited")) return searchAgain(phaseNow.input);
    return nextAttempt();
  };

  let status: OffersStatus;
  let shown: Loaded | null = null;
  if (phaseNow !== null) status = phaseNow.status;
  else if (ctx === null) status = "no_context";
  else if (current === null) status = "loading";
  else {
    shown = current;
    status = current.status;
  }

  return {
    status,
    views: shown?.views ?? NO_VIEWS,
    groups: shown?.groups ?? NO_GROUPS,
    boardLabels: shown?.rooms?.boardLabels ?? NO_LABELS,
    error: phaseNow?.error ?? shown?.error ?? null,
    cause: phaseNow?.cause ?? shown?.cause ?? null,
    context: ctx,
    liveText: status === "loading" || status === "searching" ? checkingRooms : "",
    reload,
    expireNow,
    searchAgain,
  };
}

