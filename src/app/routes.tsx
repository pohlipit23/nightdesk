import { lazy } from "react";
import { createBrowserRouter, createMemoryRouter, type RouteObject } from "react-router";
import { ErrorBoundary, ErrorPage } from "./ErrorBoundary";
import NotFound from "./NotFound";
import Shell from "./Shell";

const SearchPage = lazy(() => import("../features/search"));
const ResultsPage = lazy(() => import("../features/search/results-page"));
const PropertyPage = lazy(() => import("../features/property"));
const LedgerPage = lazy(() => import("../features/ledger"));
const PaymentPage = lazy(() => import("../features/payment"));
const ConfirmationPage = lazy(() => import("../features/confirmation"));
const GalleryPage = lazy(() => import("../features/gallery/gallery"));

export const routeObjects: RouteObject[] = [
  {
    // The boundary sits outside the Shell, so a failing header control or provider still shows the way home.
    element: (
      <ErrorBoundary standalone>
        <Shell />
      </ErrorBoundary>
    ),
    errorElement: <ErrorPage standalone />,
    children: [
      { path: "/", element: <SearchPage /> },
      { path: "/results", element: <ResultsPage /> },
      { path: "/hotel/:id", element: <PropertyPage /> },
      { path: "/ledger/:stayId", element: <LedgerPage /> },
      { path: "/payment/:stayId", element: <PaymentPage /> },
      { path: "/confirmation/:stayId", element: <ConfirmationPage /> },
      { path: "/gallery", element: <GalleryPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routeObjects);
export const createTestRouter = (initialEntries: string[]) => createMemoryRouter(routeObjects, { initialEntries });

