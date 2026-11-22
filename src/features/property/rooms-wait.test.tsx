import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { RoomsWait } from "./rooms-wait";

beforeEach(() => {
  state.view = { presentation: "full", scenery: "changing", motion: "full" };
});

describe("RoomsWait", () => {
  it("says what is being checked and for which nights and party", () => {
    render(<RoomsWait nights={3} guests={2} />);
    expect(screen.getByText("Checking the rooms")).toBeInTheDocument();
    expect(screen.getByText("For 3 nights and 2 guests. The house and its photographs are here meanwhile.")).toBeInTheDocument();
    expect(screen.getByText("For 3 nights and 2 guests. The house and its photographs are here meanwhile.")).not.toHaveAttribute("aria-hidden");
  });

  it("names no nights or party it does not have", () => {
    render(<RoomsWait nights={0} guests={0} />);
    expect(screen.getByText("The house and its photographs are here meanwhile.")).toBeInTheDocument();
    expect(screen.queryByText(/nights/)).toBeNull();
    render(<RoomsWait nights={1} guests={1} />);
    expect(screen.getByText(/^For 1 night and 1 guest\./)).toBeInTheDocument();
  });

  it("leaves the status line to the door's live region, so it is not read twice", () => {
    render(<RoomsWait nights={3} guests={2} />);
    expect(screen.getByText("Checking the rooms")).toHaveAttribute("aria-hidden", "true");
  });

  it("draws the light under the door and the passing feet as hidden decoration, never focusable, and no key", () => {
    const { container } = render(<RoomsWait nights={3} guests={2} />);
    const scene = container.querySelector('[data-part="scene"]');
    expect(scene).toHaveAttribute("aria-hidden", "true");
    expect(scene?.querySelector('[data-part="strip"]')).not.toBeNull();
    expect(scene?.querySelectorAll('[data-part="foot"]')).toHaveLength(2);
    expect(scene?.querySelector('[data-part="glow"], [data-part="rule"]')).toBeNull();
    expect(container.querySelector("button, a, [tabindex], [role='option']")).toBeNull();
  });

  it("keeps the light but no feet under reduced motion", () => {
    state.view = { presentation: "full", scenery: "changing", motion: "reduced" };
    const { container } = render(<RoomsWait nights={3} guests={2} />);
    expect(container.querySelector('[data-part="strip"]')).not.toBeNull();
    expect(container.querySelector('[data-part="walker"]')).toBeNull();
  });

  it("is its two lines of type at Lights On", () => {
    state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    const { container } = render(<RoomsWait nights={3} guests={2} />);
    expect(container.querySelector('[data-part="scene"]')).toBeNull();
    expect(container.querySelector('[data-slot="rooms-wait"]')).toHaveAttribute("data-presentation", "plain");
    expect(screen.getByText("Checking the rooms")).toBeInTheDocument();
  });
});
