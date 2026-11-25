import { useFrightView } from "../../theme/fright";
import BloodCanvas from "./blood-canvas";
import type { Source } from "./blood-engine";
import { DeskMark } from "./blood-marks";
import { useForcedColors } from "./use-forced-colors";
import "./blood.css";
import "./desk-seal.css";

/**
 * Where the countersignature lets its blood go, in the drip box's own CSS pixels: under the low turns of the desk's
 * scrawl (DeskMark is 96 by 32 at its tokens' sizes; the box is as wide and twice as tall).
 */
const SEAL_DRIPS: readonly Source[] = [
  { x: 14, y: 26, rate: 2, drops: 2, key: "seal:a" },
  { x: 47, y: 23.5, rate: 1.5, drops: 1, key: "seal:b" },
  { x: 74, y: 21.5, rate: 1, drops: 1, key: "seal:c" },
];

export interface DeskSealProps {
  seed?: number;
  /** When true (payment countersign reveal), plays the wax stamp-down animation and delays drips until active. */
  stamp?: boolean;
  /** When false, holds the canvas drips until the countersignature reveal begins. Defaults to true. */
  active?: boolean;
}

/**
 * The night desk's countersignature, sealed (amended 2026-11-22, owner feedback: "wax seal and blood dripping from the
 * hotel's countersignature"): the desk's scrawl in blood, a seal of dark wax pressed beside it with the house's key in
 * it, and blood running slowly from the scrawl (the canvas, thick and slow, at full motion only; at reduced motion the
 * scrawl and the seal stand still, dried, and nothing runs). Decoration only, hidden from assistive technology; at Lights
 * On nothing is drawn and the caller's words stand alone.
 */
export function DeskSeal({ seed = 11, stamp = false, active = true }: DeskSealProps) {
  const { presentation, motion } = useFrightView();
  // Forced colours hide the whole seal (desk-seal.css): no canvas runs under it then.
  const forced = useForcedColors();
  if (presentation === "plain") return null;
  return (
    <span data-slot="desk-seal" data-stamp={stamp && active ? "" : undefined} aria-hidden="true">
      <span data-part="seal-mark">
        <DeskMark motion={motion} />
        {motion === "full" && !forced && active ? (
          <span data-part="seal-drips">
            <BloodCanvas sources={SEAL_DRIPS} seed={seed} config={{ maxBeads: 8, drain: 9000, stick: 1400, gravity: 90 }} />
          </span>
        ) : null}
      </span>
      <svg data-part="wax-seal" viewBox="0 0 64 64" focusable="false">
        {/* The wax: a pressed disc with the uneven rim wax runs to, and the ring the die left. */}
        <path
          data-part="wax"
          d="M32 3.5c4.6.2 6.4 3.3 10.3 4.6 4.1 1.4 8.4-.4 10.6 3.1 2.2 3.4.2 7.1 1.8 10.9 1.5 3.6 6.2 5.3 5.6 9.6-.6 4.1-4.9 5.3-6 9.2-1.1 3.9 1.5 8-1.3 11.1-2.9 3.2-7.1 1.7-10.8 3.6-3.6 1.9-5.1 6.3-9.6 6.1-4.3-.2-5.6-4.6-9.4-6.3-3.8-1.7-8.3.2-11.1-2.9-2.8-3.1-.6-7.1-1.9-10.9C8.9 37.7 4.4 36 4.6 31.8c.2-4.4 4.8-5.6 6-9.6 1.2-4-1.2-7.9 1.6-11 2.9-3.2 7.2-1.5 11-3.4C26.8 5.9 27.6 3.3 32 3.5Z"
        />
        <circle data-part="die-ring" cx="32" cy="32" r="19" />
        {/* The house's key, struck into the wax. */}
        <circle data-part="die" cx="32" cy="21.5" r="5" />
        <path data-part="die" d="M32 26.5V45M32 39.5h5.5M32 44h4" />
      </svg>
    </span>
  );
}

export default DeskSeal;
