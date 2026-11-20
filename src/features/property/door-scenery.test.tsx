import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import DoorScenery from "./door-scenery";

const fright = vi.hoisted(() => ({ view: { presentation: "full", scenery: "still", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => fright.view }));

const LIGHTS_ON: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };

afterEach(() => {
  fright.view = { presentation: "full", scenery: "still", motion: "full" };
});

describe("DoorScenery", () => {
  it("is absent at Lights On", () => {
    fright.view = LIGHTS_ON;
    const { container } = render(<DoorScenery anchor="selected-key" />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each(["still", "changing"] as const)("with %s scenery is a hidden, unfocusable drawing with no text", (scenery) => {
    fright.view = { presentation: "full", scenery, motion: "full" };
    const { container } = render(<DoorScenery anchor="selected-key" />);
    const print = container.querySelector('[data-slot="door-scenery"]');
    expect(print).not.toBeNull();
    expect(print).toHaveAttribute("aria-hidden", "true");
    expect(print).toHaveAttribute("focusable", "false");
    expect(print).not.toHaveAttribute("tabindex");
    expect(print?.textContent).toBe("");
    expect(container.querySelector("a, button, input, [tabindex]")).toBeNull();
  });

  it("disappears when the dial turns to Lights On", () => {
    const { container, rerender } = render(<DoorScenery anchor="selected-key" />);
    expect(container.querySelector('[data-slot="door-scenery"]')).not.toBeNull();
    fright.view = LIGHTS_ON;
    rerender(<DoorScenery anchor="selected-key" />);
    expect(container.querySelector('[data-slot="door-scenery"]')).toBeNull();
  });
});
