// The hotel's content and its image pages for the room door. Both requests start together on mount
// (R05.1.1), each from its preloaded promise when the door signal started one, else from the API.
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ApiError } from "../../../shared/errors";
import type { ImagesResponse, PropertyContent, PropertyImage } from "../../../shared/schemas/property";
import { ApiClientError } from "../../lib/api/client";
import { getProperty, getPropertyImages, getRooms } from "../../lib/api/property";
import { claimPreloaded } from "./preload";
import type { PropertyApi } from "./types";

export const defaultPropertyApi: PropertyApi = { getProperty, getPropertyImages, getRooms };

export type ContentStatus = "loading" | "ready" | "not_found" | "failed" | "limited";

export interface PropertyData {
  content: {
    status: ContentStatus;
    data: PropertyContent | null;
    /** The API error of a failed, not found or limited load; null for a network failure. */
    error: ApiError | null;
    /**
     * What the failed load threw, unchanged, for `classifyApiError` (a Turnstile failure during session
     * renewal is a plain Error, not an API error). Null unless the load failed.
     */
    cause: unknown;
    /** Repeats the content request only; resolves when it has settled. */
    retry(): Promise<void>;
  };
  images: {
    /** Loaded images in page order, without duplicates and without failed ones. */
    list: PropertyImage[];
    hasMore: boolean;
    loadingNext: boolean;
    /** Requests the next page; does nothing while one is in flight or when there is none. */
    loadNext(): void;
    /** Removes an image that failed to load (R05.2.6). */
    markFailed(id: string): void;
    /**
     * The API error of the last image page request that failed, null otherwise. A failed photograph is
     * dropped silently; the page shows this only for the shared states (rate limit, session).
     */
    error: ApiError | null;
    /** Requests the page that failed again (page 1 included); does nothing when none failed. */
    retry(): void;
  };
}

export type LoadResult<T> = { ok: true; value: T } | { ok: false; error: unknown };

interface LoadEntry<T> {
  key: string;
  promise: Promise<T>;
  controller: AbortController;
  users: number;
}

/**
 * Runs `start` once per `key` and reports the result to `onSettled` with that key, only while that key is
 * the committed one. StrictMode replays effects on mount; the replay reuses the running load instead of
 * sending a second request, which is what "one offers request per load" needs (R05.1.2). The request is
 * aborted, and forgotten, once no mounted effect uses it any more (key change or unmount). A null key
 * starts nothing.
 */
export function useLoad<T>(
  key: string | null,
  start: (signal: AbortSignal) => Promise<T>,
  onSettled: (key: string, result: LoadResult<T>) => void,
): void {
  const entryRef = useRef<LoadEntry<T> | null>(null);
  // The key of the last commit, set before any promise callback can run, so a late answer for a key the
  // page has left never reaches the newer render's handler.
  const committed = useRef<string | null>(null);
  useLayoutEffect(() => {
    committed.current = key;
    return () => {
      committed.current = null;
    };
  }, [key]);
  const startLoad = useEffectEvent(start);
  const settle = useEffectEvent(onSettled);
  useEffect(() => {
    if (key === null) return;
    let entry = entryRef.current;
    if (entry === null || entry.key !== key || entry.controller.signal.aborted) {
      const controller = new AbortController();
      entry = { key, controller, users: 0, promise: startLoad(controller.signal) };
      entryRef.current = entry;
    }
    const current = entry;
    current.users += 1;
    let active = true;
    const deliver = (result: LoadResult<T>) => {
      if (active && committed.current === key && !current.controller.signal.aborted) settle(key, result);
    };
    current.promise.then(
      (value) => deliver({ ok: true, value }),
      (error: unknown) => deliver({ ok: false, error }),
    );
    return () => {
      active = false;
      current.users -= 1;
      // Deferred: a StrictMode replay re-attaches synchronously, a real unmount or key change does not.
      setTimeout(() => {
        if (current.users > 0) return;
        current.controller.abort();
        if (entryRef.current === current) entryRef.current = null;
      }, 0);
    };
  }, [key]);
}

/**
 * A number that changes whenever `identity` changes, also on a return to an earlier identity (A to B to
 * A), so state kept for one visit is never shown on the next.
 */
export function useVisit(identity: string): number {
  const [visit, setVisit] = useState({ identity, n: 0 });
  if (visit.identity !== identity) {
    // Adjusting state while rendering, as React documents for a changed prop: no extra commit.
    setVisit({ identity, n: visit.n + 1 });
    return visit.n + 1;
  }
  return visit.n;
}

/**
 * Promises that wait for a load key to settle. `release(key)` settles them when the load does. After
 * each commit, every waiter for a key other than the current one is released too (that load was
 * superseded or never started), and the current key's once `settled` is true. All are released on
 * unmount, so no button stays busy.
 */
export function useWaiters(
  currentKey: string | null,
  settled: boolean,
): { waitFor(key: string): Promise<void>; release(key: string): void } {
  const waiters = useRef(new Map<string, (() => void)[]>());
  const release = useCallback((key: string) => {
    const list = waiters.current.get(key) ?? [];
    waiters.current.delete(key);
    for (const resolve of list) resolve();
  }, []);
  useEffect(() => {
    for (const key of [...waiters.current.keys()]) {
      if (key !== currentKey || settled) release(key);
    }
  }, [currentKey, settled, release]);
  useEffect(() => {
    const pending = waiters.current;
    return () => {
      for (const list of pending.values()) for (const resolve of list) resolve();
      pending.clear();
    };
  }, []);
  const waitFor = useCallback(
    (key: string) =>
      new Promise<void>((resolve) => {
        waiters.current.set(key, [...(waiters.current.get(key) ?? []), resolve]);
      }),
    [],
  );
  return { waitFor, release };
}

/** The API error behind a failure, when it is one. */
export function apiErrorOf(error: unknown): ApiError | null {
  return error instanceof ApiClientError ? error.body : null;
}

function contentStatusOf(error: unknown): ContentStatus {
  const code = apiErrorOf(error)?.code;
  if (code === "not_found") return "not_found";
  if (code === "rate_limited") return "limited";
  return "failed";
}

interface ContentLoad {
  key: string;
  status: ContentStatus;
  data: PropertyContent | null;
  error: ApiError | null;
  cause: unknown;
}

interface ImagePages {
  /** The visit these pages belong to. */
  visitKey: string;
  list: PropertyImage[];
  /** The last page that answered. 0 until page 1 has. */
  page: number;
  hasMore: boolean;
  loadingNext: boolean;
  error: ApiError | null;
  /** The page whose request failed last, or null. */
  failedPage: number | null;
}

const firstPages = (visitKey: string): ImagePages => ({
  visitKey,
  list: [],
  page: 0,
  hasMore: false,
  loadingNext: false,
  error: null,
  failedPage: null,
});

function appendPage(pages: ImagePages, response: ImagesResponse, page: number): ImagePages {
  const seen = new Set(pages.list.map((image) => image.id));
  const added = response.images.filter((image) => {
    if (seen.has(image.id)) return false;
    seen.add(image.id);
    return true;
  });
  return { ...pages, list: [...pages.list, ...added], page, hasMore: response.hasMore, loadingNext: false, error: null, failedPage: null };
}

// While nothing usable is on screen (every image filtered, a duplicate or failed) the next page is asked
// for at once, up to this many pages per visit; after that `loadNext` is the page's to call.
const MAX_AUTO_PAGES = 10;

// Errors that wait for the shared state's explicit retry (a countdown, a session), never an automatic one.
const HOLD_CODES: ReadonlySet<string> = new Set(["rate_limited", "session_required", "session_rejected"]);

export function usePropertyData(propertyId: string, deps?: { api?: PropertyApi }): PropertyData {
  const api = deps?.api ?? defaultPropertyApi;
  const visit = useVisit(propertyId);
  const visitKey = JSON.stringify([propertyId, visit]);
  // Attempt numbers never repeat, so a retry is always a new load key, whichever render it came from.
  const attempts = useRef(0);

  // Content. Each attempt is its own load key; a retry is the next attempt and never claims a preload.
  const [attempt, setAttempt] = useState({ visitKey, n: 0 });
  const n = attempt.visitKey === visitKey ? attempt.n : 0;
  const contentKey = JSON.stringify([propertyId, visit, n]);
  const [content, setContent] = useState<ContentLoad | null>(null);
  const current = content !== null && content.key === contentKey ? content : null;
  const { waitFor, release } = useWaiters(contentKey, current !== null);

  useLoad(
    contentKey,
    (signal) => (n === 0 ? claimPreloaded("content", propertyId, signal) : null) ?? api.getProperty(propertyId, signal),
    (key, result) => {
      setContent(
        result.ok
          ? { key, status: "ready", data: result.value, error: null, cause: null }
          : { key, status: contentStatusOf(result.error), data: null, error: apiErrorOf(result.error), cause: result.error },
      );
      release(key);
    },
  );

  // The committed visit and image page, for callbacks kept from an earlier render: one from a visit the
  // page has left does nothing (and a kept retry settles at once).
  const committedVisit = useRef(visitKey);
  const committedPage = useRef(0);

  const retry = useCallback((): Promise<void> => {
    if (committedVisit.current !== visitKey) return Promise.resolve();
    attempts.current += 1;
    const next = attempts.current;
    const settled = waitFor(JSON.stringify([propertyId, visit, next]));
    setAttempt({ visitKey, n: next });
    return settled;
  }, [propertyId, visit, visitKey, waitFor]);

  // Images. Page 1 through the load (claim or fetch); later pages on demand, one at a time.
  const [imagesAttempt, setImagesAttempt] = useState({ visitKey, n: 0 });
  const imagesN = imagesAttempt.visitKey === visitKey ? imagesAttempt.n : 0;
  const [pages, setPages] = useState<ImagePages>(() => firstPages(visitKey));
  const [failed, setFailed] = useState<{ visitKey: string; ids: ReadonlySet<string> }>({ visitKey, ids: new Set() });
  const pagesNow = pages.visitKey === visitKey ? pages : firstPages(visitKey);
  useLayoutEffect(() => {
    committedVisit.current = visitKey;
    committedPage.current = pagesNow.page;
  }, [visitKey, pagesNow.page]);
  // The later page in flight; also the synchronous guard, so two calls in one batch send one request.
  const nextRef = useRef<{ page: number; controller: AbortController } | null>(null);

  const fetchPage = useCallback(
    (page: number) => {
      if (nextRef.current !== null) return;
      const request = { page, controller: new AbortController() };
      nextRef.current = request;
      setPages((prev) => (prev.visitKey === visitKey ? { ...prev, loadingNext: true, error: null, failedPage: null } : prev));
      api.getPropertyImages(propertyId, page, request.controller.signal).then(
        (response) => {
          if (nextRef.current !== request) return;
          nextRef.current = null;
          setPages((prev) => (prev.visitKey === visitKey && prev.page === page - 1 ? appendPage(prev, response, page) : prev));
        },
        (error: unknown) => {
          if (nextRef.current !== request) return;
          nextRef.current = null;
          // Keep `hasMore`: a later loadNext (or the shared state's retry) tries the same page again.
          setPages((prev) =>
            prev.visitKey === visitKey ? { ...prev, loadingNext: false, error: apiErrorOf(error), failedPage: page } : prev,
          );
        },
      );
    },
    [api, propertyId, visitKey],
  );

  useLoad(
    JSON.stringify([propertyId, visit, "images", imagesN]),
    (signal) => (imagesN === 0 ? claimPreloaded("images", propertyId, signal) : null) ?? api.getPropertyImages(propertyId, 1, signal),
    (_key, result) => {
      // An empty gallery shows the placeholder (R05.2.6); the error is there for the shared states.
      setPages(
        result.ok
          ? appendPage(firstPages(visitKey), result.value, 1)
          : { ...firstPages(visitKey), error: apiErrorOf(result.error), failedPage: 1 },
      );
    },
  );

  // Later pages belong to their visit: leaving it (or unmounting) aborts the one in flight, at commit,
  // before an answer for the old visit could be handled.
  useLayoutEffect(
    () => () => {
      nextRef.current?.controller.abort();
      nextRef.current = null;
    },
    [visitKey],
  );

  const held = pagesNow.error !== null && HOLD_CODES.has(pagesNow.error.code);

  const loadNext = useCallback(() => {
    if (held || !pagesNow.hasMore || pagesNow.loadingNext || pagesNow.page === 0) return;
    if (committedVisit.current !== visitKey || committedPage.current !== pagesNow.page) return;
    fetchPage(pagesNow.page + 1);
  }, [fetchPage, held, pagesNow.hasMore, pagesNow.loadingNext, pagesNow.page, visitKey]);

  const retryImages = useCallback(() => {
    if (committedVisit.current !== visitKey) return;
    if (pagesNow.failedPage === 1) {
      attempts.current += 1;
      const next = attempts.current;
      // Out of the failed state at once: a second press does nothing, and a new error starts afresh.
      setPages((prev) => (prev.visitKey === visitKey ? { ...prev, error: null, failedPage: null } : prev));
      setImagesAttempt({ visitKey, n: next });
    } else if (pagesNow.failedPage !== null) {
      fetchPage(pagesNow.failedPage);
    }
  }, [fetchPage, pagesNow.failedPage, visitKey]);

  const failedIds = failed.visitKey === visitKey ? failed.ids : null;
  const list = failedIds && failedIds.size > 0 ? pagesNow.list.filter((image) => !failedIds.has(image.id)) : pagesNow.list;

  const markFailed = useCallback(
    (id: string) => {
      if (committedVisit.current !== visitKey) return;
      setFailed((prev) => {
        const ids = prev.visitKey === visitKey ? prev.ids : new Set<string>();
        if (ids.has(id)) return prev;
        const next = new Set(ids);
        next.add(id);
        return { visitKey, ids: next };
      });
    },
    [visitKey],
  );

  // Nothing usable on screen means no carousel to ask for more: ask for the next page here, from the
  // committed list, never after a failed page (it waits for a retry).
  const autoPages = useRef({ visitKey, count: 0 });
  const needMore = list.length === 0 && pagesNow.page > 0 && pagesNow.hasMore && !pagesNow.loadingNext && pagesNow.failedPage === null;
  const nextPage = pagesNow.page + 1;
  useEffect(() => {
    if (!needMore) return;
    if (autoPages.current.visitKey !== visitKey) autoPages.current = { visitKey, count: 0 };
    if (autoPages.current.count >= MAX_AUTO_PAGES) return;
    autoPages.current.count += 1;
    fetchPage(nextPage);
  }, [needMore, nextPage, visitKey, fetchPage]);

  return {
    content: {
      status: current?.status ?? "loading",
      data: current?.data ?? null,
      error: current?.error ?? null,
      cause: current?.cause ?? null,
      retry,
    },
    images: {
      list,
      hasMore: pagesNow.hasMore,
      loadingNext: pagesNow.loadingNext,
      loadNext,
      markFailed,
      error: pagesNow.error,
      retry: retryImages,
    },
  };
}

