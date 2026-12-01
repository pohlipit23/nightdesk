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
    needsGesture: () => false,
    subscribe: (l) => {
      engineListeners.add(l);
      return () => void engineListeners.delete(l);
    },
  };
  const state = { level: opts.level ?? "witching-hour", stored: opts.stored ?? null, levelListeners: new Set<() => void>() };
  const target = new EventTarget();
  const storage = new EventTarget();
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
    storageTarget: storage,
  };
  const bridge = createSoundBridge(deps);
  const setLevel = (level: FrightLevel) => {
    state.level = level;
    state.levelListeners.forEach((l) => l());
  };
  return { bridge, engine, state, target, storage, setLevel, calls };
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

  describe("toggle", () => {
    // From each starting state at Witching Hour: no stored choice (default on), "on" and "off". One click
    // flips the control, the stored choice and the engine's mute together, and the next click flips them back.
    it.each([
      { stored: null, startsPressed: true },
      { stored: "on", startsPressed: true },
      { stored: "off", startsPressed: false },
    ] as const)("flips on, off and on again from stored=$stored", ({ stored, startsPressed }) => {
      const { bridge, engine, state } = setup({ stored });
      expect(bridge.getSnapshot().pressed).toBe(startsPressed);
      let pressed = startsPressed;
      for (let click = 1; click <= 3; click++) {
        bridge.toggle();
        pressed = !pressed;
        expect(bridge.getSnapshot().pressed).toBe(pressed);
        expect(state.stored).toBe(pressed ? "on" : "off");
        expect(engine.setMuted).toHaveBeenLastCalledWith(!pressed);
      }
    });

    it("notifies subscribers on every click", () => {
      const { bridge } = setup();
      const listener = vi.fn();
      bridge.subscribe(listener);
      for (let click = 1; click <= 3; click++) {
        listener.mockClear();
        bridge.toggle();
        expect(listener).toHaveBeenCalled();
      }
    });

    it("takes effect on the click that is also the first gesture", () => {
      const { bridge, target, engine } = setup();
      // The first gesture is the click on Sound: pointerdown unlocks, then the click toggles.
      target.dispatchEvent(new Event("pointerdown"));
      expect(engine.unlock).toHaveBeenCalledTimes(1);
      bridge.toggle();
      expect(bridge.getSnapshot().pressed).toBe(false);
      expect(engine.setMuted).toHaveBeenLastCalledWith(true);
    });

    // With storage blocked (cookies off, a private window) a write is lost and a read gives nothing: the
    // choice still holds for the visit, so one click still flips the control and the engine.
    it.each([{ level: "witching-hour" as const, startsPressed: true }])("still flips with storage blocked", ({ level, startsPressed }) => {
      const { bridge, engine, state } = setup({ level, throwing: true });
      let pressed = startsPressed;
      for (let click = 1; click <= 3; click++) {
        bridge.toggle();
        pressed = !pressed;
        expect(bridge.getSnapshot().pressed).toBe(pressed);
        expect(engine.setMuted).toHaveBeenLastCalledWith(!pressed);
      }
      expect(state.stored).toBeNull();
    });

    it("keeps the visit's choice through Lights On when storage is blocked", () => {
      const { bridge, setLevel } = setup({ throwing: true });
      bridge.toggle();
      setLevel("lights-on");
      bridge.toggle();
      expect(bridge.getSnapshot()).toMatchObject({ pressed: false, silentHere: true });
      setLevel("witching-hour");
      expect(bridge.getSnapshot().pressed).toBe(false);
    });

    it("takes another tab's change of the stored choice over this visit's", () => {
      const { bridge, state, storage } = setup();
      bridge.toggle();
      expect(bridge.getSnapshot().pressed).toBe(false);
      state.stored = "on";
      storage.dispatchEvent(Object.assign(new Event("storage"), { key: "nd-sound" }));
      expect(bridge.getSnapshot().pressed).toBe(true);
    });

    it("ignores another tab's change to some other key", () => {
      const { bridge, state, storage } = setup({ throwing: true });
      bridge.toggle();
      state.stored = "on";
      storage.dispatchEvent(Object.assign(new Event("storage"), { key: "unrelated" }));
      expect(bridge.getSnapshot().pressed).toBe(false);
    });
  });

  it("stops listening after dispose", () => {
    const { bridge, target, engine } = setup();
    bridge.dispose();
    target.dispatchEvent(new Event("pointerdown"));
    expect(engine.unlock).not.toHaveBeenCalled();
  });
});
