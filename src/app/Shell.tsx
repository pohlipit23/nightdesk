import { Suspense } from "react";
import { Outlet } from "react-router";
import { ErrorBoundary } from "./ErrorBoundary";

export default function Shell() {
  return (
    <>
      <header>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <span>Night Desk</span>
        <div data-slot="fright-dial" />
        <div data-slot="sound-control" />
      </header>
      <main id="main" tabIndex={-1}>
        <ErrorBoundary>
          <Suspense fallback={<p>Loading</p>}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
    </>
  );
}
