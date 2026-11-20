// Scenery on the search door (mock `.s-door .ha-hand` and `.s-odd`): two dragged handprints behind the form
// and the raked "COME IN" in the bottom right. It carries no data, so it is aria-hidden, never focusable, and
// absent at Lights On (R04.13.1). "COME IN" is not a value: it is drawn with RakedText as the one scenery
// word of the door, and returns null at Lights On so RakedText's typeset fallback never appears.
import RakedText from "../../components/raked-text";
import { useFrightView } from "../../theme/fright";
import { mark } from "../../theme/tokens";

/** The scenery word in the corner of the door (mock `.s-odd`). Scenery, not copy: it is never read out. */
const COME_IN = "COME IN";
const COME_IN_HEIGHT = Number.parseFloat(mark["--nd-mark-1"]);

/** One handprint with the trail of dragged fingers under it, in the mock's own 70 by 190 drawing units. */
function Handprint({ place }: { place: "top" | "side" }) {
  return (
    <svg data-part="hand" data-place={place} viewBox="0 0 70 190" focusable="false" aria-hidden="true">
      <g data-part="palm" fill="currentColor">
        <ellipse cx="35" cy="40" rx="17" ry="19" />
        <rect x="14" y="6" width="8" height="30" rx="4" transform="rotate(-14 18 30)" />
        <rect x="25" y="0" width="8" height="34" rx="4" />
        <rect x="37" y="0" width="8" height="34" rx="4" transform="rotate(4 41 30)" />
        <rect x="48" y="7" width="8" height="29" rx="4" transform="rotate(16 52 30)" />
        <rect x="2" y="34" width="18" height="8" rx="4" transform="rotate(28 4 38)" />
      </g>
      <g data-part="drag">
        <rect x="20" y="50" width="7" height="120" rx="3" />
        <rect x="30" y="52" width="9" height="136" rx="4" />
        <rect x="42" y="50" width="6" height="96" rx="3" />
        <rect x="50" y="46" width="4" height="60" rx="2" />
      </g>
    </svg>
  );
}

export function DoorScenery() {
  const { scenery } = useFrightView();
  if (scenery === "none") return null;
  return (
    <div data-part="scenery" aria-hidden="true">
      <Handprint place="top" />
      <Handprint place="side" />
      <div data-part="odd">
        <RakedText text={COME_IN} height={COME_IN_HEIGHT} />
      </div>
    </div>
  );
}

export default DoorScenery;
