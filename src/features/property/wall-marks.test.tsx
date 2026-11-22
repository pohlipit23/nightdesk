import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { LOOKS } from "./look";
import { WallMarks } from "./wall-marks";

beforeEach(() => {
  state.view = { presentation: "full", scenery: "changing", motion: "full" };
});

describe("WallMarks", () => {
  for (const look of LOOKS) {
    it(`draws the ${look} look's marks as hidden decoration with nothing to focus`, () => {
      const { container } = render(<WallMarks look={look} />);
      const marks = container.querySelector('[data-slot="wall-marks"]');
      expect(marks).toHaveAttribute("aria-hidden", "true");
      expect(marks).toHaveAttribute("data-look", look);
      expect(marks?.children.length).toBeGreaterThan(0);
      expect(container.querySelector("button, a, [tabindex]")).toBeNull();
    });
  }

  it("draws the dragged handprint on the papered wall only", () => {
    const wall = render(<WallMarks look="wall" />);
    expect(wall.container.querySelector('[data-part="handprint"]')).not.toBeNull();
    wall.unmount();
    const door = render(<WallMarks look="door" />);
    expect(door.container.querySelector('[data-part="handprint"]')).toBeNull();
  });

  it("draws nothing at Lights On", () => {
    state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    for (const look of LOOKS) {
      const { container, unmount } = render(<WallMarks look={look} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});
