import { afterAll, describe, expect, it, vi } from "vitest";

const preload = vi.hoisted(() => ({ preloadProperty: vi.fn() }));
vi.mock("../features/property/preload", () => preload);

import { emitDoorOpened } from "../lib/handoff/door-signal";
import { stopDoorPreload } from "./door-preload";

afterAll(() => stopDoorPreload());

describe("door-preload", () => {
  it("starts the room door's requests with the signal's property, search and currency", () => {
    emitDoorOpened({ propertyId: "nd-h-1001", searchId: "s.e-1", hotelName: "Alder Quay Hotel", doorIndex: 0, currency: "EUR" });
    expect(preload.preloadProperty).toHaveBeenCalledTimes(1);
    expect(preload.preloadProperty).toHaveBeenCalledWith({ propertyId: "nd-h-1001", searchId: "s.e-1", currency: "EUR" });
  });

  it("stops listening once unsubscribed", () => {
    stopDoorPreload();
    emitDoorOpened({ propertyId: "nd-h-1002", searchId: "s.e-2", hotelName: "Other", doorIndex: 1, currency: "USD" });
    expect(preload.preloadProperty).toHaveBeenCalledTimes(1);
  });
});
