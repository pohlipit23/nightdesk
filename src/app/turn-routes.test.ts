import { matchRoutes } from "react-router";
import type { RouteObject } from "react-router";
import { describe, expect, it } from "vitest";
import { isTurnRoute, TURN_ROUTE_PATTERNS } from "../components/blood/page-turn";
import { routeObjects } from "./routes";

function routePaths(routes: RouteObject[]): string[] {
  return routes.flatMap((route) => [...(route.path === undefined ? [] : [route.path]), ...routePaths(route.children ?? [])]);
}

describe("the page turn's preload gate agrees with the router", () => {
  it("names only routes the router has", () => {
    const real = routePaths(routeObjects);
    for (const pattern of TURN_ROUTE_PATTERNS) expect(real).toContain(pattern);
  });

  it.each([
    "/",
    "/results",
    "/hotel/h-1",
    "/Hotel/h-1",
    "/HOTEL/h-1/",
    "/hotel/h-1/extra",
    "/hotel",
    "/hotel/",
    "/ledger/stay-1",
    "/LEDGER/stay-1",
    "/ledger/stay-1/x",
    "/payment/stay-1",
    "/payment/stay-1/",
    "/payment/stay-1/unknown",
    "/confirmation/stay-1",
    "/gallery",
    "/nowhere",
  ])("%s is a turn route exactly when the router renders one of them", (path) => {
    const matched = matchRoutes(routeObjects, path)?.at(-1)?.route.path;
    expect(isTurnRoute(path)).toBe(matched !== undefined && TURN_ROUTE_PATTERNS.includes(matched));
  });
});