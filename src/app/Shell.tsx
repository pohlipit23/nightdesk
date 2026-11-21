import { Suspense, useLayoutEffect, useRef } from "react";
import { Outlet } from "react-router";
import FrightDial from "../components/fright-dial";
import SoundToggle from "../components/sound-toggle";
import { ToastOutlet } from "../components/toast";
import { ErrorBoundary } from "./ErrorBoundary";
import { RouteLoading } from "./route-loading";
import "./shell.css";

/**
 * Keeps --nd-shell-header equal to the header's rendered height, so every scene that fills the rest of the
 * viewport takes off exactly what the header uses (a third row for the Lights On note on a phone, a larger
 * text size). shell.css gives the same value for the first paint.
 */
function useHeaderHeight() {
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = header.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--nd-shell-header", `${el.offsetHeight}px`);
    set();
    const observer = new ResizeObserver(set);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--nd-shell-header");
    };
  }, []);
  return header;
}

export default function Shell() {
  const header = useHeaderHeight();
  return (
    <>
      {/* DOM order is the visual order at every width: the name, Sound, then the dial. */}
      <header ref={header} data-shell="header">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <span data-part="brand">Night Desk</span>
        <div data-slot="sound-control">
          <SoundToggle />
        </div>
        <div data-slot="fright-dial">
          <FrightDial />
        </div>
      </header>
      <main data-shell="main" id="main" tabIndex={-1}>
        <ErrorBoundary>
          <Suspense fallback={<RouteLoading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <ToastOutlet />
    </>
  );
}
