import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode, createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomsResponse } from "../../../shared/schemas/offer";
import type { ImagesResponse, PropertyContent, PropertyImage } from "../../../shared/schemas/property";
import { ApiClientError } from "../../lib/api/client";
// The dial as the page sees it, through useFrightView only (the level API belongs to the dial).
const dial = vi.hoisted(() => {
  const views = { plain: { presentation: "plain", scenery: "none", motion: "reduced" }, full: { presentation: "full", scenery: "changing", motion: "full" } } as const;
  let view: (typeof views)[keyof typeof views] = views.full;
  const listeners = new Set<() => void>();
  return {
    get: () => view,
    set(next: keyof typeof views) {
      view = views[next];
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
});

vi.mock("../../theme/fright", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useFrightView: () => useSyncExternalStore(dial.subscribe, dial.get, dial.get) };
});

import { useFrightView } from "../../theme/fright";
import { dropAllPreloaded, preloadProperty } from "./preload";
import type { PropertyApi } from "./types";
import { usePropertyData } from "./use-property-data";

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const content = { id: "p1", name: "Alder Quay Hotel" } as PropertyContent;
const image = (id: string): PropertyImage => ({ id, urls: { md: `https://img.example/${id}.jpg` }, caption: null });
const imagePage = (ids: string[], hasMore: boolean): ImagesResponse => ({ images: ids.map(image), hasMore, totalCount: 9 });
const apiError = (code: "not_found" | "rate_limited" | "partner_timeout", retryAfter?: number) =>
  new ApiClientError({ code, message: code, correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) }, 500);

/** An API whose every call waits for the test to answer it. */
function controlledApi() {
  const content: Deferred<PropertyContent>[] = [];
  const images: Deferred<ImagesResponse>[] = [];
  const api = {
    getProperty: vi.fn<PropertyApi["getProperty"]>(() => {
      const d = deferred<PropertyContent>();
      content.push(d);
      return d.promise;
    }),
    getPropertyImages: vi.fn<PropertyApi["getPropertyImages"]>(() => {
      const d = deferred<ImagesResponse>();
      images.push(d);
      return d.promise;
    }),
    getRooms: vi.fn<PropertyApi["getRooms"]>(() => Promise.resolve<RoomsResponse>({ offers: [], boardLabels: {} })),
  } satisfies PropertyApi;
  return { api, content, images };
}

afterEach(() => {
  dropAllPreloaded();
  act(() => dial.set("full"));
});

describe("usePropertyData: content", () => {
  it("starts content and image page 1 together, without one waiting for the other", () => {
    const { api } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    expect(api.getProperty).toHaveBeenCalledTimes(1);
    expect(api.getProperty).toHaveBeenCalledWith("p1", expect.any(AbortSignal));
    expect(api.getPropertyImages).toHaveBeenCalledTimes(1);
    expect(api.getPropertyImages).toHaveBeenCalledWith("p1", 1, expect.any(AbortSignal));
    expect(api.getRooms).not.toHaveBeenCalled();
    expect(result.current.content.status).toBe("loading");
  });

  it("renders the content as soon as it arrives, whatever the images do", async () => {
    const { api, content: calls } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => calls[0]?.resolve(content));
    expect(result.current.content).toMatchObject({ status: "ready", data: content, error: null });
    expect(result.current.images.list).toEqual([]);
  });

  it("reports not_found, limited and failed", async () => {
    for (const [error, status] of [
      [apiError("not_found"), "not_found"],
      [apiError("rate_limited", 12), "limited"],
      [apiError("partner_timeout"), "failed"],
      [new TypeError("Failed to fetch"), "failed"],
    ] as const) {
      const { api, content: calls } = controlledApi();
      const { result, unmount } = renderHook(() => usePropertyData("p1", { api }));
      await act(async () => calls[0]?.reject(error));
      expect(result.current.content.status).toBe(status);
      expect(result.current.content.data).toBeNull();
      expect(result.current.content.error).toEqual(error instanceof ApiClientError ? error.body : null);
      unmount();
    }
  });

  it("retry repeats only the content request and resolves once it has settled", async () => {
    const { api, content: calls } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => calls[0]?.reject(apiError("partner_timeout")));
    let settled = false;
    let retried!: Promise<void>;
    act(() => {
      retried = result.current.content.retry().then(() => {
        settled = true;
      });
    });
    expect(result.current.content.status).toBe("loading");
    expect(api.getProperty).toHaveBeenCalledTimes(2);
    expect(api.getPropertyImages).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    await act(async () => {
      calls[1]?.resolve(content);
      await retried;
    });
    expect(settled).toBe(true);
    expect(result.current.content.status).toBe("ready");
  });

  it("settles a retry kept from an earlier render each time it is called", async () => {
    const { api, content: calls } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => calls[0]?.reject(apiError("partner_timeout")));
    const kept = result.current.content.retry;
    let first!: Promise<void>;
    act(() => {
      first = kept();
    });
    await act(async () => {
      calls[1]?.reject(apiError("partner_timeout"));
      await first;
    });
    let second!: Promise<void>;
    act(() => {
      second = kept();
    });
    expect(api.getProperty).toHaveBeenCalledTimes(3);
    await act(async () => {
      calls[2]?.resolve(content);
      await second;
    });
    expect(result.current.content.status).toBe("ready");
  });

  it("claims the preloaded content and images instead of fetching", async () => {
    const preloadApi = controlledApi();
    preloadProperty({ propertyId: "p1" }, preloadApi.api, { now: () => 0 });
    const page = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api: page.api }));
    expect(page.api.getProperty).not.toHaveBeenCalled();
    expect(page.api.getPropertyImages).not.toHaveBeenCalled();
    await act(async () => {
      preloadApi.content[0]?.resolve(content);
      preloadApi.images[0]?.resolve(imagePage(["a"], false));
    });
    expect(result.current.content.status).toBe("ready");
    expect(result.current.images.list.map((i) => i.id)).toEqual(["a"]);
  });

  it("sends one content request under StrictMode", () => {
    const { api } = controlledApi();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children);
    renderHook(() => usePropertyData("p1", { api }), { wrapper });
    expect(api.getProperty).toHaveBeenCalledTimes(1);
    expect(api.getPropertyImages).toHaveBeenCalledTimes(1);
  });

  it("aborts its requests on unmount", async () => {
    vi.useFakeTimers();
    try {
      const { api } = controlledApi();
      const { unmount } = renderHook(() => usePropertyData("p1", { api }));
      const signal = api.getProperty.mock.calls[0]?.[1];
      unmount();
      await vi.runAllTimersAsync();
      expect(signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends no request on a dial change (R05.10.2)", async () => {
    const { api, content: calls } = controlledApi();
    let renders = 0;
    const { result } = renderHook(() => {
      // Read the dial the way the page does, so a turn re-renders the hook.
      useFrightView();
      renders += 1;
      return usePropertyData("p1", { api });
    });
    await act(async () => calls[0]?.resolve(content));
    const before = renders;
    act(() => dial.set("plain"));
    act(() => dial.set("full"));
    expect(renders).toBeGreaterThan(before);
    expect(api.getProperty).toHaveBeenCalledTimes(1);
    expect(api.getPropertyImages).toHaveBeenCalledTimes(1);
    expect(result.current.content.status).toBe("ready");
  });
});

describe("usePropertyData: images", () => {
  it("appends pages in order, one request at a time, without duplicates", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a", "b"], true)));
    expect(result.current.images).toMatchObject({ hasMore: true, loadingNext: false });

    act(() => result.current.images.loadNext());
    act(() => result.current.images.loadNext());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 2, expect.any(AbortSignal));
    expect(result.current.images.loadingNext).toBe(true);

    await act(async () => images[1]?.resolve(imagePage(["b", "c"], true)));
    expect(result.current.images.list.map((i) => i.id)).toEqual(["a", "b", "c"]);

    act(() => result.current.images.loadNext());
    await act(async () => images[2]?.resolve(imagePage(["d"], false)));
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 3, expect.any(AbortSignal));
    expect(result.current.images.list.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(result.current.images.hasMore).toBe(false);

    act(() => result.current.images.loadNext());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(3);
  });

  it("filters failed ids out and keeps the rest in order", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a", "b", "c"], false)));
    act(() => result.current.images.markFailed("b"));
    act(() => result.current.images.markFailed("b"));
    expect(result.current.images.list.map((i) => i.id)).toEqual(["a", "c"]);
  });

  it("leaves an empty gallery when page 1 fails, with no error", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.reject(apiError("partner_timeout")));
    expect(result.current.images).toMatchObject({ list: [], hasMore: false, loadingNext: false });
    act(() => result.current.images.loadNext());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(1);
  });

  it("tries a failed later page again on the next loadNext", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    act(() => result.current.images.loadNext());
    await act(async () => images[1]?.reject(apiError("partner_timeout")));
    expect(result.current.images).toMatchObject({ hasMore: true, loadingNext: false });
    act(() => result.current.images.loadNext());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(3);
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 2, expect.any(AbortSignal));
  });

  it("starts again for another property", async () => {
    const { api, images, content: calls } = controlledApi();
    const { result, rerender } = renderHook(({ id }) => usePropertyData(id, { api }), { initialProps: { id: "p1" } });
    await act(async () => {
      calls[0]?.resolve(content);
      images[0]?.resolve(imagePage(["a"], false));
    });
    rerender({ id: "p2" });
    expect(result.current.content.status).toBe("loading");
    expect(result.current.images.list).toEqual([]);
    expect(api.getProperty).toHaveBeenLastCalledWith("p2", expect.any(AbortSignal));
    await waitFor(() => expect(api.getPropertyImages).toHaveBeenLastCalledWith("p2", 1, expect.any(AbortSignal)));
  });

  it("shows nothing of an earlier visit on a return to the same property", async () => {
    const { api, images, content: calls } = controlledApi();
    const { result, rerender } = renderHook(({ id }) => usePropertyData(id, { api }), { initialProps: { id: "p1" } });
    await act(async () => {
      calls[0]?.reject(apiError("not_found"));
      images[0]?.resolve(imagePage(["a", "b"], true));
    });
    act(() => result.current.images.markFailed("a"));
    rerender({ id: "p2" });
    rerender({ id: "p1" });
    expect(result.current.content.status).toBe("loading");
    expect(result.current.images.list).toEqual([]);
    const last = images.length - 1;
    await act(async () => images[last]?.resolve(imagePage(["a", "b"], false)));
    // The photograph that failed on the first visit is tried again.
    expect(result.current.images.list.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("exposes a rate limited first page and retries it", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.reject(apiError("rate_limited", 5)));
    expect(result.current.images.list).toEqual([]);
    expect(result.current.images.error).toMatchObject({ code: "rate_limited", retryAfter: 5 });
    act(() => result.current.images.retry());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 1, expect.any(AbortSignal));
    await act(async () => images[1]?.resolve(imagePage(["a"], false)));
    expect(result.current.images.error).toBeNull();
    expect(result.current.images.list.map((i) => i.id)).toEqual(["a"]);
  });

  it("retries a failed later page", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    act(() => result.current.images.loadNext());
    await act(async () => images[1]?.reject(apiError("rate_limited", 3)));
    expect(result.current.images.error?.code).toBe("rate_limited");
    act(() => result.current.images.retry());
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 2, expect.any(AbortSignal));
  });

  it("passes over pages the Worker answered empty, so an empty gallery still reaches later photographs", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage([], true)));
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 2, expect.any(AbortSignal));
    await act(async () => images[1]?.resolve(imagePage(["c"], false)));
    expect(result.current.images.list.map((i) => i.id)).toEqual(["c"]);
  });

  it("asks for the next page when every loaded photograph has failed", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    act(() => result.current.images.markFailed("a"));
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 2, expect.any(AbortSignal));
  });

  it("sends one request for two loadNext calls in one batch", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    act(() => {
      result.current.images.loadNext();
      result.current.images.loadNext();
    });
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    expect(api.getPropertyImages.mock.calls[1]?.[2]?.aborted).toBe(false);
  });

  it("asks for the next page when the last two photographs fail in one batch", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a", "b"], true)));
    act(() => {
      result.current.images.markFailed("a");
      result.current.images.markFailed("b");
    });
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 2, expect.any(AbortSignal));
  });

  it("goes on past a page of duplicates while nothing is on screen", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    act(() => result.current.images.markFailed("a"));
    await act(async () => images[1]?.resolve(imagePage(["a"], true)));
    expect(api.getPropertyImages).toHaveBeenLastCalledWith("p1", 3, expect.any(AbortSignal));
  });

  it("holds pagination after a rate limited page until the shared state retries", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    act(() => result.current.images.loadNext());
    await act(async () => images[1]?.reject(apiError("rate_limited", 7)));
    act(() => result.current.images.loadNext());
    act(() => result.current.images.markFailed("a"));
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    act(() => result.current.images.retry());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(3);
    expect(result.current.images.error).toBeNull();
  });

  it("leaves the failed state as soon as page 1 is retried, and retries it once", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.reject(apiError("rate_limited", 5)));
    act(() => result.current.images.retry());
    expect(result.current.images.error).toBeNull();
    act(() => result.current.images.retry());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
  });

  it("aborts a later page on unmount", async () => {
    const { api, images } = controlledApi();
    const { result, unmount } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    act(() => result.current.images.loadNext());
    const signal = api.getPropertyImages.mock.calls[1]?.[2];
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("does not repeat a later page that failed without an API error while the gallery is empty", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage([], true)));
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    await act(async () => images[1]?.reject(new TypeError("Failed to fetch")));
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    expect(result.current.images.error).toBeNull();
  });

  it("ignores a loadNext kept from before the next page arrived", async () => {
    const { api, images } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    await act(async () => images[0]?.resolve(imagePage(["a"], true)));
    const kept = result.current.images.loadNext;
    act(() => kept());
    await act(async () => images[1]?.resolve(imagePage(["b"], true)));
    act(() => kept());
    expect(api.getPropertyImages).toHaveBeenCalledTimes(2);
    expect(result.current.images.loadingNext).toBe(false);
  });

  it("ignores callbacks kept from a visit the page has left", async () => {
    const { api, images, content: calls } = controlledApi();
    const { result, rerender } = renderHook(({ id }) => usePropertyData(id, { api }), { initialProps: { id: "p1" } });
    await act(async () => {
      calls[0]?.reject(apiError("partner_timeout"));
      images[0]?.resolve(imagePage(["a"], false));
    });
    const keptRetry = result.current.content.retry;
    const keptMarkFailed = result.current.images.markFailed;
    rerender({ id: "p2" });
    await act(async () => images[1]?.resolve(imagePage(["a", "x"], false)));
    act(() => result.current.images.markFailed("x"));
    act(() => keptMarkFailed("a"));
    expect(result.current.images.list.map((i) => i.id)).toEqual(["a"]);
    const getCalls = api.getProperty.mock.calls.length;
    await act(async () => {
      await keptRetry();
    });
    expect(api.getProperty.mock.calls.length).toBe(getCalls);
  });

  it("keeps the original failure for the shared error states", async () => {
    const { api, content: calls } = controlledApi();
    const { result } = renderHook(() => usePropertyData("p1", { api }));
    const turnstile = new Error("turnstile_blocked");
    await act(async () => calls[0]?.reject(turnstile));
    expect(result.current.content.cause).toBe(turnstile);
    expect(result.current.content.error).toBeNull();
  });
});
