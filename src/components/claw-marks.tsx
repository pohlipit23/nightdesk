import { useFrightView } from "../theme/fright";
import RakedDrawing from "./raked-drawing";
import { tallyBox, tallyStrokes } from "./raked-strokes";
import "./raked-text.css";

// Four parallel gouges: the first four strokes of a tally gate, without the gate stroke. Scenery, not a
// value, so it carries no text. Drawn only through RakedDrawing, so it has the same claw slivers as
// every raked mark and draws no strokes of its own.
const CLAWS = 4;
const STROKES = tallyStrokes(CLAWS);
const BOX = tallyBox(CLAWS);

export interface ClawMarksProps {
  /** Glyph height in px, usually a mark token such as `--nd-mark-3`. */
  height: number;
}

/** Claw marks on a hall door leaf (mock `.ha-claw`). `aria-hidden`, never focusable, absent at Lights On. */
export function ClawMarks({ height }: ClawMarksProps) {
  const { presentation } = useFrightView();
  if (presentation === "plain") return null;
  return (
    <span data-slot="claw-marks" aria-hidden="true">
      <RakedDrawing
        value=""
        strokes={STROKES}
        runnels={[]}
        strike={null}
        box={BOX}
        height={height}
        state="rest"
        arrive={false}
        run={false}
      />
    </span>
  );
}

export default ClawMarks;
