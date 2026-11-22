import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { createFrightStore, isFrightLevel, migrateStoredLevel, profileOf, resolveLevel, viewOf } from "./fright";
import type { FrightEnv } from "./fright";
import { FRIGHT_LEVELS, motionByLevel } from "./tokens";
import type { FrightLevel } from "./tokens";

const levelArb = fc.constantFrom(...FRIGHT_LEVELS);
const storedArb = fc.oneof(levelArb, fc.constant("dusk"), fc.string(), fc.constant(null));

// Amended 2026-11-22 (owner ruling): the operating system's reduced-motion setting is ignored. The level alone decides
// the motion: Witching Hour always plays full motion, and Lights On is the motion-free choice.
describe("properties", () => {
  // Feature: design-system, Property 1: Resolved level and motion profile
  it("P02.1 resolves a valid stored level, else Witching Hour, and fills the motion profile from the tokens", () => {
    fc.assert(
      fc.property(storedArb, levelArb, (stored, level) => {
        const resolved = resolveLevel(stored);
        expect(FRIGHT_LEVELS).toContain(resolved);
        if (isFrightLevel(stored)) expect(resolved).toBe(stored);
        else expect(resolved).toBe("witching-hour");

        const profile = profileOf(level);
        const expected = motionByLevel[level];
        expect(profile.durMs).toEqual(expected.durMs);
        expect(profile.ambientState).toBe(expected.ambientState);
        expect(profile.travel).toBe(expected.travel);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: design-system, Property 12: Presentation and motion flags
  it("P02.12 sets presentation, scenery and motion from the level alone", () => {
    fc.assert(
      fc.property(levelArb, (level) => {
        const view = viewOf(level);
        expect(view.presentation).toBe(level === "lights-on" ? "plain" : "full");
        expect(view.scenery).toBe({ "lights-on": "none", "witching-hour": "changing" }[level]);
        expect(view.motion).toBe(level === "lights-on" ? "reduced" : "full");
      }),
      { numRuns: 100 },
    );
  });
});

// Amended 2026-11-21 (owner UAT): Dusk is gone, two levels remain. Every Witching Hour difference from the
// plain list hangs on the scenery flag (R02.3.11), and the tokens give the hall the full motion profile.
describe("two fright levels", () => {
  it("has exactly Lights On and Witching Hour, with Witching Hour the default", () => {
    expect([...FRIGHT_LEVELS]).toEqual(["lights-on", "witching-hour"]);
    expect(resolveLevel(null)).toBe("witching-hour");
    expect(isFrightLevel("dusk")).toBe(false);
  });

  it("gives Witching Hour changing scenery and full motion, and Lights On neither", () => {
    expect(viewOf("witching-hour")).toMatchObject({ scenery: "changing", motion: "full" });
    expect(viewOf("lights-on")).toMatchObject({ scenery: "none", motion: "reduced" });
    // Lights On pauses every movement through the ambient play state; Witching Hour keeps it running.
    expect(profileOf("lights-on").ambientState).toBe("paused");
    expect(profileOf("lights-on").travel).toBe(0);
    expect(profileOf("witching-hour").ambientState).toBe("running");
    expect(profileOf("witching-hour").travel).toBe(1);
  });
});

describe("a stored level from before the redesign", () => {
  it("migrates a stored dusk to Witching Hour and leaves current levels and junk alone", () => {
    expect(migrateStoredLevel("dusk")).toBe("witching-hour");
    expect(migrateStoredLevel("witching-hour")).toBe("witching-hour");
    expect(migrateStoredLevel("lights-on")).toBe("lights-on");
    for (const junk of [null, "", "midnight", "Dusk", "__proto__", "constructor"]) {
      expect(migrateStoredLevel(junk)).toBeNull();
    }
  });

  it("starts a guest who had dusk stored at Witching Hour, with full motion", () => {
    const h = harness({ stored: "dusk" });
    const store = createFrightStore(h.env);
    expect(store.getLevel()).toBe("witching-hour");
    expect(store.getView().motion).toBe("full");
    expect(h.attrs.get("data-fright")).toBe("witching-hour");
    expect(h.storage.writes).toEqual([]);
  });
});
describe("motion fields against the steering table", () => {
  it("matches the literal values for each level", () => {
    const witching = profileOf("witching-hour");
    expect(witching.durMs).toMatchObject({ dur1: 120, dur2: 240, dur3: 480, walk: 1000 });
    expect(witching.ambientState).toBe("running");
    expect(witching.travel).toBe(1);

    const lights = profileOf("lights-on");
    expect(lights.durMs).toMatchObject({ dur1: 120, dur2: 120, dur3: 120, walk: 0 });
    expect(lights.ambientState).toBe("paused");
    expect(lights.travel).toBe(0);
  });

  it("defines gains by level only", () => {
    expect(profileOf("lights-on")).toMatchObject({ cueGain: 0, bedGain: 0 });
    expect(profileOf("witching-hour")).toMatchObject({ cueGain: 1, bedGain: 0.4 });
  });
});

interface Harness {
  env: FrightEnv;
  attrs: Map<string, string>;
  storage: { value: string | null; writes: string[] };
  doc: { hidden: boolean; fire: () => void };
}

function harness(opts: { stored?: string | null; throwing?: boolean } = {}): Harness {
  const attrs = new Map<string, string>();
  const storage = { value: opts.stored ?? null, writes: [] as string[] };
  const docListeners = new Set<() => void>();
  const doc = {
    hidden: false,
    fire() {
      for (const l of docListeners) l();
    },
  };
  const env: FrightEnv = {
    root: {
      setAttribute: (k, v) => void attrs.set(k, v),
      removeAttribute: (k) => void attrs.delete(k),
    },
    readStored: () => {
      if (opts.throwing) return null;
      return storage.value;
    },
    writeStored: (level) => {
      if (opts.throwing) return;
      storage.value = level;
      storage.writes.push(level);
    },
    doc: {
      get hidden() {
        return doc.hidden;
      },
      addEventListener: (_t: string, l: unknown) => void docListeners.add(l as () => void),
      removeEventListener: (_t: string, l: unknown) => void docListeners.delete(l as () => void),
    },
  };
  return { env, attrs, storage, doc };
}

describe("fright store", () => {
  it("starts at Witching Hour with no attribute for motion", () => {
    const h = harness();
    const store = createFrightStore(h.env);
    expect(store.getLevel()).toBe("witching-hour");
    expect(h.attrs.get("data-fright")).toBe("witching-hour");
    expect(h.attrs.has("data-motion")).toBe(false);
    expect(h.attrs.get("data-doc")).toBe("visible");
  });

  it("ignores a stored invalid value", () => {
    const store = createFrightStore(harness({ stored: "midnight" }).env);
    expect(store.getLevel()).toBe("witching-hour");
  });

  it("reads a stored level", () => {
    const store = createFrightStore(harness({ stored: "witching-hour" }).env);
    expect(store.getLevel()).toBe("witching-hour");
  });

  it("sets data-motion only at Lights On", () => {
    const h = harness();
    const store = createFrightStore(h.env);
    store.setLevel("lights-on");
    expect(h.attrs.get("data-motion")).toBe("reduced");
    store.setLevel("witching-hour");
    expect(h.attrs.has("data-motion")).toBe(false);

    const stored = harness({ stored: "lights-on" });
    createFrightStore(stored.env);
    expect(stored.attrs.get("data-motion")).toBe("reduced");
  });

  // Amended 2026-11-22 (owner ruling): the store takes no media query at all, so an operating system with animation
  // effects off still starts a first visit at Witching Hour with full motion.
  it("has no reduced-motion input: a first visit starts at Witching Hour with full motion", () => {
    expect(Object.keys(harness().env).sort()).toEqual(["doc", "readStored", "root", "writeStored"]);
    const store = createFrightStore(harness().env);
    expect(store.getView()).toEqual({ presentation: "full", scenery: "changing", motion: "full" });
  });

  it("writes the attribute, storage and subscribers in one synchronous call", () => {
    const h = harness();
    const store = createFrightStore(h.env);
    const seen: Array<string | undefined> = [];
    store.subscribe(() => seen.push(h.attrs.get("data-fright")));
    store.setLevel("lights-on");
    expect(h.attrs.get("data-fright")).toBe("lights-on");
    expect(h.storage.value).toBe("lights-on");
    expect(seen).toEqual(["lights-on"]);
    expect(store.getView()).toEqual(viewOf("lights-on"));
  });

  it("never writes the default unless the guest chose it", () => {
    const h = harness();
    createFrightStore(h.env);
    expect(h.storage.writes).toEqual([]);
  });

  it("returns the same frozen snapshot until something changes", () => {
    const store = createFrightStore(harness().env);
    const a = store.getView();
    expect(store.getView()).toBe(a);
    expect(Object.isFrozen(a)).toBe(true);
  });

  it("survives blocked or throwing storage", () => {
    const h = harness({ throwing: true });
    const store = createFrightStore(h.env);
    expect(() => store.setLevel("witching-hour")).not.toThrow();
    expect(store.getLevel()).toBe("witching-hour");
  });

  it("tracks document visibility in data-doc", () => {
    const h = harness();
    createFrightStore(h.env);
    h.doc.hidden = true;
    h.doc.fire();
    expect(h.attrs.get("data-doc")).toBe("hidden");
  });

  it("stops notifying after unsubscribe", () => {
    const store = createFrightStore(harness().env);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    off();
    store.setLevel("lights-on");
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("browser singleton", () => {
  it("starts in jsdom, which has no matchMedia, without reading one", async () => {
    const mod = await import("./fright");
    expect(FRIGHT_LEVELS).toContain(mod.getFrightLevel() as FrightLevel);
  });
});
