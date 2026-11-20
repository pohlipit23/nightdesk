import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";
import { createTestRouter } from "./routes";

async function open(path: string) {
  const router = createTestRouter([path]);
  render(<RouterProvider router={router} />);
  return router;
}

describe("shell", () => {
  it.each([
    ["/", "Front desk"],
    ["/hotel/abc", "Hotel"],
    ["/ledger/s1", "Ledger"],
    ["/payment/s1", "Payment"],
  ])("%s renders h1 %s, sets the title and focuses the h1", async (path, name) => {
    await open(path);
    const h1 = await screen.findByRole("heading", { level: 1, name });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await waitFor(() => expect(document.title).toBe(`${name} - Night Desk`));
    await waitFor(() => expect(h1).toHaveFocus());
  });

  it("moves focus and title on navigation", async () => {
    const router = await open("/");
    await screen.findByRole("heading", { name: "Front desk" });
    await router.navigate("/hotel/abc");
    const h1 = await screen.findByRole("heading", { name: "Hotel" });
    await waitFor(() => expect(h1).toHaveFocus());
    expect(document.title).toBe("Hotel - Night Desk");
  });

  it("sends /results without a search to / with the missing details named", async () => {
    const router = await open("/results");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(router.state.location.state).toEqual({ invalid: ["loc", "lt", "ln", "in", "out", "rooms"] });
  });

  it("shows not-found with a link to /", async () => {
    await open("/nowhere");
    const link = await screen.findByRole("link", { name: "Back to the desk" });
    expect(link).toHaveAttribute("href", "/");
  });

  it("renders the skip link first, then name and both slots", async () => {
    const { container } = (await open("/"), { container: document.body });
    await screen.findByRole("heading", { name: "Front desk" });
    const header = container.querySelector("header");
    expect(header?.firstElementChild).toHaveTextContent("Skip to content");
    expect(header?.firstElementChild).toHaveAttribute("href", "#main");
    expect(header).toHaveTextContent("Night Desk");
    expect(header?.querySelector('[data-slot="fright-dial"]')).not.toBeNull();
    expect(header?.querySelector('[data-slot="sound-control"]')).not.toBeNull();
    (document.activeElement as HTMLElement).blur();
    await userEvent.tab();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveFocus();
  });

  it("shows the error boundary page instead of a blank screen", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const Boom = () => {
      throw new Error("x");
    };
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("link", { name: "Back to the desk" })).toHaveAttribute("href", "/");
    spy.mockRestore();
  });
});

