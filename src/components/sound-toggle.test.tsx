import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SoundApi } from "../sound/use-sound";

const state = vi.hoisted(() => ({
  api: { status: "ready", pressed: false, silentHere: false } as Pick<SoundApi, "status" | "pressed" | "silentHere">,
  toggle: vi.fn(),
}));

vi.mock("../sound/use-sound", () => ({
  useSound: () => ({ ...state.api, toggle: state.toggle, play: vi.fn(), setAmbient: vi.fn() }),
}));

import SoundToggle, { SILENT_AT_LIGHTS_ON, SOUND_UNAVAILABLE } from "./sound-toggle";

beforeEach(() => {
  state.toggle.mockClear();
});

describe("SoundToggle", () => {
  it("is not pressed and enabled when muted at Witching Hour", async () => {
    state.api = { status: "ready", pressed: false, silentHere: false };
    render(<SoundToggle />);
    const control = screen.getByRole("button", { name: "Sound" });
    expect(control).toHaveAttribute("aria-pressed", "false");
    expect(control).not.toHaveAttribute("aria-disabled");
    await userEvent.click(control);
    expect(state.toggle).toHaveBeenCalledTimes(1);
  });

  it("is pressed when audible", () => {
    state.api = { status: "ready", pressed: true, silentHere: false };
    render(<SoundToggle />);
    expect(screen.getByRole("button", { name: "Sound" })).toHaveAttribute("aria-pressed", "true");
  });

  it("stays focusable, aria-disabled and described at Lights On", async () => {
    state.api = { status: "ready", pressed: false, silentHere: true };
    render(<SoundToggle />);
    const control = screen.getByRole("button", { name: "Sound" });
    expect(control).toHaveAttribute("aria-disabled", "true");
    expect(control).toHaveAttribute("aria-pressed", "false");
    expect(control).toHaveAccessibleDescription(SILENT_AT_LIGHTS_ON);
    expect(screen.getByText(SILENT_AT_LIGHTS_ON)).toBeVisible();
    control.focus();
    expect(control).toHaveFocus();
    await userEvent.click(control);
    expect(state.toggle).not.toHaveBeenCalled();
  });

  it("says Sound unavailable when the engine is unavailable", () => {
    state.api = { status: "unavailable", pressed: false, silentHere: false };
    render(<SoundToggle />);
    const control = screen.getByRole("button", { name: "Sound" });
    expect(control).toHaveAttribute("aria-disabled", "true");
    expect(control).toHaveAccessibleDescription(SOUND_UNAVAILABLE);
  });

  it("uses plain copy with no exclamation marks", () => {
    for (const text of [SILENT_AT_LIGHTS_ON, SOUND_UNAVAILABLE]) expect(text).not.toContain("!");
  });
});
