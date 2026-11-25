import { useSyncExternalStore } from "react";

const NARROW_QUERY = "(width < 48rem)";

const listOf = (): MediaQueryList | null =>
  typeof window === "undefined" || typeof window.matchMedia !== "function" ? null : window.matchMedia(NARROW_QUERY);

function subscribe(onChange: () => void): () => void {
  const list = listOf();
  if (list === null) return () => undefined;
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

const read = (): boolean => listOf()?.matches ?? false;

/**
 * True while the viewport is narrower than the layout breakpoint (48rem). Used to drop heavy SVG specular lighting on
 * mobile GPUs while keeping full filters on wide screens and in jsdom where matchMedia is absent.
 */
export function useNarrowViewport(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
