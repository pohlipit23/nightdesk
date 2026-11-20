// The offers of the room door: one rooms request per load (R05.1.2), never polled and never cached, an
// expiry timer per load (R05.7.1), and the property search behind "Search again" and Check rates (R05.7.3,
// R05.8.2). The offer logic itself (`derive`, `isExpired`, `msUntilExpiry`) is injected: the page binds it
// to lane A's `toOfferView`, `groupOffers` and `offer-expiry.ts`.
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { DEFAULT_CURRENCY } from "../../../shared/currency";
import type { ApiError } from "../../../shared/errors";
import type { RoomsResponse } from "../../../shared/schemas/offer";
import type { SearchState } from "../../lib/handoff/search-url";
import { checkingRooms } from "./copy";
import { claimPreloaded, roomsKey } from "./preload";
import type { Clock, DeriveOffers, OfferView, PropertyApi, RoomGroup, RunPropertySearch, SearchContext, SearchPort } from "./types";
import { apiErrorOf, defaultPropertyApi, useLoad } from "./use-property-data";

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
}

interface SearchPhase {
  scope: string;
  status: "searching" | "empty" | "unsearchable" | "failed" | "limited";
  error: ApiError | null;
  /** What the search ran with, so Try again after a failed or limited search repeats it. */
  input: SearchAgainInput;
}

const contextKeyOf = (ctx: SearchContext): string => JSON.stringify([ctx.searchId, ctx.currency, ctx.startedAt]);

const NO_VIEWS: OfferView[] = [];
const NO_GROUPS: RoomGroup[] = [];
const NO_LABELS: Record<string, string> = {};

function failedLoad(key: string, status: Loaded["status"], error: ApiError | null): Loaded {
  return { key, status, rooms: null, views: NO_VIEWS, groups: NO_GROUPS, error };
}

export function useOffers(propertyId: string, context: SearchContext | null, deps: OffersDeps): OffersState {
  const { derive, isExpired, msUntilExpiry, search, runSearch, onContext } = deps;
  const api = deps.api ?? defaultPropertyApi;
  const clock = deps.clock ?? systemClock;

  // The context in force: the page's, unless this hook's own search found a newer one over it. Once the
  // page passes that newer one back (onContext), both agree and the load key does not change.
  const [own, setOwn] = useState<{ ctx: SearchContext; scope: string } | null>(null);
  const propKey = context ? contextKeyOf(context) : null;
  const scope = JSON.stringify([propertyId, propKey]);
  const ownApplies = own !== null && (own.scope === scope || propKey === contextKeyOf(own.ctx));
  const ctx = own !== null && ownApplies ? own.ctx : context;
  const ctxKey = ctx ? contextKeyOf(ctx) : null;

  // One load per (property, context, attempt). reload() is the next attempt.
  const base = JSON.stringify([propertyId, ctxKey]);
  const [attempt, setAttempt] = useState({ base, n: 0 });
  const n = attempt.base === base ? attempt.n : 0;
  const loadKey = ctx ? JSON.stringify([propertyId, ctxKey, n]) : null;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [phase, setPhase] = useState<SearchPhase | null>(null);
  const saw410 = useRef(new Set<string>());
  const waiters = useRef(new Map<string, (() => void)[]>());
  const searchControl = useRef<AbortController | null>(null);
  const mounted = useRef(false);

  const addWaiter = useCallback((key: string, resolve: () => void) => {
    waiters.current.set(key, [...(waiters.current.get(key) ?? []), resolve]);
  }, []);
  const resolveWaiters = useCallback((key: string) => {
    const list = waiters.current.get(key);
    waiters.current.delete(key);
    for (const resolve of list ?? []) resolve();
  }, []);

  useEffect(() => {
    mounted.current = true;
    const pending = waiters.current;
    return () => {
      mounted.current = false;
      searchControl.current?.abort();
      for (const key of [...pending.keys()]) {
        const list = pending.get(key) ?? [];
        pending.delete(key);
        for (const resolve of list) resolve();
      }
    };
  }, []);

  // A load superseded by another key still settles the Promise waiting on it.
  useEffect(() => {
    if (loadKey === null) return;
    return () => resolveWaiters(loadKey);
  }, [loadKey, resolveWaiters]);

  const loadCtx = ctx;
  useLoad<LoadOutcome>(
    loadKey,
    (signal) => {
      if (loadCtx === null) return Promise.resolve({ kind: "expired_at_start" });
      // Offers past the lifetime are Expired without a request (R05.7.1).
      if (isExpired(clock.now(), loadCtx.startedAt, false)) return Promise.resolve({ kind: "expired_at_start" });
      const claimed = n === 0 ? claimPreloaded("rooms", roomsKey(loadCtx.searchId, propertyId, loadCtx.currency)) : null;
      const request = claimed ?? api.getRooms(loadCtx.searchId, propertyId, loadCtx.currency, signal);
      return request.then((rooms) => ({ kind: "rooms", rooms }));
    },
    (key, result) => {
      if (result.ok && result.value.kind === "rooms" && loadCtx !== null) {
        const { rooms } = result.value;
        const now = clock.now();
        const expired = isExpired(now, loadCtx.startedAt, saw410.current.has(key));
        const { views, groups } = derive(rooms, now, expired);
        const status = expired ? "expired" : rooms.offers.length === 0 ? "empty" : "ready";
        setLoaded({ key, status, rooms, views, groups, error: null });
      } else if (result.ok) {
        setLoaded(failedLoad(key, "expired", null));
      } else {
        const error = apiErrorOf(result.error);
        if (error?.code === "search_expired") setLoaded(failedLoad(key, "expired", null));
        else if (error?.code === "rate_limited") setLoaded(failedLoad(key, "limited", error));
        else setLoaded(failedLoad(key, "failed", error));
      }
      resolveWaiters(key);
    },
  );

  // Marks a ready load Expired: every key not Selectable (R05.7.2). A load still in flight is caught at
  // its settle, which checks the clock and `saw410` again.
  const expireLoad = useCallback(
    (key: string) => {
      const now = clock.now();
      setLoaded((prev) => {
        if (prev === null || prev.key !== key || prev.rooms === null || prev.status !== "ready") return prev;
        const { views, groups } = derive(prev.rooms, now, true);
        return { ...prev, status: "expired", views, groups };
      });
    },
    [clock, derive],
  );

  // One expiry timer per load, at the end of the Search_Lifetime, without a request (R05.7.1).
  const msLeft = useEffectEvent((startedAt: number) => msUntilExpiry(clock.now(), startedAt));
  const onLifetimeOver = useEffectEvent((key: string) => expireLoad(key));
  const startedAt = ctx?.startedAt ?? null;
  useEffect(() => {
    if (loadKey === null || startedAt === null) return;
    const ms = Math.min(MAX_TIMER_MS, Math.max(0, msLeft(startedAt)));
    const timer = setTimeout(() => onLifetimeOver(loadKey), ms);
    return () => clearTimeout(timer);
  }, [loadKey, startedAt]);

  const expireNow = useCallback(() => {
    if (loadKey === null) return;
    saw410.current.add(loadKey);
    expireLoad(loadKey);
  }, [loadKey, expireLoad]);

  const searchAgain = useCallback(
    async (input: SearchAgainInput): Promise<void> => {
      searchControl.current?.abort();
      const controller = new AbortController();
      searchControl.current = controller;
      const startScope = scope;
      const merged: Partial<SearchState> = { ...(ctx?.state ?? {}), ...(input.state ?? {}) };
      const { checkIn, checkOut, rooms } = merged;
      if (checkIn === undefined || checkOut === undefined || rooms === undefined) {
        // The page only searches with dates and a party; without them there is nothing to search.
        setPhase({ scope: startScope, status: "failed", error: null, input });
        return;
      }
      const currency = merged.currency ?? ctx?.currency ?? DEFAULT_CURRENCY;
      setPhase({ scope: startScope, status: "searching", error: null, input });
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
        if (controller.signal.aborted || !mounted.current) return;
        const apiError = apiErrorOf(error);
        setPhase({ scope: startScope, status: apiError?.code === "rate_limited" ? "limited" : "failed", error: apiError, input });
        return;
      }
      if (controller.signal.aborted || !mounted.current) return;
      if (result.kind !== "found") {
        // Completed without this property: the empty state of R05.3.6 (R05.7.4).
        setPhase({ scope: startScope, status: result.kind === "not_found" ? "empty" : "unsearchable", error: null, input });
        return;
      }
      const state: SearchState = { ...merged, location: result.location, checkIn, checkOut, rooms };
      const next: SearchContext = { state, currency, searchId: result.searchId, startedAt: result.startedAt };
      const settled = new Promise<void>((resolve) => addWaiter(JSON.stringify([propertyId, contextKeyOf(next), 0]), resolve));
      setOwn({ ctx: next, scope: startScope });
      setPhase(null);
      onContext(next);
      await settled;
    },
    [scope, ctx, propertyId, runSearch, search, clock, onContext, addWaiter],
  );

  const phaseNow = phase !== null && phase.scope === scope ? phase : null;

  const reload = (): Promise<void> => {
    if (phaseNow !== null && (phaseNow.status === "failed" || phaseNow.status === "limited")) return searchAgain(phaseNow.input);
    if (ctxKey === null) return Promise.resolve();
    const next = n + 1;
    return new Promise<void>((resolve) => {
      addWaiter(JSON.stringify([propertyId, ctxKey, next]), resolve);
      setAttempt({ base, n: next });
    });
  };

  let status: OffersStatus;
  let current: Loaded | null = null;
  if (phaseNow !== null) status = phaseNow.status;
  else if (ctx === null) status = "no_context";
  else if (loaded === null || loaded.key !== loadKey) status = "loading";
  else {
    current = loaded;
    status = loaded.status;
  }

  return {
    status,
    views: current?.views ?? NO_VIEWS,
    groups: current?.groups ?? NO_GROUPS,
    boardLabels: current?.rooms?.boardLabels ?? NO_LABELS,
    error: phaseNow?.error ?? current?.error ?? null,
    context: ctx,
    liveText: status === "loading" || status === "searching" ? checkingRooms : "",
    reload,
    expireNow,
    searchAgain,
  };
}
