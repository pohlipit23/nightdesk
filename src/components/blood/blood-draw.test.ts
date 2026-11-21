import { describe, expect, it, vi } from "vitest";
import { drawFrame } from "./blood-draw";
import type { BloodColours, Pen } from "./blood-draw";
import type { Bead, BloodFrame } from "./blood-engine";

const COLOURS: BloodColours = { blood: "token-blood", wet: "token-wet", dry: "token-dry" };
const SURFACE = { width: 100, height: 100 };

/** A pen that remembers the fill colour and alpha at each bead or sheet fill. */
function recordingPen() {
  const fills: { style: string; alpha: number }[] = [];
  const pen = {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(() => void fills.push({ style: pen.fillStyle, alpha: pen.globalAlpha })),
    fillRect: vi.fn(() => void fills.push({ style: pen.fillStyle, alpha: pen.globalAlpha })),
    fillStyle: "" as string,
    globalAlpha: 1,
  };
  return { pen: pen as unknown as Pen, fills };
}

const bead = (wet: number): Bead => ({ id: 1, x: 10, y: 10, r: 3, vy: 0, stuck: true, wet });
const frame = (beads: Bead[]): BloodFrame => ({ beads, sheet: [], settled: false });

describe("drawFrame (R07.6.3)", () => {
  it("draws a fully dry bead in --nd-blood-dry and lays no wet colour over it", () => {
    const { pen, fills } = recordingPen();
    drawFrame(pen, frame([bead(0)]), COLOURS, SURFACE);
    expect(fills).toEqual([{ style: "token-dry", alpha: 1 }]);
  });

  it("draws a wet bead as the dry colour with the wet colour over it at its wetness", () => {
    const { pen, fills } = recordingPen();
    drawFrame(pen, frame([bead(0.4)]), COLOURS, SURFACE);
    expect(fills).toEqual([
      { style: "token-dry", alpha: 1 },
      { style: "token-wet", alpha: 0.4 },
    ]);
  });

  it("draws a dried sheet piece in the dry colour only", () => {
    const { pen, fills } = recordingPen();
    drawFrame(pen, { beads: [], sheet: [{ x: 1, y: 1, w: 2, h: 3, a: 0 }], settled: false }, COLOURS, SURFACE);
    expect(fills.map((f) => f.style)).toEqual(["token-dry"]);
  });
});