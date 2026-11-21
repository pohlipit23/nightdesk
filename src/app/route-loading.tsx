import { useLocation } from "react-router";
import { shellCopy } from "./shell-copy";
import "./shell.css";

/**
 * The Suspense fallback while a route's code loads: the same parchment notice as the stay pages' "Finding your
 * stay", naming what is loading. It fades in only after a short wait, so a fast load shows nothing at all
 * rather than a flash; the fade is opacity only and its length comes from the motion tokens.
 */
export function RouteLoading() {
  const { pathname } = useLocation();
  return (
    <div data-slot="shell-scene" data-kind="loading">
      <div data-slot="shell-notice" data-kind="loading" role="status">
        <span data-slot="costume-name">{shellCopy.loading.costume}</span>{" "}
        <span data-slot="costume-plain">{shellCopy.loading.plain(pathname)}</span>
      </div>
    </div>
  );
}

export default RouteLoading;
