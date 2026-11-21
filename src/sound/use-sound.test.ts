import { describe, expect, it, vi } from "vitest";
import type { SoundEngine } from "./engine";
import { createSoundBridge } from "./use-sound";
import type { SoundBridgeDeps } from "./use-sound";
import type { FrightLevel } from "../theme/tokens";

function setup(opts: { level?: FrightLevel; stored?: string | null; status?: "locked" | "ready" | "unavailable"; throwing?: boolean } = {}) {
  const calls: string[] = [];
  const engineListeners = new Set<() => void>();
  let status = opts.status ?? "locked";
  const engine: SoundEngine = {
    unlock: vi.fn(() => {
      calls.push("unlock");
      if (status === "locked") status = "ready";
      engineListeners.forEach((l) => l());
    }),
    play: vi.fn(),
    setAmbient: vi.fn(),
    setMuted: vi.fn((m: boolean) => void calls.push(`muted:${m}`)),
    setLevel: vi.fn(),
    getStatus: () => status,
    subscribe: (l) => {
      engineListeners.add(l);
      return () => void engineListeners.delete(l);
    },
  };
  const state = { level: opts.level ?? "witching-hour", stored: opts.stored ?? null, levelListeners: new Set<() => void>() };
  const target = new EventTarget();
  const deps: SoundBridgeDeps = {
    engine,
    readChoice: () => state.stored,
    writeChoice: (c) => {
      if (opts.throwing) throw new Error("blocked");
      state.stored = c;
    },
    getLevel: () => state.level,
    subscribeLevel: (l) => {
      state.levelListeners.add(l);
      return () => void state.levelListeners.delete(l);
    },
    gestureTarget: target,
  };
  const bridge = createSoundBridge(deps);
  const setLevel = (level: FrightLevel) => {
    state.level = level;
    state.levelListeners.forEach((l) => l());
  };
  return { bridge, engine, state, target, setLevel, calls };
}

describe("sound bridge", () => {
  it("unlocks once on the first gesture", () => {
    const { target, engine } = setup();
    target.dispatchEvent(new Event("pointerdown"));
    target.dispatchEvent(new Event("keydown"));
    target.dispatchEvent(new Event("pointerdown"));
    expect(engine.unlock).toHaveBeenCalledTimes(1);
  });

  it.each(["click", "touchend"])("unlocks on %s", (type) => {
    const { target, engine } = setup();
    target.dispatchEvent(new Event(type));
    target.dispatchEvent(new Event("keydown"));
    expect(engine.unlock).toHaveBeenCalledTimes(1);
  });
  it("ignores a touch pointerdown and unlocks on the touchend that follows", () => {
    const { target, engine } = setup();
    const touchDown = Object.assign(new Event("pointerdown"), { pointerType: "touch" });
    target.dispatchEvent(touchDown);
    expect(engine.unlock).not.toHaveBeenCalled();
    target.dispatchEvent(new Event("touchend"));
    expect(engine.unlock).toHaveBeenCalledTimes(1);
  });
  it("follows the level: audible at Witching Hour, silent at Lights On", () => {
    const { bridge, setLevel, engine } = setup();
    expect(bridge.getSnapshot()).toMatchObject({ pressed: true, silentHere: false });
    expect(engine.setMuted).toHaveBeenLastCalledWith(false);
    setLevel("lights-on");
    expect(bridge.getSnapshot()).toMatchObject({ pressed: false, silentHere: true });
    expect(engine.setMuted).toHaveBeenLastCalledWith(true);
    setLevel("witching-hour");
    expect(bridge.getSnapshot()).toMatchObject({ pressed: true, silentHere: false });
  });

  it("keeps a stored choice through a visit to Lights On", () => {
    for (const choice of ["on", "off"] as const) {
      const { bridge, setLevel, state } = setup({ level: "witching-hour", stored: choice });
      setLevel("lights-on");
      bridge.toggle();
      setLevel("witching-hour");
      expect(state.stored).toBe(choice);
      expect(bridge.getSnapshot().pressed).toBe(choice === "on");
    }
  });

  it("writes the choice when toggled outside Lights On", () => {
    const { bridge, state } = setup();
    expect(bridge.getSnapshot().pressed).toBe(true);
    bridge.toggle();
    expect(state.stored).toBe("off");
    expect(bridge.getSnapshot().pressed).toBe(false);
    bridge.toggle();
    expect(state.stored).toBe("on");
    expect(bridge.getSnapshot().pressed).toBe(true);
  });

  it("does nothing when sound is unavailable", () => {
    const { bridge, state } = setup({ status: "unavailable" });
    bridge.toggle();
    expect(state.stored).toBeNull();
  });

  it("notifies subscribers of changes", () => {
    const { bridge } = setup();
    const listener = vi.fn();
    bridge.subscribe(listener);
    bridge.toggle();
    expect(listener).toHaveBeenCalled();
  });

  it("swallows storage failures", () => {
    const { bridge } = setup({ throwing: true });
    expect(() => bridge.toggle()).not.toThrow();
  });

  it("stops listening after dispose", () => {
    const { bridge, target, engine } = setup();
    bridge.dispose();
    target.dispatchEvent(new Event("pointerdown"));
    expect(engine.unlock).not.toHaveBeenCalled();
  });
});
