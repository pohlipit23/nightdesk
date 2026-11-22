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
    ["/", "Night Desk, Search hotels", "Search hotels"],
    ["/hotel/abc", "Hotel"],
    // Not a stay id the Worker could have issued: the stay gate says so at once.
    ["/ledger/s1", "No such door on this floor Not found", "Not found"],
    // The payment route reads the stay first; "s1" is no stay id, so it answers with its not-found notice.
    ["/payment/s1", "No such door on this floor Not found", "Not found"],
  ])("%s renders h1 %s, sets the title and focuses the h1", async (path, name, title = name) => {
    await open(path);
    // The first lazy route import in a run (the search door is the largest) can take over a second in jsdom.
    const h1 = await screen.findByRole("heading", { level: 1, name }, { timeout: 5000 });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await waitFor(() => expect(document.title).toBe(`${title} - Night Desk`));
    await waitFor(() => expect(h1).toHaveFocus());
  });

  it("moves focus and title on navigation", async () => {
    const router = await open("/");
    await screen.findByRole("heading", { level: 1, name: "Night Desk, Search hotels" });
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
    const link = await screen.findByRole("link", { name: "Back to the front desk" });
    expect(link).toHaveAttribute("href", "/");
  });

  it("renders the skip link first, then the name with its lamp, then the sound control", async () => {
    const { container } = (await open("/"), { container: document.body });
    await screen.findByRole("heading", { level: 1, name: "Night Desk, Search hotels" });
    const header = container.querySelector("header");
    expect(header?.firstElementChild).toHaveTextContent("Skip to content");
    expect(header?.firstElementChild).toHaveAttribute("href", "#main");
    expect(header).toHaveTextContent("Night Desk");
    expect(header?.querySelector('[data-slot="fright-dial"]')).toBeNull();
    // The lamp is a real button on the dot of the i, inside the brand, and the only fright control.
    const lamp = header?.querySelector('[data-part="brand"] button');
    expect(lamp).toBe(screen.getByRole("button", { name: "Lights on, plain list, no motion" }));
    // Its name says the next action, so it carries no pressed state a reader would add to it.
    expect(lamp).not.toHaveAttribute("aria-pressed");
    expect(header?.querySelector('[role="radiogroup"]')).toBeNull();
    expect(header?.querySelector('[data-slot="sound-control"]')).not.toBeNull();
    (document.activeElement as HTMLElement).blur();
    await userEvent.tab();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveFocus();
  });

  // Amended 2026-11-21 (owner UAT, R02.3.11): the page stylesheets read the scenery flag from <main>.
  it("mirrors the scenery flag on main as the lamp moves, without a reload", async () => {
    await open("/nowhere");
    await screen.findByRole("link", { name: "Back to the front desk" });
    const main = document.querySelector('[data-shell="main"]') as HTMLElement;
    expect(main).toHaveAttribute("data-scenery", "changing");
    await userEvent.click(screen.getByRole("button", { name: "Lights on, plain list, no motion" }));
    expect(main).toHaveAttribute("data-scenery", "none");
    await userEvent.click(screen.getByRole("button", { name: "Lights off, the hall" }));
    expect(main).toHaveAttribute("data-scenery", "changing");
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
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
    spy.mockRestore();
  });
});

