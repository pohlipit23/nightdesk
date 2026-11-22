// What is on the door round the house overview (owner review 2026-11-22, the claw-marked door): claw marks raked
// into the wood. Scenery only: aria-hidden, never focusable, under the content, and absent at Lights On
// (R05.3.9: scenery draws nothing the data does not contain, so none of it stands for a room, a rate or a count).
// Drawn with SVG and CSS; the colours come from the tokens through currentColor (overview.css).
import ClawMarks from "../../components/claw-marks";
import { mark } from "../../theme/tokens";
import { useFrightView } from "../../theme/fright";

export function WallMarks() {
  const { presentation } = useFrightView();
  if (presentation !== "full") return null;
  return (
    <div data-slot="wall-marks" aria-hidden="true">
      <span data-part="claws" data-n="1">
        <ClawMarks height={Number.parseFloat(mark["--nd-mark-3"])} />
      </span>
      <span data-part="claws" data-n="2">
        <ClawMarks height={Number.parseFloat(mark["--nd-mark-2"])} />
      </span>
    </div>
  );
}

export default WallMarks;
