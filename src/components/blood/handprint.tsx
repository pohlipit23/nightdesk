// The handprint drawing (R07.7.2): a hand with the dragged fingers under it, in 70 by 190 units. One leaf with no
// dependencies, shared by the hall's wall scenery and the page turn's stage, so neither imports the other's feature.
// The caller sets the colours: `[data-part="print"]` is the hand, `[data-part="smear"]` the dragged fingers.
import type { ReactNode } from "react";

export function handprint(): ReactNode {
  return (
    <svg viewBox="0 0 70 190" preserveAspectRatio="none" focusable="false">
      <g data-part="print">
        <ellipse cx="35" cy="40" rx="17" ry="19" />
        <rect x="14" y="6" width="8" height="30" rx="4" transform="rotate(-14 18 30)" />
        <rect x="25" y="0" width="8" height="34" rx="4" />
        <rect x="37" y="0" width="8" height="34" rx="4" transform="rotate(4 41 30)" />
        <rect x="48" y="7" width="8" height="29" rx="4" transform="rotate(16 52 30)" />
        <rect x="2" y="34" width="18" height="8" rx="4" transform="rotate(28 4 38)" />
      </g>
      <g data-part="smear">
        <rect x="20" y="50" width="7" height="120" rx="3" />
        <rect x="30" y="52" width="9" height="136" rx="4" />
        <rect x="42" y="50" width="6" height="96" rx="3" />
        <rect x="50" y="46" width="4" height="60" rx="2" />
      </g>
    </svg>
  );
}
