// The looks' links name the fixture hotel and place, so they are offered only where the Worker serves the fixture
// partner (GET /api/health says fixtureMode: true); a live deployment shows a note instead.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HotelLooks } from "./hotel-looks";

describe("the gallery's hotel looks", () => {
  it("lists the three looks with their links on a fixture deployment", async () => {
    render(<HotelLooks askFixture={() => Promise.resolve(true)} />);
    expect(await screen.findByRole("link", { name: "Walk the hall in look A" })).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(6);
  });

  it("offers no links on a live deployment", async () => {
    render(<HotelLooks askFixture={() => Promise.resolve(false)} />);
    expect(await screen.findByText(/only where the site runs on the fixture partner/)).toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("offers no links when the health check fails", async () => {
    render(<HotelLooks askFixture={() => Promise.reject(new Error("offline"))} />);
    expect(await screen.findByText(/only where the site runs on the fixture partner/)).toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
