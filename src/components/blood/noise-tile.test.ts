import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("page turn frost", () => {
  it("tiles a noise image no larger than 256 px, and draws no frost filter", () => {
    const png = readFileSync("src/components/blood/noise-tile.png");
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBeLessThanOrEqual(256);
    expect(png.readUInt32BE(20)).toBeLessThanOrEqual(256);
    const stage = readFileSync("src/components/blood/page-turn-stage.tsx", "utf8");
    expect(stage).not.toMatch(/glass-frost|frostFilter/);
    expect(stage).toMatch(/noise-tile\.png/);
    expect(readFileSync("src/components/blood/page-turn.css", "utf8")).not.toMatch(/filter:\s*url\(#/);
  });
});
