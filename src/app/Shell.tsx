import { Suspense } from "react";
import { Outlet } from "react-router";
import FrightDial from "../components/fright-dial";
import SoundToggle from "../components/sound-toggle";
import { ToastOutlet } from "../components/toast";
import { ErrorBoundary } from "./ErrorBoundary";
import { RouteLoading } from "./route-loading";
import "./shell.css";

export default function Shell() {
  return (
    <>
      <header data-shell="header">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <span data-part="brand">Night Desk</span>
        <div data-slot="fright-dial">
          <FrightDial />
        </div>
        <div data-slot="sound-control">
          <SoundToggle />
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
