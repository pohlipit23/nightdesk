import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { CITIES } from "../../../shared/destinations/cities";
import { cityLinkText } from "../../../shared/destinations/render";
import { CITY_LINKS, DestinationLinks } from "./destination-links";

describe("DestinationLinks", () => {
  it("names the same cities as the city data, in order", () => {
    expect(CITY_LINKS).toEqual(CITIES.map((c) => ({ slug: c.slug, name: c.name })));
  });

  it("is a plain list of the twelve city pages and the hub, worded as the static home page", () => {
    render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <DestinationLinks /> }])} />);
    const nav = screen.getByRole("navigation", { name: "Hotels by city" });
    const links = [...nav.querySelectorAll("a")];
    expect(links.map((a) => a.textContent)).toEqual([...CITIES.map(cityLinkText), "All cities"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([...CITIES.map((c) => `/hotels/${c.slug}`), "/hotels"]);
  });
});
