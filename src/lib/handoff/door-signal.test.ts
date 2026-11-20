import { afterEach, describe, expect, it, vi } from "vitest";
import { doorSideOf, emitDoorOpened, onDoorOpened } from "./door-signal";
import type { DoorOpened } from "./door-signal";

const SIGNAL: DoorOpened = {
  propertyId: "nd-h-1003",
  searchId: "srch_01",
  hotelName: "Hollow Pines Inn",
  doorIndex: 2,
  currency: "USD",
};

const cleanups: (() => void)[] = [];
const subscribe = (listener: (s: DoorOpened) => void) => {
  const off = onDoorOpened(listener);
  cleanups.push(off);
  return off;
};

afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  vi.restoreAllMocks();
});

describe("door signal", () => {
  it("calls a listener synchronously with the signal", () => {
    const seen: Readonly<DoorOpened>[] = [];
    subscribe((s) => seen.push(s));
    emitDoorOpened(SIGNAL);
    expect(seen).toEqual([SIGNAL]);
  });

  it("gives every listener the same frozen copy, so none can change what the next one sees", () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    subscribe((s) => {
      (s as DoorOpened).propertyId = "other";
    });
    subscribe((s) => seen.push(s.propertyId));
    const original = { ...SIGNAL };
    emitDoorOpened(original);
    expect(seen).toEqual([SIGNAL.propertyId]);
    expect(original).toEqual(SIGNAL);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("stops calling a listener after it unsubscribes, and a second unsubscribe does nothing", () => {
    const listener = vi.fn();
    const other = vi.fn();
    const off = subscribe(listener);
    subscribe(other);
    off();
    off();
    emitDoorOpened(SIGNAL);
    expect(listener).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
  });

  it("calls listeners in subscription order", () => {
    const order: string[] = [];
    subscribe(() => order.push("a"));
    subscribe(() => order.push("b"));
    subscribe(() => order.push("c"));
    emitDoorOpened(SIGNAL);
    expect(order).toEqual(["a", "b", "c"]);
  });

  it("keeps calling the others when one listener throws", () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const after = vi.fn();
    subscribe(() => {
      throw new Error("preload failed");
    });
    subscribe(after);
    expect(() => emitDoorOpened(SIGNAL)).not.toThrow();
    expect(after).toHaveBeenCalledWith(SIGNAL);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("reports a rejected async listener without awaiting it", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const after = vi.fn();
    subscribe(async () => {
      throw new Error("preload failed");
    });
    subscribe(after);
    emitDoorOpened(SIGNAL);
    expect(after).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("counts the same function subscribed twice as two subscriptions", () => {
    const listener = vi.fn();
    const first = subscribe(listener);
    subscribe(listener);
    first();
    emitDoorOpened(SIGNAL);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("applies subscriptions changed during an emit from the next emit", () => {
    const late = vi.fn();
    let off: () => void = () => {};
    subscribe(() => {
      off();
      subscribe(late);
    });
    off = subscribe(vi.fn());
    emitDoorOpened(SIGNAL);
    expect(late).not.toHaveBeenCalled();
  });
});

describe("doorSideOf", () => {
  it("puts even doors on the left and odd doors on the right", () => {
    expect([0, 1, 2, 3, 10, 11].map(doorSideOf)).toEqual(["left", "right", "left", "right", "left", "right"]);
  });
});
