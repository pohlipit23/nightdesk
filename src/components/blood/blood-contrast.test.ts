import { describe, expect, it } from "vitest";
import { color } from "../../theme/tokens";

type Rgb = [number, number, number];

function parse(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const parchment = parse(color["--nd-parchment"]);

// R07.8.11: the echo is a decoration over a field that has its own legible text; its drawn colour still meets 3:1.
describe("blood on parchment (R07.8.11)", () => {
  it.each(["--nd-blood-wet", "--nd-blood", "--nd-blood-dry"] as const)("%s is at least 3:1 on --nd-parchment", (token) => {
    expect(contrast(parse(color[token]), parchment)).toBeGreaterThanOrEqual(3);
  });

  it("the field's own text, --nd-ink, is at least 4.5:1 on --nd-parchment", () => {
    expect(contrast(parse(color["--nd-ink"]), parchment)).toBeGreaterThanOrEqual(4.5);
  });

  it("the bone label over the sign fill (wet blood darkened 30% toward the ground) is at least 4.5:1", () => {
    const wet = parse(color["--nd-blood-wet"]);
    const ground = parse(color["--nd-ground"]);
    const fill = wet.map((v, i) => v * 0.7 + (ground[i] as number) * 0.3) as Rgb;
    expect(contrast(parse(color["--nd-bone"]), fill)).toBeGreaterThanOrEqual(4.5);
  });

  it("the bone label over the resting button, --nd-blood, is at least 4.5:1", () => {
    expect(contrast(parse(color["--nd-bone"]), parse(color["--nd-blood"]))).toBeGreaterThanOrEqual(4.5);
  });
});
