import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ROUTE_LOADING_AFTER_MS, RouteLoading } from "./route-loading";
import { shellCopy } from "./shell-copy";

function at(path: string) {
  const router = createMemoryRouter([{ path: "*", element: <RouteLoading /> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

afterEach(() => vi.useRealTimers());

describe("route loading", () => {
  it.each([
    ["/", "Loading the search"],
    ["/results?loc=x", "Loading the results"],
    ["/hotel/h1", "Loading the hotel"],
    ["/ledger/s1", "Loading the guest details"],
    ["/payment/s1", "Loading the payment page"],
    ["/gallery", "Loading the gallery"],
    ["/elsewhere", "Loading the page"],
  ])("%s: an empty status region, then what is loading once the load is slow", (path, plain) => {
    vi.useFakeTimers();
    at(path);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(ROUTE_LOADING_AFTER_MS - 1));
    expect(status).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1));
    expect(status).toHaveTextContent(`${shellCopy.loading.costume} ${plain}`);
  });

  it("matches the routes as the router does", () => {
    expect(shellCopy.loading.plain("/RESULTS")).toBe("Loading the results");
    expect(shellCopy.loading.plain("/hotel/x/")).toBe("Loading the hotel");
    expect(shellCopy.loading.plain("/results-preview")).toBe("Loading the page");
    expect(shellCopy.loading.plain("/hotel/x/y")).toBe("Loading the page");
  });
});
