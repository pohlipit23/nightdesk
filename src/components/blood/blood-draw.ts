// Draws one engine frame on a 2d canvas (R07.6.3). The colours are passed in, read from the tokens by the caller;
// nothing here names a colour. Wet blood is drawn as the dry colour with the wet colour laid over it at its wetness.

import type { BloodFrame } from "./blood-engine";

export interface BloodColours {
  /** `--nd-blood`. */
  blood: string;
  /** `--nd-blood-wet`. */
  wet: string;
  /** `--nd-blood-dry`. */
  dry: string;
}

export interface BloodSurface {
  width: number;
  height: number;
}

/** What drawing needs of a canvas context; the real 2d context satisfies it. */
export type Pen = Pick<
  CanvasRenderingContext2D,
  "clearRect" | "fillRect" | "beginPath" | "ellipse" | "fill" | "fillStyle" | "globalAlpha"
>;

/** The three blood tokens, read from the element's computed style. An unset token falls back to the element's own colour. */
export function readColours(
  el: Element,
  read: (el: Element) => Pick<CSSStyleDeclaration, "getPropertyValue"> = (e) => getComputedStyle(e),
): BloodColours {
  const style = read(el);
  const take = (name: string): string => style.getPropertyValue(name).trim() || "currentColor";
  return { blood: take("--nd-blood"), wet: take("--nd-blood-wet"), dry: take("--nd-blood-dry") };
}

const SHEET_ALPHA = 0.88;

export function drawFrame(pen: Pen, frame: BloodFrame, colours: BloodColours, surface: BloodSurface): void {
  pen.clearRect(0, 0, surface.width, surface.height);
  for (const piece of frame.sheet) {
    pen.globalAlpha = SHEET_ALPHA;
    pen.fillStyle = colours.dry;
    pen.fillRect(piece.x, piece.y, piece.w, piece.h);
    if (piece.a > 0) {
      pen.globalAlpha = SHEET_ALPHA * piece.a;
      pen.fillStyle = colours.wet;
      pen.fillRect(piece.x, piece.y, piece.w, piece.h);
    }
  }
  for (const bead of frame.beads) {
    // A bead that is slipping is drawn long; a held one is round.
    const tall = bead.stuck ? bead.r : bead.r * 1.45;
    pen.globalAlpha = 1;
    // A bead dries to --nd-blood-dry: that is the fill that remains when its wetness reaches zero.
    pen.fillStyle = colours.dry;
    pen.beginPath();
    pen.ellipse(bead.x, bead.y, bead.r, tall, 0, 0, Math.PI * 2);
    pen.fill();
    if (bead.wet > 0) {
      pen.globalAlpha = bead.wet;
      pen.fillStyle = colours.wet;
      pen.beginPath();
      pen.ellipse(bead.x, bead.y, bead.r * 0.8, tall * 0.8, 0, 0, Math.PI * 2);
      pen.fill();
    }
  }
  pen.globalAlpha = 1;
}
