import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { RouteLoading } from "./route-loading";
import { shellCopy } from "./shell-copy";

function at(path: string) {
  const router = createMemoryRouter([{ path: "*", element: <RouteLoading /> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

describe("route loading", () => {
  it.each([
    ["/", "Loading the search"],
    ["/results?loc=x", "Loading the results"],
    ["/hotel/h1", "Loading the hotel"],
    ["/ledger/s1", "Loading the guest details"],
    ["/payment/s1", "Loading the payment page"],
    ["/elsewhere", "Loading the page"],
  ])("%s says what is loading, in a status region", (path, plain) => {
    at(path);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(`${shellCopy.loading.costume} ${plain}`);
  });

  it("never names a loading thing in costume only", () => {
    for (const path of ["/", "/results", "/hotel/x", "/ledger/x", "/payment/x", "/x"]) {
      expect(shellCopy.loading.plain(path)).toMatch(/^Loading the /);
    }
  });
});
