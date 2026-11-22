import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { WallMarks } from "./wall-marks";

beforeEach(() => {
  state.view = { presentation: "full", scenery: "changing", motion: "full" };
});

describe("WallMarks", () => {
  it("draws the door's claw marks as hidden decoration with nothing to focus", () => {
    const { container } = render(<WallMarks />);
    const marks = container.querySelector('[data-slot="wall-marks"]');
    expect(marks).toHaveAttribute("aria-hidden", "true");
    expect(marks?.querySelectorAll('[data-part="claws"]')).toHaveLength(2);
    expect(container.querySelector("button, a, [tabindex]")).toBeNull();
  });

  it("draws nothing at Lights On", () => {
    state.view = { presentation: "plain", scenery: "none", motion: "reduced" };
    const { container } = render(<WallMarks />);
    expect(container).toBeEmptyDOMElement();
  });
});
