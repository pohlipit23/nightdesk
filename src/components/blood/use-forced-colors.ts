import { useSyncExternalStore } from "react";

const QUERY = "(forced-colors: active)";

const listOf = (): MediaQueryList | null =>
  typeof window === "undefined" || typeof window.matchMedia !== "function" ? null : window.matchMedia(QUERY);

function subscribe(onChange: () => void): () => void {
  const list = listOf();
  if (list === null) return () => undefined;
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

const read = (): boolean => listOf()?.matches ?? false;

/**
 * True while the system's forced colours are on. The stylesheets hide every drawn blood decoration then, so a canvas
 * under one would only run its frame loop on a box nobody sees (and measures as no size): its caller leaves it out.
 */
export function useForcedColors(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
