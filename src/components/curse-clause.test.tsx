import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TimelineStep } from "../../shared/offer-terms";
import CurseClause from "./curse-clause";

const steps: TimelineStep[] = [
  { kind: "free", from: null, to: "2026-12-08T18:00:00Z", fee: null, text: "Free to cancel until 8 Dec 2026, 18:00 UTC" },
  {
    kind: "fee",
    from: "2026-12-08T18:00:00Z",
    to: "2026-12-09T18:00:00Z",
    fee: { amount: 16200, currency: "USD" },
    text: "From 8 Dec 2026, 18:00 UTC to 9 Dec 2026, 18:00 UTC: USD\u00a0162",
  },
  {
    kind: "fee",
    from: "2026-12-09T18:00:00Z",
    to: null,
    fee: { amount: 48600, currency: "USD" },
    text: "From 9 Dec 2026, 18:00 UTC until check-in: USD\u00a0486",
  },
];

describe("CurseClause", () => {
  it("is headed with its costume and plain words", () => {
    render(<CurseClause steps={steps} />);
    const heading = screen.getByRole("heading", { level: 3 });
    expect(heading).toHaveTextContent("The curse clause");
    expect(heading).toHaveTextContent("Cancellation terms");
  });

  it("takes the heading level it is given", () => {
    render(<CurseClause steps={steps} headingLevel={2} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("The curse clause");
  });

  it("renders the steps as one ordered list, one item per step, the free step first", () => {
    render(<CurseClause steps={steps} />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(steps.map((s) => s.text));
    expect(items[0]).toHaveAttribute("data-kind", "free");
    expect(items.slice(1).every((li) => li.getAttribute("data-kind") === "fee")).toBe(true);
  });

  it("says no terms were provided when there are no steps, with no list", () => {
    render(<CurseClause steps={[]} />);
    expect(screen.getByText("No cancellation terms were provided")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("draws nothing: the rail and dots are CSS on the list", () => {
    const { container } = render(<CurseClause steps={steps} />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector('[data-slot="raked"]')).toBeNull();
  });
});

describe("CurseClause note (bugfix cancellation-unconfirmed)", () => {
  it("shows the note once, as plain text above the steps, and none when there is no note", () => {
    const { container, rerender } = render(<CurseClause steps={steps} note="The free cancellation deadline could not be read. Ask the hotel before you rely on it." />);
    const note = container.querySelector('[data-part="unconfirmed"]');
    expect(note).toHaveTextContent("The free cancellation deadline could not be read. Ask the hotel before you rely on it.");
    expect(note?.nextElementSibling?.tagName).toBe("OL");
    expect(screen.getAllByRole("listitem")).toHaveLength(steps.length);
    rerender(<CurseClause steps={steps} />);
    expect(container.querySelector('[data-part="unconfirmed"]')).toBeNull();
  });
});
