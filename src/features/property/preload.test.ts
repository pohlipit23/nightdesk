import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomsResponse } from "../../../shared/schemas/offer";
import type { ImagesResponse, PropertyContent } from "../../../shared/schemas/property";
import { PRELOAD_TTL_MS, claimPreloaded, dropAllPreloaded, preloadProperty, roomsKey } from "./preload";
import type { Clock, PropertyApi } from "./types";

const content = { id: "p1", name: "Alder Quay Hotel" } as PropertyContent;
const images: ImagesResponse = { images: [], hasMore: false, totalCount: 0 };
const rooms: RoomsResponse = { offers: [], boardLabels: {} };

function stubApi() {
  const signals: AbortSignal[] = [];
  const api = {
    getProperty: vi.fn((_id: string, signal?: AbortSignal) => {
      if (signal) signals.push(signal);
      return Promise.resolve(content);
    }),
    getPropertyImages: vi.fn((_id: string, _page: number, signal?: AbortSignal) => {
      if (signal) signals.push(signal);
      return Promise.resolve(images);
    }),
    getRooms: vi.fn((_s: string, _p: string, _c: string, signal?: AbortSignal) => {
      if (signal) signals.push(signal);
      return Promise.resolve(rooms);
    }),
  } satisfies PropertyApi;
  return { api, signals };
}

function manualClock(start = 1_000_000): Clock & { advance(ms: number): void } {
  let t = start;
  return { now: () => t, advance: (ms) => void (t += ms) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  dropAllPreloaded();
  vi.useRealTimers();
});

describe("preloadProperty", () => {
  it("starts content, image page 1 and rooms at once, one request per kind", async () => {
    const { api } = stubApi();
    const clock = manualClock();
    preloadProperty({ propertyId: "p1", searchId: "s.1-_x", currency: "EUR" }, api, clock);
    // A second door signal for the same door while the first is unclaimed starts nothing new.
    preloadProperty({ propertyId: "p1", searchId: "s.1-_x", currency: "EUR" }, api, clock);
    expect(api.getProperty).toHaveBeenCalledTimes(1);
    expect(api.getProperty).toHaveBeenCalledWith("p1", expect.any(AbortSignal));
    expect(api.getPropertyImages).toHaveBeenCalledTimes(1);
    expect(api.getPropertyImages).toHaveBeenCalledWith("p1", 1, expect.any(AbortSignal));
    expect(api.getRooms).toHaveBeenCalledTimes(1);
    expect(api.getRooms).toHaveBeenCalledWith("s.1-_x", "p1", "EUR", expect.any(AbortSignal));
    await expect(claimPreloaded("content", "p1")).resolves.toBe(content);
    await expect(claimPreloaded("images", "p1")).resolves.toBe(images);
    await expect(claimPreloaded("rooms", roomsKey("s.1-_x", "p1", "EUR"))).resolves.toBe(rooms);
  });

  it("does not start rooms without a searchId or a currency", () => {
    const { api } = stubApi();
    preloadProperty({ propertyId: "p1" }, api, manualClock());
    preloadProperty({ propertyId: "p2", searchId: "s1" }, api, manualClock());
    preloadProperty({ propertyId: "p3", currency: "USD" }, api, manualClock());
    expect(api.getRooms).not.toHaveBeenCalled();
    expect(api.getProperty).toHaveBeenCalledTimes(3);
  });
});

describe("claimPreloaded", () => {
  it("gives each promise once", () => {
    const { api } = stubApi();
    preloadProperty({ propertyId: "p1", searchId: "s1", currency: "USD" }, api, manualClock());
    expect(claimPreloaded("content", "p1")).not.toBeNull();
    expect(claimPreloaded("content", "p1")).toBeNull();
    expect(claimPreloaded("rooms", roomsKey("s1", "p1", "USD"))).not.toBeNull();
    expect(claimPreloaded("rooms", roomsKey("s1", "p1", "USD"))).toBeNull();
  });

  it("returns null for another property, search or currency", () => {
    const { api } = stubApi();
    preloadProperty({ propertyId: "p1", searchId: "s1", currency: "USD" }, api, manualClock());
    expect(claimPreloaded("content", "p2")).toBeNull();
    expect(claimPreloaded("rooms", roomsKey("s2", "p1", "USD"))).toBeNull();
    expect(claimPreloaded("rooms", roomsKey("s1", "p1", "EUR"))).toBeNull();
    expect(claimPreloaded("rooms", roomsKey("s1", "p2", "USD"))).toBeNull();
  });

  it("keeps rooms keys apart whatever the ids hold", () => {
    expect(roomsKey("a,b", "c", "USD")).not.toBe(roomsKey("a", "b,c", "USD"));
    expect(roomsKey('a"', "b", "USD")).not.toBe(roomsKey("a", '"b', "USD"));
  });

  it("passes a rejection to the claimer and reports none while unclaimed", async () => {
    const api: PropertyApi = {
      getProperty: () => Promise.reject(new Error("down")),
      getPropertyImages: () => Promise.resolve(images),
      getRooms: () => Promise.resolve(rooms),
    };
    preloadProperty({ propertyId: "p1" }, api, manualClock());
    await Promise.resolve();
    await expect(claimPreloaded("content", "p1")).rejects.toThrow("down");
  });
});

describe("expiry of unclaimed entries", () => {
  it("drops every unclaimed entry after 10 s and aborts its request", () => {
    const { api, signals } = stubApi();
    const clock = manualClock();
    preloadProperty({ propertyId: "p1", searchId: "s1", currency: "USD" }, api, clock);
    expect(PRELOAD_TTL_MS).toBe(10_000);
    clock.advance(PRELOAD_TTL_MS);
    vi.advanceTimersByTime(PRELOAD_TTL_MS);
    expect(claimPreloaded("content", "p1")).toBeNull();
    expect(claimPreloaded("images", "p1")).toBeNull();
    expect(claimPreloaded("rooms", roomsKey("s1", "p1", "USD"))).toBeNull();
    expect(signals).toHaveLength(3);
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it("keeps an entry until 10 s have passed", () => {
    const { api } = stubApi();
    const clock = manualClock();
    preloadProperty({ propertyId: "p1" }, api, clock);
    clock.advance(PRELOAD_TTL_MS - 1);
    vi.advanceTimersByTime(PRELOAD_TTL_MS - 1);
    expect(claimPreloaded("content", "p1")).not.toBeNull();
  });

  it("refuses a stale entry by the injected clock even before the timer runs", () => {
    const { api, signals } = stubApi();
    const clock = manualClock();
    preloadProperty({ propertyId: "p1" }, api, clock);
    clock.advance(PRELOAD_TTL_MS + 1);
    expect(claimPreloaded("content", "p1")).toBeNull();
    expect(signals[0]?.aborted).toBe(true);
  });

  it("does not abort a claimed request when the time runs out", () => {
    const { api, signals } = stubApi();
    const clock = manualClock();
    preloadProperty({ propertyId: "p1", searchId: "s1", currency: "USD" }, api, clock);
    claimPreloaded("rooms", roomsKey("s1", "p1", "USD"));
    vi.advanceTimersByTime(PRELOAD_TTL_MS + 1);
    const roomsSignal = signals[2];
    expect(roomsSignal?.aborted).toBe(false);
  });

  it("aborts a claimed request when the claimer's signal aborts", () => {
    const { api, signals } = stubApi();
    preloadProperty({ propertyId: "p1" }, api, manualClock());
    const claimer = new AbortController();
    expect(claimPreloaded("content", "p1", claimer.signal)).not.toBeNull();
    expect(signals[0]?.aborted).toBe(false);
    claimer.abort();
    expect(signals[0]?.aborted).toBe(true);
  });

  it("gives nothing to a claimer whose signal has already aborted", () => {
    const { api, signals } = stubApi();
    preloadProperty({ propertyId: "p1" }, api, manualClock());
    const claimer = new AbortController();
    claimer.abort();
    expect(claimPreloaded("content", "p1", claimer.signal)).toBeNull();
    expect(signals[0]?.aborted).toBe(true);
  });

  it("starts a fresh request after a stale entry, and aborts the stale one", () => {
    const { api, signals } = stubApi();
    const clock = manualClock();
    preloadProperty({ propertyId: "p1" }, api, clock);
    clock.advance(PRELOAD_TTL_MS + 1);
    preloadProperty({ propertyId: "p1" }, api, clock);
    expect(signals[0]?.aborted).toBe(true);
    expect(api.getProperty).toHaveBeenCalledTimes(2);
    expect(claimPreloaded("content", "p1")).not.toBeNull();
  });
});
