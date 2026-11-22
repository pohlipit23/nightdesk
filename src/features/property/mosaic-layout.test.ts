import { readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MOSAIC_AREAS, MOSAIC_MAX, mosaicLayout } from "./mosaic-layout";

const areasOf = (count: number) => mosaicLayout(count).slots.map((s) => s.area);

describe("mosaicLayout", () => {
  it("has no slot for no photographs", () => {
    expect(mosaicLayout(0)).toEqual({ shown: 0, hidden: 0, slots: [] });
  });

  it("gives one photograph the large slot alone", () => {
    expect(mosaicLayout(1)).toEqual({ shown: 1, hidden: 0, slots: [{ index: 0, area: "a", hero: true }] });
  });

  it("gives 3 photographs the large slot and two small ones", () => {
    const layout = mosaicLayout(3);
    expect(layout.shown).toBe(3);
    expect(layout.hidden).toBe(0);
    expect(layout.slots).toEqual([
      { index: 0, area: "a", hero: true },
      { index: 1, area: "b", hero: false },
      { index: 2, area: "c", hero: false },
    ]);
  });

  it("gives 5 photographs the large slot and four small ones", () => {
    const layout = mosaicLayout(5);
    expect(areasOf(5)).toEqual(["a", "b", "c", "d", "e"]);
    expect(layout.slots.filter((s) => s.hero)).toHaveLength(1);
    expect(layout.hidden).toBe(0);
  });

  it("fills all seven slots from 10 photographs and leaves three to the viewer", () => {
    const layout = mosaicLayout(10);
    expect(layout.shown).toBe(MOSAIC_MAX);
    expect(layout.hidden).toBe(3);
    expect(areasOf(10)).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect(layout.slots.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("reads a count that is not a whole number as the whole number below it, and nonsense as none", () => {
    expect(mosaicLayout(3.9).shown).toBe(3);
    expect(mosaicLayout(-2).shown).toBe(0);
    expect(mosaicLayout(Number.NaN).shown).toBe(0);
    expect(mosaicLayout(Number.POSITIVE_INFINITY).shown).toBe(0);
  });

  describe("properties", () => {
    it("shows min(count, 7), in order, with one distinct area each and the large one first", () => {
      fc.assert(
        fc.property(fc.integer({ min: 0, max: 200 }), (count) => {
          const { shown, hidden, slots } = mosaicLayout(count);
          expect(shown).toBe(Math.min(count, MOSAIC_MAX));
          expect(shown + hidden).toBe(count);
          expect(slots).toHaveLength(shown);
          expect(slots.map((s) => s.index)).toEqual(Array.from({ length: shown }, (_, i) => i));
          // No two photographs share a slot, and the slots used are always the first ones: no gap, so no empty frame.
          expect(slots.map((s) => s.area)).toEqual(MOSAIC_AREAS.slice(0, shown));
          expect(slots.filter((s) => s.hero).map((s) => s.index)).toEqual(shown === 0 ? [] : [0]);
        }),
        { numRuns: 100 },
      );
    });
  });
});

// photos.css holds the grid template for each count; every template must name exactly the areas this module
// assigns, so a photograph is never placed in an area its template lacks and no area is left without one.
describe("the stylesheet's templates", () => {
  const css = readFileSync(join(process.cwd(), "src/features/property/photos.css"), "utf8").replace(/\r/g, "");
  for (let count = 1; count <= MOSAIC_MAX; count += 1) {
    it(`names the areas of ${count} photograph${count === 1 ? "" : "s"}, each at least once and no other`, () => {
      const rule = new RegExp(`\\[data-slot="photo-mosaic"\\]\\[data-count="${count}"\\] \\{([^}]*)\\}`).exec(css);
      expect(rule).not.toBeNull();
      const areas = /grid-template-areas:([^;]*);/.exec(rule![1]!);
      expect(areas).not.toBeNull();
      const named = new Set(areas![1]!.match(/[a-z]+/g));
      expect([...named].sort()).toEqual([...areasOf(count)].sort());
    });
  }
});
