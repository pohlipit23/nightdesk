import type { CSSProperties } from "react";

/**
 * A thumbprint drawn as concentric ridges (the ledger's hold-to-sign control, and the same print dried on the payment
 * page). Pure drawing: the colour, the stroke width and any progress clip belong to the caller's stylesheet, so no
 * colour is fixed here. The ridges are open arcs of nested loops around a core a little off centre, the way a thumb
 * lies, each broken where the print is worn.
 */
export const THUMB_RIDGES: readonly string[] = [
  "M32 36.4c-3.4 0-5.8 2.4-5.8 5.6 0 3.8 2.6 6.2 5.8 6.2s6.2-2.4 6.2-6.2",
  "M32 28.2c-7.6 0-13.2 5.4-13.2 13.4 0 8.2 5.4 14 13.2 14s13.8-5.8 13.8-14c0-5.4-2.2-9.4-5.8-11.6",
  "M32 23.4c-10.2 0-18 7.2-18 18.2 0 10.8 7.4 18.8 18 18.8s18.4-8 18.4-18.8c0-5.6-1.6-10-4.4-13.2",
  "M32 18.6c-12.8 0-22.6 9-22.6 23 0 13.4 9.4 23.6 22.6 23.6s23-10.2 23-23.6c0-5-1-9-3-12.4",
  "M32 13.8c-15.4 0-27.2 11-27.2 27.8 0 15.8 11.4 28.4 27.2 28.4",
  "M32 9.4c-17.6 0-31 12.6-31 32.2 0 7.8 2.4 14.6 6.4 19.8",
];

export interface ThumbprintProps {
  /** Which copy of the print this is (`data-part`); the caller's CSS keys on it. */
  part: string;
  style?: CSSProperties | undefined;
}

/** The print, hidden from assistive technology: a decoration beside the words that say what it does. */
export function Thumbprint({ part, style }: ThumbprintProps) {
  return (
    <svg data-part={part} style={style} aria-hidden="true" focusable="false" viewBox="0 0 64 72">
      {THUMB_RIDGES.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export default Thumbprint;
