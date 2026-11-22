import { describe, expect, it } from "vitest";
import { GASH_PATHS } from "./gash-geometry";
import { PEEK_SHAPES, peekId, peekShapeOf, tearPath } from "./peek-geometry";

/** Every coordinate of a path's data. */
function coordinates(d: string): number[] {
  return (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
}

describe("peek geometry", () => {
  it("keeps every opening inside its tile", () => {
    const shapes = [PEEK_SHAPES.hero, ...PEEK_SHAPES.tiles];
    for (const shape of shapes) {
      expect(shape.length).toBeGreaterThan(0);
      for (const d of shape) {
        expect(d).toMatch(/^M.*Z$/);
        for (const c of coordinates(d)) {
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("is deterministic: the same seed always tears the same hole", () => {
    expect(tearPath(7, 0.07, 0.06)).toBe(tearPath(7, 0.07, 0.06));
    expect(tearPath(7, 0.07, 0.06)).not.toBe(tearPath(8, 0.07, 0.06));
  });

  it("walks a torn hole in as many steps as asked", () => {
    expect(tearPath(3, 0.05, 0.05, 20).split("L")).toHaveLength(20);
  });

  it("gives the large photograph the room door's four claw gashes", () => {
    expect(peekShapeOf(0)).toBe(GASH_PATHS);
  });

  it("takes the small photographs' torn holes in turn", () => {
    const tiles = PEEK_SHAPES.tiles;
    expect(peekShapeOf(1)).toBe(tiles[0]);
    expect(peekShapeOf(tiles.length + 1)).toBe(tiles[0]);
    expect(peekShapeOf(2)).toBe(tiles[1]);
  });

  it("makes ids a url() reference can name", () => {
    expect(peekId(":r1:", 3)).toBe("nd-peek-r1-3");
  });
});
