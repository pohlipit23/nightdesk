import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SoundEngine } from "../sound/engine";
import type { SoundApi, SoundBridge } from "../sound/use-sound";

const state = vi.hoisted(() => ({
  api: { status: "ready", pressed: false, silentHere: false } as Pick<SoundApi, "status" | "pressed" | "silentHere">,
  toggle: vi.fn(),
  // When set, the control runs against this real bridge instead of the fixed values above.
  bridge: null as SoundBridge | null,
}));

vi.mock("../sound/use-sound", async (importActual) => {
  const actual = await importActual<typeof import("../sound/use-sound")>();
  return {
    ...actual,
    useSound: () => {
      const bridge = state.bridge;
      // eslint-disable-next-line react-hooks/rules-of-hooks -- one branch per test, never switched mid-render
      const snapshot = bridge ? useSyncExternalStore(bridge.subscribe, bridge.getSnapshot) : state.api;
      return { ...snapshot, toggle: bridge ? bridge.toggle : state.toggle, play: vi.fn(), setAmbient: vi.fn() };
    },
  };
});

import { createSoundBridge } from "../sound/use-sound";
import type { FrightLevel } from "../theme/tokens";
import SoundToggle, { SILENT_AT_LIGHTS_ON, SOUND_UNAVAILABLE } from "./sound-toggle";

beforeEach(() => {
  state.toggle.mockClear();
  state.bridge = null;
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

  it("keeps the note in one polite live region that is always mounted, and the control described by it", () => {
    state.api = { status: "ready", pressed: false, silentHere: false };
    const { container, rerender } = render(<SoundToggle />);
    const live = container.querySelector('[data-part="sound-live"]');
    expect(live).toHaveAttribute("role", "status");
    expect(live).toBeEmptyDOMElement();
    state.api = { status: "unavailable", pressed: false, silentHere: false };
    rerender(<SoundToggle />);
    expect(container.querySelector('[data-part="sound-live"]')).toBe(live);
    expect(live).toHaveTextContent(SOUND_UNAVAILABLE);
    expect(screen.getByRole("button", { name: "Sound" })).toHaveAccessibleDescription(SOUND_UNAVAILABLE);
  });

  it("uses plain copy with no exclamation marks", () => {
    for (const text of [SILENT_AT_LIGHTS_ON, SOUND_UNAVAILABLE]) expect(text).not.toContain("!");
  });
});

// The control against the real bridge (a fake engine, a fake store): one click flips the control, the stored
// choice and the engine together, from each starting state, and flips them back.
describe("SoundToggle with the sound bridge", () => {
  function wire(opts: { level?: FrightLevel; stored?: string | null; blockedStorage?: boolean }) {
    const store = { stored: opts.stored ?? null, level: opts.level ?? "witching-hour" };
    const levelListeners = new Set<() => void>();
    const engineListeners = new Set<() => void>();
    const muted: boolean[] = [];
    const engine: SoundEngine = {
      unlock: vi.fn(),
      play: vi.fn(),
      setAmbient: vi.fn(),
      setMuted: (m) => void muted.push(m),
      setLevel: vi.fn(),
      getStatus: () => "ready",
      needsGesture: () => false,
      subscribe: (l) => (engineListeners.add(l), () => void engineListeners.delete(l)),
    };
    state.bridge = createSoundBridge({
      engine,
      readChoice: () => (opts.blockedStorage ? null : store.stored),
      writeChoice: (c) => {
        if (opts.blockedStorage) throw new Error("blocked");
        store.stored = c;
      },
      getLevel: () => store.level,
      subscribeLevel: (l) => (levelListeners.add(l), () => void levelListeners.delete(l)),
      gestureTarget: null,
    });
    return { store, muted };
  }

  it.each([
    { stored: null, startsPressed: true },
    { stored: "on", startsPressed: true },
    { stored: "off", startsPressed: false },
  ] as const)("one click flips it, then back, from stored=$stored", async ({ stored, startsPressed }) => {
    const { store, muted } = wire({ stored });
    render(<SoundToggle />);
    const control = screen.getByRole("button", { name: "Sound" });
    let pressed = startsPressed;
    expect(control).toHaveAttribute("aria-pressed", String(pressed));
    for (let click = 1; click <= 3; click++) {
      await userEvent.click(control);
      pressed = !pressed;
      expect(control).toHaveAttribute("aria-pressed", String(pressed));
      expect(store.stored).toBe(pressed ? "on" : "off");
      expect(muted.at(-1)).toBe(!pressed);
    }
  });

  it("still flips with storage blocked", async () => {
    const { muted } = wire({ blockedStorage: true });
    render(<SoundToggle />);
    const control = screen.getByRole("button", { name: "Sound" });
    await userEvent.click(control);
    expect(control).toHaveAttribute("aria-pressed", "false");
    expect(muted.at(-1)).toBe(true);
    await userEvent.click(control);
    expect(control).toHaveAttribute("aria-pressed", "true");
    expect(muted.at(-1)).toBe(false);
  });

  it("does not flip at Lights On, whatever is stored, and writes nothing", async () => {
    for (const stored of [null, "on", "off"]) {
      const { store } = wire({ level: "lights-on", stored });
      const view = render(<SoundToggle />);
      const control = screen.getByRole("button", { name: "Sound" });
      await userEvent.click(control);
      expect(control).toHaveAttribute("aria-pressed", "false");
      expect(control).toHaveAttribute("aria-disabled", "true");
      expect(store.stored).toBe(stored);
      view.unmount();
    }
  });
});