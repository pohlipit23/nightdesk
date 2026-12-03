import { lazy } from "react";
import { createBrowserRouter, createMemoryRouter, type RouteObject } from "react-router";
import { ErrorBoundary, ErrorPage } from "./ErrorBoundary";
import NotFound from "./NotFound";
import Shell from "./Shell";

const SearchPage = lazy(() => import("../features/search"));
const HallStage = lazy(() => import("../features/search/hall-stage"));
const ResultsPage = lazy(() => import("../features/search/results-page"));
const loadPropertyPage = () => import("../features/property");
const PropertyPage = lazy(loadPropertyPage);
const LedgerPage = lazy(() => import("../features/ledger"));
const PaymentPage = lazy(() => import("../features/payment"));
const ConfirmationPage = lazy(() => import("../features/confirmation"));
const GalleryPage = lazy(() => import("../features/gallery/gallery"));
// Chunk names `destination-page` and `destination-hub` come from these file names; scripts/destination-pages.mjs finds them.
const DestinationPage = lazy(() => import("../features/search/destination-page"));
const DestinationHub = lazy(() => import("../features/search/destination-hub"));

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
      {
        // The Hall_Stage keeps a frozen hall over the room for the length of the camera move (R07.5.1). It fetches
        // the room's code while the hall is on screen, so opening a door does not wait on it (R07.5.3).
        element: <HallStage preloadRoom={loadPropertyPage} />,
        children: [
          { path: "/results", element: <ResultsPage /> },
          { path: "/hotel/:id", element: <PropertyPage /> },
        ],
      },
      { path: "/ledger/:stayId", element: <LedgerPage /> },
      { path: "/payment/:stayId", element: <PaymentPage /> },
      { path: "/confirmation/:stayId", element: <ConfirmationPage /> },
      { path: "/gallery", element: <GalleryPage /> },
      { path: "/hotels", element: <DestinationHub /> },
      { path: "/hotels/:city", element: <DestinationPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routeObjects);
export const createTestRouter = (initialEntries: string[]) => createMemoryRouter(routeObjects, { initialEntries });

