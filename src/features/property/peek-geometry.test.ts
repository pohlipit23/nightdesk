import { describe, expect, it } from "vitest";
import { GASH_PATHS } from "./gash-geometry";
import { PEEK_SHAPES, peekId, peekShapeOf, slitPath, tearPath } from "./peek-geometry";
import type { PeekFrame } from "./peek-geometry";

const FRAMES: PeekFrame[] = ["gashes", "tears", "scratches"];

/** Every coordinate of a path's data. */
function coordinates(d: string): number[] {
  return (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
}

describe("peek geometry", () => {
  it("keeps every opening inside its tile", () => {
    for (const frame of FRAMES) {
      const shapes = [PEEK_SHAPES[frame].hero, ...PEEK_SHAPES[frame].tiles];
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
    }
  });

  it("is deterministic: the same seed always tears the same hole", () => {
    expect(tearPath(7, 0.07, 0.06)).toBe(tearPath(7, 0.07, 0.06));
    expect(tearPath(7, 0.07, 0.06)).not.toBe(tearPath(8, 0.07, 0.06));
  });

  it("walks a torn hole in as many steps as asked", () => {
    expect(tearPath(3, 0.05, 0.05, 20).split("L")).toHaveLength(20);
  });

  it("draws a slit as a pointed lens between its two ends", () => {
    expect(slitPath(0.1, 0.1, 0.9, 0.9, 0.1)).toMatch(/^M\.1 \.1Q.+ \.9 \.9Q.+ \.1 \.1Z$/);
  });

  it("gives the door's large photograph the room door's four claw gashes", () => {
    expect(peekShapeOf("gashes", 0)).toBe(GASH_PATHS);
  });

  it("takes the small photographs' openings in turn", () => {
    const tiles = PEEK_SHAPES.tears.tiles;
    expect(peekShapeOf("tears", 1)).toBe(tiles[0]);
    expect(peekShapeOf("tears", tiles.length + 1)).toBe(tiles[0]);
    expect(peekShapeOf("tears", 2)).toBe(tiles[1]);
  });

  it("makes ids a url() reference can name", () => {
    expect(peekId(":r1:", 3)).toBe("nd-peek-r1-3");
  });
});
