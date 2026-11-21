import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { createFrightStore, isFrightLevel, migrateStoredLevel, profileOf, resolveLevel, viewOf } from "./fright";
import type { FrightEnv } from "./fright";
import { FRIGHT_LEVELS, motionByLevel, reducedMotion } from "./tokens";
import type { FrightLevel } from "./tokens";

const levelArb = fc.constantFrom(...FRIGHT_LEVELS);
const storedArb = fc.oneof(levelArb, fc.constant("dusk"), fc.string(), fc.constant(null));

describe("properties", () => {
  // Feature: design-system, Property 1: Resolved level and motion profile
  it("P02.1 resolves a valid stored level, else the reduced-motion default, and fills the motion profile from the tokens", () => {
    fc.assert(
      fc.property(storedArb, fc.boolean(), levelArb, (stored, reduced, level) => {
        const resolved = resolveLevel(stored, reduced);
        expect(FRIGHT_LEVELS).toContain(resolved);
        if (isFrightLevel(stored)) expect(resolved).toBe(stored);
        else if (stored === "dusk") expect(resolved).toBe("witching-hour");
        else expect(resolved).toBe(reduced ? "lights-on" : "witching-hour");

        const profile = profileOf(level, reduced);
        const expected = reduced ? { ...motionByLevel[level], ...reducedMotion } : motionByLevel[level];
        expect(profile.durMs).toEqual(expected.durMs);
        expect(profile.ambientState).toBe(expected.ambientState);
        expect(profile.travel).toBe(expected.travel);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: design-system, Property 12: Presentation and motion flags
  it("P02.12 sets presentation and scenery from the level alone, and motion from the level and reduced motion", () => {
    fc.assert(
      fc.property(levelArb, fc.boolean(), (level, reduced) => {
        const view = viewOf(level, reduced);
        expect(view.presentation).toBe(level === "lights-on" ? "plain" : "full");
        expect(view.scenery).toBe({ "lights-on": "none", "witching-hour": "changing" }[level]);
        expect(view.motion).toBe(level === "lights-on" || reduced ? "reduced" : "full");
        expect(viewOf(level, !reduced).presentation).toBe(view.presentation);
        expect(viewOf(level, !reduced).scenery).toBe(view.scenery);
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
    expect(resolveLevel(null, false)).toBe("witching-hour");
    expect(isFrightLevel("dusk")).toBe(false);
  });

  it("gives Witching Hour changing scenery and Lights On none, at either motion setting", () => {
    for (const reduced of [false, true]) {
      expect(viewOf("witching-hour", reduced).scenery).toBe("changing");
      expect(viewOf("lights-on", reduced).scenery).toBe("none");
    }
    // Reduced motion pauses every Witching Hour movement through the ambient play state.
    expect(profileOf("witching-hour", true).ambientState).toBe("paused");
    expect(profileOf("witching-hour", true).travel).toBe(0);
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

  it("starts a guest who had dusk stored at Witching Hour, even under reduced motion", () => {
    const h = harness({ stored: "dusk" });
    const store = createFrightStore(h.env);
    expect(store.getLevel()).toBe("witching-hour");
    expect(h.attrs.get("data-fright")).toBe("witching-hour");
    expect(h.storage.writes).toEqual([]);

    const reduced = harness({ stored: "dusk", reduced: true });
    const reducedStore = createFrightStore(reduced.env);
    expect(reducedStore.getLevel()).toBe("witching-hour");
    expect(reducedStore.getView().motion).toBe("reduced");
  });

  it("treats a stored dusk as a choice, so a media query change does not move it", () => {
    const h = harness({ stored: "dusk" });
    const store = createFrightStore(h.env);
    h.query.fire(true);
    expect(store.getLevel()).toBe("witching-hour");
  });
});
describe("motion fields against the steering table", () => {
  it("matches the literal values for every level and reduced motion", () => {
    for (const level of ["witching-hour"] as const) {
      const p = profileOf(level, false);
      expect(p.durMs).toMatchObject({ dur1: 120, dur2: 240, dur3: 480, walk: 1000 });
      expect(p.ambientState).toBe("running");
      expect(p.travel).toBe(1);
    }
    for (const [level, reduced] of [["lights-on", false], ["witching-hour", true], ["lights-on", true]] as const) {
      const p = profileOf(level, reduced);
      expect(p.durMs).toMatchObject({ dur1: 120, dur2: 120, dur3: 120, walk: 0 });
      expect(p.ambientState).toBe("paused");
      expect(p.travel).toBe(0);
    }
  });

  it("defines gains by level only", () => {
    expect(profileOf("lights-on", false)).toMatchObject({ cueGain: 0, bedGain: 0 });
    expect(profileOf("witching-hour", true)).toMatchObject({ cueGain: 1, bedGain: 0.4 });
  });
});

interface Harness {
  env: FrightEnv;
  attrs: Map<string, string>;
  storage: { value: string | null; writes: string[] };
  query: { matches: boolean; fire: (matches: boolean) => void };
  doc: { hidden: boolean; fire: () => void };
}

function harness(opts: { stored?: string | null; reduced?: boolean; throwing?: boolean } = {}): Harness {
  const attrs = new Map<string, string>();
  const storage = { value: opts.stored ?? null, writes: [] as string[] };
  const queryListeners = new Set<(e: { matches: boolean }) => void>();
  const docListeners = new Set<() => void>();
  const query = {
    matches: opts.reduced ?? false,
    fire(matches: boolean) {
      query.matches = matches;
      for (const l of queryListeners) l({ matches });
    },
  };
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
    reducedQuery: {
      get matches() {
        return query.matches;
      },
      addEventListener: (_t: string, l: unknown) => void queryListeners.add(l as (e: { matches: boolean }) => void),
      removeEventListener: (_t: string, l: unknown) => void queryListeners.delete(l as (e: { matches: boolean }) => void),
    },
    doc: {
      get hidden() {
        return doc.hidden;
      },
      addEventListener: (_t: string, l: unknown) => void docListeners.add(l as () => void),
      removeEventListener: (_t: string, l: unknown) => void docListeners.delete(l as () => void),
    },
  };
  return { env, attrs, storage, query, doc };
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

  it("sets data-motion only while the query matches", () => {
    const h = harness({ reduced: true });
    createFrightStore(h.env);
    expect(h.attrs.get("data-motion")).toBe("reduced");
    h.query.fire(false);
    expect(h.attrs.has("data-motion")).toBe(false);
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
    expect(store.getView()).toEqual(viewOf("lights-on", false));
  });

  it("never writes the default unless the guest chose it", () => {
    const h = harness();
    createFrightStore(h.env);
    expect(h.storage.writes).toEqual([]);
  });

  it("re-resolves on a media query change only when nothing is stored", () => {
    const free = harness();
    const freeStore = createFrightStore(free.env);
    free.query.fire(true);
    expect(freeStore.getLevel()).toBe("lights-on");

    const chosen = harness({ stored: "witching-hour" });
    const chosenStore = createFrightStore(chosen.env);
    chosen.query.fire(true);
    expect(chosenStore.getLevel()).toBe("witching-hour");
    expect(chosenStore.getView().motion).toBe("reduced");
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
  it("tolerates a missing matchMedia and storage in jsdom", async () => {
    const mod = await import("./fright");
    expect(FRIGHT_LEVELS).toContain(mod.getFrightLevel() as FrightLevel);
  });
});
