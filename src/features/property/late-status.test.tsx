import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LateStatus } from "./late-status";

describe("LateStatus", () => {
  it("is on the page empty before its words, so they are announced as a change", () => {
    // The first commit, before any effect: the region is there and holds nothing.
    const first = renderToStaticMarkup(
      <LateStatus data-part="live">
        <p>Checking the rooms</p>
      </LateStatus>,
    );
    expect(first).toBe('<div role="status" data-part="live"></div>');
  });

  it("takes its words once mounted, and changes them in place", () => {
    const { rerender } = render(
      <LateStatus data-part="live">
        <p>Checking the rooms</p>
      </LateStatus>,
    );
    const region = screen.getByRole("status");
    expect(region).toHaveTextContent("Checking the rooms");
    rerender(
      <LateStatus data-part="live">
        <p>Nothing is raked on this door</p>
      </LateStatus>,
    );
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveTextContent("Nothing is raked on this door");
  });
});
