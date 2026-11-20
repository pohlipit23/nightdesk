// The hotel's content and its image pages for the room door. Both requests start together on mount
// (R05.1.1), each from its preloaded promise when the door signal started one, else from the API.
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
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
 * Runs `start` once per `key` and reports the result to `onSettled` with that key. StrictMode replays
 * effects on mount; the replay reuses the running load instead of sending a second request, which is
 * what "one offers request per load" needs (R05.1.2). The request is aborted once no mounted effect
 * uses it any more (key change or unmount). A null key starts nothing.
 */
export function useLoad<T>(
  key: string | null,
  start: (signal: AbortSignal) => Promise<T>,
  onSettled: (key: string, result: LoadResult<T>) => void,
): void {
  const entryRef = useRef<LoadEntry<T> | null>(null);
  const startLoad = useEffectEvent(start);
  const settle = useEffectEvent(onSettled);
  useEffect(() => {
    if (key === null) return;
    let entry = entryRef.current;
    if (entry === null || entry.key !== key) {
      const controller = new AbortController();
      entry = { key, controller, users: 0, promise: startLoad(controller.signal) };
      entryRef.current = entry;
    }
    const current = entry;
    current.users += 1;
    let active = true;
    current.promise.then(
      (value) => {
        if (active) settle(key, { ok: true, value });
      },
      (error: unknown) => {
        if (active && !current.controller.signal.aborted) settle(key, { ok: false, error });
      },
    );
    return () => {
      active = false;
      current.users -= 1;
      // Deferred: a StrictMode replay re-attaches synchronously, a real unmount or key change does not.
      setTimeout(() => {
        if (current.users === 0) current.controller.abort();
      }, 0);
    };
  }, [key]);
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
}

interface ImagePages {
  /** The property these pages belong to. */
  propertyId: string;
  list: PropertyImage[];
  /** The last page that answered. 0 until page 1 has. */
  page: number;
  hasMore: boolean;
  loadingNext: boolean;
}

const firstPages = (propertyId: string): ImagePages => ({ propertyId, list: [], page: 0, hasMore: false, loadingNext: false });

function appendPage(pages: ImagePages, response: ImagesResponse, page: number): ImagePages {
  const seen = new Set(pages.list.map((image) => image.id));
  const added = response.images.filter((image) => {
    if (seen.has(image.id)) return false;
    seen.add(image.id);
    return true;
  });
  return { ...pages, list: [...pages.list, ...added], page, hasMore: response.hasMore, loadingNext: false };
}

export function usePropertyData(propertyId: string, deps?: { api?: PropertyApi }): PropertyData {
  const api = deps?.api ?? defaultPropertyApi;

  // Content. Each attempt is its own load key; a retry is the next attempt and never claims a preload.
  const [attempt, setAttempt] = useState({ propertyId, n: 0 });
  const n = attempt.propertyId === propertyId ? attempt.n : 0;
  const contentKey = JSON.stringify([propertyId, n]);
  const [content, setContent] = useState<ContentLoad | null>(null);
  const waiters = useRef(new Map<string, (() => void)[]>());

  const resolveWaiters = useCallback((key: string) => {
    const list = waiters.current.get(key);
    waiters.current.delete(key);
    for (const resolve of list ?? []) resolve();
  }, []);

  useLoad(
    contentKey,
    (signal) => (n === 0 ? claimPreloaded("content", propertyId) : null) ?? api.getProperty(propertyId, signal),
    (key, result) => {
      setContent(
        result.ok
          ? { key, status: "ready", data: result.value, error: null }
          : { key, status: contentStatusOf(result.error), data: null, error: apiErrorOf(result.error) },
      );
      resolveWaiters(key);
    },
  );

  // A retry superseded by another key, or the unmount, still settles its Promise.
  useEffect(() => () => resolveWaiters(contentKey), [contentKey, resolveWaiters]);

  const retry = useCallback((): Promise<void> => {
    const next = { propertyId, n: n + 1 };
    const key = JSON.stringify([propertyId, next.n]);
    return new Promise<void>((resolve) => {
      waiters.current.set(key, [...(waiters.current.get(key) ?? []), resolve]);
      setAttempt(next);
    });
  }, [propertyId, n]);

  const current = content !== null && content.key === contentKey ? content : null;

  // Images. Page 1 through the load (claim or fetch); later pages on demand, one at a time.
  const [pages, setPages] = useState<ImagePages>(() => firstPages(propertyId));
  const [failed, setFailed] = useState<{ propertyId: string; ids: ReadonlySet<string> }>({ propertyId, ids: new Set() });
  const pagesNow = pages.propertyId === propertyId ? pages : firstPages(propertyId);
  const nextRef = useRef<{ propertyId: string; page: number } | null>(null);

  useLoad(
    JSON.stringify([propertyId, "images"]),
    (signal) => claimPreloaded("images", propertyId) ?? api.getPropertyImages(propertyId, 1, signal),
    (_key, result) => {
      // A first page that fails leaves an empty gallery: the placeholder, no error message (R05.2.6).
      setPages(result.ok ? appendPage(firstPages(propertyId), result.value, 1) : firstPages(propertyId));
    },
  );

  const loadNext = useCallback(() => {
    if (!pagesNow.hasMore || pagesNow.loadingNext || pagesNow.page === 0) return;
    const page = pagesNow.page + 1;
    if (nextRef.current?.propertyId === propertyId && nextRef.current.page === page) return;
    const request = { propertyId, page };
    nextRef.current = request;
    setPages((prev) => (prev.propertyId === propertyId ? { ...prev, loadingNext: true } : prev));
    api.getPropertyImages(propertyId, page).then(
      (response) => {
        if (nextRef.current !== request) return;
        nextRef.current = null;
        setPages((prev) => (prev.propertyId === propertyId && prev.page === page - 1 ? appendPage(prev, response, page) : prev));
      },
      () => {
        if (nextRef.current !== request) return;
        nextRef.current = null;
        // Keep `hasMore`: a later loadNext tries the same page again. No error message for photographs.
        setPages((prev) => (prev.propertyId === propertyId ? { ...prev, loadingNext: false } : prev));
      },
    );
  }, [api, propertyId, pagesNow.hasMore, pagesNow.loadingNext, pagesNow.page]);

  // A page answer for a property the hook has left is ignored (above); forget the guard on unmount.
  useEffect(
    () => () => {
      nextRef.current = null;
    },
    [propertyId],
  );

  const markFailed = useCallback(
    (id: string) => {
      setFailed((prev) => {
        const ids = prev.propertyId === propertyId ? prev.ids : new Set<string>();
        if (ids.has(id)) return prev;
        const next = new Set(ids);
        next.add(id);
        return { propertyId, ids: next };
      });
    },
    [propertyId],
  );

  const failedIds = failed.propertyId === propertyId ? failed.ids : null;
  const list = failedIds && failedIds.size > 0 ? pagesNow.list.filter((image) => !failedIds.has(image.id)) : pagesNow.list;

  return {
    content: {
      status: current?.status ?? "loading",
      data: current?.data ?? null,
      error: current?.error ?? null,
      retry,
    },
    images: { list, hasMore: pagesNow.hasMore, loadingNext: pagesNow.loadingNext, loadNext, markFailed },
  };
}
