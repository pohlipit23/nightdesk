import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ApiError } from "../../../shared/errors";
import type { HotelSummary, SearchPage } from "../../../shared/schemas/search";
import { foundText, notices, rateLimitedCountdown, sessionAnnouncements } from "./copy";
import { litLamps } from "./lamps";
import { completionEffects, initialRun, isTerminal, reduceRun } from "./search-run";
import type { RunEvent } from "./search-run";
import type { SearchRun } from "./types";

const hotel = (id: string): HotelSummary => ({
  id,
  name: `Hotel ${id}`,
  stars: null,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: null,
  nights: 2,
  total: { amount: 20000, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});

const page = (ids: string[], over: Partial<SearchPage> = {}): SearchPage => ({
  searchId: "s-page",
  progress: 0.5,
  results: ids.map(hotel),
  totalCount: ids.length,
  page: 1,
  perPage: 20,
  hasMore: false,
  ignoredFilters: [],
  ...over,
});

const apiError = (code: ApiError["code"], retryAfter?: number): ApiError => ({
  code,
  message: "m",
  correlationId: "c",
  ...(retryAfter === undefined ? {} : { retryAfter }),
});

const fold = (events: RunEvent[], from: SearchRun = initialRun()) => events.reduce(reduceRun, from);
const started = () => reduceRun(initialRun(), { type: "start", at: 1000 });

describe("litLamps", () => {
  it("is the received count, never below 0 and never above received", () => {
    expect(litLamps(0, 0)).toBe(0);
    expect(litLamps(3, 2)).toBe(3);
    expect(litLamps(3, 5)).toBe(3);
    expect(litLamps(-2, 0)).toBe(0);
    expect(litLamps(2.7, 1)).toBe(2);
    expect(litLamps(Number.NaN, 1)).toBe(0);
  });
});

describe("reduceRun", () => {
  it("starts a fresh searching run at the given time", () => {
    const run = started();
    expect(run).toMatchObject({ status: "searching", startedAt: 1000, hotels: [], lit: 0, progress: 0, autoRetried: false });
    expect(reduceRun(run, { type: "start", at: 5, autoRetried: true }).autoRetried).toBe(true);
  });

  it("keeps the search id exactly as received", () => {
    expect(reduceRun(started(), { type: "meta", searchId: " Ab:9/x " }).searchId).toBe(" Ab:9/x ");
  });

  it("appends results, de-duplicates by id and keeps a running maximum of progress", () => {
    const run = fold(
      [
        { type: "results", hotels: [hotel("a"), hotel("b")], progress: 0.4 },
        { type: "results", hotels: [hotel("b"), hotel("c")], progress: 0.2 },
      ],
      started(),
    );
    expect(run.hotels.map((h) => h.id)).toEqual(["a", "b", "c"]);
    expect(run.progress).toBe(0.4);
    expect(run.lit).toBe(3);
  });

  it("completes on done with hasMore from the total", () => {
    const run = fold([{ type: "results", hotels: [hotel("a")] }, { type: "done", totalCount: 30 }], started());
    expect(run).toMatchObject({ status: "complete", progress: 1, totalCount: 30, hasMore: true });
  });

  it("is empty on done with no hotels", () => {
    expect(fold([{ type: "done", totalCount: 0 }], started())).toMatchObject({ status: "empty", progress: 1, hasMore: false });
  });

  it("keeps a stream run open after progress 1 until its done frame, so later frames still count", () => {
    const run = fold([{ type: "results", hotels: [hotel("a")], progress: 1 }, { type: "results", hotels: [hotel("b")] }], started());
    expect(run).toMatchObject({ status: "searching", progress: 1 });
    expect(reduceRun(run, { type: "done", totalCount: 5 })).toMatchObject({ status: "complete", totalCount: 5, hasMore: true, lit: 2 });
  });

  it("keeps ignored filters until the next start, adding names from later pages", () => {
    const run = fold(
      [
        { type: "page", page: page(["a"], { ignoredFilters: ["stars"] }) },
        { type: "page", page: page(["a"], { ignoredFilters: [] }) },
        { type: "page", page: page(["b"], { ignoredFilters: ["priceMax"], progress: 1 }) },
        { type: "page", page: page(["c"], { ignoredFilters: ["name"] }), more: true },
      ],
      started(),
    );
    expect(run.ignoredFilters).toEqual(["stars", "priceMax", "name"]);
    expect(reduceRun(run, { type: "start", at: 2 }).ignoredFilters).toEqual([]);
  });

  it("turns an empty run complete when Show more brings hotels, with no new completion", () => {
    const empty = fold([{ type: "done", totalCount: 4 }], started());
    expect(empty.status).toBe("empty");
    const more = reduceRun(empty, { type: "page", page: page(["a"]), more: true });
    expect(more).toMatchObject({ status: "complete", lit: 1 });
    expect(completionEffects(empty, more)).toEqual({ cue: null, announcement: null, notice: null });
  });

  it("is no completion when the next run is another search", () => {
    const a = started();
    const b = { ...reduceRun(initialRun(), { type: "start", at: 9 }), status: "complete" as const, hotels: [hotel("x")], lit: 1 };
    expect(completionEffects(a, b)).toEqual({ cue: null, announcement: null, notice: null });
  });

  it("completes a polled search on a page with progress 1, taking hasMore and ignored filters from the page", () => {
    const run = fold(
      [
        { type: "page", page: page(["a"], { progress: 0.3, searchId: "s-1" }) },
        { type: "page", page: page(["a", "b"], { progress: 1, hasMore: true, totalCount: 40, ignoredFilters: ["stars"], searchId: "s-2" }) },
      ],
      started(),
    );
    expect(run).toMatchObject({ status: "complete", searchId: "s-2", hasMore: true, totalCount: 40, ignoredFilters: ["stars"] });
    expect(run.hotels.map((h) => h.id)).toEqual(["a", "b"]);
  });

  it("appends a Show more page after the end without changing the status or the search id", () => {
    const done = fold([{ type: "results", hotels: [hotel("a")] }, { type: "meta", searchId: "s-1" }, { type: "done", totalCount: 3 }], started());
    const more = reduceRun(done, { type: "page", page: page(["a", "b", "c"], { searchId: "s-other", hasMore: false, page: 2 }) });
    expect(more).toMatchObject({ status: "complete", searchId: "s-1", hasMore: false, lit: 3 });
    expect(more.hotels.map((h) => h.id)).toEqual(["a", "b", "c"]);
  });

  it("ends with an error, a timeout or a stop and keeps the hotels", () => {
    const base = fold([{ type: "results", hotels: [hotel("a")] }], started());
    expect(reduceRun(base, { type: "error", error: apiError("partner_unavailable") })).toMatchObject({
      status: "error",
      error: { code: "partner_unavailable" },
      lit: 1,
    });
    expect(reduceRun(base, { type: "timeout" })).toMatchObject({ status: "timed_out", lit: 1 });
    expect(reduceRun(base, { type: "stop" })).toMatchObject({ status: "stopped", lit: 1 });
  });

  it("ignores everything but a page after a terminal state", () => {
    const stopped = fold([{ type: "results", hotels: [hotel("a")] }, { type: "stop" }], started());
    for (const event of [
      { type: "results", hotels: [hotel("z")] },
      { type: "meta", searchId: "late" },
      { type: "error", error: apiError("internal") },
      { type: "timeout" },
      { type: "done", totalCount: 9 },
    ] satisfies RunEvent[]) {
      expect(reduceRun(stopped, event)).toBe(stopped);
    }
  });

  it("restores a held run as it was", () => {
    const run = fold([{ type: "meta", searchId: "s-9" }, { type: "results", hotels: [hotel("a"), hotel("b")] }, { type: "stop" }], started());
    const restored = reduceRun(initialRun(), { type: "restore", held: { key: "k", run, currentDoor: 1, shown: 20 } });
    expect(restored).toEqual(run);
  });
});

describe("completionEffects", () => {
  it("knocks once and announces the count on completion", () => {
    const prev = fold([{ type: "results", hotels: [hotel("a"), hotel("b")] }], started());
    const next = reduceRun(prev, { type: "done", totalCount: 2 });
    expect(completionEffects(prev, next)).toEqual({ cue: "door-knock", announcement: "2 hotels found", notice: null });
    expect(completionEffects(next, reduceRun(next, { type: "done", totalCount: 2 }))).toEqual({ cue: null, announcement: null, notice: null });
  });

  it("announces the countdown for a rate limit with a whole retryAfter, and the plain line otherwise", () => {
    const prev = started();
    expect(completionEffects(prev, reduceRun(prev, { type: "error", error: apiError("rate_limited", 8) })).announcement).toBe(
      rateLimitedCountdown(8),
    );
    expect(completionEffects(prev, reduceRun(prev, { type: "error", error: apiError("rate_limited", 0.5) })).announcement).toBe(
      notices.rateLimited.plain,
    );
    expect(completionEffects(prev, reduceRun(prev, { type: "timeout" })).announcement).toBe(notices.lineQuiet.plain);
  });

  it("announces a session error, which has no notice of its own, with its fact and next step", () => {
    const prev = started();
    for (const code of ["session_rejected", "session_required"] as const) {
      expect(completionEffects(prev, reduceRun(prev, { type: "error", error: apiError(code) })).announcement).toBe(
        sessionAnnouncements[code],
      );
    }
    // With the search door shown in place, Try again is behind it: the line names the way back first.
    const rejected = reduceRun(prev, { type: "error", error: apiError("session_rejected") });
    expect(completionEffects(prev, rejected, true).announcement).toBe(sessionAnnouncements.session_rejected_door_open);
    const required = reduceRun(prev, { type: "error", error: apiError("session_required") });
    expect(completionEffects(prev, required, true).announcement).toBe(sessionAnnouncements.session_required_door_open);
  });

  it("says nothing on restore or when a door is opened", () => {
    const prev = started();
    expect(completionEffects(prev, reduceRun(prev, { type: "stop" }))).toEqual({ cue: null, announcement: null, notice: null });
    const held = { key: "k", run: { ...prev, status: "complete" as const }, currentDoor: 0, shown: 20 };
    expect(completionEffects(initialRun(), reduceRun(initialRun(), { type: "restore", held }))).toEqual({
      cue: null,
      announcement: null,
      notice: null,
    });
  });
});

// Event sequences for one search, with overlapping and duplicate hotels.
const idArb = fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h");
const progressArb = fc.option(fc.double({ min: -0.5, max: 1.5, noNaN: true }), { nil: undefined });
const eventArb: fc.Arbitrary<RunEvent> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ ids: fc.array(idArb, { maxLength: 4 }), progress: progressArb }).map(({ ids, progress }): RunEvent =>
    progress === undefined ? { type: "results", hotels: ids.map(hotel) } : { type: "results", hotels: ids.map(hotel), progress },
  ) },
  { weight: 2, arbitrary: fc.record({ ids: fc.array(idArb, { maxLength: 4 }), progress: fc.double({ min: 0, max: 1, noNaN: true }), hasMore: fc.boolean() })
    .map(({ ids, progress, hasMore }): RunEvent => ({ type: "page", page: page(ids, { progress, hasMore }) })) },
  { weight: 1, arbitrary: fc.nat({ max: 30 }).map((totalCount): RunEvent => ({ type: "done", totalCount })) },
  { weight: 1, arbitrary: fc.constantFrom<RunEvent>(
    { type: "error", error: apiError("partner_unavailable") },
    { type: "error", error: apiError("rate_limited", 8) },
    { type: "timeout" },
    { type: "stop" },
    { type: "meta", searchId: "s" },
  ) },
);

function steps(events: RunEvent[]): SearchRun[] {
  const runs = [started()];
  for (const e of events) runs.push(reduceRun(runs[runs.length - 1] as SearchRun, e));
  return runs;
}

describe("properties", () => {
  // Feature: front-desk-search, Property P04.2: Lit lamps never fall within a search
  it("P04.2: lit lamps never fall within a search", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 30 }), (events) => {
        const runs = steps(events);
        for (let i = 1; i < runs.length; i++) expect((runs[i] as SearchRun).lit).toBeGreaterThanOrEqual((runs[i - 1] as SearchRun).lit);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: front-desk-search, Property P04.7: Lit lamps never exceed results and equal them at completion
  it("P04.7: lit lamps never exceed the hotels received and equal them when complete", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 30 }), (events) => {
        for (const run of steps(events)) {
          expect(run.lit).toBeLessThanOrEqual(run.hotels.length);
          expect(run.lit).toBeGreaterThanOrEqual(0);
          if (run.status === "complete") expect(run.lit).toBe(run.hotels.length);
          expect(run.progress).toBeGreaterThanOrEqual(0);
          expect(run.progress).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: front-desk-search, Property P04.4: Hotels are unique and keep first-arrival order
  it("P04.4: hotels are unique and keep first-arrival order", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 30 }), (events) => {
        const run = steps(events).at(-1) as SearchRun;
        const ids = run.hotels.map((h) => h.id);
        expect(new Set(ids).size).toBe(ids.length);
        // Reference: the first arrival of each id among the events the run accepted.
        const accepted: string[] = [];
        let current = started();
        for (const e of events) {
          const next = reduceRun(current, e);
          if (next.hotels !== current.hotels) {
            const incoming = e.type === "results" ? e.hotels : e.type === "page" ? e.page.results : [];
            for (const h of incoming) if (!accepted.includes(h.id)) accepted.push(h.id);
          }
          current = next;
        }
        expect(ids).toEqual(accepted);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: front-desk-search, Property P04.3: Completion effects
  it("P04.3: the knock comes exactly once, only for a complete run with hotels", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 30 }), (events) => {
        const runs = steps(events);
        let knocks = 0;
        for (let i = 1; i < runs.length; i++) {
          const prev = runs[i - 1] as SearchRun;
          const next = runs[i] as SearchRun;
          const fx = completionEffects(prev, next);
          if (fx.cue === "door-knock") {
            knocks += 1;
            expect(next.status).toBe("complete");
            expect(next.hotels.length).toBeGreaterThan(0);
            expect(next.lit).toBe(next.hotels.length);
            expect(fx.announcement).toBe(foundText(next.hotels.length));
          }
          if (prev.status === "searching" && next.status === "empty") {
            expect(fx).toEqual({ cue: null, announcement: "No hotels found", notice: "nobody-answers" });
            expect(next.lit).toBe(0);
            expect(next.hotels).toHaveLength(0);
          }
          if (next.status === "error") expect(fx.cue).toBeNull();
        }
        const last = runs.at(-1) as SearchRun;
        // A run that completes from searching knocks once; an empty run that Show more fills later does not.
        const completedFromSearch = runs.some((r, i) => i > 0 && (runs[i - 1] as SearchRun).status === "searching" && r.status === "complete");
        expect(knocks).toBe(completedFromSearch ? 1 : 0);
        if (last.status === "complete" && !completedFromSearch) expect(runs.some((r) => r.status === "empty")).toBe(true);
        if (isTerminal(last.status)) expect(runs.filter((r) => r.status === "searching").length).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
  });
});
