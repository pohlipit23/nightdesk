// The search run reducer: a pure fold over what the stream, the polling fallback and the guest do to one
// search. ResultsPage and the hall read the run; only this file builds it.
import type { ApiError } from "../../../shared/errors";
import type { HotelSummary, SearchPage } from "../../../shared/schemas/search";
import { errorNotice, foundText, notices, rateLimitedCountdown, sessionAnnouncement } from "./copy";
import { litLamps } from "./lamps";
import type { HeldRun, SearchRun, SearchStatus } from "./types";

export type RunEvent =
  /** A new search. `autoRetried` is true only for the one automatic rate-limit retry (R04.9.2). */
  | { type: "start"; at: number; autoRetried?: boolean }
  | { type: "meta"; searchId: string }
  | { type: "results"; hotels: HotelSummary[]; progress?: number }
  /** A polled page, or with `more` a "Show more hotels" page, which only appends (R04.7.5). */
  | { type: "page"; page: SearchPage; more?: boolean }
  | { type: "done"; totalCount: number }
  | { type: "error"; error: ApiError }
  | { type: "timeout" }
  | { type: "stop" }
  | { type: "restore"; held: HeldRun };

const TERMINAL: ReadonlySet<SearchStatus> = new Set(["complete", "empty", "error", "timed_out", "stopped"]);

export function isTerminal(status: SearchStatus): boolean {
  return TERMINAL.has(status);
}

export function initialRun(): SearchRun {
  return {
    status: "idle",
    searchId: null,
    startedAt: null,
    progress: 0,
    hotels: [],
    lit: 0,
    totalCount: 0,
    hasMore: false,
    ignoredFilters: [],
    error: null,
    autoRetried: false,
  };
}

function clamp01(value: number | undefined): number {
  return value === undefined || !Number.isFinite(value) ? 0 : Math.min(1, Math.max(0, value));
}

/** Appends in arrival order and drops any hotel whose id already arrived (P04.4). */
function append(existing: HotelSummary[], incoming: readonly HotelSummary[]): HotelSummary[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((h) => h.id));
  const added: HotelSummary[] = [];
  for (const hotel of incoming) {
    if (seen.has(hotel.id)) continue;
    seen.add(hotel.id);
    added.push(hotel);
  }
  return added.length === 0 ? existing : [...existing, ...added];
}

function withHotels(run: SearchRun, incoming: readonly HotelSummary[]): SearchRun {
  const hotels = append(run.hotels, incoming);
  return { ...run, hotels, lit: litLamps(hotels.length, run.lit) };
}

/** Ignored filter names stay until the next start (R04.8.4): a later page only adds names. */
function mergeIgnored(current: readonly string[], incoming: readonly string[]): string[] {
  const merged = [...current];
  for (const name of incoming) if (!merged.includes(name)) merged.push(name);
  return merged.length === current.length ? (current as string[]) : merged;
}

function completed(run: SearchRun): SearchRun {
  return { ...run, progress: 1, status: run.hotels.length > 0 ? "complete" : "empty" };
}

export function reduceRun(run: SearchRun, event: RunEvent): SearchRun {
  switch (event.type) {
    case "start":
      return { ...initialRun(), status: "searching", startedAt: event.at, autoRetried: event.autoRetried === true };
    case "restore":
      return {
        ...event.held.run,
        hotels: [...event.held.run.hotels],
        ignoredFilters: [...event.held.run.ignoredFilters],
      };
    case "page": {
      // A page after the end, or with `more`, is "Show more hotels": it appends and keeps the status (an
      // empty run that gains hotels becomes complete, with no new cue) and the search id.
      const { page } = event;
      if (run.status === "idle") return run;
      const grown = withHotels(run, page.results);
      const ignoredFilters = mergeIgnored(run.ignoredFilters, page.ignoredFilters);
      if (run.status !== "searching" || event.more === true) {
        const status = run.status === "empty" && grown.hotels.length > 0 ? "complete" : run.status;
        return { ...grown, status, ignoredFilters, hasMore: page.hasMore, totalCount: Math.max(run.totalCount, page.totalCount) };
      }
      const next: SearchRun = {
        ...grown,
        searchId: page.searchId,
        progress: Math.max(run.progress, clamp01(page.progress)),
        hasMore: page.hasMore,
        totalCount: page.totalCount,
        ignoredFilters,
      };
      // Polling ends at progress 1 (R04.6.2); the stream ends only at its done frame.
      return next.progress >= 1 ? completed(next) : next;
    }
    case "done":
      if (run.status !== "searching") return run;
      {
        const next = completed({ ...run, totalCount: event.totalCount });
        return { ...next, hasMore: event.totalCount > next.hotels.length };
      }
    default:
      break;
  }
  if (run.status !== "searching") return run;
  switch (event.type) {
    case "meta":
      return { ...run, searchId: event.searchId };
    case "results": {
      // Progress 1 on the stream does not end the run: later frames (results or an error) still count
      // until the done frame, which the engine supplies if the stream closes without one.
      const grown = withHotels(run, event.hotels);
      return { ...grown, progress: Math.max(run.progress, clamp01(event.progress)) };
    }
    case "error":
      return { ...run, status: "error", error: event.error };
    case "timeout":
      return { ...run, status: "timed_out" };
    case "stop":
      return { ...run, status: "stopped" };
  }
}

/** What the page does once when a run leaves `searching` (R04.5.3, R04.5.4, R04.5.6, P04.3). */
export interface CompletionEffects {
  cue: "door-knock" | null;
  announcement: string | null;
  notice: "nobody-answers" | null;
}

/** True when `retryAfter` asks for a countdown: a whole number of seconds of 1 or more (R04.9.2). */
export function hasCountdown(error: ApiError | null): error is ApiError & { retryAfter: number } {
  return (
    error !== null &&
    error.code === "rate_limited" &&
    typeof error.retryAfter === "number" &&
    Number.isInteger(error.retryAfter) &&
    error.retryAfter >= 1
  );
}

const NONE: CompletionEffects = { cue: null, announcement: null, notice: null };

/**
 * `doorOpen`: the search door is shown in place over the results, so an action that lives in the results
 * (Try again) is named with the way back to it.
 */
export function completionEffects(prev: SearchRun, next: SearchRun, doorOpen = false): CompletionEffects {
  // Only the end of the same run: a restore or another search is never a completion.
  if (prev.status !== "searching" || next.status === "searching" || prev.startedAt !== next.startedAt) return NONE;
  switch (next.status) {
    case "complete":
      return next.hotels.length > 0
        ? { cue: "door-knock", announcement: foundText(next.hotels.length), notice: null }
        : { cue: null, announcement: foundText(0), notice: "nobody-answers" };
    case "empty":
      return { cue: null, announcement: foundText(0), notice: "nobody-answers" };
    case "timed_out":
      return { cue: null, announcement: notices.lineQuiet.plain, notice: null };
    case "error": {
      if (next.error === null) return NONE;
      if (hasCountdown(next.error) && !next.autoRetried) {
        return { cue: null, announcement: rateLimitedCountdown(next.error.retryAfter), notice: null };
      }
      // A session error has no notice of ours (the app shell's state shows instead) but is still said.
      return { cue: null, announcement: errorNotice(next.error)?.plain ?? sessionAnnouncement(next.error, doorOpen), notice: null };
    }
    default:
      // Stopped: the guest opened a door and is leaving the page.
      return NONE;
  }
}
