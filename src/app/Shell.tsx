import { Suspense, useLayoutEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router";
import { isTurnRoute, PageTurnLayer } from "../components/blood/page-turn";
import BrandLamp from "../components/brand-lamp";
import SoundToggle from "../components/sound-toggle";
import { ToastOutlet } from "../components/toast";
import { useFrightView } from "../theme/fright";
import { ErrorBoundary } from "./ErrorBoundary";
import { RouteLoading } from "./route-loading";
import "./shell.css";
import "./witching-hour.css";

/**
 * Keeps --shell-header equal to the header's rendered height, so every scene that fills the rest of the
 * viewport takes off exactly what the header uses (a second row for the Lights On note on a phone, a larger
 * text size). shell.css gives the same value for the first paint.
 */
function useHeaderHeight() {
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = header.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--shell-header", `${el.offsetHeight}px`);
    set();
    const observer = new ResizeObserver(set);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--shell-header");
    };
  }, []);
  return header;
}

export default function Shell() {
  const header = useHeaderHeight();
  // The scenery flag, mirrored for the page stylesheets (witching-hour.css): they branch on it, never on the
  // level itself (R02.3.8, R02.3.11).
  const { scenery } = useFrightView();
  // The layer is always there for transitions; its stage is fetched only where a turn can start.
  const { pathname } = useLocation();
  return (
    <>
      {/* DOM order is the visual order at every width: the name, Sound, then the dial. */}
      <header ref={header} data-shell="header">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <BrandLamp />
        <div data-slot="sound-control">
          <SoundToggle />
        </div>
      </header>
      <main data-shell="main" data-scenery={scenery} id="main" tabIndex={-1}>
        <ErrorBoundary>
          <Suspense fallback={<RouteLoading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <ToastOutlet />
      <PageTurnLayer preload={isTurnRoute(pathname)} />
    </>
  );
}
