import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PropertyContent } from "../../../shared/schemas/property";
import { headerCopy } from "./copy";
import { backName, factsOf, PropertyHeader } from "./property-header";

const content: PropertyContent = {
  id: "nd-h-1",
  name: "Alder Quay Hotel",
  stars: 4,
  type: "hotel",
  address: "12 Quay Lane, Brindle Bay",
  coordinates: null,
  checkIn: "15:00",
  checkOut: "11:00",
  descriptions: {},
  amenities: [],
  fees: { mandatory: [], optional: [] },
  onsitePayments: { currency: null, types: [] },
  policies: [],
  guestRating: { overall: 8.6, count: 1204 },
};

describe("PropertyHeader", () => {
  it("shows the name as a focusable h1 and every fact the content has", () => {
    render(<PropertyHeader name="Alder Quay Hotel" content={content} onBack={() => undefined} />);
    const h1 = screen.getByRole("heading", { level: 1, name: "Alder Quay Hotel" });
    expect(h1).toHaveAttribute("tabindex", "-1");
    h1.focus();
    expect(h1).toHaveFocus();
    expect(screen.getByText("4 stars. 12 Quay Lane, Brindle Bay. Rated 8.6 by 1,204 guests. Check-in from 15:00. Check-out by 11:00.")).toBeInTheDocument();
  });

  it("omits each missing field and adds nothing of its own", () => {
    expect(factsOf({ ...content, stars: null, guestRating: null, checkIn: null })).toBe("12 Quay Lane, Brindle Bay. Check-out by 11:00.");
    expect(factsOf({ ...content, address: "  ", checkOut: null, guestRating: { overall: 9, count: 1 } })).toBe(
      "4 stars. Rated 9 by 1 guest. Check-in from 15:00.",
    );
    expect(factsOf({ ...content, stars: 0, address: null, guestRating: { overall: 7, count: 0 }, checkIn: null, checkOut: null })).toBe("");
    expect(factsOf(null)).toBe("");
  });

  it("renders no facts line when there are no facts", () => {
    const { container } = render(<PropertyHeader name="Hotel details unavailable" content={null} onBack={() => undefined} />);
    expect(container.querySelector('[data-part="facts"]')).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Hotel details unavailable");
  });

  it("names Back to the hall by its costume words, then the plain meaning, and returns the onBack Promise", async () => {
    vi.useRealTimers();
    let resolveBack = () => {};
    const onBack = vi.fn(() => new Promise<void>((resolve) => (resolveBack = resolve)));
    render(<PropertyHeader name="Alder Quay Hotel" content={content} onBack={onBack} />);
    const back = screen.getByRole("button", { name: backName });
    expect(backName).toBe("Back to the hall, back to results");
    expect(back).toHaveTextContent(headerCopy.back.text);
    expect(backName.startsWith(headerCopy.back.text)).toBe(true);
    await userEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
    resolveBack();
  });

  it("renders a hotel name with markup as text", () => {
    render(<PropertyHeader name={"<b>Inn</b>"} content={{ ...content, address: "<i>x</i>" }} onBack={() => undefined} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("<b>Inn</b>");
    expect(document.querySelector("b, i")).toBeNull();
  });
});
