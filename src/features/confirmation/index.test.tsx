import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConfirmationRoute from "./index";

afterEach(() => vi.restoreAllMocks());

describe("/confirmation/:stayId in phase 1 (R07.10.4)", () => {
  it("shows only the not-found notice for a stay id, makes no request and shows no deed", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const router = createMemoryRouter([{ path: "/confirmation/:stayId", element: <ConfirmationRoute /> }], { initialEntries: ["/confirmation/stay-123"] });
    render(<RouterProvider router={router} />);
    const heading = await screen.findByRole("heading", { level: 1, name: "No such door on this floor Not found" });
    expect(heading).toHaveFocus();
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
    expect(document.querySelector('[data-slot="deed"]')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.title).toBe("Not found - Night Desk");
  });
});
