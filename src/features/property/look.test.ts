import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, LOOK_LETTER, LOOKS, askedLook, lookOf, rememberLook, resolveLook } from "./look";
import type { LookStore } from "./look";

function memory(initial: string | null = null): LookStore & { value: string | null } {
  const store = {
    value: initial,
    get: () => store.value,
    set: (v: string) => {
      store.value = v;
    },
  };
  return store;
}

describe("look", () => {
  it("reads a look by its letter or its name, in any case, and the default otherwise", () => {
    expect(lookOf("?look=a")).toBe("door");
    expect(lookOf("?look=B")).toBe("wall");
    expect(lookOf("look=c")).toBe("register");
    expect(lookOf(new URLSearchParams({ look: " Register " }))).toBe("register");
    for (const bad of ["", "?look=", "?look=d", "?look=hall", "?other=a"]) expect(lookOf(bad)).toBe(DEFAULT_LOOK);
    expect(askedLook("?look=z")).toBeNull();
  });

  it("names every look by a letter that reads back as that look", () => {
    for (const look of LOOKS) expect(lookOf(`?look=${LOOK_LETTER[look]}`)).toBe(look);
  });

  it("reads an asked look without keeping it, and falls back to a kept look, then to the default", () => {
    const store = memory();
    expect(resolveLook("?look=b", store)).toBe("wall");
    // Reading never writes: the page keeps the look once its visit has committed.
    expect(store.value).toBeNull();
    rememberLook("wall", store);
    expect(store.value).toBe("wall");
    expect(resolveLook("", store)).toBe("wall");
    expect(resolveLook("?look=c", store)).toBe("register");
    expect(resolveLook("", memory("nonsense"))).toBe(DEFAULT_LOOK);
    expect(resolveLook("", null)).toBe(DEFAULT_LOOK);
  });

  it("still gives the asked look when storage throws", () => {
    const broken: LookStore = {
      get: () => {
        throw new Error("blocked");
      },
      set: () => {
        throw new Error("blocked");
      },
    };
    expect(resolveLook("?look=c", broken)).toBe("register");
    expect(resolveLook("", broken)).toBe(DEFAULT_LOOK);
  });
});
