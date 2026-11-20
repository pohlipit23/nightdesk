import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { localTodayIso, TODAY_RECHECK_MS, useToday } from "./use-today";
import type { TodayClock } from "./use-today";

describe("useToday", () => {
  it("reads the local calendar date and follows it past midnight within a minute", () => {
    let now = new Date(2026, 10, 21, 23, 59, 30).getTime();
    let tick: (() => void) | null = null;
    const clock: TodayClock = {
      now: () => now,
      setInterval: (fn, ms) => {
        expect(ms).toBe(TODAY_RECHECK_MS);
        tick = fn;
        return 1;
      },
      clearInterval: () => {
        tick = null;
      },
    };
    const { result, unmount } = renderHook(() => useToday(clock));
    expect(result.current).toBe("2026-11-21");
    now += TODAY_RECHECK_MS;
    act(() => tick?.());
    expect(result.current).toBe("2026-11-22");
    unmount();
    expect(tick).toBeNull();
  });

  it("formats the local date with padding", () => {
    expect(localTodayIso(new Date(2027, 0, 5, 8).getTime())).toBe("2027-01-05");
  });
});
