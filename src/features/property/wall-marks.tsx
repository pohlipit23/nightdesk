// What is on the walls round the house overview, per look (owner review 2026-11-22; the residential floor mock's
// "dragged handprints, scratched tallies, torn paper"): claw marks on the door, a dragged handprint and a torn
// corner on the papered wall, a margin rule on the register. Scenery only: aria-hidden, never focusable, under
// the content, and absent at Lights On (R05.3.9: scenery draws nothing the data does not contain, so none of it
// stands for a room, a rate or a count). Drawn with SVG and CSS; the colours come from the tokens through
// currentColor (overview.css).
import ClawMarks from "../../components/claw-marks";
import { mark } from "../../theme/tokens";
import { useFrightView } from "../../theme/fright";
import type { Look } from "./look";

/** A handprint dragged down a wall: the palm and fingers, and the four runs under them. */
function Handprint() {
  return (
    <svg data-part="handprint" viewBox="0 0 70 190" focusable="false">
      <g>
        <ellipse cx="35" cy="40" rx="17" ry="19" />
        <rect x="14" y="6" width="8" height="30" rx="4" transform="rotate(-14 18 30)" />
        <rect x="25" y="0" width="8" height="34" rx="4" />
        <rect x="37" y="0" width="8" height="34" rx="4" transform="rotate(4 41 30)" />
        <rect x="48" y="7" width="8" height="29" rx="4" transform="rotate(16 52 30)" />
        <rect x="2" y="34" width="18" height="8" rx="4" transform="rotate(28 4 38)" />
      </g>
      <g data-part="runs">
        <rect x="20" y="50" width="7" height="120" rx="3" />
        <rect x="30" y="52" width="9" height="136" rx="4" />
        <rect x="42" y="50" width="6" height="96" rx="3" />
        <rect x="50" y="46" width="4" height="60" rx="2" />
      </g>
    </svg>
  );
}

export function WallMarks({ look }: { look: Look }) {
  const { presentation } = useFrightView();
  if (presentation !== "full") return null;
  return (
    <div data-slot="wall-marks" data-look={look} aria-hidden="true">
      {look === "door" && (
        <>
          <span data-part="claws" data-n="1">
            <ClawMarks height={Number.parseFloat(mark["--nd-mark-3"])} />
          </span>
          <span data-part="claws" data-n="2">
            <ClawMarks height={Number.parseFloat(mark["--nd-mark-2"])} />
          </span>
        </>
      )}
      {look === "wall" && (
        <>
          <Handprint />
          <i data-part="tear" />
        </>
      )}
      {look === "register" && <i data-part="margin" />}
    </div>
  );
}

export default WallMarks;
