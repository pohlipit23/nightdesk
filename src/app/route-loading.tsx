import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { duration } from "../theme/tokens";
import { shellCopy } from "./shell-copy";
import "./shell.css";

/**
 * A load shorter than this shows and announces nothing. It is a wait before showing anything, not a motion, so
 * it is the same at every fright level and under reduced motion.
 */
export const ROUTE_LOADING_AFTER_MS = Number.parseFloat(duration["--nd-dur-3"]);

/** The words, once this route's load has lasted ROUTE_LOADING_AFTER_MS. Keyed by the route, so each starts empty. */
function SlowNotice({ pathname }: { pathname: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), ROUTE_LOADING_AFTER_MS);
    return () => window.clearTimeout(id);
  }, []);
  if (!slow) return null;
  return (
    <p data-slot="shell-notice" data-kind="loading">
      <span data-slot="costume-name">{shellCopy.loading.costume}</span>{" "}
      <span data-slot="costume-plain">{shellCopy.loading.plain(pathname)}</span>
    </p>
  );
}

/**
 * The Suspense fallback while a route's code loads: the same parchment notice as the stay pages' "Finding your
 * stay", naming what is loading. The status region is in the page from the start and empty; the words go into
 * it only once the load is slow, so screen readers announce a slow load and a fast one shows and says nothing.
 * The notice then fades in (opacity only, from the motion tokens).
 */
export function RouteLoading() {
  const { pathname } = useLocation();
  return (
    <div data-slot="shell-scene" data-kind="loading">
      <div role="status" data-part="loading-status">
        <SlowNotice key={pathname} pathname={pathname} />
      </div>
    </div>
  );
}
