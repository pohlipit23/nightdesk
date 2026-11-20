// True while the viewport is 48rem (768 px) wide or more: the Date Picker shows two months (R04.2.3).
import { useCallback, useSyncExternalStore } from "react";

export const WIDE_QUERY = "(min-width: 48rem)";

type MatchMedia = (query: string) => Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener">;

const browserMatchMedia: MatchMedia | null =
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? (q) => window.matchMedia(q) : null;

export function useWide(matchMedia: MatchMedia | null = browserMatchMedia): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!matchMedia) return () => {};
      const list = matchMedia(WIDE_QUERY);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [matchMedia],
  );
  const read = useCallback(() => (matchMedia ? matchMedia(WIDE_QUERY).matches : false), [matchMedia]);
  return useSyncExternalStore(subscribe, read, () => false);
}
