import { lazy } from "react";
import { createBrowserRouter, createMemoryRouter, type RouteObject } from "react-router";
import NotFound from "./NotFound";
import Shell from "./Shell";

const SearchPage = lazy(() => import("../features/search"));
const ResultsPage = lazy(() => import("../features/search/results-page"));
const PropertyPage = lazy(() => import("../features/property"));
const LedgerPage = lazy(() => import("../features/ledger"));
const PaymentPage = lazy(() => import("../features/payment"));
const GalleryPage = lazy(() => import("../features/gallery/gallery"));

export const routeObjects: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      { path: "/", element: <SearchPage /> },
      { path: "/results", element: <ResultsPage /> },
      { path: "/hotel/:id", element: <PropertyPage /> },
      { path: "/ledger/:stayId", element: <LedgerPage /> },
      { path: "/payment/:stayId", element: <PaymentPage /> },
      { path: "/gallery", element: <GalleryPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routeObjects);
export const createTestRouter = (initialEntries: string[]) => createMemoryRouter(routeObjects, { initialEntries });

