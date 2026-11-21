import { render, screen } from "@testing-library/react";
import { RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestRouter } from "./routes";

vi.mock("../components/fright-dial", () => ({
  default: () => {
    throw new Error("dial failed");
  },
}));

afterEach(() => vi.restoreAllMocks());

describe("shell failure", () => {
  it("shows the way home when the Shell itself throws, and leaves no second main", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<RouterProvider router={createTestRouter(["/"])} />);
    expect(screen.getByRole("heading", { level: 1, name: "Something stirred behind the desk Page error" })).toBeInTheDocument();
    expect(screen.getByText(/^This page could not be shown\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });
});

