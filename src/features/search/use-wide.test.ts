import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useWide, WIDE_QUERY } from "./use-wide";

describe("useWide", () => {
  it("follows the 48rem media query", () => {
    let matches = true;
    const listeners = new Set<() => void>();
    const matchMedia = (query: string) => {
      expect(query).toBe(WIDE_QUERY);
      return {
        get matches() {
          return matches;
        },
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      } as unknown as MediaQueryList;
    };
    const { result } = renderHook(() => useWide(matchMedia));
    expect(result.current).toBe(true);
    matches = false;
    act(() => listeners.forEach((fn) => fn()));
    expect(result.current).toBe(false);
  });

  it("is narrow when the browser has no matchMedia", () => {
    const { result } = renderHook(() => useWide(null));
    expect(result.current).toBe(false);
  });
});
