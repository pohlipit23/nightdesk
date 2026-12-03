import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "plain", scenery: "none", motion: "reduced" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));
vi.mock("../../lib/api/client", () => ({ ensureSession: () => Promise.resolve() }));

import { CITIES } from "../../../shared/destinations/cities";
import { hubArticle, renderArticle } from "../../../shared/destinations/render";
import DestinationHub from "./destination-hub";
import DestinationPage from "./destination-page";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 21, 10, 0, 0));
});
afterEach(() => vi.useRealTimers());

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function open(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <Outlet />
            <Where />
          </>
        ),
        children: [
          { path: "/hotels", element: <DestinationHub /> },
          { path: "/hotels/:city", element: <DestinationPage /> },
          { path: "/hotel/:id", element: <p>room door</p> },
          { path: "/results", element: <p>hall</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

/** The article's text with the parts the SPA adds taken out: what the static page carries. */
function articleText(root: Element): string {
  const copy = root.cloneNode(true) as Element;
  copy.querySelectorAll('[data-part="form-slot"] > *, [data-part="hero-scene"]').forEach((n) => n.remove());
  return copy.textContent ?? "";
}

describe("DestinationPage", () => {
  it("shows not found for an unknown city", () => {
    open("/hotels/nowhere");
    expect(document.querySelector('[data-slot="shell-notice"][data-kind="not-found"]')).not.toBeNull();
    expect(document.querySelector('[data-part="destination"]')).toBeNull();
  });

  it("sets the title, focuses the H1 and keeps the article text of the static page", () => {
    open("/hotels/london");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("London hotels: full price, taxes and cancellation terms");
    expect(h1).toHaveFocus();
    expect(document.title).toBe("London - Night Desk");
    const staticArticle = document.createElement("div");
    staticArticle.innerHTML = renderArticle(CITIES.find((c) => c.slug === "london")!, CITIES);
    expect(articleText(document.querySelector('[data-part="destination"]')!)).toBe(staticArticle.textContent);
  });

  it("puts the door in the slot, and the scenery hidden and clear of the hotel cards", () => {
    open("/hotels/london");
    const slot = document.querySelector('[data-part="form-slot"]')!;
    expect(slot).toHaveAttribute("data-slot", "search-door");
    expect(slot).toHaveAttribute("data-presentation", "plain");
    expect(slot.querySelector('[data-part="door"] [data-part="plate"]')).toHaveAccessibleName("London, Search hotels");
    expect(slot.querySelector('[data-part="filters-heading"]')).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();

    // One theme: the scenery is there at Lights On too (owner, 2026-12-02).
    const walls = document.querySelector('[data-part="walls"]')!;
    const hero = document.querySelector('[data-part="hero-scene"]')!;
    expect(walls).toHaveAttribute("aria-hidden", "true");
    expect(hero).toHaveAttribute("aria-hidden", "true");
    expect(hero.closest(".hero")).not.toBeNull();

    const band = document.querySelector('[data-part="sample-hotels"]')!;
    expect(band.querySelector('[aria-hidden="true"], svg, [data-part="walls"], [data-part="hero-scene"]')).toBeNull();
  });

  it("links each sample hotel to its room door, with the stay once the dates are valid, and opens it in the app", async () => {
    const user = userEvent.setup();
    open("/hotels/seattle");
    const seattle = CITIES.find((c) => c.slug === "seattle")!;
    const cards = [...document.querySelectorAll<HTMLAnchorElement>('[data-part="sample-hotels"] .card a')];
    expect(cards.map((a) => a.getAttribute("href"))).toEqual(seattle.sampleHotels.map((h) => `/hotel/${h.propertyId}`));

    await user.click(screen.getByRole("textbox", { name: "Check-in" }));
    await user.keyboard("14/12/2026{Enter}");
    await user.click(screen.getByRole("textbox", { name: "Check-out" }));
    await user.keyboard("16/12/2026{Enter}");
    const id = seattle.sampleHotels[0]!.propertyId;
    await waitFor(() => expect(cards[0]).toHaveAttribute("href", `/hotel/${id}?in=2026-12-14&out=2026-12-16&rooms=2`));

    await user.click(cards[0]!);
    expect(screen.getByTestId("where")).toHaveTextContent(`/hotel/${id}?in=2026-12-14&out=2026-12-16&rooms=2`);
    expect(screen.getByText("room door")).toBeInTheDocument();
  });
});

describe("DestinationHub", () => {
  it("renders the hub article with its H1 focused and the scenery hidden", () => {
    open("/hotels");
    const staticHub = document.createElement("div");
    staticHub.innerHTML = hubArticle(CITIES);
    expect(articleText(document.querySelector('[data-part="destination-hub"]')!)).toBe(staticHub.textContent);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(document.querySelector('[data-part="walls"]')).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelectorAll('[data-part="destination-hub"] .floors a[href^="/hotels/"]')).toHaveLength(12);
  });
});
