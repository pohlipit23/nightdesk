import { describe, expect, it } from "vitest";
import { color, opacity } from "../theme/tokens";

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

const blend = (fg: Rgb, bg: Rgb, alpha: number): Rgb => fg.map((v, i) => v * alpha + (bg[i] as number) * (1 - alpha)) as Rgb;

const wood = parse(color["--nd-wood"]);
const woodDeep = parse(color["--nd-wood-deep"]);
const struckAlpha = Number.parseFloat(opacity["--nd-opacity-struck"]);

describe("contrast of the marks and the focus halo", () => {
  const cases: Array<[string, (bg: Rgb) => Rgb]> = [
    ["--nd-raw", () => parse(color["--nd-raw"])],
    ["--nd-blood-wet", () => parse(color["--nd-blood-wet"])],
    ["--nd-raw at --nd-opacity-struck", (bg) => blend(parse(color["--nd-raw"]), bg, struckAlpha)],
  ];
  for (const [name, fg] of cases) {
    for (const [bgName, bg] of [["--nd-wood", wood], ["--nd-wood-deep", woodDeep]] as const) {
      it(`${name} on ${bgName} is at least 3:1`, () => {
        expect(contrast(fg(bg), bg)).toBeGreaterThanOrEqual(3);
      });
    }
  }

  it("--nd-ecto on --nd-ground is at least 3:1", () => {
    expect(contrast(parse(color["--nd-ecto"]), parse(color["--nd-ground"]))).toBeGreaterThanOrEqual(3);
  });

  it("matches the ratios recorded for the supplied values", () => {
    expect(contrast(parse(color["--nd-blood-wet"]), wood)).toBeCloseTo(3.23, 1);
    expect(contrast(parse(color["--nd-raw"]), wood)).toBeCloseTo(10.32, 1);
    expect(contrast(parse(color["--nd-ecto"]), parse(color["--nd-ground"]))).toBeCloseTo(15.61, 1);
  });
});
