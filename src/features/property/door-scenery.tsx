import { useFrightView } from "../../theme/fright";
import type { DoorSceneryProps } from "./types";
import "./rates.css";

/**
 * The handprint left beside the key the guest has taken: scenery, so `aria-hidden`, never focusable, under
 * the key's content, and absent at Lights On (R05.3.9). `RateOption` mounts it inside the selected key, so
 * it can never land on a photograph. This is the one branch on the scenery flag of the room door.
 */
export default function DoorScenery({ anchor }: DoorSceneryProps) {
  const { scenery } = useFrightView();
  if (scenery === "none") return null;
  return (
    <svg data-slot="door-scenery" data-anchor={anchor} aria-hidden="true" focusable="false" viewBox="0 0 70 92">
      <ellipse cx="35" cy="62" rx="20" ry="24" />
      <rect x="12" y="20" width="9" height="34" rx="4.5" transform="rotate(-14 16 50)" />
      <rect x="24" y="8" width="9" height="40" rx="4.5" />
      <rect x="37" y="7" width="9" height="40" rx="4.5" transform="rotate(4 41 40)" />
      <rect x="50" y="16" width="9" height="34" rx="4.5" transform="rotate(16 54 44)" />
      <rect x="0" y="52" width="20" height="9" rx="4.5" transform="rotate(28 4 56)" />
    </svg>
  );
}
